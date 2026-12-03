/** Receipt wire encoding only. Validation lives in receipt.ts. */
export const RECEIPT_VERSION = 2;
export interface ReceiptFields {
  id: string;
  messageId: string;
  fingerprint: string;
  author: string;
  createdAt: string;
}

/** Fixed key order. Version 2 denotes receipts; version 1 messages are unchanged. */
export function encodeReceipt(r: ReceiptFields): string {
  return JSON.stringify({ v: RECEIPT_VERSION, id: r.id, k: 'receipt', m: r.messageId, h: r.fingerprint, a: r.author, t: r.createdAt });
}
