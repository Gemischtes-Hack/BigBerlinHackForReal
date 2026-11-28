import { concat, resample, toPcm16 } from './pcm.ts';

export class MicrophoneDenied extends Error {}

export interface Recording {
  /** Stops the microphone and returns mono 16-bit PCM at the requested rate. */
  stop(): Uint8Array;
  /** Stops the microphone and discards the audio. */
  cancel(): void;
}

/** Starts the microphone only after an explicit user action. */
export async function startRecording(targetRate: number): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    throw new MicrophoneDenied(error instanceof Error ? error.message : 'denied');
  }
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but needs no extra worklet file; enough for press-to-speak clips.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (event) => chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  source.connect(processor);
  processor.connect(context.destination);

  const release = () => {
    processor.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };
  return {
    stop() {
      release();
      return toPcm16(resample(concat(chunks), context.sampleRate, targetRate));
    },
    cancel: release,
  };
}
