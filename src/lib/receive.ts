import { decodePacketBytes } from './packet';
import type { MessageStore } from './store';

export type ReceiveOutcome =
  | { type: 'added' | 'duplicate'; text: string; id: string }
  | { type: 'conflict'; text: string; id: string }
  | { type: 'invalid'; text: string };

const KIND = { checkin: 'check-in', help: 'help request' } as const;

/** Validate raw QR bytes and save them. All text returned is plain text for React text nodes. */
export async function receiveBytes(store: MessageStore, bytes: Uint8Array, now = new Date()): Promise<ReceiveOutcome> {
  const decoded = decodePacketBytes(bytes);
  if (!decoded.ok) {
    return { type: 'invalid', text: `This is not a valid Chirrelay code: ${decoded.reason}. Nothing was saved.` };
  }
  const r = await store.importPacket(decoded.packet, now);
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
          'The stored message was kept and this code was ignored.',
      };
  }
}
