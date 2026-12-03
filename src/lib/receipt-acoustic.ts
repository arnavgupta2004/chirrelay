import { ACOUSTIC_MAX_BYTES, AcousticEncodeError, crc16 } from './acoustic-packet';
import { encodeReceipt, type ReceiptFields } from './receipt-format';
import { validateReceiptPacket, type ReceiptResult } from './receipt';

/** C2, receipt UUID (16), message UUID (16), SHA-256 (32), timestamp (6),
 * callsign byte length (1), callsign UTF-8, CRC-16/CCITT-FALSE (2). Big-endian.
 */
export const RECEIPT_ACOUSTIC_OVERHEAD = 74;
export const receiptAcousticSize = (author: string) => RECEIPT_ACOUSTIC_OVERHEAD + new TextEncoder().encode(author).length;
function uuid(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function encodeReceiptAcoustic(r: ReceiptFields): Uint8Array {
  const valid = validateReceiptPacket(JSON.parse(encodeReceipt(r)));
  if (!valid.ok) throw new AcousticEncodeError(valid.reason);
  const size = receiptAcousticSize(r.author);
  if (size > ACOUSTIC_MAX_BYTES) throw new AcousticEncodeError(`Too long for sound: ${size} of ${ACOUSTIC_MAX_BYTES} bytes`);
  const out = new Uint8Array(size);
  out[0] = 0xc2;
  let offset = 1;
  for (const text of [r.id.replaceAll('-', ''), r.messageId.replaceAll('-', ''), r.fingerprint]) {
    for (let i = 0; i < text.length; i += 2) out[offset++] = parseInt(text.slice(i, i + 2), 16);
  }
  const ms = Date.parse(r.createdAt);
  for (let i = 0; i < 6; i++) out[65 + i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 0xff;
  const author = new TextEncoder().encode(r.author);
  out[71] = author.length;
  out.set(author, 72);
  const crc = crc16(out.subarray(0, size - 2));
  out[size - 2] = crc >> 8;
  out[size - 1] = crc & 0xff;
  return out;
}

export function decodeReceiptAcoustic(bytes: Uint8Array): ReceiptResult {
  const fail = (reason: string): ReceiptResult => ({ ok: false, reason });
  if (bytes.length > ACOUSTIC_MAX_BYTES) return fail(`it is too large (${bytes.length} bytes, limit ${ACOUSTIC_MAX_BYTES})`);
  if (bytes.length < RECEIPT_ACOUSTIC_OVERHEAD + 1) return fail('it is too short to be a receipt');
  if (bytes[0] !== 0xc2) return fail('it uses an unsupported receipt sound version');
  if (crc16(bytes.subarray(0, -2)) !== ((bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1])) return fail('its checksum does not match (the signal was damaged or cut off)');
  if (bytes[71] !== bytes.length - RECEIPT_ACOUSTIC_OVERHEAD) return fail('the callsign length is outside the packet');
  let author: string;
  try { author = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(72, -2)); }
  catch { return fail('it is not valid UTF-8 text'); }
  let ms = 0;
  for (let i = 65; i < 71; i++) ms = ms * 256 + bytes[i];
  const r = { id: uuid(hex(bytes.subarray(1, 17))), messageId: uuid(hex(bytes.subarray(17, 33))), fingerprint: hex(bytes.subarray(33, 65)), author, createdAt: new Date(ms).toISOString() };
  return validateReceiptPacket(JSON.parse(encodeReceipt(r)));
}
