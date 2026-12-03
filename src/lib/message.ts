import { draftPacketSize, MAX_PACKET_BYTES } from './packet-format';

export const KINDS = ['checkin', 'help'] as const;
export type MessageKind = (typeof KINDS)[number];

/** "local" = stored on this device. Acknowledgement state is derived from independent receipts. */
export type MessageStatus = 'local';
/** Where this device got the message. Local metadata, never transferred. */
export type MessageOrigin = 'created' | 'received';
/** How a received message arrived. Local metadata, never transferred. */
export const RECEIVED_VIA = ['qr', 'audio-file', 'microphone'] as const;
export type ReceivedVia = (typeof RECEIVED_VIA)[number];

export interface Message {
  id: string;
  kind: MessageKind;
  author: string;
  body: string;
  createdAt: string; // ISO 8601 UTC
  status: MessageStatus;
  origin: MessageOrigin;
  receivedAt?: string; // ISO 8601 UTC, only for received messages
  receivedVia?: ReceivedVia; // only for received messages
}

export interface MessageInput {
  kind: string;
  author: string;
  body: string;
}

export const LIMITS = { authorMax: 40, bodyMax: 280, packetMaxBytes: MAX_PACKET_BYTES } as const;

export type FieldErrors = Partial<Record<keyof MessageInput, string>>;

export type ValidationResult =
  | { ok: true; value: { kind: MessageKind; author: string; body: string } }
  | { ok: false; errors: FieldErrors };

// C0 controls except tab and newline, DEL, and C1 controls.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
// Unpaired UTF-16 surrogates cannot be encoded as UTF-8 and would change in transfer.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function normalizeAuthor(s: string): string {
  return s.replace(LONE_SURROGATE, '').replace(CONTROL, '').replace(/\s+/g, ' ').trim();
}

export function normalizeBody(s: string): string {
  return s.replace(LONE_SURROGATE, '').replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
}

/** Length in Unicode code points, so an emoji counts as one character. */
export function charCount(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

export function isKind(k: unknown): k is MessageKind {
  return typeof k === 'string' && (KINDS as readonly string[]).includes(k);
}

export function validateInput(input: MessageInput): ValidationResult {
  const errors: FieldErrors = {};
  const kind = String(input.kind ?? '');
  const author = normalizeAuthor(String(input.author ?? ''));
  const body = normalizeBody(String(input.body ?? ''));

  if (!isKind(kind)) {
    errors.kind = 'Choose check-in or help request.';
  }
  const authorLen = charCount(author);
  if (authorLen === 0) {
    errors.author = 'Enter your name or callsign.';
  } else if (authorLen > LIMITS.authorMax) {
    errors.author = `Name must be ${LIMITS.authorMax} characters or fewer.`;
  }
  const bodyLen = charCount(body);
  if (bodyLen === 0) {
    errors.body = 'Write a message.';
  } else if (bodyLen > LIMITS.bodyMax) {
    errors.body = `Message must be ${LIMITS.bodyMax} characters or fewer.`;
  }

  if (!errors.author && !errors.body && isKind(kind)) {
    const size = draftPacketSize(kind, author, body);
    if (size > LIMITS.packetMaxBytes) {
      errors.body =
        `Too long to share by QR: ${size} of ${LIMITS.packetMaxBytes} bytes. ` +
        'Emoji and non-Latin letters take more space. Shorten the message.';
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { kind: kind as MessageKind, author, body } };
}

export function newId(): string {
  return crypto.randomUUID();
}

export function createMessage(
  input: MessageInput,
  now: Date = new Date(),
  id: string = newId(),
): { ok: true; message: Message } | { ok: false; errors: FieldErrors } {
  const result = validateInput(input);
  if (!result.ok) return result;
  return {
    ok: true,
    message: { id, ...result.value, createdAt: now.toISOString(), status: 'local', origin: 'created' },
  };
}

const isIsoDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    m.id.length > 0 &&
    isKind(m.kind) &&
    typeof m.author === 'string' &&
    typeof m.body === 'string' &&
    isIsoDate(m.createdAt) &&
    m.status === 'local' &&
    (m.origin === 'created' ||
      (m.origin === 'received' &&
        isIsoDate(m.receivedAt) &&
        (RECEIVED_VIA as readonly unknown[]).includes(m.receivedVia))) &&
    (m.origin === 'received' || (m.receivedAt === undefined && m.receivedVia === undefined))
  );
}

/** True if both have the same immutable (transferred) content. */
export function sameContent(
  a: Pick<Message, 'id' | 'kind' | 'author' | 'body' | 'createdAt'>,
  b: Pick<Message, 'id' | 'kind' | 'author' | 'body' | 'createdAt'>,
): boolean {
  return a.id === b.id && a.kind === b.kind && a.author === b.author && a.body === b.body && a.createdAt === b.createdAt;
}
