/**
 * QR rendering and decoding. Libraries are loaded on demand (they are still precached
 * by the service worker, so this works offline). Everything runs on the device.
 */
import { MAX_PACKET_BYTES } from './packet-format';

export const QR_ERROR_CORRECTION = 'M' as const;
export const QR_MARGIN = 4;
const SCALE = 8; // pixels per module in the saved PNG

export interface RenderedQr {
  dataUrl: string;
  version: number;
  modules: number;
  bytes: number;
}

export async function renderPacketQr(packet: string): Promise<RenderedQr> {
  const bytes = new TextEncoder().encode(packet);
  if (bytes.length > MAX_PACKET_BYTES) throw new Error(`Packet too large: ${bytes.length} bytes`);
  const QR = (await import('qrcode')).default;
  // One explicit byte-mode segment, so the QR holds exactly these UTF-8 bytes.
  const segments = [{ data: new Uint8ClampedArray(bytes), mode: 'byte' as const }];
  const qr = QR.create(segments, { errorCorrectionLevel: QR_ERROR_CORRECTION });
  const dataUrl = await QR.toDataURL(segments, {
    errorCorrectionLevel: QR_ERROR_CORRECTION,
    margin: QR_MARGIN,
    scale: SCALE,
    color: { dark: '#000000ff', light: '#ffffffff' },
  });
  return { dataUrl, version: qr.version, modules: qr.modules.size, bytes: bytes.length };
}

/** Returns the raw bytes of the first QR code found, or null if none. */
export async function decodeQrImageData(img: ImageData): Promise<Uint8Array | null> {
  const jsQR = (await import('jsqr')).default;
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return r ? Uint8Array.from(r.binaryData) : null;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_SIDE = 1600;

export class ImageReadError extends Error {}

/** Draw an image file to a canvas (downscaled if large) and return its pixels. */
export async function imageFileToImageData(file: Blob): Promise<ImageData> {
  if (file.size > MAX_FILE_BYTES) throw new ImageReadError('The image is larger than 20 MB.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageReadError('This file could not be read as an image.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ImageReadError('This browser cannot read image pixels.');
  // Keep module edges sharp when scaling a QR image down.
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return ctx.getImageData(0, 0, w, h);
}
