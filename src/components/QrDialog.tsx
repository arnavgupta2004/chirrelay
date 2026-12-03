import { useEffect, useId, useRef, useState } from 'react';
import { MAX_PACKET_BYTES, utf8Length } from '../lib/packet';
import { transferToQr, type TransferFields, isReceiptFields } from '../lib/transfer';
import { renderPacketQr, type RenderedQr } from '../lib/qr';

interface Props {
  message: TransferFields | null;
  kindLabel: string;
  onClose: () => void;
}

type State =
  | { s: 'loading' }
  | { s: 'ready'; qr: RenderedQr }
  | { s: 'too-large'; bytes: number }
  | { s: 'error' };

export function QrDialog({ message, kindLabel, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<State>({ s: 'loading' });
  const uid = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (message && !d.open) d.showModal();
    if (!message && d.open) d.close();
  }, [message]);

  useEffect(() => {
    if (!message) return;
    let alive = true;
    const packet = transferToQr(message);
    const bytes = utf8Length(packet);
    if (bytes > MAX_PACKET_BYTES) {
      setState({ s: 'too-large', bytes });
      return;
    }
    setState({ s: 'loading' });
    renderPacketQr(packet).then(
      (qr) => alive && setState({ s: 'ready', qr }),
      () => alive && setState({ s: 'error' }),
    );
    return () => {
      alive = false;
    };
  }, [message]);

  const fullscreen = () => {
    void imgRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <dialog ref={ref} className="qr-dialog" aria-labelledby={`${uid}-t`} onClose={onClose}>
      {message && (
        <>
          <h2 id={`${uid}-t`}>Share by QR</h2>
          <p className="qr-help">
            On the other device, open <strong>Receive</strong> and choose <strong>Scan with camera</strong>.
            A saved QR image works too. No network is needed.
          </p>
          <p className="qr-sub">
            {kindLabel} from <bdi>{message.author}</bdi>
          </p>
          {state.s === 'loading' && <p role="status">Preparing QR code…</p>}
          {state.s === 'error' && (
            <p className="banner error" role="alert">
              The QR code could not be created on this device.
            </p>
          )}
          {state.s === 'too-large' && (
            <p className="banner error" role="alert">
              This {isReceiptFields(message) ? 'acknowledgement' : 'message'} is too large to share by QR ({state.bytes} of {MAX_PACKET_BYTES} bytes).
            </p>
          )}
          {state.s === 'ready' && (
            <>
              <img
                ref={imgRef}
                className="qr-img"
                src={state.qr.dataUrl}
                alt={`QR code containing this ${kindLabel.toLowerCase()}`}
                data-testid="qr-image"
              />
              <details className="technical"><summary>QR details</summary><p className="qr-meta">
                {state.qr.bytes} of {MAX_PACKET_BYTES} bytes · QR version {state.qr.version} ({state.qr.modules}×
                {state.qr.modules})
              </p></details>
              <div className="qr-actions">
                <a className="btn" href={state.qr.dataUrl} download={`chirrelay-${message.id.slice(0, 8)}.png`}>
                  Save QR image
                </a>
                {document.fullscreenEnabled && (
                  <button type="button" className="btn" onClick={fullscreen}>
                    Full screen
                  </button>
                )}
              </div>
            </>
          )}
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
