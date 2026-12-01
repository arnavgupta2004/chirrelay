/**
 * Acoustic packet, version 1: a compact binary form of the same immutable fields as the QR packet.
 * See .kiro/specs/chirrelay/design.md "Sound transfer". No audio code here.
 *
 * Layout (big-endian):
 *   0      header   0xC1 = magic nibble 0xC + version 1
 *   1      kind     0 = checkin, 1 = help
 *   2..17  id       16 raw UUID bytes
 *   18..23 created  milliseconds since 1970-01-01T00:00:00Z, 48-bit unsigned
 *   24     alen     author length in UTF-8 bytes
 *   25..   author   UTF-8, then body UTF-8 (the rest, minus the CRC)
 *   last 2 crc      CRC-16/CCITT-FALSE over all preceding bytes
 *
 * Decoding rebuilds the canonical QR packet text and runs the same strict validator,
 * so both transports accept exactly the same messages and keep IDs and content identical.
 */
import { decodePacketText, type DecodeResult } from './packet';
import { encodePacket, type PacketFields } from './packet-format';

/** ggwave 0.4.0 carries at most 140 bytes and silently truncates longer input. */
export const ACOUSTIC_MAX_BYTES = 140;
export const ACOUSTIC_VERSION = 1;
const MAGIC = 0xc;
const HEADER = (MAGIC << 4) | ACOUSTIC_VERSION;
const KINDS = ['checkin', 'help'] as const;
/** Bytes used by everything except author and body text. */
export const ACOUSTIC_OVERHEAD = 1 + 1 + 16 + 6 + 1 + 2;

const encoder = new TextEncoder();

export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** Exact acoustic packet size for these texts. */
export function acousticSize(author: string, body: string): number {
  return ACOUSTIC_OVERHEAD + encoder.encode(author).length + encoder.encode(body).length;
}

export function acousticEligible(author: string, body: string): boolean {
  return acousticSize(author, body) <= ACOUSTIC_MAX_BYTES;
}

export class AcousticEncodeError extends Error {}

/** Encode an already-valid message. Throws instead of producing a packet the library would truncate. */
export function encodeAcousticPacket(f: PacketFields): Uint8Array {
  const kind = KINDS.indexOf(f.kind as (typeof KINDS)[number]);
  if (kind < 0) throw new AcousticEncodeError('Unknown message type');
  const hex = f.id.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new AcousticEncodeError('Invalid ID');
  const ms = Date.parse(f.createdAt);
  if (!Number.isSafeInteger(ms) || ms < 0 || ms >= 2 ** 48) throw new AcousticEncodeError('Invalid time');
  const a = encoder.encode(f.author);
  const b = encoder.encode(f.body);
  if (a.length > 255) throw new AcousticEncodeError('Author too long');
  const size = ACOUSTIC_OVERHEAD + a.length + b.length;
  if (size > ACOUSTIC_MAX_BYTES) {
    throw new AcousticEncodeError(`Too long for sound: ${size} of ${ACOUSTIC_MAX_BYTES} bytes`);
  }
  const out = new Uint8Array(size);
  out[0] = HEADER;
  out[1] = kind;
  for (let i = 0; i < 16; i++) out[2 + i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  for (let i = 0; i < 6; i++) out[18 + i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 0xff;
  out[24] = a.length;
  out.set(a, 25);
  out.set(b, 25 + a.length);
  const crc = crc16(out.subarray(0, size - 2));
  out[size - 2] = crc >> 8;
  out[size - 1] = crc & 0xff;
  return out;
}

const fail = (reason: string): DecodeResult => ({ ok: false, reason });

/** Strictly decode received acoustic bytes into the same validated packet as QR imports. Never throws. */
export function decodeAcousticBytes(bytes: Uint8Array): DecodeResult {
  if (bytes.length === 0) return fail('no data was received');
  if (bytes[0] >> 4 !== MAGIC) return fail('it does not contain Chirrelay data');
  const version = bytes[0] & 0x0f;
  if (version !== ACOUSTIC_VERSION) {
    return fail(`it uses an unsupported sound format version (${version}); this app reads version ${ACOUSTIC_VERSION}`);
  }
  if (bytes.length > ACOUSTIC_MAX_BYTES) {
    return fail(`it is too large (${bytes.length} bytes, limit ${ACOUSTIC_MAX_BYTES})`);
  }
  // Smallest valid packet: 1-byte author and 1-byte body.
  if (bytes.length < ACOUSTIC_OVERHEAD + 2) return fail('it is too short to be a message');
  const crc = (bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1];
  if (crc16(bytes.subarray(0, bytes.length - 2)) !== crc) {
    return fail('its checksum does not match (the signal was damaged or cut off)');
  }
  const kind = KINDS[bytes[1]];
  if (!kind) return fail('the message type is not "checkin" or "help"');
  const hex = Array.from(bytes.subarray(2, 18), (b) => b.toString(16).padStart(2, '0')).join('');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  let ms = 0;
  for (let i = 18; i < 24; i++) ms = ms * 256 + bytes[i];
  const alen = bytes[24];
  const textEnd = bytes.length - 2;
  if (25 + alen > textEnd) return fail('the author length is outside the packet');
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let author: string;
  let body: string;
  try {
    author = utf8.decode(bytes.subarray(25, 25 + alen));
    body = utf8.decode(bytes.subarray(25 + alen, textEnd));
  } catch {
    return fail('it is not valid UTF-8 text');
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return fail('the creation time is not valid');
  // Same validator as QR: UUID v4, type, lengths, normalization, time range.
  return decodePacketText(encodePacket({ id, kind, author, body, createdAt: date.toISOString() }));
}
