// Procedural WWI Sound Effects Engine (Web Audio API with Master Compressor)
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.out = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastMgTime = 0;
    this.lastRifleTime = 0;
    this.lastExpTime = 0;
    this.lastWhistleTime = 0;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this._createNoiseBuffer();

      // Master DynamicsCompressor prevents audio clipping during heavy salvos + MG fire
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.16;

      const master = this.ctx.createGain();
      master.gain.value = 0.85;
      comp.connect(master).connect(this.ctx.destination);
      this.out = comp;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playCannonFire() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.3);
    oscGain.gain.setValueAtTime(0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(oscGain).connect(this.out);
    osc.start(now);
    osc.stop(now + 0.36);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.38);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.35, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    noise.connect(filter).connect(nGain).connect(this.out);
    noise.start(now);
    noise.stop(now + 0.42);
  }

  playShellWhistle(duration = 0.55) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhistleTime < 0.14) return;
    this.lastWhistleTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1020, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.048, now + duration * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain).connect(this.out);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playExplosion(type = 'he') {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    if (now - this.lastExpTime < 0.05) return;
    this.lastExpTime = now;

    const isHeavy = type === 'siege';
    const dur = isHeavy ? 1.0 : 0.75;
    const startFreq = isHeavy ? 88 : 112;

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + dur * 0.75);
    oscGain.gain.setValueAtTime(isHeavy ? 0.5 : 0.36, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.78);
    osc.connect(oscGain).connect(this.out);
    osc.start(now);
    osc.stop(now + dur * 0.82);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(880, now);
    filter.frequency.exponentialRampToValueAtTime(100, now + dur);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(isHeavy ? 0.44 : 0.32, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter).connect(nGain).connect(this.out);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  playWhistle(isAlly = true) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAlly ? 2480 : 1860, now);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(34, now);
    lfoGain.gain.setValueAtTime(155, now);
    lfo.connect(lfoGain).connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.1, now + 0.05);
    gain.gain.setValueAtTime(0.1, now + 0.42);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

    osc.connect(gain).connect(this.out);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.65);
    lfo.stop(now + 0.65);
  }

  playRifleShot() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    if (now - this.lastRifleTime < 0.09) return;
    this.lastRifleTime = now;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200 + Math.random() * 600, now);
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.036, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    noise.connect(filter).connect(gain).connect(this.out);
    noise.start(now);
    noise.stop(now + 0.05);
  }

  playMgBurst() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    if (now - this.lastMgTime < 0.07) return;
    this.lastMgTime = now;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    noise.connect(filter).connect(gain).connect(this.out);
    noise.start(now);
    noise.stop(now + 0.045);
  }

  playBreakthrough(isAlly = true) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const notes = isAlly ? [392, 523.25, 659.25, 783.99] : [311.13, 277.18, 233.08, 196];
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      const t = now + idx * 0.1;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.07, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(filter).connect(gain).connect(this.out);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  playUpgrade() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(this.out);
    osc.start(now);
    osc.stop(now + 0.16);
  }
}

window.soundEngine = new SoundEngine();
