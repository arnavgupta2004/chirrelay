import { charCount, isKind, LIMITS, normalizeAuthor, normalizeBody, type Message, type MessageKind } from './message';
import { MAX_PACKET_BYTES, PACKET_VERSION, encodePacket, packetBytes, utf8Length } from './packet-format';

export { MAX_PACKET_BYTES, PACKET_VERSION, encodePacket, packetBytes, utf8Length };

export interface ValidPacket {
  id: string;
  kind: MessageKind;
  author: string;
  body: string;
  createdAt: string;
}

export type DecodeResult = { ok: true; packet: ValidPacket } | { ok: false; reason: string };

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_MS_UTC = /^(\d{4})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export function validPacketTime(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_MS_UTC.test(value)) return false;
  const ms = Date.parse(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === value && +value.slice(0, 4) >= 2020 && +value.slice(0, 4) <= 2100;
}
const KEYS = ['a', 'b', 'id', 'k', 't', 'v'];

const fail = (reason: string): DecodeResult => ({ ok: false, reason });

/** The packet for a stored message. Only immutable fields; never origin, status or receive time. */
export function messageToPacket(m: Message): string {
  return encodePacket({ id: m.id, kind: m.kind, author: m.author, body: m.body, createdAt: m.createdAt });
}

/** Strictly validate raw QR bytes. Never throws. */
export function decodePacketBytes(bytes: Uint8Array): DecodeResult {
  if (bytes.length > MAX_PACKET_BYTES) {
    return fail(`it is too large (${bytes.length} bytes, limit ${MAX_PACKET_BYTES})`);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return fail('it is not valid UTF-8 text');
  }
  return decodePacketText(text);
}

export function decodePacketText(text: string): DecodeResult {
  if (utf8Length(text) > MAX_PACKET_BYTES) {
    return fail(`it is too large (${utf8Length(text)} bytes, limit ${MAX_PACKET_BYTES})`);
  }
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return fail('it does not contain Chirrelay data');
  }
  return validateMessagePacket(o);
}

/** Validate a decoded wire object independently of QR or acoustic encoding. */
export function validateMessagePacket(o: unknown): DecodeResult {
  if (typeof o !== 'object' || o === null || Array.isArray(o) || !('v' in o)) {
    return fail('it does not contain Chirrelay data');
  }
  const p = o as Record<string, unknown>;
  if (p.v !== PACKET_VERSION) {
    return fail(`it uses an unsupported format version (${JSON.stringify(p.v)}); this app reads version ${PACKET_VERSION}`);
  }
  const keys = Object.keys(p).sort();
  const extra = keys.filter((k) => !KEYS.includes(k));
  if (extra.length) return fail(`it has unexpected fields (${extra.join(', ')})`);
  const missing = KEYS.filter((k) => !keys.includes(k));
  if (missing.length) return fail(`it is missing fields (${missing.join(', ')})`);

  if (typeof p.id !== 'string' || !UUID_V4.test(p.id)) return fail('the message ID is not a valid UUID');
  if (!isKind(p.k)) return fail('the message type is not "checkin" or "help"');

  if (typeof p.a !== 'string') return fail('the author is not text');
  const aLen = charCount(p.a);
  if (aLen < 1 || aLen > LIMITS.authorMax) return fail(`the author must be 1 to ${LIMITS.authorMax} characters`);
  if (normalizeAuthor(p.a) !== p.a) return fail('the author contains control characters or extra spaces');

  if (typeof p.b !== 'string') return fail('the message body is not text');
  const bLen = charCount(p.b);
  if (bLen < 1 || bLen > LIMITS.bodyMax) return fail(`the message must be 1 to ${LIMITS.bodyMax} characters`);
  if (normalizeBody(p.b) !== p.b) return fail('the message contains control characters or extra spaces');

  if (typeof p.t !== 'string') return fail('the creation time is not valid');
  const m = ISO_MS_UTC.exec(p.t);
  const ms = Date.parse(p.t);
  if (!m || Number.isNaN(ms) || new Date(ms).toISOString() !== p.t) return fail('the creation time is not valid');
  const year = Number(m[1]);
  if (year < 2020 || year > 2100) return fail('the creation time is outside 2020 to 2100');

  return { ok: true, packet: { id: p.id, kind: p.k, author: p.a, body: p.b, createdAt: p.t } };
}
