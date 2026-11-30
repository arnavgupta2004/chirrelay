export const KINDS = ['checkin', 'help'] as const;
export type MessageKind = (typeof KINDS)[number];

/** "local" = saved on this device only. Relay/ack statuses are planned, not implemented. */
export type MessageStatus = 'local';

export interface Message {
  id: string;
  kind: MessageKind;
  author: string;
  body: string;
  createdAt: string; // ISO 8601 UTC
  status: MessageStatus;
}

export interface MessageInput {
  kind: string;
  author: string;
  body: string;
}

export const LIMITS = { authorMax: 40, bodyMax: 280 } as const;

export type FieldErrors = Partial<Record<keyof MessageInput, string>>;

export type ValidationResult =
  | { ok: true; value: { kind: MessageKind; author: string; body: string } }
  | { ok: false; errors: FieldErrors };

// Strip control characters (except newline in body) and normalize whitespace.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

export function validateInput(input: MessageInput): ValidationResult {
  const errors: FieldErrors = {};
  const kind = String(input.kind ?? '');
  const author = String(input.author ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim();
  const body = String(input.body ?? '').replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();

  if (!(KINDS as readonly string[]).includes(kind)) {
    errors.kind = 'Choose check-in or help request.';
  }
  if (author.length === 0) {
    errors.author = 'Enter your name or callsign.';
  } else if (author.length > LIMITS.authorMax) {
    errors.author = `Name must be ${LIMITS.authorMax} characters or fewer.`;
  }
  if (body.length === 0) {
    errors.body = 'Write a message.';
  } else if (body.length > LIMITS.bodyMax) {
    errors.body = `Message must be ${LIMITS.bodyMax} characters or fewer.`;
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
    message: { id, ...result.value, createdAt: now.toISOString(), status: 'local' },
  };
}

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    m.id.length > 0 &&
    typeof m.kind === 'string' &&
    (KINDS as readonly string[]).includes(m.kind) &&
    typeof m.author === 'string' &&
    typeof m.body === 'string' &&
    typeof m.createdAt === 'string' &&
    !Number.isNaN(Date.parse(m.createdAt)) &&
    m.status === 'local'
  );
}
