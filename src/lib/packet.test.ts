import { describe, expect, it } from 'vitest';
import { createMessage, LIMITS, validateInput } from './message';
import { decodePacketBytes, decodePacketText, encodePacket, MAX_PACKET_BYTES, messageToPacket, utf8Length } from './packet';
import { draftPacketSize } from './packet-format';

const ID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';
const T = '2026-12-01T10:00:00.000Z';
const base = { v: 1, id: ID, k: 'help', a: 'Ada', b: 'Need water at 5th St.', t: T };
const text = (o: Record<string, unknown>) => JSON.stringify(o);
const reason = (r: ReturnType<typeof decodePacketText>) => (r.ok ? 'OK' : r.reason);

function made(author: string, body: string, kind = 'checkin') {
  const r = createMessage({ kind, author, body }, new Date(T));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.message;
}

describe('packet format', () => {
  it('contains only immutable fields in a fixed order', () => {
    const m = { ...made('Ada', 'hi'), origin: 'received' as const, receivedAt: T };
    const p = messageToPacket(m);
    expect(Object.keys(JSON.parse(p))).toEqual(['v', 'id', 'k', 'a', 'b', 't']);
    expect(p).not.toContain('status');
    expect(p).not.toContain('origin');
    expect(p).not.toContain('received');
  });

  it('round-trips a created message exactly', () => {
    const m = made('Ada', 'Line one\nLine two');
    const r = decodePacketBytes(new TextEncoder().encode(messageToPacket(m)));
    expect(r).toEqual({ ok: true, packet: { id: m.id, kind: m.kind, author: m.author, body: m.body, createdAt: m.createdAt } });
  });

  it('round-trips multibyte Unicode (accents, CJK, RTL, emoji with ZWJ)', () => {
    const m = made('Zoë 张', 'Café ✓ 水を持っています مرحبا 👩‍👩‍👧 🙂');
    const r = decodePacketBytes(new TextEncoder().encode(messageToPacket(m)));
    expect(r.ok && r.packet.body).toBe(m.body);
    expect(r.ok && r.packet.author).toBe(m.author);
  });

  it('draftPacketSize equals the real packet size', () => {
    const m = made('Zoë', 'Grüße "quoted" \\ back\tslash\n🙂');
    expect(draftPacketSize(m.kind, m.author, m.body)).toBe(utf8Length(messageToPacket(m)));
  });
});

describe('capacity: every accepted message fits', () => {
  it('worst-case ASCII (all characters need JSON escaping) is accepted and under the limit', () => {
    const author = '"'.repeat(LIMITS.authorMax);
    const body = '\\'.repeat(LIMITS.bodyMax);
    const m = made(author, body, 'checkin');
    const size = utf8Length(messageToPacket(m));
    expect(size).toBeLessThanOrEqual(MAX_PACKET_BYTES);
    console.log(`worst-case ASCII packet: ${size} bytes`);
  });

  it('any 40-char author + 280-char ASCII body fits (random sample)', () => {
    const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
    for (let n = 0; n < 200; n++) {
      const pick = (len: number) =>
        Array.from({ length: len }, () => printable[Math.floor(Math.random() * printable.length)]).join('');
      const r = validateInput({ kind: 'help', author: 'x' + pick(38) + 'x', body: 'x' + pick(278) + 'x' });
      expect(r.ok).toBe(true);
    }
  });

  it('rejects a multibyte message over the byte limit with the byte count in the error', () => {
    const r = validateInput({ kind: 'checkin', author: 'Ada', body: '🙂'.repeat(280) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.body).toMatch(/Too long to share by QR: \d+ of 900 bytes/);
  });

  it('accepts a multibyte message right at the limit and rejects one byte over', () => {
    // Find the largest number of 3-byte CJK characters that fits.
    let n = 0;
    while (draftPacketSize('checkin', 'Ada', '水'.repeat(n + 1)) <= MAX_PACKET_BYTES) n++;
    expect(validateInput({ kind: 'checkin', author: 'Ada', body: '水'.repeat(n) }).ok).toBe(true);
    expect(validateInput({ kind: 'checkin', author: 'Ada', body: '水'.repeat(n + 1) }).ok).toBe(false);
    console.log(`max CJK body with author "Ada": ${n} characters, ${draftPacketSize('checkin', 'Ada', '水'.repeat(n))} bytes`);
  });

  it('counts characters as code points (an emoji is one character)', () => {
    // 150 emoji = 300 UTF-16 code units (over 280) but 150 characters, and 600 bytes (under the limit).
    expect('🙂'.repeat(150).length).toBe(300);
    expect(validateInput({ kind: 'checkin', author: 'Ada', body: '🙂'.repeat(150) }).ok).toBe(true);
  });
});

describe('strict decoding', () => {
  it('accepts a valid packet', () => {
    expect(reason(decodePacketText(text(base)))).toBe('OK');
  });

  const cases: [string, string, RegExp][] = [
    ['not JSON', 'hello world', /does not contain Chirrelay data/],
    ['JSON array', '[1,2]', /does not contain Chirrelay data/],
    ['JSON without v', text({ id: ID }), /does not contain Chirrelay data/],
    ['version 2', text({ ...base, v: 2 }), /unsupported format version \(2\)/],
    ['version as string', text({ ...base, v: '1' }), /unsupported format version/],
    ['extra field', text({ ...base, status: 'local' }), /unexpected fields \(status\)/],
    ['missing field', text({ v: 1, id: ID, k: 'help', a: 'Ada', b: 'x' }), /missing fields \(t\)/],
    ['uppercase UUID', text({ ...base, id: ID.toUpperCase() }), /not a valid UUID/],
    ['UUID v1', text({ ...base, id: '3f2b8c1e-9a4d-1e7b-8c2a-1d5e6f7a8b9c' }), /not a valid UUID/],
    ['id as number', text({ ...base, id: 5 }), /not a valid UUID/],
    ['unknown type', text({ ...base, k: 'sos' }), /type is not/],
    ['empty author', text({ ...base, a: '' }), /author must be 1 to 40/],
    ['author too long', text({ ...base, a: 'x'.repeat(41) }), /author must be 1 to 40/],
    ['author not normalized', text({ ...base, a: '  Ada' }), /author contains control characters or extra spaces/],
    ['author as number', text({ ...base, a: 7 }), /author is not text/],
    ['body control char', text({ ...base, b: 'a\u0007b' }), /message contains control characters/],
    ['body lone surrogate', text({ ...base, b: 'a\ud800b' }), /message contains control characters/],
    ['body too long', text({ ...base, b: 'x'.repeat(281) }), /message must be 1 to 280/],
    ['body as HTML is fine but must be normalized', text({ ...base, b: ' <b>x</b>' }), /extra spaces/],
    ['time without ms', text({ ...base, t: '2026-12-01T10:00:00Z' }), /creation time is not valid/],
    ['time with offset', text({ ...base, t: '2026-12-01T10:00:00.000+01:00' }), /creation time is not valid/],
    ['impossible date', text({ ...base, t: '2026-02-30T10:00:00.000Z' }), /creation time is not valid/],
    ['year 1999', text({ ...base, t: '1999-12-01T10:00:00.000Z' }), /outside 2020 to 2100/],
  ];
  for (const [name, input, re] of cases) {
    it(`rejects: ${name}`, () => {
      expect(reason(decodePacketText(input))).toMatch(re);
    });
  }

  it('keeps HTML-like text as plain text (rendering is text-only)', () => {
    const r = decodePacketText(text({ ...base, b: '<img src=x onerror=alert(1)>' }));
    expect(r.ok && r.packet.body).toBe('<img src=x onerror=alert(1)>');
  });

  it('rejects oversize input before parsing', () => {
    const big = new TextEncoder().encode(text({ ...base, b: 'x'.repeat(1000) }));
    const r = decodePacketBytes(big);
    expect(r.ok ? 'OK' : r.reason).toMatch(/too large \(\d+ bytes, limit 900\)/);
  });

  it('rejects invalid UTF-8 bytes', () => {
    const r = decodePacketBytes(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]));
    expect(r.ok ? 'OK' : r.reason).toMatch(/not valid UTF-8/);
  });

  it('encodePacket output for a valid message always decodes', () => {
    const m = made('Ada', 'ok');
    expect(decodePacketText(encodePacket(m)).ok).toBe(true);
  });
});
