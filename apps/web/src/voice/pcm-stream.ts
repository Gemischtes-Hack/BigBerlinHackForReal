// Plays 16-bit PCM while it downloads: each network chunk becomes an
// AudioBuffer queued on one timeline, so speech starts with the first chunk.
// iOS starts an AudioContext only inside a tap, so unlock() runs in the tap.

export const hasAudioContext = (): boolean => typeof AudioContext !== 'undefined';

export class PcmStreamPlayer {
  private context: AudioContext | null = null;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private at = 0;
  private last: Promise<void> = Promise.resolve();

  /** Call inside the tap. */
  unlock(): void {
    this.context ??= new AudioContext();
    if (this.context.state !== 'running') void this.context.resume();
    this.at = 0;
    this.last = Promise.resolve();
  }

  /**
   * Queues the response body behind what is already queued and resolves once
   * the whole body is queued; `ended` resolves when the queue has played.
   */
  async queue(response: Response, signal: AbortSignal, onFirstChunk?: () => void): Promise<void> {
    const context = this.context;
    if (!context || !response.body) throw new Error('Audio ist nicht bereit.');
    const rate = Number(response.headers.get('x-speech-sample-rate')) || 48_000;
    const reader = response.body.getReader();
    let carry: Uint8Array | null = null;
    let first = true;
    for (;;) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      let bytes = value;
      if (carry) {
        bytes = new Uint8Array(carry.length + value.length);
        bytes.set(carry);
        bytes.set(value, carry.length);
        carry = null;
      }
      const usable = bytes.length - (bytes.length % 2);
      if (usable < bytes.length) carry = bytes.slice(usable);
      if (usable === 0) continue;
      const view = new DataView(bytes.buffer, bytes.byteOffset, usable);
      const samples = new Float32Array(usable / 2);
      for (let index = 0; index < samples.length; index += 1) samples[index] = view.getInt16(index * 2, true) / 32768;
      const buffer = context.createBuffer(1, samples.length, rate);
      buffer.getChannelData(0).set(samples);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      // a small lead on the first chunk so the next one is not late
      this.at = Math.max(this.at, context.currentTime + (this.at === 0 ? 0.05 : 0.01));
      source.start(this.at);
      this.at += buffer.duration;
      this.sources.add(source);
      this.last = new Promise((resolve) => {
        source.onended = () => {
          this.sources.delete(source);
          resolve();
        };
      });
      if (first) {
        first = false;
        onFirstChunk?.();
      }
    }
    if (signal.aborted) await reader.cancel().catch(() => undefined);
  }

  get ended(): Promise<void> {
    return this.last;
  }

  stop(): void {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // not started yet
      }
    }
    this.sources.clear();
    this.at = 0;
    this.last = Promise.resolve();
  }
}
