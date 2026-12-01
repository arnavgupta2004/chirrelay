import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createMessage, type Message } from './message';
import { MessageStore } from './store';
import type { ValidPacket } from './packet';
import { receiveBytes } from './receive';

function make(body: string, at: string): Message {
  const r = createMessage({ kind: 'checkin', author: 'Ada', body }, new Date(at));
  if (!r.ok) throw new Error('bad fixture');
  return r.message;
}

let store: MessageStore | undefined;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => store?.close());

describe('MessageStore', () => {
  it('starts empty', async () => {
    store = await MessageStore.open('t');
    expect(await store.list()).toEqual([]);
  });

  it('persists messages across close and reopen (simulated refresh)', async () => {
    store = await MessageStore.open('t');
    const m = make('hello', '2026-12-01T10:00:00Z');
    expect(await store.add(m)).toBe(true);
    store.close();

    store = await MessageStore.open('t');
    expect(await store.list()).toEqual([m]);
  });

  it('lists newest first', async () => {
    store = await MessageStore.open('t');
    const a = make('first', '2026-12-01T10:00:00Z');
    const b = make('second', '2026-12-01T11:00:00Z');
    const c = make('third', '2026-12-01T10:30:00Z');
    for (const m of [a, b, c]) await store.add(m);
    expect((await store.list()).map((m) => m.body)).toEqual(['second', 'third', 'first']);
  });

  it('deduplicates by id and keeps the original record', async () => {
    store = await MessageStore.open('t');
    const m = make('original', '2026-12-01T10:00:00Z');
    expect(await store.add(m)).toBe(true);
    expect(await store.add({ ...m, body: 'tampered' })).toBe(false);
    expect(await store.count()).toBe(1);
    expect((await store.list())[0].body).toBe('original');
  });

  it('rejects invalid records', async () => {
    store = await MessageStore.open('t');
    await expect(store.add({ id: '' } as unknown as Message)).rejects.toThrow();
    expect(await store.count()).toBe(0);
  });

  it('reads records saved before increment 3 (no origin) as created on this device', async () => {
    store = await MessageStore.open('t');
    const m = make('legacy', '2026-12-01T10:00:00Z');
    const { origin: _drop, ...legacy } = m;
    void _drop;
    // Write the old shape directly, bypassing add().
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open('t');
      r.onsuccess = () => {
        const tx = r.result.transaction('messages', 'readwrite');
        tx.objectStore('messages').put(legacy);
        tx.oncomplete = () => (r.result.close(), res());
        tx.onerror = () => rej(tx.error);
      };
    });
    expect((await store.list())[0]).toEqual({ ...legacy, origin: 'created' });
  });
});

describe('MessageStore.importPacket', () => {
  const packet = (body = 'Need water'): ValidPacket => ({
    id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c',
    kind: 'help',
    author: 'Bo',
    body,
    createdAt: '2026-12-01T10:00:00.000Z',
  });
  const now = new Date('2026-12-02T08:00:00.000Z');

  it('adds a new packet as received, with receive time, and keeps it after reopen', async () => {
    store = await MessageStore.open('t');
    const r = await store.importPacket(packet(), now);
    expect(r.result).toBe('added');
    store.close();
    store = await MessageStore.open('t');
    expect(await store.list()).toEqual([
      { ...packet(), status: 'local', origin: 'received', receivedAt: '2026-12-02T08:00:00.000Z', receivedVia: 'qr' },
    ]);
  });

  it('records the transport, and the same content by another transport is a duplicate', async () => {
    store = await MessageStore.open('t');
    expect((await store.importPacket(packet(), now, 'microphone')).result).toBe('added');
    expect((await store.importPacket(packet(), now, 'qr')).result).toBe('duplicate');
    expect((await store.importPacket(packet('different'), now, 'audio-file')).result).toBe('conflict');
    expect((await store.list())[0]).toMatchObject({ receivedVia: 'microphone', body: 'Need water' });
  });

  it('reads received records from increment 3 (no receivedVia) as received by QR', async () => {
    store = await MessageStore.open('t');
    const old = { ...packet(), status: 'local', origin: 'received', receivedAt: '2026-12-02T08:00:00.000Z' };
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open('t');
      r.onsuccess = () => {
        const tx = r.result.transaction('messages', 'readwrite');
        tx.objectStore('messages').put(old);
        tx.oncomplete = () => (r.result.close(), res());
        tx.onerror = () => rej(tx.error);
      };
    });
    expect((await store.list())[0]).toEqual({ ...old, receivedVia: 'qr' });
  });

  it('treats a repeated packet as a harmless duplicate', async () => {
    store = await MessageStore.open('t');
    await store.importPacket(packet(), now);
    const again = await store.importPacket(packet(), new Date('2026-12-03T00:00:00.000Z'));
    expect(again.result).toBe('duplicate');
    expect(await store.count()).toBe(1);
    expect((await store.list())[0].receivedAt).toBe('2026-12-02T08:00:00.000Z');
  });

  it('reports a conflict for the same ID with different content and keeps the stored record', async () => {
    store = await MessageStore.open('t');
    await store.importPacket(packet('original'), now);
    const r = await store.importPacket(packet('tampered'), now);
    expect(r.result).toBe('conflict');
    expect(r.message.body).toBe('original');
    expect(await store.count()).toBe(1);
    expect((await store.list())[0].body).toBe('original');
  });

  it('a packet of a message created here is a duplicate, and the origin stays "created"', async () => {
    store = await MessageStore.open('t');
    const m = make('mine', '2026-12-01T10:00:00Z');
    await store.add(m);
    const r = await store.importPacket(
      { id: m.id, kind: m.kind, author: m.author, body: m.body, createdAt: m.createdAt },
      now,
    );
    expect(r.result).toBe('duplicate');
    expect((await store.list())[0].origin).toBe('created');
  });
});

describe('receiveBytes', () => {
  const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  const valid = { v: 1, id: '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c', k: 'help', a: 'Bo', b: 'hi', t: '2026-12-01T10:00:00.000Z' };

  it('saves nothing for an invalid packet', async () => {
    store = await MessageStore.open('t');
    const r = await receiveBytes(store, enc({ ...valid, v: 9 }));
    expect(r.type).toBe('invalid');
    expect(r.text).toMatch(/not a valid Chirrelay code: .*version.*Nothing was saved/);
    expect(await store.count()).toBe(0);
  });

  it('reports added, then duplicate, then conflict', async () => {
    store = await MessageStore.open('t');
    expect((await receiveBytes(store, enc(valid))).type).toBe('added');
    expect((await receiveBytes(store, enc(valid))).type).toBe('duplicate');
    expect((await receiveBytes(store, enc({ ...valid, b: 'changed' }))).type).toBe('conflict');
    expect(await store.count()).toBe(1);
  });
});
