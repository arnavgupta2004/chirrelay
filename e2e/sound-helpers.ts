/** Node-side sound fixtures for browser tests, built with the app's own encoder and the real ggwave library. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { crc16, encodeAcousticPacket } from '../src/lib/acoustic-packet';
import { decodeRecording, encodeSignal, SIGNAL_RATE } from '../src/lib/sound';
import { encodeWavFloat32, parseWav } from '../src/lib/wav';
import { encodeTransferAcoustic, type TransferFields } from '../src/lib/transfer';

export interface Fields {
  id: string;
  kind: string;
  author: string;
  body: string;
  createdAt: string;
}

export async function writeMessageWav(path: string, f: Fields): Promise<void> {
  writeFileSync(path, encodeWavFloat32(await encodeSignal(encodeAcousticPacket(f)), SIGNAL_RATE));
}

/** A WAV carrying arbitrary bytes (up to 140) as a real ggwave signal. */
export async function writeBytesWav(path: string, bytes: Uint8Array): Promise<void> {
  writeFileSync(path, encodeWavFloat32(await encodeSignal(bytes), SIGNAL_RATE));
}

/** A valid packet with its header byte changed to another version, re-checksummed. */
export function packetWithVersion(f: Fields, version: number): Uint8Array {
  const p = encodeAcousticPacket(f);
  p[0] = 0xc0 | version;
  const c = crc16(p.subarray(0, p.length - 2));
  p[p.length - 2] = c >> 8;
  p[p.length - 1] = c & 0xff;
  return p;
}

/**
 * A signal made by calling ggwave directly with a payload over 140 bytes. The library silently
 * truncates it to 140, which is exactly why the app refuses to encode such payloads.
 */
export async function writeOversizeWav(path: string, payload: Uint8Array): Promise<void> {
  const require = createRequire(import.meta.url);
  const factory = require('ggwave');
  const g = await factory({ print: () => {}, printErr: () => {} });
  const p = g.getDefaultParameters();
  p.sampleFormatOut = g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
  p.operatingMode = g.GGWAVE_OPERATING_MODE_TX;
  const inst = g.init(p);
  const v = g.encode(inst, payload, g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST, 50);
  const samples = new Float32Array(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice().buffer);
  g.free(inst);
  writeFileSync(path, encodeWavFloat32(samples, p.sampleRateOut));
}

export function writeToneWav(path: string, seconds = 3, hz = 1000): void {
  const s = Float32Array.from({ length: SIGNAL_RATE * seconds }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / SIGNAL_RATE));
  writeFileSync(path, encodeWavFloat32(s, SIGNAL_RATE));
}

/** Decode a WAV file the app saved, in Node, with the real library. */
export async function decodeWavFile(path: string): Promise<{ bytes: Uint8Array | null; rate: number; seconds: number; format: number }> {
  const raw = readFileSync(path);
  const w = parseWav(new Uint8Array(raw));
  return {
    bytes: await decodeRecording(w.samples, w.sampleRate),
    rate: w.sampleRate,
    seconds: w.samples.length / w.sampleRate,
    format: raw.readUInt16LE(20),
  };
}

/**
 * 16-bit PCM mono WAV for Chromium's --use-file-for-fake-audio-capture:
 * `leadSeconds` of silence, the signal, then 2 s of silence. Chromium loops the file.
 */
export async function writeFakeMicWav(path: string, f: TransferFields | null, leadSeconds: number): Promise<void> {
  const signal = f ? await encodeSignal(encodeTransferAcoustic(f)) : new Float32Array(0);
  const total = Math.round(SIGNAL_RATE * leadSeconds) + signal.length + SIGNAL_RATE * 2;
  const data = Buffer.alloc(total * 2);
  const off = Math.round(SIGNAL_RATE * leadSeconds);
  for (let i = 0; i < signal.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(signal[i] * 32767))), (off + i) * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SIGNAL_RATE, 24);
  h.writeUInt32LE(SIGNAL_RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}
