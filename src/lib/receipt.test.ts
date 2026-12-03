import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { createMessage } from './message';
import { encodePacket } from './packet-format';
import { createReceipt, matchingReceiptIds, messageFingerprint, validateReceiptPacket } from './receipt';
import { encodeReceipt } from './receipt-format';
import { encodeReceiptAcoustic, decodeReceiptAcoustic, receiptAcousticSize } from './receipt-acoustic';
import { decodeTransferBytes, decodeTransferText, decodeTransferAcoustic } from './transfer';
import { MessageStore } from './store';
import { encodeSignal, decodeRecording, SIGNAL_RATE } from './sound';

export const M = { id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', kind: 'help', author: 'Ada', body: 'Need water ✓ 水', createdAt: '2026-12-01T10:00:00.000Z' };
const RID = '9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f';
describe('independent acknowledgement receipts', () => {
  it('hashes exactly the canonical immutable message bytes, excluding local metadata', async () => {
    const expected = createHash('sha256').update(encodePacket(M), 'utf8').digest('hex');
    expect(await messageFingerprint({ ...M, origin: 'received' } as typeof M)).toBe(expected);
    const receipt = await createReceipt(M, ' Zoë ', new Date(M.createdAt), RID);
    expect(receipt.author).toBe('Zoë');
    expect(decodeTransferText(encodeReceipt(receipt))).toMatchObject({ ok: true, type: 'receipt', packet: { fingerprint: expected } });
    expect(decodeTransferText(encodePacket(M))).toMatchObject({ ok: true, type: 'message', packet: M });
  });
  it('uses the same validation after both transports and real waveform decoding', async () => {
    const receipt = await createReceipt(M, 'Zoë 水', new Date(M.createdAt), RID);
    const bytes = encodeReceiptAcoustic(receipt);
    expect(decodeTransferAcoustic(bytes)).toMatchObject({ ok: true, type: 'receipt' });
    const decoded = await decodeRecording(await encodeSignal(bytes), SIGNAL_RATE);
    expect(decoded).toEqual(bytes);
    expect(decodeReceiptAcoustic(decoded!)).toEqual(validateReceiptPacket(JSON.parse(encodeReceipt(receipt))));
  });
  it('enforces the actual 140-byte limit including receipt overhead and UTF-8', async () => {
    const exact = await createReceipt(M, '水'.repeat(22), new Date(M.createdAt), RID);
    expect(receiptAcousticSize(exact.author)).toBe(140);
    expect(encodeReceiptAcoustic(exact)).toHaveLength(140);
    const over = await createReceipt(M, '水'.repeat(23), new Date(M.createdAt), RID);
    expect(() => encodeReceiptAcoustic(over)).toThrow('143 of 140');
    await expect(encodeSignal(new Uint8Array(141))).rejects.toThrow('140');
    expect(decodeReceiptAcoustic(new Uint8Array(141))).toMatchObject({ ok: false });
  });
  it('rejects malformed receipt fields, UTF-8, QR size, CRC and sound length', async () => {
    const receipt = await createReceipt(M, 'C', new Date(M.createdAt), RID);
    const wire = JSON.parse(encodeReceipt(receipt));
    for (const patch of [{ id: 'bad' }, { m: 'bad' }, { h: 'A'.repeat(64) }, { a: ' ' }, { a: 'a'.repeat(41) }, { a: '\ud800' }, { t: '2026-02-30T10:00:00.000Z' }, { k: 'help' }, { extra: true }, { a: 3 }]) {
      expect(decodeTransferText(JSON.stringify({ ...wire, ...patch }))).toMatchObject({ ok: false });
    }
    delete wire.h;
    expect(decodeTransferText(JSON.stringify(wire))).toMatchObject({ ok: false });
    expect(decodeTransferBytes(new Uint8Array([255]))).toMatchObject({ ok: false });
    expect(decodeTransferText('x'.repeat(901))).toMatchObject({ ok: false });
    const bytes = encodeReceiptAcoustic(receipt);
    bytes[33] ^= 1;
    expect(decodeReceiptAcoustic(bytes)).toMatchObject({ ok: false });
    expect(decodeReceiptAcoustic(bytes.subarray(0, 12))).toMatchObject({ ok: false });
  });
  it('upgrades a version-1 database without changing its stored message', async () => {
    globalThis.indexedDB = new IDBFactory();
    const made = createMessage(M, new Date(M.createdAt), M.id);
    if (!made.ok) throw new Error('fixture');
    const old = await openDB('migration', 1, { upgrade(db) {
      const messages = db.createObjectStore('messages', { keyPath: 'id' });
      messages.createIndex('by-createdAt', 'createdAt');
    } });
    await old.put('messages', made.message);
    old.close();
    const store = await MessageStore.open('migration');
    try {
      expect(await store.get(M.id)).toEqual(made.message);
      const receipt = await createReceipt(M, 'C', new Date(M.createdAt), RID);
      await store.importReceipt(receipt);
      expect(await store.get(M.id)).toEqual(made.message);
      expect(await store.listReceipts()).toHaveLength(1);
      const wrong = { ...receipt, fingerprint: '0'.repeat(64) };
      expect((await store.importReceipt(wrong)).result).toBe('conflict');
      expect(await matchingReceiptIds(await store.list(), await store.listReceipts())).toEqual(new Set([RID]));
    } finally { store.close(); }
  });
});
