import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  charCount,
  createMessage,
  LIMITS,
  normalizeAuthor,
  normalizeBody,
  type FieldErrors,
  type Message,
  type MessageKind,
} from './lib/message';
import { draftPacketSize } from './lib/packet-format';
import { MessageStore } from './lib/store';
import { useOfflineReady, useOnline } from './lib/pwa';
import { receiveAcoustic, receiveBytes } from './lib/receive';
import { ACOUSTIC_MAX_BYTES, acousticSize } from './lib/acoustic-packet';
import { createReceipt, matchingReceiptIds as findMatchingReceiptIds, type Receipt } from './lib/receipt';
import { transferSoundSize } from './lib/transfer';
import { QrDialog } from './components/QrDialog';
import { ReceivePanel } from './components/ReceivePanel';
import { SoundDialog } from './components/SoundDialog';
import { SoundReceivePanel } from './components/SoundReceivePanel';

const KIND_LABEL: Record<MessageKind, string> = { checkin: 'Check-in', help: 'Help request' };
const VIA_LABEL = {
  qr: 'Received by QR',
  'audio-file': 'Received from a sound file',
  microphone: 'Received by microphone',
} as const;

const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function App() {
  const [store, setStore] = useState<MessageStore | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [matchingReceiptIds, setMatchingReceiptIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [kind, setKind] = useState<MessageKind>('checkin');
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [sharing, setSharing] = useState<Message | Receipt | null>(null);
  const [sounding, setSounding] = useState<Message | Receipt | null>(null);
  const [ackMessageId, setAckMessageId] = useState<string | null>(null);
  const [ackCallsign, setAckCallsign] = useState('');
  const [ackError, setAckError] = useState('');
  // One audio direction at a time on this device.
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);

  const authorRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const uid = useId();
  const offlineReady = useOfflineReady();
  const online = useOnline();
  const refresh = useCallback(async (db: MessageStore) => {
    const [list, savedReceipts] = await Promise.all([db.list(), db.listReceipts()]);
    setMessages(list);
    setReceipts(savedReceipts);
    setMatchingReceiptIds(await findMatchingReceiptIds(list, savedReceipts));
  }, []);

  useEffect(() => {
    let opened: MessageStore | null = null;
    let cancelled = false;
    (async () => {
      try {
        opened = await MessageStore.open();
        await refresh(opened);
        if (cancelled) return opened.close();
        setStore(opened);
      } catch {
        if (!cancelled)
          setLoadError(
            'Could not open local storage. Private browsing or blocked site data can cause this. Messages cannot be saved.',
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, [refresh]);

  const onSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setNotice('');
      setSaveError(null);
      const result = createMessage({ kind, author, body });
      if (!result.ok) {
        setErrors(result.errors);
        if (result.errors.author) authorRef.current?.focus();
        else if (result.errors.body) bodyRef.current?.focus();
        return;
      }
      setErrors({});
      if (!store) {
        setSaveError('Storage is unavailable, so the message was not saved.');
        return;
      }
      try {
        await store.add(result.message);
        await refresh(store);
        setBody('');
        setNotice(`${KIND_LABEL[result.message.kind]} posted and saved on this device.`);
        bodyRef.current?.focus();
      } catch {
        setSaveError('The message could not be saved. Your text is still in the form. Try again.');
      }
    },
    [kind, author, body, store, refresh],
  );

  const onBytes = useCallback(
    async (bytes: Uint8Array) => {
      if (!store) throw new Error('Storage unavailable');
      const outcome = await receiveBytes(store, bytes);
      if (outcome.type === 'added') await refresh(store);
      return outcome;
    },
    [store, refresh],
  );

  const onSoundBytes = useCallback(
    async (bytes: Uint8Array, via: 'audio-file' | 'microphone') => {
      if (!store) throw new Error('Storage unavailable');
      const outcome = await receiveAcoustic(store, bytes, via);
      if (outcome.type === 'added') await refresh(store);
      return outcome;
    },
    [store, refresh],
  );

  const acknowledge = async (message: Message) => {
    if (!store || message.origin !== 'received') return;
    setAckError('');
    try {
      const receipt = await createReceipt(message, ackCallsign);
      await store.addReceipt(receipt);
      await refresh(store);
      setAckMessageId(null);
      setAckCallsign('');
      setNotice('Acknowledgement saved on this device. Share it back by QR or sound; callsign is not verified.');
    } catch (error) {
      setAckError(error instanceof Error ? error.message : 'Could not save acknowledgement.');
    }
  };

  const authorErr = `${uid}-author-err`;
  const bodyErr = `${uid}-body-err`;
  const bodyChars = charCount(normalizeBody(body));
  const packetSize = draftPacketSize(kind, normalizeAuthor(author), normalizeBody(body));
  const overChars = bodyChars > LIMITS.bodyMax;
  const overBytes = packetSize > LIMITS.packetMaxBytes;
  const soundSize = acousticSize(normalizeAuthor(author), normalizeBody(body));

  return (
    <>
      <a className="skip" href="#board">Skip to messages</a>
      <header className="masthead">
        <p className="eyebrow">Offline community board · Prototype</p>
        <h1>Chirrelay</h1>
        <p className="lede">
          Post a short check-in or help request. It is stored on this device and kept after you
          refresh. Pass messages and acknowledgements to other devices by QR code or sound.
        </p>
        <ul className="badges" aria-label="App status">
          <li data-testid="network-status" className={online ? 'badge' : 'badge warn'}>
            Network: {online ? 'online' : 'offline'}
          </li>
          <li data-testid="offline-ready" className={offlineReady ? 'badge good' : 'badge'}>
            {offlineReady ? 'Offline ready' : 'Offline not ready'}
          </li>
        </ul>
        <p className="disclaimer" role="note">
          Not for emergencies. Call your local emergency number. Messages only move when someone shares a QR code or plays a sound.
        </p>
      </header>

      <main>
        <section aria-labelledby={`${uid}-post`} className="panel">
          <h2 id={`${uid}-post`}>Post a message</h2>
          <form onSubmit={onSubmit} noValidate>
            <fieldset>
              <legend>Type</legend>
              <div className="seg">
                {(Object.keys(KIND_LABEL) as MessageKind[]).map((k) => (
                  <label key={k} className={kind === k ? 'on' : ''}>
                    <input
                      type="radio"
                      name="kind"
                      value={k}
                      checked={kind === k}
                      onChange={() => setKind(k)}
                    />
                    {KIND_LABEL[k]}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor={`${uid}-author`}>Name or callsign</label>
              <input
                id={`${uid}-author`}
                ref={authorRef}
                value={author}
                maxLength={LIMITS.authorMax + 20}
                autoComplete="nickname"
                aria-invalid={!!errors.author}
                aria-describedby={errors.author ? authorErr : undefined}
                onChange={(e) => setAuthor(e.target.value)}
              />
              {errors.author && <p id={authorErr} className="err">{errors.author}</p>}
            </div>

            <div className="field">
              <label htmlFor={`${uid}-body`}>Message</label>
              <textarea
                id={`${uid}-body`}
                ref={bodyRef}
                rows={4}
                value={body}
                aria-invalid={!!errors.body}
                aria-describedby={`${uid}-count${errors.body ? ' ' + bodyErr : ''}`}
                onChange={(e) => setBody(e.target.value)}
              />
              <p id={`${uid}-count`} className="count" data-testid="count">
                <span className={overChars ? 'over' : undefined}>
                  {bodyChars} / {LIMITS.bodyMax} characters
                </span>
                {' · '}
                <span className={overBytes ? 'over' : undefined}>
                  QR size {packetSize} / {LIMITS.packetMaxBytes} bytes
                </span>
                {' · '}
                <span data-testid="sound-count">
                  {soundSize <= ACOUSTIC_MAX_BYTES
                    ? `Sound: fits (${soundSize} / ${ACOUSTIC_MAX_BYTES} bytes)`
                    : `Sound: too long (${soundSize} / ${ACOUSTIC_MAX_BYTES} bytes), QR only`}
                </span>
              </p>
              {errors.body && <p id={bodyErr} className="err">{errors.body}</p>}
            </div>

            {saveError && <p className="banner error" role="alert">{saveError}</p>}
            <button type="submit" disabled={loading}>Post to board</button>
          </form>
          <div role="status" aria-live="polite" data-testid="notice">
            {notice && <p className="banner ok">{notice}</p>}
          </div>
        </section>

        <ReceivePanel disabled={loading || !store} onBytes={onBytes} />

        <SoundReceivePanel
          disabled={loading || !store}
          sending={sending}
          onListeningChange={setListening}
          onBytes={onSoundBytes}
        />

        <section id="board" aria-labelledby={`${uid}-board`} className="panel" tabIndex={-1}>
          <h2 id={`${uid}-board`}>Board ({messages.length})</h2>
          {loading && <p role="status">Loading messages…</p>}
          {loadError && <p className="banner error" role="alert">{loadError}</p>}
          {!loading && !loadError && messages.length === 0 && (
            <p className="empty">No messages yet. Post the first check-in above.</p>
          )}
          <ul className="cards">
            {messages.map((m) => (
              <li key={m.id} className={`card ${m.kind}`} data-origin={m.origin}>
                <div className="meta">
                  <strong>{KIND_LABEL[m.kind]}</strong>
                  <time dateTime={m.createdAt}>{timeFmt.format(new Date(m.createdAt))}</time>
                </div>
                <p className="msg">{m.body}</p>
                <p className="by">
                  From <bdi>{m.author}</bdi>
                </p>
                {m.origin === 'received' ? (
                  <p className="origin">
                    {VIA_LABEL[m.receivedVia ?? 'qr']}
                    {m.receivedAt && (
                      <>
                        {' '}
                        on <time dateTime={m.receivedAt}>{timeFmt.format(new Date(m.receivedAt))}</time>
                      </>
                    )}
                    . Author name not verified.
                  </p>
                ) : (
                  <p className="origin">Created on this device.</p>
                )}
                <p className="id">ID {m.id}</p>
                {receipts.filter((r) => r.messageId === m.id && matchingReceiptIds.has(r.id) && r.origin === 'received').map((r) => (
                  <p key={r.id} className="banner ok" data-testid="ack-matched">
                    Acknowledgement received — callsign not verified. From <bdi>{r.author}</bdi>.
                  </p>
                ))}
                {m.origin === 'received' && !receipts.some((r) => r.messageId === m.id && r.origin === 'created') && (
                  <div className="ack-create">
                    {ackMessageId === m.id ? (
                      <form onSubmit={(e) => { e.preventDefault(); void acknowledge(m); }}>
                        <label htmlFor={`${uid}-ack-callsign`}>Your callsign for acknowledgement</label>
                        <input id={`${uid}-ack-callsign`} value={ackCallsign} onChange={(e) => setAckCallsign(e.target.value)} maxLength={60} />
                        {ackError && <p role="alert" className="err">{ackError}</p>}
                        <button type="submit" className="btn btn-card">Create acknowledgement</button>
                        <button type="button" className="btn btn-card" onClick={() => { setAckMessageId(null); setAckError(''); }}>Cancel</button>
                      </form>
                    ) : <button type="button" className="btn btn-card" onClick={() => { setAckMessageId(m.id); setAckCallsign(''); setAckError(''); }}>Acknowledge this message</button>}
                  </div>
                )}
                {(() => {
                  const size = acousticSize(m.author, m.body);
                  const fits = size <= ACOUSTIC_MAX_BYTES;
                  return (
                    <>
                      <p className="sound-fit" data-testid="sound-fit">
                        {fits
                          ? `Sound: fits (${size} of ${ACOUSTIC_MAX_BYTES} bytes)`
                          : `Sound: too long (${size} of ${ACOUSTIC_MAX_BYTES} bytes). Share by QR.`}
                      </p>
                      <div className="card-actions">
                        <button
                          type="button"
                          className="btn btn-card"
                          aria-label={`Show QR for ${KIND_LABEL[m.kind].toLowerCase()} from ${m.author}`}
                          onClick={() => setSharing(m)}
                        >
                          Show QR
                        </button>
                        {fits && (
                          <button
                            type="button"
                            className="btn btn-card"
                            aria-label={`Send by sound: ${KIND_LABEL[m.kind].toLowerCase()} from ${m.author}`}
                            onClick={() => setSounding(m)}
                          >
                            Send by sound
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Acknowledgements" className="panel">
          <h2>Acknowledgements ({receipts.length})</h2>
          <p className="note">An acknowledgement means someone acknowledged a message. It does not verify their callsign or mean a help request was resolved.</p>
          <ul className="cards">
            {receipts.map((r) => {
              const size = transferSoundSize(r);
              const original = messages.find((m) => m.id === r.messageId);
              return <li key={r.id} className="card" data-testid="receipt-card">
                <strong>Acknowledgement</strong>
                <p>From <bdi>{r.author}</bdi> · callsign not verified</p>
                <p>For message ID {r.messageId}</p>
                <p>Receipt ID {r.id}</p>
                <p>{matchingReceiptIds.has(r.id) ? 'Matches the original message content on this device.' : original ? 'Fingerprint does not match the stored message. No acknowledgement shown.' : 'Original message not on this device yet. Receipt retained for later matching.'}</p>
                <p className="sound-fit" data-testid="sound-fit">{size <= ACOUSTIC_MAX_BYTES ? `Sound: fits (${size} of ${ACOUSTIC_MAX_BYTES} bytes)` : `Sound: too long (${size} of ${ACOUSTIC_MAX_BYTES} bytes). Share by QR.`}</p>
                <div className="card-actions">
                  <button type="button" className="btn btn-card" aria-label={`Show QR for acknowledgement ${r.id}`} onClick={() => setSharing(r)}>Show QR</button>
                  {size <= ACOUSTIC_MAX_BYTES && <button type="button" className="btn btn-card" aria-label={`Send acknowledgement by sound ${r.id}`} onClick={() => setSounding(r)}>Send by sound</button>}
                </div>
              </li>;
            })}
          </ul>
        </section>
      </main>

      <QrDialog
        message={sharing}
        kindLabel={sharing ? ('messageId' in sharing ? 'Acknowledgement' : KIND_LABEL[sharing.kind]) : ''}
        onClose={() => setSharing(null)}
      />
      <SoundDialog
        message={sounding}
        kindLabel={sounding ? ('messageId' in sounding ? 'Acknowledgement' : KIND_LABEL[sounding.kind]) : ''}
        listening={listening}
        onSendingChange={setSending}
        onClose={() => setSounding(null)}
      />
    </>
  );
}
