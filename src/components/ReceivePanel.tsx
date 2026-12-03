import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { decodeQrImageData, ImageReadError, imageFileToImageData } from '../lib/qr';
import type { ReceiveOutcome } from '../lib/receive';
import { SignalIcon } from './SignalIcon';

interface Props {
  active: boolean;
  disabled: boolean;
  onBytes: (bytes: Uint8Array) => Promise<ReceiveOutcome>;
}

type Camera = 'off' | 'starting' | 'scanning';
type Feedback = { tone: 'ok' | 'duplicate' | 'error' | 'info'; text: string } | null;

const SCAN_INTERVAL_MS = 200;
const MAX_FRAME_WIDTH = 800;

const cameraSupported = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

function cameraErrorText(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access was blocked. Allow the camera in your browser settings, or choose a QR image below.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found. Choose a QR image below instead.';
  }
  if (name === 'NotReadableError') {
    return 'The camera is in use by another app or could not start. Choose a QR image below instead.';
  }
  return 'The camera could not be started. Choose a QR image below instead.';
}

export function ReceivePanel({ active, disabled, onBytes }: Props) {
  const uid = useId();
  const [camera, setCamera] = useState<Camera>('off');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasCamera = cameraSupported();
  const session = useRef(0);

  const stopCamera = useCallback(() => {
    session.current++;
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera('off');
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', stopCamera);
    return () => { window.removeEventListener('pagehide', stopCamera); stopCamera(); };
  }, [stopCamera]);
  useEffect(() => { if (!active) { stopCamera(); setFeedback((fb) => fb?.tone === 'info' ? null : fb); } }, [active, stopCamera]);

  const show = useCallback((o: ReceiveOutcome) => {
    setFeedback({ tone: o.type === 'added' ? 'ok' : o.type === 'duplicate' ? 'duplicate' : 'error', text: o.text });
  }, []);

  const handleBytes = useCallback(
    async (bytes: Uint8Array) => {
      try {
        show(await onBytes(bytes));
      } catch {
        setFeedback({ tone: 'error', text: 'The message could not be saved on this device. Try again.' });
      }
    },
    [onBytes, show],
  );

  const startCamera = useCallback(async () => {
    if (!active) return;
    const my = ++session.current;
    setFeedback({ tone: 'info', text: 'Waiting for camera permission. Your browser may ask you to allow it.' });
    setCamera('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (e) {
      if (session.current !== my) return;
      setCamera('off');
      setFeedback({ tone: 'error', text: cameraErrorText(e) });
      return;
    }
    if (session.current !== my || !videoRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    streamRef.current = stream;
    const video = videoRef.current!;
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      /* autoplay of a muted inline video should be allowed; frames are still read below */
    }
    if (session.current !== my) return;
    setCamera('scanning');
    setFeedback({ tone: 'info', text: 'Scanning. Hold the QR code steady inside the camera view.' });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = async () => {
      if (session.current !== my || !streamRef.current || !ctx) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const bytes = await decodeQrImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (bytes && session.current === my && streamRef.current) {
          stopCamera();
          await handleBytes(bytes);
          return;
        }
      }
      if (session.current === my) timerRef.current = window.setTimeout(() => void tick(), SCAN_INTERVAL_MS);
    };
    void tick();
  }, [active, handleBytes, stopCamera]);

  const onFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setBusy(true);
      setFeedback({ tone: 'info', text: 'Reading image…' });
      try {
        const bytes = await decodeQrImageData(await imageFileToImageData(file));
        if (!bytes) {
          setFeedback({
            tone: 'error',
            text: 'No QR code was found in this image. Try a sharper, well-lit image with the whole code visible.',
          });
        } else {
          await handleBytes(bytes);
        }
      } catch (err) {
        setFeedback({
          tone: 'error',
          text: err instanceof ImageReadError ? err.message : 'This image could not be read.',
        });
      } finally {
        setBusy(false);
        // Allow choosing the same file again.
        if (fileRef.current) fileRef.current.value = '';
      }
    },
    [handleBytes],
  );

  return (
    <section aria-labelledby={`${uid}-t`} className="panel receive-panel" data-transport="qr" data-state={camera}>
      <div className="transport-heading"><SignalIcon name="board" /><span className="eyebrow">Visual transfer</span></div>
      <h3 id={`${uid}-t`}>Scan a QR code</h3>
      <p className="lede">Point your camera at the code on the other device.</p>

      {hasCamera ? (
        <div className="cam">
          {camera === 'off' ? (
            <button type="button" className="btn primary" onClick={() => void startCamera()} disabled={disabled}>
              Scan with camera
            </button>
          ) : (
            <button type="button" className="btn" onClick={stopCamera}>
              Stop camera
            </button>
          )}
          <video
            ref={videoRef}
            className="cam-view"
            hidden={camera === 'off'}
            muted
            playsInline
            aria-label="Camera preview"
          />
        </div>
      ) : (
        <p className="note" data-testid="no-camera">
          Camera scanning is not available in this browser. Choose a QR image instead.
        </p>
      )}

      <details className="upload-fallback">
      <summary>Use a QR image instead</summary>
      <div className="field file">
        <label htmlFor={`${uid}-file`}>Choose a QR image</label>
        <input
          id={`${uid}-file`}
          ref={fileRef}
          type="file"
          accept="image/*"
          disabled={disabled || busy}
          aria-describedby={`${uid}-file-hint`}
          onChange={(e) => void onFile(e)}
        />
        <p id={`${uid}-file-hint`} className="hint">
          A saved Chirrelay QR image or a photo of one.
        </p>
      </div>
      </details>

      <div role="status" aria-live="polite" data-testid="receive-status">
        {feedback && feedback.tone !== 'error' && (
          <p className={`banner ${feedback.tone === 'ok' ? 'ok' : feedback.tone === 'duplicate' ? 'duplicate' : 'info'}`}>{feedback.text}</p>
        )}
      </div>
      <div role="alert" data-testid="receive-error">
        {feedback?.tone === 'error' && <p className="banner error">{feedback.text}</p>}
      </div>
    </section>
  );
}
