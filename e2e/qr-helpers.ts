/** Node-side QR helpers for browser tests: decode PNGs the app saves, and make test QR images. */
import { readFileSync, writeFileSync } from 'node:fs';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';

export function decodePngFile(path: string): { bytes: Buffer; text: string } | null {
  const png = PNG.sync.read(readFileSync(path));
  const r = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!r) return null;
  const bytes = Buffer.from(r.binaryData);
  return { bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
}

/** Write a QR PNG holding exactly these UTF-8 bytes (same settings as the app). */
export async function writeQrPng(path: string, text: string): Promise<void> {
  await QRCode.toFile(path, [{ data: Buffer.from(text, 'utf8'), mode: 'byte' }], {
    errorCorrectionLevel: 'M',
    margin: 4,
    scale: 8,
  });
}

export function qrVersionFor(text: string): number {
  return QRCode.create([{ data: Buffer.from(text, 'utf8'), mode: 'byte' }], { errorCorrectionLevel: 'M' }).version;
}

/** A white PNG with no QR code in it. */
export function writeBlankPng(path: string): void {
  const png = new PNG({ width: 200, height: 200 });
  png.data.fill(255);
  writeFileSync(path, PNG.sync.write(png));
}

/**
 * A Y4M video file for Chromium's fake camera (--use-file-for-fake-video-capture),
 * showing a QR code for `text` in the middle of a grey frame.
 */
export function writeQrY4m(path: string, text: string, width = 640, height = 480): void {
  const qr = QRCode.create([{ data: Buffer.from(text, 'utf8'), mode: 'byte' }], { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const quiet = 4;
  const scale = Math.floor(Math.min(width, height) / (n + quiet * 2));
  const side = (n + quiet * 2) * scale;
  const ox = Math.floor((width - side) / 2);
  const oy = Math.floor((height - side) / 2);
  const y = Buffer.alloc(width * height, 128);
  for (let py = 0; py < side; py++) {
    for (let px = 0; px < side; px++) {
      const mx = Math.floor(px / scale) - quiet;
      const my = Math.floor(py / scale) - quiet;
      const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx);
      y[(oy + py) * width + ox + px] = dark ? 16 : 235;
    }
  }
  const chroma = Buffer.alloc((width / 2) * (height / 2), 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, chroma, chroma]);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`);
  writeFileSync(path, Buffer.concat([header, frame, frame, frame]));
}
