// Captura do áudio do relay sem MediaStreamTrackProcessor (Firefox, Safari):
// junta os blocos de 128 amostras em pedaços de ~20 ms e manda pra página,
// que monta o AudioData pro AudioEncoder (Opus).
class BlinkCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.round(sampleRate / 50); // 20 ms
    this.buf = null;
    this.filled = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const channels = Math.min(2, input.length);
    if (!this.buf || this.buf.length !== channels) {
      this.buf = Array.from({ length: channels }, () => new Float32Array(this.size));
      this.filled = 0;
    }
    const n = input[0].length;
    let i = 0;
    while (i < n) {
      const take = Math.min(n - i, this.size - this.filled);
      for (let ch = 0; ch < channels; ch++) this.buf[ch].set(input[ch].subarray(i, i + take), this.filled);
      this.filled += take;
      i += take;
      if (this.filled === this.size) {
        const planes = this.buf;
        this.port.postMessage({ planes, sampleRate }, planes.map((p) => p.buffer));
        this.buf = Array.from({ length: channels }, () => new Float32Array(this.size));
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor('blink-capture', BlinkCapture);
