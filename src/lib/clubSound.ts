import { VOICE, type VoiceLine } from '../rooms/haloVoice';

/** The club's own music, the recorded lines of the exit boxes, and a wide-band call that ears can find. */
export class ClubSound {
  ctx = new AudioContext();
  music = this.ctx.createGain();
  noise: AudioBuffer;
  timer = 0;
  beat = 0;
  next = 0;

  /** A box has no music, only its voice. */
  constructor(withMusic = true) {
    this.music.gain.value = 0.5;
    this.music.connect(this.ctx.destination);
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = this.ctx.currentTime + 0.05;
    if (withMusic) this.timer = window.setInterval(() => this.schedule(), 60);
    void this.ctx.resume();
  }

  tone(type: OscillatorType, f0: number, f1: number, at: number, len: number, vol: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + len);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.music);
    o.start(at);
    o.stop(at + len);
  }

  schedule() {
    while (this.next < this.ctx.currentTime + 0.2) {
      const step = this.beat++;
      const t = this.next;
      this.next += 0.25; // eighth notes at 120 bpm
      if (step % 2 === 0) this.tone('sine', 130, 44, t, 0.28, 0.9);
      const root = [55, 65.41, 49, 73.42][Math.floor(step / 8) % 4];
      if (step % 2 === 1) this.tone('sawtooth', root, root, t, 0.2, 0.22);
      if (step % 4 === 2) for (const k of [4, 5, 6]) this.tone('triangle', root * k, root * k, t, 0.35, 0.08);
      const h = this.ctx.createBufferSource();
      const hp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      h.buffer = this.noise;
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      h.connect(hp).connect(g).connect(this.music);
      h.start(t);
      h.stop(t + 0.07);
    }
  }

  setMusic(on: boolean) {
    const g = this.music.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, on ? 0.6 : 0.02);
  }

  /** Wide-band burst from one side or from the middle, so ears can point to it. */
  call(side: 'left' | 'right' | 'both') {
    const t = this.ctx.currentTime + 0.02;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side === 'both' ? 0 : side === 'left' ? -1 : 1;
    pan.connect(this.ctx.destination);
    for (let i = 0; i < 3; i++) {
      const s = this.ctx.createBufferSource();
      const bp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      s.buffer = this.noise;
      bp.type = 'highpass';
      bp.frequency.value = 250;
      g.gain.setValueAtTime(0.0001, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.55, t + i * 0.16 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.16 + 0.12);
      s.connect(bp).connect(g).connect(pan);
      s.start(t + i * 0.16);
      s.stop(t + i * 0.16 + 0.13);
    }
  }

  private line: AudioBufferSourceNode | null = null;
  private lineNo = 0;
  /** One recorded line, from the middle or from one side. Resolves when it has been said. */
  async say(id: VoiceLine, side: 'left' | 'right' | null = null) {
    const no = ++this.lineNo;
    try { this.line?.stop(); } catch { /* already over */ }
    const raw = Uint8Array.from(atob(VOICE[id]), (c) => c.charCodeAt(0));
    const buf = await this.ctx.decodeAudioData(raw.buffer);
    if (no !== this.lineNo) return;
    const src = this.ctx.createBufferSource();
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side === 'left' ? -0.8 : side === 'right' ? 0.8 : 0;
    src.buffer = buf;
    src.connect(pan).connect(this.ctx.destination);
    src.start();
    this.line = src;
    await new Promise<void>((done) => { src.onended = () => done(); });
  }

  /** Stops the line that is being said. */
  hush() {
    this.lineNo++;
    try { this.line?.stop(); } catch { /* already over */ }
  }

  rest(ms: number) { return new Promise<void>((r) => { window.setTimeout(r, ms); }); }

  close() {
    window.clearInterval(this.timer);
    void this.ctx.close();
  }
}

