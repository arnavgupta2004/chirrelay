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
import { receiveBytes } from './lib/receive';
import { QrDialog } from './components/QrDialog';
import { ReceivePanel } from './components/ReceivePanel';

const KIND_LABEL: Record<MessageKind, string> = { checkin: 'Check-in', help: 'Help request' };

const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function App() {
  const [store, setStore] = useState<MessageStore | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [kind, setKind] = useState<MessageKind>('checkin');
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [sharing, setSharing] = useState<Message | null>(null);

  const authorRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const uid = useId();
  const offlineReady = useOfflineReady();
  const online = useOnline();

  useEffect(() => {
    let opened: MessageStore | null = null;
    let cancelled = false;
    (async () => {
      try {
        opened = await MessageStore.open();
        const list = await opened.list();
        if (cancelled) return opened.close();
        setStore(opened);
        setMessages(list);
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
  }, []);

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
        setMessages(await store.list());
        setBody('');
        setNotice(`${KIND_LABEL[result.message.kind]} posted and saved on this device.`);
        bodyRef.current?.focus();
      } catch {
        setSaveError('The message could not be saved. Your text is still in the form. Try again.');
      }
    },
    [kind, author, body, store],
  );

  const onBytes = useCallback(
    async (bytes: Uint8Array) => {
      if (!store) throw new Error('Storage unavailable');
      const outcome = await receiveBytes(store, bytes);
      if (outcome.type === 'added') setMessages(await store.list());
      return outcome;
    },
    [store],
  );

  const authorErr = `${uid}-author-err`;
  const bodyErr = `${uid}-body-err`;
  const bodyChars = charCount(normalizeBody(body));
  const packetSize = draftPacketSize(kind, normalizeAuthor(author), normalizeBody(body));
  const overChars = bodyChars > LIMITS.bodyMax;
  const overBytes = packetSize > LIMITS.packetMaxBytes;

  return (
    <>
      <a className="skip" href="#board">Skip to messages</a>
      <header className="masthead">
        <p className="eyebrow">Offline community board · Prototype</p>
        <h1>Chirrelay</h1>
        <p className="lede">
          Post a short check-in or help request. It is stored on this device and kept after you
          refresh. Pass messages to other devices by QR code.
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
          Not for emergencies. Call your local emergency number. Messages only move when someone shares a QR code.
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
                    Received by QR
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
                <button
                  type="button"
                  className="btn btn-card"
                  aria-label={`Show QR for ${KIND_LABEL[m.kind].toLowerCase()} from ${m.author}`}
                  onClick={() => setSharing(m)}
                >
                  Show QR
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <QrDialog
        message={sharing}
        kindLabel={sharing ? KIND_LABEL[sharing.kind] : ''}
        onClose={() => setSharing(null)}
      />
    </>
  );
}
