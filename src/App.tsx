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
import { SignalIcon, type Destination } from './components/SignalIcon';

const KIND_LABEL: Record<MessageKind, string> = { checkin: 'Check-in', help: 'Help request' };
const VIA_LABEL = {
  qr: 'Received by QR',
  'audio-file': 'Received from a sound file',
  microphone: 'Received by microphone',
} as const;

const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function App() {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  const [receiveMode, setReceiveMode] = useState<'qr' | 'sound'>('qr');
  useEffect(() => {
    const media = window.matchMedia('(max-width: 800px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [destination, setDestination] = useState<Destination>(() => {
    const hash = window.location.hash.slice(1);
    return ['board', 'post', 'receive', 'receipts'].includes(hash) ? hash as Destination : 'board';
  });
  const destinationHeading = useRef<HTMLHeadingElement>(null);
  const go = useCallback((next: Destination) => {
    setDestination(next);
    setNotice('');
    window.history.replaceState(null, '', `#${next}`);
    window.requestAnimationFrame(() => destinationHeading.current?.focus());
  }, []);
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
        go('board');
        setNotice(`${KIND_LABEL[result.message.kind]} posted and saved on this device.`);
      } catch {
        setSaveError('The message could not be saved. Your text is still in the form. Try again.');
      }
    },
    [kind, author, body, store, refresh, go],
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
      go('receipts');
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

  const destinationTitles = { board: 'Board', post: 'Post a message', receive: 'Receive', receipts: 'Receipts' };
  const destinationNotes = { board: 'Messages kept on this device.', post: 'Leave a check-in or a request for your neighbours.', receive: 'Bring a nearby message or acknowledgement onto this device.', receipts: 'Acknowledgements to carry back to the sender.' };
  const localCount = messages.filter((m) => m.origin === 'created').length;

  return (
    <div className="console">
      <a className="skip" href="#main">Skip to messages</a>
      <aside className="console-rail">
        <header className="brand">
          <span className="brand-mark"><SignalIcon /></span>
          <div><h1>Chirrelay</h1><p>Community relay console</p></div>
        </header>
        <nav aria-label="Main destinations" className="destinations">
          {(['board', 'post', 'receive', 'receipts'] as Destination[]).map((item, i) => (
            <a key={item} href={`#${item}`} aria-current={destination === item ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(item); }}>
              <SignalIcon name={item} /><span>{item[0].toUpperCase() + item.slice(1)}</span><span className="nav-index" aria-hidden="true">0{i + 1}</span>
            </a>
          ))}
        </nav>
        <div className="rail-note"><span className="eyebrow">Store. Carry. Relay.</span><p>A bulletin board that travels with you.</p><SignalIcon className="rail-signal" /></div>
      </aside>
      <div className="console-workspace">
        <header className="console-top">
          <p className="app-sentence">Keep local messages and pass them nearby by QR or sound.</p>
          <div className="status-strip" aria-label="App status">
            <span data-testid="network-status" className={`badge ${online ? '' : 'warn'}`}>Network: {online ? 'online' : 'offline'}</span>
            <span data-testid="offline-ready" className={`badge ${offlineReady ? 'good' : ''}`}>{offlineReady ? 'Offline ready' : 'Offline not ready'}</span>
          </div>
        </header>
        <main id="main">
          <div className="destination-heading">
            <div><p className="eyebrow">On this device / {destination}</p><h2 ref={destinationHeading} tabIndex={-1}>{destinationTitles[destination]}{destination === 'board' && <span className="heading-count">{messages.length}</span>}{destination === 'receipts' && <span className="heading-count">{receipts.length}</span>}</h2><p className="lede">{destinationNotes[destination]}</p></div>
            {destination === 'board' && <button className="primary heading-action" onClick={() => go('post')}><SignalIcon name="post" />Post a message</button>}
          </div>
          <div role="status" aria-live="polite" data-testid="notice" className="global-notice">{notice && <p className="banner ok">{notice}</p>}</div>
          {loadError && <p className="banner error" role="alert">{loadError}</p>}
          <section id="board" aria-label="Message board" hidden={destination !== 'board'}>
            {loading && <p role="status">Loading messages…</p>}
            {!loading && !loadError && messages.length === 0 && (
              <div className="empty-board">
                <div className="empty-art"><SignalIcon /></div>
                <p className="eyebrow">The board is quiet</p><h3>No messages yet.</h3>
                <p>A check-in is a good place to start.<br />Your messages stay here, even without internet.</p>
                <div className="empty-actions"><button className="primary" onClick={() => go('post')}>Post the first message</button><button onClick={() => go('receive')}>Receive a message</button></div>
              </div>
            )}
            {messages.length > 0 && <div className="board-layout">
              <ul className="cards message-grid">
                {messages.map((m) => {
                  const size = acousticSize(m.author, m.body), fits = size <= ACOUSTIC_MAX_BYTES;
                  const acknowledgements = receipts.filter((r) => r.messageId === m.id && matchingReceiptIds.has(r.id) && r.origin === 'received');
                  return <li key={m.id} className={`card ${m.kind}`} data-origin={m.origin}>
                    <div className="meta"><strong className={`type-label ${m.kind}`}>{KIND_LABEL[m.kind]}</strong><time dateTime={m.createdAt}>{timeFmt.format(new Date(m.createdAt))}</time></div>
                    <p className="msg">{m.body}</p>
                    <p className="by">From <bdi>{m.author}</bdi></p>
                    <p className={`origin ${m.origin}`}><span className="origin-dot" aria-hidden="true" />{m.origin === 'created' ? 'Created on this device.' : `${VIA_LABEL[m.receivedVia ?? 'qr']}. Author name not verified.`}</p>
                    {acknowledgements.map((r) => <div key={r.id} className="acknowledgement" data-testid="ack-matched"><SignalIcon name="receipts" /><p>Acknowledgement received — callsign not verified.<br /><span>From <bdi>{r.author}</bdi>.</span></p></div>)}
                    <div className="share-strip"><span className="sound-label">{fits ? 'Short enough for sound' : 'Share this one by QR'}</span>
                      <div className="card-actions"><button className="btn-card" aria-label={`Show QR for ${KIND_LABEL[m.kind].toLowerCase()} from ${m.author}`} onClick={() => setSharing(m)}><SignalIcon name="board" />Show QR</button>
                        {fits && <button className="btn-card" aria-label={`Send by sound: ${KIND_LABEL[m.kind].toLowerCase()} from ${m.author}`} onClick={() => setSounding(m)}><SignalIcon />Send by sound</button>}</div>
                    </div>
                    {m.origin === 'received' && !receipts.some((r) => r.messageId === m.id && r.origin === 'created') && <div className="ack-create">
                      {ackMessageId === m.id ? <form onSubmit={(e) => { e.preventDefault(); void acknowledge(m); }}>
                        <label htmlFor={`${uid}-ack-callsign`}>Your callsign for acknowledgement</label><input id={`${uid}-ack-callsign`} value={ackCallsign} onChange={(e) => setAckCallsign(e.target.value)} maxLength={60} />
                        <p className="hint">A receipt acknowledges this message. It does not resolve a help request or verify your callsign.</p>
                        {ackError && <p role="alert" className="err">{ackError}</p>}
                        <div className="card-actions"><button className="primary" type="submit">Create acknowledgement</button><button type="button" onClick={() => { setAckMessageId(null); setAckError(''); }}>Cancel</button></div>
                      </form> : <button className="ack-button" onClick={() => { setAckMessageId(m.id); setAckError(''); }}>Acknowledge this message <span aria-hidden="true">↗</span></button>}
                    </div>}
                    <details className="technical"><summary>Message details</summary><p className="id">ID {m.id}</p>{m.receivedAt && <p>Received on {timeFmt.format(new Date(m.receivedAt))}</p>}<p data-testid="sound-fit">{fits ? `Sound: fits (${size} of ${ACOUSTIC_MAX_BYTES} bytes)` : `Sound: too long (${size} of ${ACOUSTIC_MAX_BYTES} bytes). Share by QR.`}</p></details>
                  </li>;
                })}
              </ul>
              <aside className="board-context"><p className="eyebrow">Local log</p><h3>Keep it moving.</h3><p>Sharing makes a copy on the next device. A received message can be passed onward.</p><dl><div><dt>Posted here</dt><dd>{localCount}</dd></div><div><dt>Received here</dt><dd>{messages.length - localCount}</dd></div><div><dt>Receipts kept</dt><dd>{receipts.length}</dd></div></dl><button onClick={() => go('receive')}>Receive something nearby <span aria-hidden="true">↗</span></button></aside>
            </div>}
          </section>
          <section id="post" aria-label="Post a message" hidden={destination !== 'post'}>
            <div className="compose-layout">
              <div className="panel compose-panel"><form onSubmit={onSubmit} noValidate>
                <fieldset><legend>Message type</legend><div className="seg">{(Object.keys(KIND_LABEL) as MessageKind[]).map((k) => <label key={k} className={kind === k ? 'on' : ''}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />{KIND_LABEL[k]}</label>)}</div></fieldset>
                <div className="field"><label htmlFor={`${uid}-author`}>Name or callsign</label><input id={`${uid}-author`} ref={authorRef} value={author} maxLength={LIMITS.authorMax + 20} autoComplete="nickname" aria-invalid={!!errors.author} aria-describedby={errors.author ? authorErr : undefined} onChange={(e) => setAuthor(e.target.value)} placeholder="How should neighbours refer to you?" />{errors.author && <p id={authorErr} className="err">{errors.author}</p>}</div>
                <div className="field"><label htmlFor={`${uid}-body`}>Message</label><textarea id={`${uid}-body`} ref={bodyRef} rows={6} value={body} aria-invalid={!!errors.body} aria-describedby={`${uid}-count${errors.body ? ' ' + bodyErr : ''}`} onChange={(e) => setBody(e.target.value)} placeholder="What should your neighbours know?" />
                  <p id={`${uid}-count`} className={`count ${overChars || overBytes ? 'over' : ''}`}>{bodyChars} / {LIMITS.bodyMax} characters · {soundSize <= ACOUSTIC_MAX_BYTES ? 'Short enough for sound' : 'Use QR for this longer message'}</p>
                  {errors.body && <p id={bodyErr} className="err">{errors.body}</p>}
                  <details className="technical"><summary>Transfer size details</summary><p data-testid="count">QR size {packetSize} / {LIMITS.packetMaxBytes} bytes</p><p data-testid="sound-count">{soundSize <= ACOUSTIC_MAX_BYTES ? `Sound: fits (${soundSize} / ${ACOUSTIC_MAX_BYTES} bytes)` : `Sound: too long (${soundSize} / ${ACOUSTIC_MAX_BYTES} bytes), QR only`}</p></details>
                </div>
                {saveError && <p className="banner error" role="alert">{saveError}</p>}<button type="submit" className="primary" disabled={loading}>Post to board <span aria-hidden="true">↗</span></button>
              </form></div>
              <aside className="compose-note"><SignalIcon /><p className="eyebrow">A note, not a broadcast</p><h3>Start local.<br />Carry it onward.</h3><p>Posting saves a message here. To reach someone else, show them its QR or play its sound.</p><p>Short messages fit in sound. Longer ones travel by QR. Nothing is sent automatically.</p><p className="note">Your draft stays while you move between destinations.</p></aside>
            </div>
          </section>
          <section id="receive" aria-label="Receive messages and receipts" hidden={destination !== 'receive'}>
            <div className="receive-mode" role="group" aria-label="Receive transport"><button aria-pressed={receiveMode === 'qr'} onClick={() => setReceiveMode('qr')}>Camera</button><button aria-pressed={receiveMode === 'sound'} onClick={() => setReceiveMode('sound')}>Sound</button></div>
            <div className={`receive-grid mode-${receiveMode}`}><ReceivePanel active={destination === 'receive' && (!compact || receiveMode === 'qr')} disabled={loading || !store} onBytes={onBytes} /><SoundReceivePanel active={destination === 'receive' && (!compact || receiveMode === 'sound')} disabled={loading || !store} sending={sending} onListeningChange={setListening} onBytes={onSoundBytes} /></div>
            <div className="receive-review"><p>Received messages and receipts are saved locally.</p><button onClick={() => go('board')}>Review the board</button><button onClick={() => go('receipts')}>Review receipts</button></div>
          </section>
          <section id="receipts" aria-label="Acknowledgements" hidden={destination !== 'receipts'}>
            <p className="receipt-note">Someone acknowledged a message. Their callsign is not verified, and a help request has not necessarily been resolved.</p>
            {!receipts.length && <div className="empty-board receipt-empty"><SignalIcon name="receipts" /><h3>No receipts yet.</h3><p>Acknowledge a received message, or receive a receipt someone carried back.</p><div className="empty-actions"><button onClick={() => go('board')}>Open the board</button><button className="primary" onClick={() => go('receive')}>Receive a receipt</button></div></div>}
            <ul className="cards receipt-grid">{receipts.map((r) => {
              const size = transferSoundSize(r), original = messages.find((m) => m.id === r.messageId), matches = matchingReceiptIds.has(r.id);
              return <li key={r.id} className={`card receipt ${matches ? 'matched' : ''}`} data-testid="receipt-card">
                <div className="meta"><strong className="type-label">Acknowledgement</strong><time dateTime={r.createdAt}>{timeFmt.format(new Date(r.createdAt))}</time></div>
                <h3 className="receipt-author">From <bdi>{r.author}</bdi></h3><p className="origin">Callsign not verified · {r.origin === 'created' ? 'Created here' : 'Received here'}</p>
                {original && <blockquote>{original.body}</blockquote>}
                <p className={`receipt-state ${matches ? 'match' : ''}`}>{matches ? 'Matches the original message content on this device.' : original ? 'Fingerprint does not match the stored message. No acknowledgement shown.' : 'Original message not on this device yet. Receipt retained for later matching.'}</p>
                <div className="share-strip"><span className="sound-label">{size <= ACOUSTIC_MAX_BYTES ? 'Short enough for sound' : 'Share this one by QR'}</span><div className="card-actions"><button className="btn-card" aria-label={`Show QR for acknowledgement from ${r.author}`} onClick={() => setSharing(r)}><SignalIcon name="board" />Show QR</button>{size <= ACOUSTIC_MAX_BYTES && <button className="btn-card" aria-label={`Send acknowledgement by sound from ${r.author}`} onClick={() => setSounding(r)}><SignalIcon />Send by sound</button>}</div></div>
                <details className="technical"><summary>Receipt details</summary><p>For message ID {r.messageId}</p><p>Receipt ID {r.id}</p><p>Fingerprint {r.fingerprint}</p><p data-testid="sound-fit">{size <= ACOUSTIC_MAX_BYTES ? `Sound: fits (${size} of ${ACOUSTIC_MAX_BYTES} bytes)` : `Sound: too long (${size} of ${ACOUSTIC_MAX_BYTES} bytes). Share by QR.`}</p></details>
              </li>;
            })}</ul>
          </section>
          <footer className="console-footer"><details><summary>About this coordination prototype</summary><p>Inspired by bulletin boards and acoustic modems. Not for emergencies; call your local emergency number. Callsigns are not verified. The owner reports physical transfer checks passed; controlled field reliability remains unverified.</p><a href={`${import.meta.env.BASE_URL}THIRD-PARTY-NOTICES.txt`}>Third-party notices</a></details><span className="footer-wordmark">CHIRRELAY / STORE · CARRY · RELAY</span></footer>
        </main>
      </div>
      <QrDialog message={sharing} kindLabel={sharing ? ('messageId' in sharing ? 'Acknowledgement' : KIND_LABEL[sharing.kind]) : ''} onClose={() => setSharing(null)} />
      <SoundDialog message={sounding} kindLabel={sounding ? ('messageId' in sounding ? 'Acknowledgement' : KIND_LABEL[sounding.kind]) : ''} listening={listening} onSendingChange={setSending} onClose={() => setSounding(null)} />
    </div>
  );
}
