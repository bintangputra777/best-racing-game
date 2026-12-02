// audio.js - a tiny WebAudio sound engine: a two-oscillator engine note that
// follows the player's speed, countdown beeps, a scrape burst on contact, and
// a short fanfare at the finish. No audio files; everything is synthesised.
// Every call is guarded so a browser without audio simply stays silent.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.started = false;
  }

  // Must be called from a user gesture at least once.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const ctx = this.ctx;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      const sub = ctx.createOscillator();
      sub.type = 'square';
      sub.frequency.value = 28;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.5;
      this.engineOsc.connect(filter);
      sub.connect(subGain);
      subGain.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(ctx.destination);
      this.engineOsc.start();
      sub.start();
      this.subOsc = sub;
      this.filter = filter;
      this.started = true;
    } catch {
      this.ctx = null;
    }
  }

  // Engine note: pitch and loudness track speed and throttle.
  engine(speedRatio, throttle, racing) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const freq = 52 + speedRatio * 235 + throttle * 14;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.subOsc.frequency.setTargetAtTime(freq * 0.5, t, 0.05);
    this.filter.frequency.setTargetAtTime(500 + speedRatio * 1900, t, 0.08);
    const vol = racing ? 0.028 + throttle * 0.03 + speedRatio * 0.02 : 0;
    this.engineGain.gain.setTargetAtTime(vol, t, 0.09);
  }

  tone(freq, seconds, type = 'sine', volume = 0.12, when = 0) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.05);
  }

  countdownBeep() {
    this.tone(440, 0.16, 'square', 0.07);
  }

  goBeep() {
    this.tone(880, 0.4, 'square', 0.09);
  }

  lapChime() {
    this.tone(660, 0.12, 'sine', 0.08);
    this.tone(990, 0.18, 'sine', 0.08, 0.09);
  }

  scrape(strength) {
    if (!this.started) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.value = 0.05 + strength * 0.09;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.11, i * 0.13));
  }
}
