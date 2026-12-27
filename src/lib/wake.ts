let ctx: AudioContext | null = null;

/** Call from a tap. Browsers do not allow sound before one. */
export function unlockSound(): void {
  ctx ??= new AudioContext();
  void ctx.resume();
}

/** Three low, rough pulses at 520 Hz: easier to hear than a high beep for many people with hearing loss. */
export function wakeTone(): void {
  if (!ctx || ctx.state !== 'running') return;
  for (let i = 0; i < 3; i++) {
    const at = ctx.currentTime + i;
    const tone = ctx.createOscillator();
    const level = ctx.createGain();
    tone.type = 'square';
    tone.frequency.value = 520;
    level.gain.setValueAtTime(0.5, at);
    level.gain.setValueAtTime(0, at + 0.5);
    tone.connect(level).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.5);
  }
}
