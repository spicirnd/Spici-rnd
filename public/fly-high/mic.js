// The dedicated AudioContext runs at 16 kHz. Send 40 ms mono PCM frames.
class FlyMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pcm = new Int16Array(640);
    this.offset = 0;
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const sample of samples) {
      this.pcm[this.offset++] = Math.round(Math.min(1,Math.max(-1,sample))*32767);
      if (this.offset === this.pcm.length) {
        this.port.postMessage(this.pcm.buffer,[this.pcm.buffer]);
        this.pcm = new Int16Array(640);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('fly-mic',FlyMic);
