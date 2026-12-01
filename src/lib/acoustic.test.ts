import { describe, expect, it } from 'vitest';
import {
  ACOUSTIC_MAX_BYTES,
  ACOUSTIC_OVERHEAD,
  acousticEligible,
  acousticSize,
  AcousticEncodeError,
  crc16,
  decodeAcousticBytes,
  encodeAcousticPacket,
} from './acoustic-packet';
import { createMessage } from './message';
import { decodePacketText } from './packet';
import { encodePacket } from './packet-format';
import { decodeRecording, encodeSignal, estimateSeconds, SIGNAL_RATE, SoundError } from './sound';
import { encodeWavFloat32, parseWav, WAV_LIMITS, WavError } from './wav';

const T = '2026-12-01T10:00:00.000Z';
function made(author: string, body: string, kind = 'help') {
  const r = createMessage({ kind, author, body }, new Date(T));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.message;
}
const reason = (r: ReturnType<typeof decodeAcousticBytes>) => (r.ok ? 'OK' : r.reason);
/** Re-sign a modified packet so only the targeted rule fails. */
function resign(p: Uint8Array): Uint8Array {
  const c = crc16(p.subarray(0, p.length - 2));
  p[p.length - 2] = c >> 8;
  p[p.length - 1] = c & 0xff;
  return p;
}

describe('acoustic packet v1', () => {
  it('CRC-16/CCITT-FALSE matches the standard check value', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });

  it('round-trips Unicode content to the identical validated packet the QR path produces', () => {
    const m = made('Zoë', 'Water ✓ 水 🙂');
    const bytes = encodeAcousticPacket(m);
    expect(bytes.length).toBe(acousticSize(m.author, m.body));
    const viaSound = decodeAcousticBytes(bytes);
    const viaQr = decodePacketText(encodePacket(m));
    expect(viaSound).toEqual(viaQr);
    expect(viaSound.ok && viaSound.packet).toEqual({ id: m.id, kind: 'help', author: 'Zoë', body: 'Water ✓ 水 🙂', createdAt: T });
  });

  it('has 27 bytes of overhead, leaving 113 bytes for author and body', () => {
    expect(ACOUSTIC_OVERHEAD).toBe(27);
    expect(acousticEligible('A', 'x'.repeat(112))).toBe(true);
    expect(acousticEligible('A', 'x'.repeat(113))).toBe(false);
  });

  it('refuses to encode over 140 bytes instead of letting the library truncate', () => {
    const m = made('Ada', 'x'.repeat(111)); // 27 + 3 + 111 = 141
    expect(() => encodeAcousticPacket(m)).toThrow(AcousticEncodeError);
    expect(() => encodeAcousticPacket(m)).toThrow('141 of 140 bytes');
  });

  const good = () => encodeAcousticPacket(made('Ada', 'hi'));
  const cases: [string, () => Uint8Array, RegExp][] = [
    ['empty', () => new Uint8Array(0), /no data/],
    ['other magic', () => resign(Object.assign(good(), { 0: 0x41 })), /does not contain Chirrelay data/],
    ['plain text', () => new TextEncoder().encode('hello'), /does not contain Chirrelay data/],
    ['version 2', () => resign(Object.assign(good(), { 0: 0xc2 })), /unsupported sound format version \(2\)/],
    ['too short', () => Uint8Array.of(0xc1, 0, 1, 2), /too short/],
    ['too large', () => Uint8Array.from({ length: 141 }, (_, i) => (i === 0 ? 0xc1 : 65)), /too large \(141 bytes, limit 140\)/],
    ['bad checksum', () => Object.assign(good(), { 26: 0x5a }), /checksum does not match/],
    ['truncated', () => encodeAcousticPacket(made('Ada', 'a longer message body')).subarray(0, 40), /checksum does not match/],
    ['cut below minimum', () => good().subarray(0, 28), /too short/],
    ['unknown type', () => resign(Object.assign(good(), { 1: 7 })), /type is not/],
    ['not UUID v4', () => resign(Object.assign(good(), { 8: 0x10 })), /not a valid UUID/],
    ['author length past end', () => resign(Object.assign(good(), { 24: 200 })), /author length is outside/],
    ['invalid UTF-8', () => resign(Object.assign(good(), { 25: 0xff })), /not valid UTF-8/],
    ['time before 2020', () => resign(Object.assign(good(), { 18: 0, 19: 0, 20: 0, 21: 0, 22: 0, 23: 1 })), /outside 2020 to 2100/],
    ['control characters', () => resign(Object.assign(good(), { 26: 0x07 })), /control characters/],
  ];
  for (const [name, make, re] of cases) {
    it(`rejects: ${name}`, () => {
      expect(reason(decodeAcousticBytes(make()))).toMatch(re);
    });
  }
});

describe('WAV codec', () => {
  it('float32 WAV round-trips samples exactly', () => {
    const s = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 7) * 0.5);
    const w = parseWav(encodeWavFloat32(s, 48000));
    expect(w.sampleRate).toBe(48000);
    expect(Array.from(w.samples)).toEqual(Array.from(s));
  });

  it('reads 16-bit stereo PCM and averages channels', () => {
    const buf = new Uint8Array(44 + 8);
    const v = new DataView(buf.buffer);
    [...'RIFF'].forEach((c, i) => (buf[i] = c.charCodeAt(0)));
    v.setUint32(4, 44, true);
    [...'WAVEfmt '].forEach((c, i) => (buf[8 + i] = c.charCodeAt(0)));
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, 8000, true);
    v.setUint32(28, 32000, true);
    v.setUint16(32, 4, true);
    v.setUint16(34, 16, true);
    [...'data'].forEach((c, i) => (buf[36 + i] = c.charCodeAt(0)));
    v.setUint32(40, 8, true);
    v.setInt16(44, 16384, true);
    v.setInt16(46, 0, true);
    v.setInt16(48, -32768, true);
    v.setInt16(50, -32768, true);
    expect(Array.from(parseWav(buf).samples)).toEqual([0.25, -1]);
  });

  it('rejects non-WAV data, unsupported encodings, and recordings over the limits', () => {
    expect(() => parseWav(new TextEncoder().encode('not audio at all'))).toThrow('This is not a WAV file.');
    const long = encodeWavFloat32(new Float32Array(8000 * (WAV_LIMITS.maxSeconds + 1)), 8000);
    expect(() => parseWav(long)).toThrow(/longer than 30 seconds/);
    const big = new Uint8Array(WAV_LIMITS.maxFileBytes + 1);
    expect(() => parseWav(big)).toThrow(/larger than 12 MB/);
    const lowRate = encodeWavFloat32(new Float32Array(10), 4000);
    expect(() => parseWav(lowRate)).toThrow(/Unsupported sample rate/);
    const noData = encodeWavFloat32(new Float32Array(0), 48000);
    expect(() => parseWav(noData)).toThrow(WavError);
  });
});

describe('ggwave signal (real library, real PCM)', () => {
  it('encodes an acoustic packet to audio and decodes the same bytes back, through a WAV file', async () => {
    const m = made('Zoë', 'Need 2 jugs ✓ 水 🙂');
    const packet = encodeAcousticPacket(m);
    const signal = await encodeSignal(packet);
    expect(signal.length / SIGNAL_RATE).toBeGreaterThan(1);
    const peak = signal.reduce((p, x) => Math.max(p, Math.abs(x)), 0);
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(1);
    console.log(`${packet.length}-byte packet -> ${(signal.length / SIGNAL_RATE).toFixed(2)} s, peak ${peak.toFixed(2)}, estimate ${estimateSeconds(packet.length)} s`);

    const wav = parseWav(encodeWavFloat32(signal, SIGNAL_RATE));
    const out = await decodeRecording(wav.samples, wav.sampleRate);
    expect(out).not.toBeNull();
    expect(Array.from(out!)).toEqual(Array.from(packet));
    expect(decodeAcousticBytes(out!)).toEqual(decodePacketText(encodePacket(m)));
  });

  it('decodes after 16-bit quantization, resampling to 44.1 kHz, added noise and leading silence', async () => {
    const packet = encodeAcousticPacket(made('Ada', 'Shelter at the gym'));
    const s = await encodeSignal(packet);
    const rate = 44100;
    const n = Math.floor((s.length * rate) / SIGNAL_RATE);
    const lead = rate; // 1 s of silence first
    const out = new Float32Array(lead + n);
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
    for (let i = 0; i < n; i++) {
      const x = (i * SIGNAL_RATE) / rate;
      const i0 = Math.floor(x);
      const v = s[i0] + (s[Math.min(i0 + 1, s.length - 1)] - s[i0]) * (x - i0);
      out[lead + i] = Math.round((v + rnd()) * 32767) / 32768;
    }
    const got = await decodeRecording(out, rate);
    expect(got && Array.from(got)).toEqual(Array.from(packet));
  });

  it('largest allowed payload (140 bytes) round-trips', async () => {
    const m = made('A', 'x'.repeat(112));
    const packet = encodeAcousticPacket(m);
    expect(packet.length).toBe(ACOUSTIC_MAX_BYTES);
    const s = await encodeSignal(packet);
    console.log(`140-byte packet -> ${(s.length / SIGNAL_RATE).toFixed(2)} s`);
    const got = await decodeRecording(s, SIGNAL_RATE);
    expect(got && Array.from(got)).toEqual(Array.from(packet));
  });

  it('refuses payloads the library would silently truncate', async () => {
    await expect(encodeSignal(new Uint8Array(141))).rejects.toThrow(SoundError);
  });

  it('noise and silence decode to nothing', async () => {
    let seed = 7;
    const noise = Float32Array.from({ length: SIGNAL_RATE * 3 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.3);
    expect(await decodeRecording(noise, SIGNAL_RATE)).toBeNull();
    expect(await decodeRecording(new Float32Array(SIGNAL_RATE * 2), SIGNAL_RATE)).toBeNull();
  });

  it('a WAV holding a non-Chirrelay ggwave payload is rejected by the packet decoder', async () => {
    const s = await encodeSignal(new TextEncoder().encode('hello from another app'));
    const got = await decodeRecording(s, SIGNAL_RATE);
    expect(got).not.toBeNull();
    expect(reason(decodeAcousticBytes(got!))).toMatch(/does not contain Chirrelay data/);
  });
});
