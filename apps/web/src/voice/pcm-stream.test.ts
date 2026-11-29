import { afterEach, describe, expect, it, vi } from 'vitest';
import { PcmStreamPlayer } from './pcm-stream.ts';

/** A silent stand-in for Web Audio that records what was queued. */
class FakeContext {
  state = 'running';
  currentTime = 1;
  destination = {};
  queued: { at: number; samples: Float32Array }[] = [];
  resume = async () => undefined;
  createBuffer(_channels: number, length: number, rate: number) {
    const data = new Float32Array(length);
    return { duration: length / rate, getChannelData: () => data };
  }
  createBufferSource() {
    const source = {
      buffer: null as null | { getChannelData(): Float32Array },
      onended: null as null | (() => void),
      connect: () => undefined,
      start: (at: number) => {
        this.queued.push({ at, samples: source.buffer!.getChannelData() });
        queueMicrotask(() => source.onended?.());
      },
      stop: () => undefined,
    };
    return source;
  }
}

const stream = (...parts: number[][]) => new Response(new ReadableStream({
  start(controller) {
    for (const part of parts) controller.enqueue(new Uint8Array(part));
    controller.close();
  },
}), { headers: { 'x-speech-sample-rate': '48000' } });

describe('PcmStreamPlayer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('queues each chunk as it arrives and keeps samples split across chunks', async () => {
    let context: FakeContext | undefined;
    vi.stubGlobal('AudioContext', class extends FakeContext { constructor() { super(); context = this; } });
    const player = new PcmStreamPlayer();
    player.unlock();
    const first = vi.fn();
    // 0x4000 = 16384 → 0.5; the second sample is split over two network chunks
    await player.queue(stream([0x00, 0x40, 0x00], [0xc0]), new AbortController().signal, first);
    await player.ended;
    expect(first).toHaveBeenCalledTimes(1);
    expect(context!.queued.map(({ samples }) => [...samples])).toEqual([[0.5], [-0.5]]);
    expect(context!.queued[0]!.at).toBeCloseTo(1.05);
    expect(context!.queued[1]!.at).toBeGreaterThan(context!.queued[0]!.at);
  });
});
