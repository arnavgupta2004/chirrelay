/**
 * ggwave 0.4.0 (MIT) wrapper. The library and its WASM (embedded as a data URI) are bundled
 * locally and loaded on demand; the service worker precaches the chunk, so this works offline.
 */
import { ACOUSTIC_MAX_BYTES } from './acoustic-packet';

/** Output sample rate for generated signals and WAV files. */
export const SIGNAL_RATE = 48000;
/** ggwave volume parameter (0 to 100). */
const VOLUME = 50;
/** Samples per decode call; a multiple of the library's 1024-sample frame. */
const CHUNK = 4096;

type Ggwave = Awaited<ReturnType<typeof import('ggwave')['default']>>;
type LogListener = (line: string) => void;

let modulePromise: Promise<Ggwave> | null = null;
const logListeners = new Set<LogListener>();

export function loadGgwave(): Promise<Ggwave> {
  if (!modulePromise) {
    modulePromise = import('ggwave')
      .then((m) => {
        const factory = (m.default ?? m) as unknown as (opts: object) => Promise<Ggwave>;
        const forward = (s: string) => logListeners.forEach((l) => l(String(s)));
        return factory({ print: forward, printErr: forward });
      })
      .catch((e) => {
        modulePromise = null;
        throw e;
      });
  }
  return modulePromise;
}

/** Subscribe to the library's log lines (used only to show "signal detected"). */
export function onGgwaveLog(l: LogListener): () => void {
  logListeners.add(l);
  return () => logListeners.delete(l);
}

function params(g: Ggwave, mode: number, rateInp: number) {
  const p = g.getDefaultParameters();
  p.sampleFormatInp = g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
  p.sampleFormatOut = g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
  p.sampleRateInp = rateInp;
  p.sampleRateOut = SIGNAL_RATE;
  p.operatingMode = mode;
  return p;
}

export class SoundError extends Error {}

/** Generate the audio signal (48 kHz float samples) for an acoustic packet. */
export async function encodeSignal(packet: Uint8Array): Promise<Float32Array> {
  // The library silently truncates longer payloads, so refuse them here.
  if (packet.length === 0 || packet.length > ACOUSTIC_MAX_BYTES) {
    throw new SoundError(`Payload must be 1 to ${ACOUSTIC_MAX_BYTES} bytes`);
  }
  const g = await loadGgwave();
  const inst = g.init(params(g, g.GGWAVE_OPERATING_MODE_TX, SIGNAL_RATE));
  if (inst < 0) throw new SoundError('The sound encoder could not start');
  try {
    const view = g.encode(inst, packet, g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST, VOLUME);
    // The binding returns a view of a static buffer: copy it out immediately.
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
    if (bytes.length === 0 || bytes.length % 4 !== 0) throw new SoundError('The sound encoder returned no signal');
    return new Float32Array(bytes.buffer);
  } finally {
    g.free(inst);
  }
}

/** A streaming decoder for one listening session or one file. Call free() when done. */
export interface SignalDecoder {
  push(samples: Float32Array): Uint8Array | null;
  free(): void;
}

export async function createDecoder(sampleRate: number): Promise<SignalDecoder> {
  const g = await loadGgwave();
  const inst = g.init(params(g, g.GGWAVE_OPERATING_MODE_RX, sampleRate));
  if (inst < 0) throw new SoundError('The sound decoder could not start');
  let freed = false;
  return {
    push(samples) {
      if (freed) return null;
      const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      const r = g.decode(inst, bytes);
      return r.length ? new Uint8Array(r.buffer, r.byteOffset, r.byteLength).slice() : null;
    },
    free() {
      if (!freed) {
        freed = true;
        g.free(inst);
      }
    },
  };
}

export class DecodeTimeoutError extends SoundError {}

/**
 * Decode a whole recording. Yields to the event loop between chunks and stops after
 * `maxMs` of processing. Returns null if no signal was found.
 */
export async function decodeRecording(
  samples: Float32Array,
  sampleRate: number,
  opts: { maxMs?: number; signal?: AbortSignal } = {},
): Promise<Uint8Array | null> {
  const maxMs = opts.maxMs ?? 20_000;
  const dec = await createDecoder(sampleRate);
  const start = performance.now();
  try {
    // Trailing silence lets the decoder see the end marker of a signal at the very end of the file.
    const tail = new Float32Array(sampleRate);
    for (const part of [samples, tail]) {
      for (let i = 0; i < part.length; i += CHUNK) {
        if (opts.signal?.aborted) return null;
        const out = dec.push(part.subarray(i, Math.min(i + CHUNK, part.length)));
        if (out) return out;
        if (performance.now() - start > maxMs) throw new DecodeTimeoutError('Decoding took too long');
        if ((i / CHUNK) % 16 === 15) await new Promise((r) => setTimeout(r, 0));
      }
    }
    return null;
  } finally {
    dec.free();
  }
}

/** Seconds of audio for a packet of this many bytes (measured: 1 byte 0.94 s, 140 bytes 9.26 s). */
export function estimateSeconds(bytes: number): number {
  return Math.round((0.88 + bytes * 0.06) * 10) / 10;
}
