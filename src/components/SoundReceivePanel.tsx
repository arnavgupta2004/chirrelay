import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { canListen, listen, MAX_LISTEN_MS, MicPermissionError, type Listener } from '../lib/audio-io';
import type { ReceiveOutcome } from '../lib/receive';
import { decodeRecording, DecodeTimeoutError } from '../lib/sound';
import { parseWav, WAV_LIMITS, WavError } from '../lib/wav';
import { SignalIcon } from './SignalIcon';

interface Props {
  active: boolean;
  disabled: boolean;
  /** True while this device is playing a sound. */
  sending: boolean;
  onListeningChange: (listening: boolean) => void;
  onBytes: (bytes: Uint8Array, via: 'audio-file' | 'microphone') => Promise<ReceiveOutcome>;
}

type Mic = 'off' | 'asking' | 'listening' | 'receiving';
type Feedback = { tone: 'ok' | 'duplicate' | 'error' | 'info'; text: string } | null;

function micErrorText(name: string): string {
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow the microphone in your browser settings, or decode a WAV file below.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Decode a WAV file below instead.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app or could not start. Decode a WAV file below instead.';
  return 'The microphone could not be started. Decode a WAV file below instead.';
}

export function SoundReceivePanel({ active, disabled, sending, onListeningChange, onBytes }: Props) {
  const uid = useId();
  const [mic, setMic] = useState<Mic>('off');
  const [micFeedback, setMicFeedback] = useState<Feedback>(null);
  const [fileFeedback, setFileFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const listener = useRef<Listener | null>(null);
  const session = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const micSupported = canListen();

  const stopListening = useCallback(() => {
    session.current++;
    listener.current?.stop();
    listener.current = null;
    setMic('off');
    setMicFeedback((fb) => fb?.tone === 'info' || fb?.text.includes('Still listening') ? null : fb);
  }, []);

  // Release the microphone when this view unmounts or the page is left.
  useEffect(() => {
    window.addEventListener('pagehide', stopListening);
    return () => {
      window.removeEventListener('pagehide', stopListening);
      stopListening();
    };
  }, [stopListening]);

  useEffect(() => {
    if (!active) stopListening();
    onListeningChange(active && mic !== 'off');
  }, [active, mic, onListeningChange, stopListening]);

  const outcome = (o: ReceiveOutcome): Feedback => ({
    tone: o.type === 'added' ? 'ok' : o.type === 'duplicate' ? 'duplicate' : 'error',
    text: o.text,
  });

  const startListening = async () => {
    if (sending || !active) return;
    const my = ++session.current;
    setMic('asking');
    setMicFeedback({ tone: 'info', text: 'Waiting for microphone permission. Your browser may ask you to allow it.' });
    try {
      const l = await listen(async (e) => {
        if (session.current !== my) return;
        switch (e.type) {
          case 'listening':
            setMic('listening');
            setMicFeedback({ tone: 'info', text: 'Listening. Play the sound on the other device now.' });
            break;
          case 'receiving':
            setMic('receiving');
            setMicFeedback({ tone: 'info', text: 'Signal detected. Receiving… keep both devices still.' });
            break;
          case 'capture-failed':
            setMic('listening');
            setMicFeedback({ tone: 'error', text: 'A signal was heard but could not be decoded. Still listening; play it again, closer or louder.' });
            break;
          case 'timeout':
            listener.current = null;
            setMic('off');
            setMicFeedback({ tone: 'info', text: `Stopped listening after ${MAX_LISTEN_MS / 60000} minutes with no message. Press Listen to try again.` });
            break;
          case 'ended':
            listener.current = null;
            setMic('off');
            setMicFeedback({ tone: 'error', text: 'The microphone stopped (it may have been disconnected or its permission revoked).' });
            break;
          case 'bytes': {
            // listen() has already released the microphone.
            listener.current = null;
            setMic('off');
            try {
              setMicFeedback(outcome(await onBytes(e.bytes, 'microphone')));
            } catch {
              setMicFeedback({ tone: 'error', text: 'The message could not be saved on this device. Try again.' });
            }
            break;
          }
        }
      });
      if (session.current !== my) l.stop();
      else listener.current = l;
    } catch (e) {
      if (session.current !== my) return;
      setMic('off');
      setMicFeedback({
        tone: 'error',
        text: e instanceof MicPermissionError ? micErrorText(e.message) : 'Listening could not start on this device. Decode a WAV file below instead.',
      });
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setFileFeedback({ tone: 'info', text: 'Decoding sound file…' });
    try {
      if (file.size > WAV_LIMITS.maxFileBytes) throw new WavError(`The file is larger than ${WAV_LIMITS.maxFileBytes / 1024 / 1024} MB.`);
      const wav = parseWav(new Uint8Array(await file.arrayBuffer()));
      const bytes = await decodeRecording(wav.samples, wav.sampleRate);
      if (!bytes) {
        setFileFeedback({ tone: 'error', text: 'No Chirrelay sound signal was found in this file. Nothing was saved.' });
      } else {
        setFileFeedback(outcome(await onBytes(bytes, 'audio-file')));
      }
    } catch (err) {
      setFileFeedback({
        tone: 'error',
        text:
          err instanceof WavError
            ? `${err.message} Nothing was saved.`
            : err instanceof DecodeTimeoutError
              ? 'Decoding took too long and was stopped. Nothing was saved.'
              : 'This sound file could not be decoded. Nothing was saved.',
      });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const Fb = ({ fb, id }: { fb: Feedback; id: string }) => (
    <>
      <div role="status" aria-live="polite" data-testid={`${id}-status`}>
        {fb && fb.tone !== 'error' && <p className={`banner ${fb.tone === 'ok' ? 'ok' : fb.tone === 'duplicate' ? 'duplicate' : 'info'}`}>{fb.text}</p>}
      </div>
      <div role="alert" data-testid={`${id}-error`}>
        {fb?.tone === 'error' && <p className="banner error">{fb.text}</p>}
      </div>
    </>
  );

  return (
    <section aria-labelledby={`${uid}-t`} className="panel receive-panel" data-transport="sound" data-state={mic}>
      <div className="transport-heading"><SignalIcon /><span className="eyebrow">Acoustic transfer</span></div>
      <h3 id={`${uid}-t`}>Listen for a message</h3>
      <p className="lede">
        Start listening, then ask the other person to play their signal. Short messages and receipts can travel by sound.
      </p>

      {micSupported ? (
        <div className="cam">
          {mic === 'off' ? (
            <button type="button" className="btn primary" onClick={() => void startListening()} disabled={disabled || sending}>
              Listen with microphone
            </button>
          ) : (
            <button type="button" className="btn" onClick={stopListening}>
              Stop listening
            </button>
          )}
          {sending && mic === 'off' && (
            <p className="note" data-testid="listen-busy">
              This device is playing a sound. Wait for it to finish or cancel it before listening.
            </p>
          )}
        </div>
      ) : (
        <p className="note" data-testid="no-mic">
          Microphone listening is not available in this browser. Decode a WAV file instead.
        </p>
      )}
      <Fb fb={micFeedback} id="mic" />

      <details className="upload-fallback">
      <summary>Use a WAV file instead</summary>
      <div className="field file">
        <label htmlFor={`${uid}-wav`}>Decode a sound file (WAV)</label>
        <input
          id={`${uid}-wav`}
          ref={fileRef}
          type="file"
          accept=".wav,audio/wav,audio/x-wav,audio/wave"
          disabled={disabled || busy}
          aria-describedby={`${uid}-wav-hint`}
          onChange={(e) => void onFile(e)}
        />
        <p id={`${uid}-wav-hint`} className="hint">
          A WAV saved with "Save sound as WAV", or a recording up to {WAV_LIMITS.maxSeconds} seconds and{' '}
          {WAV_LIMITS.maxFileBytes / 1024 / 1024} MB.
        </p>
      </div>
      </details>
      <Fb fb={fileFeedback} id="wav" />
    </section>
  );
}
