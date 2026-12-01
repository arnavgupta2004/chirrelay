/** Browser audio: play a generated signal, and listen on the microphone. Every resource is released by stop(). */
import workletUrl from './mic-worklet.js?url';
import { createDecoder, onGgwaveLog, SIGNAL_RATE } from './sound';

type AudioContextCtor = typeof AudioContext;
const AC = (): AudioContextCtor | undefined =>
  typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;

export const canPlay = () => !!AC();
export const canListen = () =>
  !!AC() &&
  typeof AudioWorkletNode !== 'undefined' &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getUserMedia === 'function';

export interface Playback {
  /** Resolves when playback ends ('ended') or is cancelled ('stopped'). */
  done: Promise<'ended' | 'stopped'>;
  stop(): void;
}

/** Play samples at SIGNAL_RATE. Must be called from a user action (autoplay rules). */
export async function playSignal(samples: Float32Array): Promise<Playback> {
  const Ctor = AC();
  if (!Ctor) throw new Error('This browser cannot play generated audio.');
  const ctx = new Ctor();
  await ctx.resume();
  const buffer = ctx.createBuffer(1, samples.length, SIGNAL_RATE);
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  let settled = false;
  let resolve!: (r: 'ended' | 'stopped') => void;
  const done = new Promise<'ended' | 'stopped'>((r) => (resolve = r));
  const finish = (r: 'ended' | 'stopped') => {
    if (settled) return;
    settled = true;
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src.disconnect();
    void ctx.close().catch(() => undefined);
    resolve(r);
  };
  src.onended = () => finish('ended');
  src.start();
  return { done, stop: () => finish('stopped') };
}

export type ListenEvent =
  | { type: 'listening' }
  | { type: 'receiving' }
  | { type: 'capture-failed' }
  | { type: 'bytes'; bytes: Uint8Array }
  | { type: 'timeout' }
  | { type: 'ended' }; // the microphone track ended on its own (unplugged, revoked)

export interface Listener {
  stop(): void;
}

export const MAX_LISTEN_MS = 120_000;

export class MicPermissionError extends Error {}

/**
 * Ask for the microphone and decode until a signal is received, stop() is called,
 * or MAX_LISTEN_MS passes. Calls onEvent; after 'bytes', 'timeout' or 'ended' everything is already released.
 */
export async function listen(onEvent: (e: ListenEvent) => void): Promise<Listener> {
  const Ctor = AC();
  if (!Ctor || !canListen()) throw new Error('Microphone listening is not available in this browser.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch (e) {
    throw new MicPermissionError(e instanceof DOMException ? e.name : 'Error');
  }

  let stopped = false;
  let ctx: AudioContext | null = null;
  let node: AudioWorkletNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let decoder: Awaited<ReturnType<typeof createDecoder>> | null = null;
  let unsubscribe: (() => void) | null = null;
  let timer: number | undefined;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    unsubscribe?.();
    if (node) {
      node.port.onmessage = null;
      node.port.postMessage('stop');
      node.disconnect();
    }
    source?.disconnect();
    stream.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    void ctx?.close().catch(() => undefined);
    decoder?.free();
  };

  try {
    ctx = new Ctor();
    await ctx.resume();
    await ctx.audioWorklet.addModule(workletUrl);
    decoder = await createDecoder(ctx.sampleRate);
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'chirrelay-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    unsubscribe = onGgwaveLog((line) => {
      if (stopped) return;
      if (line.startsWith('Receiving sound data')) onEvent({ type: 'receiving' });
      else if (line.startsWith('Failed to capture sound data')) onEvent({ type: 'capture-failed' });
    });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (stopped || !decoder) return;
      const bytes = decoder.push(e.data);
      if (bytes) {
        stop();
        onEvent({ type: 'bytes', bytes });
      }
    };
    source.connect(node);
    // The node writes silence; connecting it keeps the graph rendering in every browser.
    node.connect(ctx.destination);
    stream.getAudioTracks().forEach((t) => {
      t.onended = () => {
        if (!stopped) {
          stop();
          onEvent({ type: 'ended' });
        }
      };
    });
    timer = window.setTimeout(() => {
      stop();
      onEvent({ type: 'timeout' });
    }, MAX_LISTEN_MS);
  } catch (e) {
    stop();
    throw e;
  }
  onEvent({ type: 'listening' });
  return { stop };
}
