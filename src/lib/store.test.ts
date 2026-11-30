import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createMessage, type Message } from './message';
import { MessageStore } from './store';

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
});
