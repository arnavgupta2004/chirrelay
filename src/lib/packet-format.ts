/** QR transfer packet, version 1. See .kiro/specs/chirrelay/design.md "QR transfer". No imports on purpose. */

export const PACKET_VERSION = 1;
/** Maximum UTF-8 encoded packet size in bytes. */
export const MAX_PACKET_BYTES = 900;

/** The immutable message fields carried by a packet. */
export interface PacketFields {
  id: string;
  kind: string;
  author: string;
  body: string;
  createdAt: string;
}

const encoder = new TextEncoder();

/** Canonical packet text. Key order is fixed: v, id, k, a, b, t. */
export function encodePacket(f: PacketFields): string {
  return JSON.stringify({ v: PACKET_VERSION, id: f.id, k: f.kind, a: f.author, b: f.body, t: f.createdAt });
}

export function utf8Length(s: string): number {
  return encoder.encode(s).length;
}

export function packetBytes(f: PacketFields): Uint8Array {
  return encoder.encode(encodePacket(f));
}

// IDs and timestamps have a fixed length and never need JSON escaping, so placeholders give the exact size.
const ID_PLACEHOLDER = '00000000-0000-4000-8000-000000000000';
const TIME_PLACEHOLDER = '2026-01-01T00:00:00.000Z';

/** Exact packet size for a draft that has no ID or timestamp yet. */
export function draftPacketSize(kind: string, author: string, body: string): number {
  return utf8Length(encodePacket({ id: ID_PLACEHOLDER, kind, author, body, createdAt: TIME_PLACEHOLDER }));
}
