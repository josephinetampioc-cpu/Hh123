export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.78;
  private timeScale = 1.0;
  private lastThudTime = 0;
  private lastStepTime = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.filterNode = this.ctx.createBiquadFilter();
        this.filterNode.type = 'lowpass';
        this.filterNode.frequency.value = 18000;
        this.filterNode.Q.value = 0.7;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;

        this.filterNode.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        // Create 1.5s reusable white noise buffer
        const len = Math.floor(this.ctx.sampleRate * 1.5);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.2, Math.min(1.0, scale));
    if (this.filterNode && this.ctx) {
      // Bullet time muffled lowpass sweep
      const freq = this.timeScale < 0.7 ? 1800 + this.timeScale * 2600 : 18000;
      this.filterNode.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.08);
    }
  }

  private ready(): boolean {
    return !this.muted && this.ctx !== null && this.filterNode !== null && this.noiseBuffer !== null && this.ctx.state === 'running';
  }

  private pitchFactor(): number {
    return 0.62 + this.timeScale * 0.38;
  }

  public playPistol(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();

    // Sharp transient crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 * pf, now);
    bp.Q.value = 0.85;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.62, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14 / pf);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.18 / pf);

    // Body punch
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(42 * pf, now + 0.095 / pf);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.55, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11 / pf);
    osc.connect(oGain);
    oGain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.13 / pf);

    // Distant courtyard echo tail
    const tail = this.ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const tLp = this.ctx.createBiquadFilter();
    tLp.type = 'lowpass';
    tLp.frequency.value = 620 * pf;
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(0.11, now + 0.03);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42 / pf);
    tail.connect(tLp);
    tLp.connect(tGain);
    tGain.connect(this.filterNode);
    tail.start(now + 0.02);
    tail.stop(now + 0.45 / pf);
  }

  public playShotgun(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();

    // Wide roaring blast
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3400 * pf, now);
    lp.frequency.exponentialRampToValueAtTime(320 * pf, now + 0.38 / pf);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.92, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44 / pf);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.48 / pf);

    // Heavy sub kick
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(28 * pf, now + 0.24 / pf);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.85, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26 / pf);
    osc.connect(oGain);
    oGain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.3 / pf);

    // Delayed pump rack "chk-chk"
    const rackDelay = 0.28 / pf;
    for (let i = 0; i < 2; i++) {
      const t = now + rackDelay + i * (0.095 / pf);
      const rNoise = this.ctx.createBufferSource();
      rNoise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (i === 0 ? 2200 : 1750) * pf;
      bp.Q.value = 4.2;
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(0.22, t);
      rGain.gain.exponentialRampToValueAtTime(0.001, t + 0.055 / pf);
      rNoise.connect(bp);
      bp.connect(rGain);
      rGain.connect(this.filterNode);
      rNoise.start(t);
      rNoise.stop(t + 0.07 / pf);
    }
  }

  public playSMG(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor() * (0.94 + Math.random() * 0.12);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1950 * pf;
    bp.Q.value = 1.1;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075 / pf);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.09 / pf);

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(175 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(58 * pf, now + 0.055 / pf);
    const oLp = this.ctx.createBiquadFilter();
    oLp.type = 'lowpass';
    oLp.frequency.value = 700 * pf;
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.24, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06 / pf);
    osc.connect(oLp);
    oLp.connect(oGain);
    oGain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.07 / pf);
  }

  public playKnifeSwing(heavy = false): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();
    const dur = (heavy ? 0.19 : 0.14) / pf;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.4;
    bp.frequency.setValueAtTime((heavy ? 650 : 1200) * pf, now);
    bp.frequency.exponentialRampToValueAtTime((heavy ? 2400 : 3800) * pf, now + dur * 0.45);
    bp.frequency.exponentialRampToValueAtTime(420 * pf, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.34 : 0.24, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  public playFleshHit(heavy = false): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor() * (0.9 + Math.random() * 0.2);

    // Wet low thwack
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime((heavy ? 185 : 230) * pf, now);
    osc.frequency.exponentialRampToValueAtTime(52 * pf, now + 0.09 / pf);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(heavy ? 0.55 : 0.38, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1 / pf);
    osc.connect(oGain);
    oGain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.12 / pf);

    // Wet squelch / arterial hiss
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((heavy ? 900 : 1250) * pf, now);
    bp.frequency.exponentialRampToValueAtTime(420 * pf, now + (heavy ? 0.19 : 0.12) / pf);
    bp.Q.value = 1.8;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(heavy ? 0.44 : 0.26, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.21 : 0.13) / pf);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.23 / pf);
  }

  public playSever(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();

    // Bone snap crack
    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400 * pf, now);
    bp.Q.value = 3.2;
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.7, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085 / pf);
    snap.connect(bp);
    bp.connect(sGain);
    sGain.connect(this.filterNode);
    snap.start(now);
    snap.stop(now + 0.1 / pf);

    // Visceral tear tail
    const tear = this.ctx.createBufferSource();
    tear.buffer = this.noiseBuffer;
    const tBp = this.ctx.createBiquadFilter();
    tBp.type = 'bandpass';
    tBp.frequency.setValueAtTime(750 * pf, now + 0.02);
    tBp.frequency.exponentialRampToValueAtTime(240 * pf, now + 0.34 / pf);
    tBp.Q.value = 1.6;
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(0.55, now + 0.02);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36 / pf);
    tear.connect(tBp);
    tBp.connect(tGain);
    tGain.connect(this.filterNode);
    tear.start(now + 0.015);
    tear.stop(now + 0.38 / pf);
  }

  public playConcreteHit(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor() * (0.9 + Math.random() * 0.25);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600 * pf;
    bp.Q.value = 2.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07 / pf);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.08 / pf);
  }

  public playBodyThud(intensity = 0.5): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThudTime < 0.085) return;
    this.lastThudTime = now;

    const amp = Math.min(1, Math.max(0.1, intensity));
    const pf = this.pitchFactor() * (0.88 + Math.random() * 0.22);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(34 * pf, now + 0.12 / pf);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.36 * amp, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14 / pf);
    osc.connect(oGain);
    oGain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.16 / pf);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340 * pf;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * amp, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11 / pf);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.13 / pf);
  }

  public playStumbleStep(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStepTime < 0.13) return;
    this.lastStepTime = now;

    const pf = this.pitchFactor() * (0.92 + Math.random() * 0.18);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620 * pf;
    bp.Q.value = 1.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055 / pf);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.filterNode);
    noise.start(now);
    noise.stop(now + 0.065 / pf);
  }

  public playShove(): void {
    if (!this.ready() || !this.ctx || !this.filterNode || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(48 * pf, now + 0.18 / pf);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2 / pf);
    osc.connect(gain);
    gain.connect(this.filterNode);
    osc.start(now);
    osc.stop(now + 0.22 / pf);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
