import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { isMessage, sameContent, type Message, type ReceivedVia } from './message';
import type { ValidPacket } from './packet';

interface ChirrelayDB extends DBSchema {
  messages: {
    key: string;
    value: Message;
    indexes: { 'by-createdAt': string };
  };
}

export const DB_NAME = 'chirrelay';
export const DB_VERSION = 1;

export type ImportResult =
  | { result: 'added'; message: Message }
  | { result: 'duplicate'; message: Message }
  | { result: 'conflict'; message: Message };

/**
 * Older records: before increment 3 there was no origin (all created here); in increment 3
 * received records had no receivedVia (QR was the only transport).
 */
function upgradeRecord(r: unknown): unknown {
  if (typeof r !== 'object' || r === null) return r;
  if (!('origin' in r)) return { ...r, origin: 'created' };
  if ((r as { origin: unknown }).origin === 'received' && !('receivedVia' in r)) return { ...r, receivedVia: 'qr' };
  return r;
}

export class MessageStore {
  private constructor(private db: IDBPDatabase<ChirrelayDB>) {}

  static async open(name: string = DB_NAME): Promise<MessageStore> {
    const db = await openDB<ChirrelayDB>(name, DB_VERSION, {
      upgrade(database) {
        const store = database.createObjectStore('messages', { keyPath: 'id' });
        store.createIndex('by-createdAt', 'createdAt');
      },
    });
    return new MessageStore(db);
  }

  /** Adds a message. Returns false (and changes nothing) if the ID already exists. */
  async add(message: Message): Promise<boolean> {
    if (!isMessage(message)) throw new Error('Invalid message record');
    const tx = this.db.transaction('messages', 'readwrite');
    const existing = await tx.store.get(message.id);
    if (existing) {
      await tx.done;
      return false;
    }
    await tx.store.add(message);
    await tx.done;
    return true;
  }

  /**
   * Saves a validated packet received from another device. Never overwrites:
   * same ID and content is a duplicate; same ID with different content is a conflict.
   */
  async importPacket(packet: ValidPacket, now: Date = new Date(), via: ReceivedVia = 'qr'): Promise<ImportResult> {
    const tx = this.db.transaction('messages', 'readwrite');
    const raw = await tx.store.get(packet.id);
    if (raw) {
      await tx.done;
      const existing = upgradeRecord(raw) as Message;
      return { result: sameContent(existing, packet) ? 'duplicate' : 'conflict', message: existing };
    }
    const message: Message = {
      ...packet,
      status: 'local',
      origin: 'received',
      receivedAt: now.toISOString(),
      receivedVia: via,
    };
    if (!isMessage(message)) {
      tx.abort();
      throw new Error('Invalid message record');
    }
    await tx.store.add(message);
    await tx.done;
    return { result: 'added', message };
  }

  async get(id: string): Promise<Message | undefined> {
    const r = upgradeRecord(await this.db.get('messages', id));
    return isMessage(r) ? r : undefined;
  }

  /** All messages, newest first. Malformed stored records are skipped. */
  async list(): Promise<Message[]> {
    const all = await this.db.getAllFromIndex('messages', 'by-createdAt');
    return all.map(upgradeRecord).filter(isMessage).reverse();
  }

  async count(): Promise<number> {
    return this.db.count('messages');
  }

  close(): void {
    this.db.close();
  }
}
