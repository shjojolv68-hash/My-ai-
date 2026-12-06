function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(input.length - 1, low + 1);
    const frac = srcIdx - low;
    result[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return result;
}

function float32ToBase64Pcm16(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const length = binary.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(length / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export class VoiceAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private inputRms = 0;

  // Call synchronously inside tap handler so mobile Chrome/Safari unlock audio before any await
  prepareFromGesture(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!this.outputCtx) {
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      this.outputCtx = outputCtx;

      const analyser = outputCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyser.connect(outputCtx.destination);
      this.analyser = analyser;
      this.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }

    if (!this.inputCtx) {
      // Use native hardware sample rate for capture stability on Android Chrome, then downsample to 16k
      this.inputCtx = new AudioCtx();
    }

    if (this.outputCtx.state === "suspended") {
      void this.outputCtx.resume();
    }
    if (this.inputCtx.state === "suspended") {
      void this.inputCtx.resume();
    }
  }

  async startMicCapture(onAudioChunk: (base64Pcm: string) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access is not supported in this browser.");
    }

    this.prepareFromGesture();

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    this.stream = stream;

    const inputCtx = this.inputCtx!;
    const outputCtx = this.outputCtx!;
    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }
    if (outputCtx.state === "suspended") {
      await outputCtx.resume();
    }

    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(1024, 1, 1);
    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0.00001;

    processor.onaudioprocess = (event) => {
      const channel = event.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < channel.length; i++) {
        sum += channel[i] * channel[i];
      }
      const rms = Math.sqrt(sum / channel.length);
      this.inputRms = this.inputRms * 0.55 + Math.min(1, rms * 5.5) * 0.45;

      const resampled = downsampleTo16k(channel, inputCtx.sampleRate);
      onAudioChunk(float32ToBase64Pcm16(resampled));
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGain = silentGain;
  }

  enqueueOutputAudio(base64Pcm24k: string): void {
    const ctx = this.outputCtx;
    const analyser = this.analyser;
    if (!ctx || !analyser) return;

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const samples = base64Pcm16ToFloat32(base64Pcm24k);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.012, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
    source.start(startAt);
  }

  interruptOutput(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
  }

  getLevels(): {
    userLevel: number;
    aiLevel: number;
    aiVowel: number;
    aiConsonant: number;
    isAiPlaying: boolean;
  } {
    let aiLevel = 0;
    let aiVowel = 0;
    let aiConsonant = 0;
    const isAiPlaying = this.activeSources.size > 0;
    if (this.analyser && this.analyserData && isAiPlaying) {
      this.analyser.getByteFrequencyData(this.analyserData);
      let lowSum = 0;
      for (let i = 2; i <= 9; i++) {
        lowSum += this.analyserData[i];
      }
      let midSum = 0;
      for (let i = 10; i <= 28; i++) {
        midSum += this.analyserData[i];
      }
      aiVowel = Math.min(1, lowSum / (8 * 175));
      aiConsonant = Math.min(1, midSum / (19 * 140));
      aiLevel = Math.min(1, aiVowel * 0.65 + aiConsonant * 0.35);
    }

    return {
      userLevel: this.inputRms,
      aiLevel,
      aiVowel,
      aiConsonant,
      isAiPlaying,
    };
  }

  destroy(): void {
    this.interruptOutput();
    this.inputRms = 0;

    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }

    this.analyser = null;
    this.analyserData = null;
  }
}
