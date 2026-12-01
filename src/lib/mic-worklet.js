// AudioWorklet that forwards microphone samples (first channel) to the page in 4096-sample batches.
// It does no decoding; it only copies audio. Loaded via `?url`, so it is a local, precached asset.
const BATCH = 4096;

class ChirrelayCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(BATCH);
    this.n = 0;
    this.stopped = false;
    this.port.onmessage = (e) => {
      if (e.data === 'stop') this.stopped = true;
    };
  }

  process(inputs) {
    if (this.stopped) return false;
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const take = Math.min(ch.length - i, BATCH - this.n);
        this.buf.set(ch.subarray(i, i + take), this.n);
        this.n += take;
        i += take;
        if (this.n === BATCH) {
          this.port.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(BATCH);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('chirrelay-capture', ChirrelayCapture);
