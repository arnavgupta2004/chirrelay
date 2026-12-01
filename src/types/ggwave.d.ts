// Types for the parts of ggwave 0.4.0 used here (the package ships none).
// Bindings: node_modules/ggwave/emscripten.cpp.
declare module 'ggwave' {
  interface EnumValue {
    value: number;
  }
  interface Parameters {
    payloadLength: number;
    sampleRateInp: number;
    sampleRateOut: number;
    sampleRate: number;
    samplesPerFrame: number;
    soundMarkerThreshold: number;
    sampleFormatInp: EnumValue;
    sampleFormatOut: EnumValue;
    operatingMode: number;
  }
  interface GgwaveModule {
    getDefaultParameters(): Parameters;
    init(p: Parameters): number;
    free(instance: number): void;
    /** Returns a view of a static buffer that the next call overwrites. Payloads over 140 bytes are truncated. */
    encode(instance: number, data: Uint8Array, protocol: EnumValue, volume: number): Int8Array;
    /** Returns a view of a static buffer; length 0 means nothing decoded yet. */
    decode(instance: number, data: Uint8Array): Int8Array;
    disableLog(): void;
    enableLog(): void;
    SampleFormat: Record<'GGWAVE_SAMPLE_FORMAT_F32' | 'GGWAVE_SAMPLE_FORMAT_I16', EnumValue>;
    ProtocolId: Record<'GGWAVE_PROTOCOL_AUDIBLE_NORMAL' | 'GGWAVE_PROTOCOL_AUDIBLE_FAST' | 'GGWAVE_PROTOCOL_AUDIBLE_FASTEST', EnumValue>;
    GGWAVE_OPERATING_MODE_RX: number;
    GGWAVE_OPERATING_MODE_TX: number;
  }
  const factory: (opts?: { print?: (s: string) => void; printErr?: (s: string) => void }) => Promise<GgwaveModule>;
  export default factory;
}
