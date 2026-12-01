/** Minimal, bounded WAV (RIFF) reading and writing. No browser audio APIs, so results are exact. */

export const WAV_LIMITS = {
  maxFileBytes: 12 * 1024 * 1024,
  maxSeconds: 30,
  minRate: 8000,
  maxRate: 96000,
} as const;

export class WavError extends Error {}

/** 32-bit float mono WAV holding exactly these samples. */
export function encodeWavFloat32(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 4;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 3, true); // IEEE float
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 32, true);
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  new Float32Array(buf, 44).set(samples);
  return new Uint8Array(buf);
}

export interface WavAudio {
  sampleRate: number;
  channels: number;
  /** Mono samples in [-1, 1]; stereo is averaged. */
  samples: Float32Array;
}

/** Parse PCM 8/16/24/32-bit or 32-bit float WAV, 1 or 2 channels. Throws WavError with a readable message. */
export function parseWav(bytes: Uint8Array): WavAudio {
  if (bytes.length > WAV_LIMITS.maxFileBytes) {
    throw new WavError(`The file is larger than ${WAV_LIMITS.maxFileBytes / 1024 / 1024} MB.`);
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => (o + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(o, o + 4)) : '');
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new WavError('This is not a WAV file.');

  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let data: { offset: number; length: number } | null = null;
  let o = 12;
  for (let chunks = 0; o + 8 <= bytes.length && chunks < 64; chunks++) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= bytes.length) {
      let format = v.getUint16(body, true);
      // WAVE_FORMAT_EXTENSIBLE: the real format is the first 2 bytes of the sub-format GUID.
      if (format === 0xfffe && size >= 40 && body + 26 <= bytes.length) format = v.getUint16(body + 24, true);
      fmt = { format, channels: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      data = { offset: body, length: Math.min(size, bytes.length - body) };
      break;
    }
    o = body + size + (size & 1);
  }
  if (!fmt) throw new WavError('The WAV file has no format information.');
  if (!data) throw new WavError('The WAV file has no audio data.');

  const { format, channels, rate, bits } = fmt;
  const supported = (format === 1 && [8, 16, 24, 32].includes(bits)) || (format === 3 && bits === 32);
  if (!supported) throw new WavError('Unsupported WAV encoding. Use 8, 16, 24 or 32-bit PCM, or 32-bit float.');
  if (channels < 1 || channels > 2) throw new WavError('Only mono or stereo WAV files are supported.');
  if (rate < WAV_LIMITS.minRate || rate > WAV_LIMITS.maxRate) {
    throw new WavError(`Unsupported sample rate (${rate} Hz). Use ${WAV_LIMITS.minRate} to ${WAV_LIMITS.maxRate} Hz.`);
  }
  const frameBytes = (bits / 8) * channels;
  const frames = Math.floor(data.length / frameBytes);
  if (frames === 0) throw new WavError('The WAV file has no audio data.');
  if (frames / rate > WAV_LIMITS.maxSeconds) {
    throw new WavError(`The recording is longer than ${WAV_LIMITS.maxSeconds} seconds.`);
  }

  const read = (p: number): number => {
    switch (bits) {
      case 8:
        return (v.getUint8(p) - 128) / 128;
      case 16:
        return v.getInt16(p, true) / 32768;
      case 24: {
        const x = v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16);
        return x / 8388608;
      }
      default:
        return format === 3 ? v.getFloat32(p, true) : v.getInt32(p, true) / 2147483648;
    }
  };
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += read(data.offset + i * frameBytes + (c * bits) / 8);
    const x = s / channels;
    samples[i] = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
  }
  return { sampleRate: rate, channels, samples };
}
