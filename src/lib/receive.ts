import type { ReceivedVia } from './message';
import { decodeTransferAcoustic, decodeTransferBytes, type TransferResult } from './transfer';
import type { MessageStore } from './store';

export type ReceiveOutcome =
  | { type: 'added' | 'duplicate'; text: string; id: string }
  | { type: 'conflict'; text: string; id: string }
  | { type: 'invalid'; text: string };

const KIND = { checkin: 'check-in', help: 'help request' } as const;
const NOUN: Record<ReceivedVia, string> = { qr: 'Chirrelay code', 'audio-file': 'Chirrelay sound', microphone: 'Chirrelay sound' };

/** Save a decoded packet. Every transport ends here, so duplicates and conflicts behave the same. */
async function save(store: MessageStore, decoded: TransferResult, via: ReceivedVia, now: Date): Promise<ReceiveOutcome> {
  if (!decoded.ok) {
    return { type: 'invalid', text: `This is not a valid ${NOUN[via]}: ${decoded.reason}. Nothing was saved.` };
  }
  if (decoded.type === 'receipt') {
    const r = await store.importReceipt(decoded.packet, now, via);
    switch (r.result) {
      case 'added': return { type: 'added', id: r.receipt.id, text: `Received an acknowledgement from ${r.receipt.author}. Saved on this device. Callsign not verified.` };
      case 'duplicate': return { type: 'duplicate', id: r.receipt.id, text: 'You already have this acknowledgement. Nothing changed.' };
      case 'conflict': return { type: 'conflict', id: r.receipt.id, text: 'Conflict: a different acknowledgement with the same ID is already on this device. The stored acknowledgement was kept.' };
    }
  }
  const r = await store.importPacket(decoded.packet, now, via);
  const id = decoded.packet.id;
  switch (r.result) {
    case 'added':
      return { type: 'added', id, text: `Received a ${KIND[r.message.kind]} from ${r.message.author}. Saved on this device.` };
    case 'duplicate':
      return { type: 'duplicate', id, text: 'You already have this message. Nothing changed.' };
    case 'conflict':
      return {
        type: 'conflict',
        id,
        text:
          'Conflict: a different message with the same ID is already on this device. ' +
          `The stored message was kept and this ${via === 'qr' ? 'code' : 'sound'} was ignored.`,
      };
  }
}

/** Raw QR bytes (UTF-8 JSON packet). All text returned is plain text for React text nodes. */
export function receiveBytes(store: MessageStore, bytes: Uint8Array, now = new Date()): Promise<ReceiveOutcome> {
  return save(store, decodeTransferBytes(bytes), 'qr', now);
}

/** Raw bytes decoded from a sound signal (binary acoustic packet). */
export function receiveAcoustic(
  store: MessageStore,
  bytes: Uint8Array,
  via: 'audio-file' | 'microphone',
  now = new Date(),
): Promise<ReceiveOutcome> {
  return save(store, decodeTransferAcoustic(bytes), via, now);
}
