import { AudioClassifier, FilesetResolver } from '@mediapipe/tasks-audio';
import type { LabelScore } from '../shared/roomEngine';

/** On-device sound recognition. Audio stays in this browser tab and is never stored. */

const MODEL_URLS = [
  '/models/yamnet.tflite',
  'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite',
];
const MODEL_CACHE = 'soundhalo-model-v1';
const WINDOW_MS = 240; // Overlapping windows: a short knock scores low when it sits on an edge
const BANDS = 32;

export interface SoundWindow {
  scores: LabelScore[];
  features: number[];
  rms: number;
}

/** A dev server answers unknown paths with HTML, so check the TFLite file marker. */
const isModel = (b: Uint8Array) =>
  b.length > 1_000_000 && String.fromCharCode(...b.subarray(4, 8)) === 'TFL3';

async function loadModel(): Promise<Uint8Array> {
  const cache = 'caches' in window ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  for (const url of MODEL_URLS) {
    try {
      const hit = await cache?.match(url);
      const res = hit ?? (await fetch(url));
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.clone().arrayBuffer());
      if (!isModel(bytes)) continue;
      if (!hit) await cache?.put(url, res).catch(() => undefined);
      return bytes;
    } catch {
      // Try the next source
    }
  }
  throw new Error('The sound model could not be downloaded. Check the internet connection and try again.');
}

let classifier: Promise<AudioClassifier> | null = null;

export function loadClassifier(): Promise<AudioClassifier> {
  classifier ??= (async () => {
    const [files, model] = await Promise.all([FilesetResolver.forAudioTasks('/mediapipe'), loadModel()]);
    return AudioClassifier.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: model },
      maxResults: -1,
    });
  })().catch((err) => {
    classifier = null;
    throw err;
  });
  return classifier;
}

const unit = (v: number[]) => {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
};

/** Fingerprint for taught sounds: what the model hears plus where the energy sits. */
export function fingerprint(scores: LabelScore[], spectrumDb: Float32Array): number[] {
  const byLabel = [...scores].sort((a, b) => (a.label < b.label ? -1 : 1)).map((s) => s.score);
  const bands: number[] = [];
  for (let b = 0; b < BANDS; b++) {
    const lo = Math.floor(2 * Math.pow(spectrumDb.length / 2, b / BANDS));
    const hi = Math.max(lo + 1, Math.floor(2 * Math.pow(spectrumDb.length / 2, (b + 1) / BANDS)));
    let power = 0;
    for (let i = lo; i < hi && i < spectrumDb.length; i++) {
      if (Number.isFinite(spectrumDb[i])) power += Math.pow(10, spectrumDb[i] / 10);
    }
    bands.push(Math.sqrt(power));
  }
  return [...unit(byLabel), ...unit(bands)];
}

export class PhoneListener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer = 0;

  async start(onWindow: (w: SoundWindow) => void, onLost: () => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot use the microphone here. Open the page over https.');
    }
    const model = await loadClassifier();
    // Call filters remove alarms and knocks as "noise", so they must be off.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const track = this.stream.getAudioTracks()[0];
    track.addEventListener('ended', onLost);

    let source: MediaStreamAudioSourceNode;
    try {
      this.ctx = new AudioContext({ sampleRate: 16000 });
      source = this.ctx.createMediaStreamSource(this.stream);
    } catch {
      // Some browsers refuse a microphone at another rate; the model resamples instead.
      await this.ctx?.close().catch(() => undefined);
      this.ctx = new AudioContext();
      source = this.ctx.createMediaStreamSource(this.stream);
    }
    await this.ctx.resume();
    const ctx = this.ctx;
    const time = ctx.createAnalyser();
    time.fftSize = ctx.sampleRate <= 16000 ? 16384 : 32768;
    time.smoothingTimeConstant = 0;
    source.connect(time);
    const samples = new Float32Array(time.fftSize);
    const spectrum = new Float32Array(time.frequencyBinCount);

    this.timer = window.setInterval(() => {
      if (ctx.state !== 'running' || track.readyState !== 'live' || track.muted) return;
      time.getFloatTimeDomainData(samples);
      time.getFloatFrequencyData(spectrum);
      let sum = 0;
      for (const s of samples) sum += s * s;
      const rms = Math.sqrt(sum / samples.length);
      if (rms === 0) return; // A dead microphone gives exact zeros: report nothing.
      const result = model.classify(samples, ctx.sampleRate)[0];
      const scores = (result?.classifications[0]?.categories ?? []).map((c) => ({
        label: c.categoryName || c.displayName,
        score: c.score,
      }));
      onWindow({ scores, features: fingerprint(scores, spectrum), rms });
    }, WINDOW_MS);
  }

  /** Records a short clip from the microphone that is already open. */
  record(ms: number): Promise<Blob> {
    const stream = this.stream;
    if (!stream) return Promise.reject(new Error('Start listening first.'));
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );
    return new Promise((resolve, reject) => {
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.onerror = () => reject(new Error('Recording failed. Try again.'));
      rec.onstop = () => resolve(new Blob(parts, { type: rec.mimeType }));
      rec.start();
      window.setTimeout(() => rec.state === 'recording' && rec.stop(), ms);
    });
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => undefined);
    this.stream = null;
    this.ctx = null;
  }
}
