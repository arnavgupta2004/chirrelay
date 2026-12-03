import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import fc from 'fast-check';
import { IDBFactory } from 'fake-indexeddb';
import { createMessage, normalizeAuthor, normalizeBody } from './message';
import { createReceipt, matchingReceiptIds } from './receipt';
import { transferToQr, decodeTransferText, encodeTransferAcoustic, decodeTransferAcoustic, transferSoundSize } from './transfer';
import { MessageStore } from './store';

// Each property has a fixed seed; fast-check prints seed and shrink path on failure.
// Override with FC_SEED and FC_PATH to replay a particular failure.
const options = (seed: number) => ({ seed: Number(process.env.FC_SEED ?? seed), numRuns: 60, ...(process.env.FC_PATH ? { path: process.env.FC_PATH } : {}) });
const tokens = fc.constantFrom('a', 'Z', 'é', '水', '🙂', '👩‍🚀', 'אב', 'e\u0301', '"', '\\', '\n', '\t', ' ');
const author = fc.array(tokens, { minLength: 1, maxLength: 8 }).map((a) => normalizeAuthor(a.join('')) || 'A');
const body = fc.array(tokens, { minLength: 1, maxLength: 16 }).map((a) => normalizeBody(a.join('')) || 'hi');
const input = fc.record({ author, body, kind: fc.constantFrom('help', 'checkin'), tick: fc.integer({ min: 0, max: 86400000 }) });
const ID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';
const RID = '9b2d6f0e-3c1a-4d8e-b7f5-2a6c9e1d4b3f';
function message(v: { author: string; body: string; kind: string; tick: number }) {
  const m = createMessage(v, new Date(Date.UTC(2026, 11, 1) + v.tick), ID);
  if (!m.ok) throw new Error('Unbounded generator');
  return m.message;
}
async function withStore(run: (s: MessageStore) => Promise<void>) {
  globalThis.indexedDB = new IDBFactory();
  const store = await MessageStore.open('property');
  try { await run(store); } finally { store.close(); }
}

it('property: message and receipt packet round trips for bounded Unicode', async () => {
  await fc.assert(fc.asyncProperty(input, author, async (v, callsign) => {
    const m = message(v);
    const r = await createReceipt(m, callsign, new Date(m.createdAt), RID);
    for (const [type, packet] of [['message', m], ['receipt', r]] as const) {
      const decoded = decodeTransferText(transferToQr(packet));
      expect(decoded).toMatchObject({ ok: true, type });
      if (!decoded.ok) throw new Error(decoded.reason);
      expect(transferToQr(decoded.packet)).toBe(transferToQr(packet));
      if (transferSoundSize(packet) <= 140) {
        const acoustic = decodeTransferAcoustic(encodeTransferAcoustic(packet));
        expect(acoustic).toMatchObject({ ok: true, type });
        if (!acoustic.ok) throw new Error(acoustic.reason);
        expect(transferToQr(acoustic.packet)).toBe(transferToQr(packet));
      }
    }
  }), options(20261201));
});
it('property: duplicate imports leave stored content and receive metadata unchanged', async () => {
  await fc.assert(fc.asyncProperty(input, async (v) => withStore(async (s) => {
    const m = message(v);
    await s.importPacket(m, new Date(m.createdAt), 'qr');
    const r = await createReceipt(m, 'C', new Date(m.createdAt), RID);
    await s.importReceipt(r, new Date(m.createdAt), 'qr');
    const before = { messages: await s.list(), receipts: await s.listReceipts() };
    expect((await s.importPacket(m, new Date('2027-01-01'), 'microphone')).result).toBe('duplicate');
    expect((await s.importReceipt(r, new Date('2027-01-01'), 'audio-file')).result).toBe('duplicate');
    expect({ messages: await s.list(), receipts: await s.listReceipts() }).toEqual(before);
  })), options(20261202));
});
it('property: importing receipts never changes the original message', async () => {
  await fc.assert(fc.asyncProperty(input, author, async (v, callsign) => withStore(async (s) => {
    const m = message(v);
    await s.add(m);
    const before = await s.get(m.id);
    const r = await createReceipt(m, callsign, new Date(m.createdAt), RID);
    await s.importReceipt(r);
    await s.importReceipt({ ...r, author: r.author === 'X' ? 'Y' : 'X' });
    expect(await s.get(m.id)).toEqual(before);
    expect(await s.count()).toBe(1);
  })), options(20261203));
});
it('property: wrong fingerprints never match, including receipt-before-message ordering', async () => {
  await fc.assert(fc.asyncProperty(input, async (v) => withStore(async (s) => {
    const m = message(v);
    const r = await createReceipt(m, 'C', new Date(m.createdAt), RID);
    r.fingerprint = (r.fingerprint[0] === '0' ? '1' : '0') + r.fingerprint.slice(1);
    await s.importReceipt(r);
    expect(await matchingReceiptIds(await s.list(), await s.listReceipts())).toEqual(new Set());
    await s.add(m);
    expect(await matchingReceiptIds(await s.list(), await s.listReceipts())).toEqual(new Set());
    expect(await s.get(m.id)).toEqual(m);
  })), options(20261204));
});
