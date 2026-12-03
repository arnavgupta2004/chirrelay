import { charCount, LIMITS, newId, normalizeAuthor, type ReceivedVia } from './message';
import { encodePacket, MAX_PACKET_BYTES, utf8Length, type PacketFields } from './packet-format';
import { UUID_V4, validPacketTime } from './packet';
import { encodeReceipt, RECEIPT_VERSION, type ReceiptFields } from './receipt-format';

export type { ReceiptFields } from './receipt-format';
export interface Receipt extends ReceiptFields {
  origin: 'created' | 'received';
  receivedAt?: string;
  receivedVia?: ReceivedVia;
}
export type ReceiptResult = { ok: true; packet: ReceiptFields } | { ok: false; reason: string };
const KEYS = ['a', 'h', 'id', 'k', 'm', 't', 'v'];
const fail = (reason: string): ReceiptResult => ({ ok: false, reason });

/** SHA-256 of the canonical version-1 message JSON, UTF-8, including its ID.
 * No receive metadata and no additional Unicode normalization. Lowercase hex.
 */
export async function messageFingerprint(message: PacketFields): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encodePacket(message)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function validateReceiptPacket(value: unknown): ReceiptResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail('it does not contain a receipt');
  const p = value as Record<string, unknown>;
  if (p.v !== RECEIPT_VERSION) return fail('it uses an unsupported receipt version');
  const keys = Object.keys(p).sort();
  const extra = keys.filter((key) => !KEYS.includes(key));
  if (extra.length) return fail(`it has unexpected fields (${extra.join(', ')})`);
  const missing = KEYS.filter((key) => !keys.includes(key));
  if (missing.length) return fail(`it is missing fields (${missing.join(', ')})`);
  if (p.k !== 'receipt') return fail('the version-2 packet type is not "receipt"');
  if (typeof p.id !== 'string' || !UUID_V4.test(p.id)) return fail('the receipt ID is not a valid UUID');
  if (typeof p.m !== 'string' || !UUID_V4.test(p.m)) return fail('the original message ID is not a valid UUID');
  if (typeof p.h !== 'string' || !/^[0-9a-f]{64}$/.test(p.h)) return fail('the fingerprint is not a lowercase SHA-256 digest');
  if (typeof p.a !== 'string' || charCount(p.a) < 1 || charCount(p.a) > LIMITS.authorMax) return fail('the acknowledging callsign must be 1 to 40 characters');
  if (normalizeAuthor(p.a) !== p.a) return fail('the acknowledging callsign contains control characters or extra spaces');
  if (!validPacketTime(p.t)) return fail('the receipt creation time is not valid (2020 to 2100)');
  const packet = { id: p.id, messageId: p.m, fingerprint: p.h, author: p.a, createdAt: p.t };
  if (utf8Length(encodeReceipt(packet)) > MAX_PACKET_BYTES) return fail('the receipt is too large');
  return { ok: true, packet };
}

export function isReceipt(value: unknown): value is Receipt {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Receipt;
  return validateReceiptPacket({ v: RECEIPT_VERSION, k: 'receipt', id: r.id, m: r.messageId, h: r.fingerprint, a: r.author, t: r.createdAt }).ok &&
    (r.origin === 'created' ? r.receivedAt === undefined && r.receivedVia === undefined :
      r.origin === 'received' && validPacketTime(r.receivedAt) && ['qr', 'audio-file', 'microphone'].includes(r.receivedVia ?? ''));
}

export async function createReceipt(message: PacketFields, callsign: string, now = new Date(), id = newId()): Promise<Receipt> {
  const fields = { id, messageId: message.id, fingerprint: await messageFingerprint(message), author: normalizeAuthor(callsign), createdAt: now.toISOString() };
  const result = validateReceiptPacket(JSON.parse(encodeReceipt(fields)));
  if (!result.ok) throw new Error(result.reason);
  return { ...result.packet, origin: 'created' };
}

export function sameReceipt(a: ReceiptFields, b: ReceiptFields): boolean {
  return a.id === b.id && a.messageId === b.messageId && a.fingerprint === b.fingerprint && a.author === b.author && a.createdAt === b.createdAt;
}

export async function matchingReceiptIds(messages: PacketFields[], receipts: ReceiptFields[]): Promise<Set<string>> {
  const hashes = new Map(await Promise.all(messages.map(async (m) => [m.id, await messageFingerprint(m)] as const)));
  return new Set(receipts.filter((r) => hashes.get(r.messageId) === r.fingerprint).map((r) => r.id));
}
