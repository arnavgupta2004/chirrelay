import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { isMessage, type Message } from './message';

interface ChirrelayDB extends DBSchema {
  messages: {
    key: string;
    value: Message;
    indexes: { 'by-createdAt': string };
  };
}

export const DB_NAME = 'chirrelay';
export const DB_VERSION = 1;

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

  /** All messages, newest first. Malformed stored records are skipped. */
  async list(): Promise<Message[]> {
    const all = await this.db.getAllFromIndex('messages', 'by-createdAt');
    return all.filter(isMessage).reverse();
  }

  async count(): Promise<number> {
    return this.db.count('messages');
  }

  close(): void {
    this.db.close();
  }
}
