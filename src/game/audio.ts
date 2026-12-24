/**
 * Procedural Web Audio synthesizer for vehicle engine hum, electric whir,
 * tire screech, twin-tone horn, collision impacts, and route completion chimes.
 */
export class DrivingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic drone
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.connect(this.masterGain);

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineGain.connect(filter);

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 58;
      this.engineOsc.connect(this.engineGain);
      this.engineOsc.start();

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 29;
      this.engineSubOsc.connect(this.engineGain);
      this.engineSubOsc.start();

      // Filtered noise buffer for tire screech / handbrake slide
      const bufferSize = this.ctx.sampleRate * 1.5;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;

      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1800;
      screechFilter.Q.value = 3.2;

      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      whiteNoise.connect(screechFilter);
      screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      whiteNoise.start();

      this.unlocked = true;
    } catch {
      // Audio unavailable (e.g., restricted headless context)
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.04);
    }
  }

  public update(
    playing: boolean,
    speedKmh: number,
    rpmRatio: number,
    isElectric: boolean,
    screechIntensity: number
  ): void {
    if (!this.unlocked || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.screechGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!playing || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    if (isElectric) {
      this.engineOsc.type = 'sine';
      const freq = 140 + Math.min(1, speedKmh / 180) * 440;
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.03 + Math.min(0.09, speedKmh * 0.0005), now, 0.06);
    } else {
      this.engineOsc.type = 'sawtooth';
      const base = 46 + rpmRatio * 145;
      this.engineOsc.frequency.setTargetAtTime(base, now, 0.05);
      this.engineSubOsc.frequency.setTargetAtTime(base * 0.5, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.08 + rpmRatio * 0.14, now, 0.05);
    }

    this.screechGain.gain.setTargetAtTime(screechIntensity * 0.14, now, 0.04);
  }

  public playHorn(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
      gain.gain.setValueAtTime(0.18, now + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  public playCollision(intensity: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    gain.gain.setValueAtTime(Math.min(0.55, 0.18 + intensity * 0.4), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playFinishFanfare(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = now + i * 0.1;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore close errors
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
