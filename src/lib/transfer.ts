/** Dispatch between immutable message and receipt types; transport controls share this layer. */
import { decodePacketText, type ValidPacket } from './packet';
import { encodePacket, MAX_PACKET_BYTES, utf8Length, type PacketFields } from './packet-format';
import { encodeReceipt, type ReceiptFields } from './receipt-format';
import { validateReceiptPacket } from './receipt';
import { acousticSize, decodeAcousticBytes, encodeAcousticPacket } from './acoustic-packet';
import { decodeReceiptAcoustic, encodeReceiptAcoustic, receiptAcousticSize } from './receipt-acoustic';

export type TransferFields = PacketFields | ReceiptFields;
export type TransferResult = { ok: true; type: 'message'; packet: ValidPacket } | { ok: true; type: 'receipt'; packet: ReceiptFields } | { ok: false; reason: string };
export const isReceiptFields = (item: TransferFields): item is ReceiptFields => 'messageId' in item;
export const transferToQr = (item: TransferFields) => isReceiptFields(item) ? encodeReceipt(item) : encodePacket(item);
export const transferSoundSize = (item: TransferFields) => isReceiptFields(item) ? receiptAcousticSize(item.author) : acousticSize(item.author, item.body);
export const encodeTransferAcoustic = (item: TransferFields) => isReceiptFields(item) ? encodeReceiptAcoustic(item) : encodeAcousticPacket(item);

export function decodeTransferText(text: string): TransferResult {
  const size = utf8Length(text);
  if (size > MAX_PACKET_BYTES) return { ok: false, reason: `it is too large (${size} bytes, limit ${MAX_PACKET_BYTES})` };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { ok: false, reason: 'it does not contain Chirrelay data' }; }
  if (typeof value === 'object' && value !== null && 'v' in value && value.v === 2) {
    const result = validateReceiptPacket(value);
    return result.ok ? { ...result, type: 'receipt' } : result;
  }
  const result = decodePacketText(text);
  return result.ok ? { ...result, type: 'message' } : result;
}

export function decodeTransferBytes(bytes: Uint8Array): TransferResult {
  if (bytes.length > MAX_PACKET_BYTES) return { ok: false, reason: `it is too large (${bytes.length} bytes, limit ${MAX_PACKET_BYTES})` };
  try { return decodeTransferText(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { return { ok: false, reason: 'it is not valid UTF-8 text' }; }
}

export function decodeTransferAcoustic(bytes: Uint8Array): TransferResult {
  if (bytes[0] === 0xc2) {
    const result = decodeReceiptAcoustic(bytes);
    return result.ok ? { ...result, type: 'receipt' } : result;
  }
  const result = decodeAcousticBytes(bytes);
  return result.ok ? { ...result, type: 'message' } : result;
}
