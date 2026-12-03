import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ACOUSTIC_MAX_BYTES } from '../lib/acoustic-packet';
import { canPlay, playSignal, type Playback } from '../lib/audio-io';
import { encodeTransferAcoustic, transferSoundSize, type TransferFields, isReceiptFields } from '../lib/transfer';
import { encodeSignal, SIGNAL_RATE } from '../lib/sound';
import { encodeWavFloat32 } from '../lib/wav';

interface Props {
  message: TransferFields | null;
  kindLabel: string;
  /** True while this device is listening on the microphone. */
  listening: boolean;
  onSendingChange: (sending: boolean) => void;
  onClose: () => void;
}

type Signal = { samples: Float32Array; seconds: number; bytes: number; wavUrl: string };
type State =
  | { s: 'preparing' }
  | { s: 'ready' }
  | { s: 'playing'; left: number }
  | { s: 'finished' }
  | { s: 'cancelled' }
  | { s: 'error'; text: string };

export function SoundDialog({ message, kindLabel, listening, onSendingChange, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const [signal, setSignal] = useState<Signal | null>(null);
  const [state, setState] = useState<State>({ s: 'preparing' });
  const playback = useRef<Playback | null>(null);
  const tick = useRef<number | undefined>(undefined);

  const stopPlayback = useCallback(() => {
    window.clearInterval(tick.current);
    playback.current?.stop();
    playback.current = null;
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (message && !d.open) d.showModal();
    if (!message && d.open) d.close();
  }, [message]);

  // Generate the signal when the dialog opens. Nothing plays until the user presses Play.
  useEffect(() => {
    if (!message) return;
    let alive = true;
    let url = '';
    setSignal(null);
    setState({ s: 'preparing' });
    (async () => {
      try {
        const packet = encodeTransferAcoustic(message);
        const samples = await encodeSignal(packet);
        url = URL.createObjectURL(new Blob([encodeWavFloat32(samples, SIGNAL_RATE) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }));
        if (!alive) return URL.revokeObjectURL(url);
        setSignal({ samples, seconds: samples.length / SIGNAL_RATE, bytes: packet.length, wavUrl: url });
        setState({ s: 'ready' });
      } catch (e) {
        if (alive) setState({ s: 'error', text: e instanceof Error ? e.message : 'The sound could not be created.' });
      }
    })();
    return () => {
      alive = false;
      stopPlayback();
      if (url) URL.revokeObjectURL(url);
    };
  }, [message, stopPlayback]);

  const playing = state.s === 'playing';
  useEffect(() => onSendingChange(playing), [playing, onSendingChange]);
  useEffect(() => {
    const onHide = () => stopPlayback();
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [stopPlayback]);

  const play = async () => {
    if (!signal || listening) return;
    try {
      const p = await playSignal(signal.samples);
      playback.current = p;
      const end = performance.now() + signal.seconds * 1000;
      setState({ s: 'playing', left: Math.ceil(signal.seconds) });
      tick.current = window.setInterval(() => {
        setState((st) => (st.s === 'playing' ? { s: 'playing', left: Math.max(0, Math.ceil((end - performance.now()) / 1000)) } : st));
      }, 250);
      const r = await p.done;
      window.clearInterval(tick.current);
      if (playback.current === p) playback.current = null;
      setState((st) => (st.s === 'playing' ? { s: r === 'ended' ? 'finished' : 'cancelled' } : st));
    } catch {
      setState({ s: 'error', text: 'Audio playback could not start on this device.' });
    }
  };

  const cancel = () => {
    stopPlayback();
    setState({ s: 'cancelled' });
  };

  const size = message ? transferSoundSize(message) : 0;

  return (
    <dialog
      ref={ref}
      className="qr-dialog"
      aria-labelledby={`${uid}-t`}
      onClose={() => {
        stopPlayback();
        onClose();
      }}
    >
      {message && (
        <>
          <h2 id={`${uid}-t`}>Send by sound</h2>
          <p className="qr-sub">
            {kindLabel} from <bdi>{message.author}</bdi>
          </p>
          <ol className="steps">
            <li>On the other device, open <strong>Receive</strong> and choose <strong>Listen with microphone</strong>.</li>
            <li>Bring the speaker close to its microphone. Keep the room quiet and turn the volume up.</li>
            <li>Press <strong>Play sound</strong>, then check the receiving device.</li>
          </ol>

          {size > ACOUSTIC_MAX_BYTES && (
            <p className="banner error" role="alert">
              Too long for sound ({size} of {ACOUSTIC_MAX_BYTES} bytes). Use Show QR instead.
            </p>
          )}
          {state.s === 'preparing' && size <= ACOUSTIC_MAX_BYTES && <p role="status">Preparing sound…</p>}
          {state.s === 'error' && (
            <p className="banner error" role="alert">
              {state.text}
            </p>
          )}

          {signal && (
            <>
              <p className="sound-duration">A short signal · about {signal.seconds.toFixed(1)} seconds</p>
              <details className="technical"><summary>Sound details</summary><p className="qr-meta" data-testid="sound-meta">
                {signal.bytes} of {ACOUSTIC_MAX_BYTES} bytes · {signal.seconds.toFixed(1)} seconds of audio
              </p></details>
              {!canPlay() && <p className="note">This browser cannot play generated audio. Save the WAV file instead.</p>}
              {listening && !playing && (
                <p className="note" data-testid="sound-busy">
                  This device is listening on its microphone. Stop listening before sending.
                </p>
              )}
              <div className="qr-actions">
                {playing ? (
                  <button type="button" className="btn" onClick={cancel}>
                    Cancel sound
                  </button>
                ) : (
                  canPlay() && (
                    <button type="button" className="btn primary" onClick={() => void play()} disabled={listening}>
                      Play sound
                    </button>
                  )
                )}
                <a className="btn" href={signal.wavUrl} download={`chirrelay-${message.id.slice(0, 8)}.wav`}>
                  Save sound as WAV
                </a>
              </div>
            </>
          )}

          <div role="status" aria-live="polite" data-testid="sound-status" data-state={state.s}>
            {state.s === 'playing' && <p className="banner info">Playing… {state.left} s left. Keep the devices still.</p>}
            {state.s === 'finished' && (
              <p className="banner info">
                Finished playing. This does not confirm the {isReceiptFields(message) ? 'acknowledgement' : 'message'} arrived. Check the other device; if it shows nothing, try
                again closer or louder.
              </p>
            )}
            {state.s === 'cancelled' && <p className="banner info">Sound cancelled. Nothing more was sent.</p>}
          </div>

          <form method="dialog">
            <button type="submit" className="btn-close">
              Close
            </button>
          </form>
        </>
      )}
    </dialog>
  );
}
