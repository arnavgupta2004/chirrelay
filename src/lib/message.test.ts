import { describe, expect, it } from 'vitest';
import { createMessage, isMessage, LIMITS, validateInput } from './message';

const valid = { kind: 'checkin', author: 'Ada', body: 'Safe at the library.' };

describe('validateInput', () => {
  it('accepts a valid check-in and trims whitespace', () => {
    const r = validateInput({ ...valid, author: '  Ada   L  ', body: '  hi \n' });
    expect(r).toEqual({ ok: true, value: { kind: 'checkin', author: 'Ada L', body: 'hi' } });
  });

  it('accepts a help request', () => {
    expect(validateInput({ ...valid, kind: 'help' }).ok).toBe(true);
  });

  it('rejects empty and whitespace-only fields', () => {
    const r = validateInput({ kind: 'help', author: '   ', body: '\n ' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['author', 'body']);
  });

  it('rejects unknown kinds', () => {
    const r = validateInput({ ...valid, kind: 'sos' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.kind).toBeDefined();
  });

  it('enforces length limits at the boundary', () => {
    expect(validateInput({ ...valid, body: 'x'.repeat(LIMITS.bodyMax) }).ok).toBe(true);
    expect(validateInput({ ...valid, body: 'x'.repeat(LIMITS.bodyMax + 1) }).ok).toBe(false);
    expect(validateInput({ ...valid, author: 'x'.repeat(LIMITS.authorMax) }).ok).toBe(true);
    expect(validateInput({ ...valid, author: 'x'.repeat(LIMITS.authorMax + 1) }).ok).toBe(false);
  });

  it('strips control characters', () => {
    const r = validateInput({ ...valid, body: 'a\u0000b\u0007c' });
    expect(r.ok && r.value.body).toBe('abc');
  });
});

describe('createMessage', () => {
  it('sets id, ISO creation time and local status', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const r = createMessage(valid, now);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.message.createdAt).toBe('2026-12-01T10:00:00.000Z');
      expect(r.message.status).toBe('local');
      expect(r.message.origin).toBe('created');
      expect(r.message.receivedAt).toBeUndefined();
      expect(isMessage(r.message)).toBe(true);
    }
  });

  it('generates unique ids', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = createMessage(valid);
      if (r.ok) ids.add(r.message.id);
    }
    expect(ids.size).toBe(200);
  });

  it('returns errors and no message for invalid input', () => {
    expect(createMessage({ ...valid, body: '' }).ok).toBe(false);
  });
});

describe('isMessage', () => {
  it('rejects malformed records', () => {
    expect(isMessage(null)).toBe(false);
    expect(isMessage({ id: 'x' })).toBe(false);
    expect(
      isMessage({ id: 'x', kind: 'help', author: 'a', body: 'b', createdAt: 'nope', status: 'local', origin: 'created' }),
    ).toBe(false);
  });

  it('requires a receive time for received messages and none for created ones', () => {
    const r = { id: 'x', kind: 'help', author: 'a', body: 'b', createdAt: '2026-12-01T10:00:00.000Z', status: 'local' };
    expect(isMessage({ ...r, origin: 'received' })).toBe(false);
    expect(isMessage({ ...r, origin: 'received', receivedAt: '2026-12-01T11:00:00.000Z', receivedVia: 'qr' })).toBe(true);
    expect(isMessage({ ...r, origin: 'received', receivedAt: '2026-12-01T11:00:00.000Z', receivedVia: 'microphone' })).toBe(true);
    expect(isMessage({ ...r, origin: 'received', receivedAt: '2026-12-01T11:00:00.000Z', receivedVia: 'radio' })).toBe(false);
    expect(isMessage({ ...r, origin: 'received', receivedAt: '2026-12-01T11:00:00.000Z' })).toBe(false);
    expect(isMessage({ ...r, origin: 'created', receivedAt: '2026-12-01T11:00:00.000Z' })).toBe(false);
    expect(isMessage({ ...r, origin: 'elsewhere' })).toBe(false);
  });
});

describe('normalization', () => {
  it('strips C1 controls and unpaired surrogates, keeps valid emoji', () => {
    const r = validateInput({ kind: 'checkin', author: 'A\u0085da', body: 'x\ud800y 🙂' });
    expect(r.ok && r.value).toEqual({ kind: 'checkin', author: 'Ada', body: 'xy 🙂' });
  });
});
