import type { VisualEvent } from '../sim/types';

export class TacticalAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private lastLaserTime = 0;
  private lastExplosionTime = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMuted(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlock();
      this.playUiClick(740);
    }
    return this.muted;
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playUiClick(freq = 640): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.35, now + 0.03);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playCancelClick(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.09);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playSonarPing(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(1060, now + 0.22);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.025, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playBuildComplete(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, start);

      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.055, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  public playUnitReady(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const start = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.075, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.12);
    });
  }

  public playLowPowerAlarm(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i += 1) {
      const start = now + i * 0.24;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, start);
      osc.frequency.linearRampToValueAtTime(155, start + 0.2);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, start);

      gain.gain.setValueAtTime(0.085, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.21);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.22);
    }
  }

  public playLaserBurst(intensity = 1): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastLaserTime < 0.09) return;
    this.lastLaserTime = now;

    const shots = Math.min(3, Math.max(1, Math.round(intensity * 1.5)));
    for (let i = 0; i < shots; i += 1) {
      const start = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const baseFreq = 920 + Math.random() * 480;
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(220, start + 0.055);

      gain.gain.setValueAtTime(0.035, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.065);
    }
  }

  public playExplosion(intensity = 1): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - this.lastExplosionTime < 0.06) return;
    this.lastExplosionTime = now;

    const duration = Math.min(0.85, 0.35 * Math.max(0.7, intensity));

    // Filtered noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + duration);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(Math.min(0.22, 0.14 * intensity), now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);

    // Sub punch
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + duration * 0.7);
    subGain.gain.setValueAtTime(0.14, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.75);

    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + duration * 0.8);
  }

  public playAirstrike(): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // Jet flyover swoosh
    const jet = ctx.createBufferSource();
    jet.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.5, now);
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(260, now + 0.65);

    const jetGain = ctx.createGain();
    jetGain.gain.setValueAtTime(0.001, now);
    jetGain.gain.linearRampToValueAtTime(0.14, now + 0.15);
    jetGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

    jet.connect(bp);
    bp.connect(jetGain);
    jetGain.connect(ctx.destination);
    jet.start(now);
    jet.stop(now + 0.72);

    // Delayed ordnance impact
    setTimeout(() => {
      this.playExplosion(1.6);
    }, 170);
  }

  public playCapture(isPlayer: boolean): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = isPlayer ? [440, 554.37, 659.25, 880] : [330, 260, 196];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isPlayer ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }

  public playRadioSquelch(opening: boolean): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // Short filtered radio static burst
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(3.2, now);
    bp.frequency.setValueAtTime(opening ? 2200 : 1650, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.06, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.07);

    // Classic military PTT carrier chirp
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(opening ? 980 : 720, now + 0.025);
    osc.frequency.exponentialRampToValueAtTime(opening ? 1320 : 540, now + 0.065);
    oGain.gain.setValueAtTime(0.045, now + 0.025);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now + 0.025);
    osc.stop(now + 0.08);
  }

  public playTurretBurst(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      const start = now + i * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(620 + (i % 2) * 90, start);
      osc.frequency.exponentialRampToValueAtTime(190, start + 0.035);
      gain.gain.setValueAtTime(0.042, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.045);
    }
  }

  public playObeliskBeam(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // High-voltage capacitor charge whine
    const charge = ctx.createOscillator();
    const chargeGain = ctx.createGain();
    charge.type = 'sine';
    charge.frequency.setValueAtTime(420, now);
    charge.frequency.exponentialRampToValueAtTime(2100, now + 0.16);
    chargeGain.gain.setValueAtTime(0.008, now);
    chargeGain.gain.linearRampToValueAtTime(0.065, now + 0.15);
    chargeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    charge.connect(chargeGain);
    chargeGain.connect(ctx.destination);
    charge.start(now);
    charge.stop(now + 0.19);

    // Searing laser discharge snap
    const snapStart = now + 0.14;
    const beam = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const beamGain = ctx.createGain();
    beam.type = 'sawtooth';
    beam.frequency.setValueAtTime(1650, snapStart);
    beam.frequency.exponentialRampToValueAtTime(140, snapStart + 0.22);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, snapStart);
    filter.Q.setValueAtTime(1.8, snapStart);
    beamGain.gain.setValueAtTime(0.11, snapStart);
    beamGain.gain.exponentialRampToValueAtTime(0.001, snapStart + 0.24);
    beam.connect(filter);
    filter.connect(beamGain);
    beamGain.connect(ctx.destination);
    beam.start(snapStart);
    beam.stop(snapStart + 0.25);
  }

  public playIonCannon(): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // Deep orbital harmonic hum building up
    const hum = ctx.createOscillator();
    const humFilter = ctx.createBiquadFilter();
    const humGain = ctx.createGain();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(62, now);
    hum.frequency.exponentialRampToValueAtTime(138, now + 0.32);
    hum.frequency.exponentialRampToValueAtTime(34, now + 1.15);
    humFilter.type = 'lowpass';
    humFilter.frequency.setValueAtTime(420, now);
    humFilter.frequency.exponentialRampToValueAtTime(1400, now + 0.3);
    humFilter.frequency.exponentialRampToValueAtTime(120, now + 1.15);
    humGain.gain.setValueAtTime(0.01, now);
    humGain.gain.linearRampToValueAtTime(0.15, now + 0.28);
    humGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    hum.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(ctx.destination);
    hum.start(now);
    hum.stop(now + 1.25);

    // Bass-drop detonation + plasma roar
    const dropStart = now + 0.24;
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, dropStart);
    sub.frequency.exponentialRampToValueAtTime(24, dropStart + 0.85);
    subGain.gain.setValueAtTime(0.24, dropStart);
    subGain.gain.exponentialRampToValueAtTime(0.001, dropStart + 0.9);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(dropStart);
    sub.stop(dropStart + 0.92);

    const roar = ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, dropStart);
    lp.frequency.exponentialRampToValueAtTime(180, dropStart + 0.95);
    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.18, dropStart);
    roarGain.gain.exponentialRampToValueAtTime(0.001, dropStart + 1.0);
    roar.connect(lp);
    lp.connect(roarGain);
    roarGain.connect(ctx.destination);
    roar.start(dropStart);
    roar.stop(dropStart + 1.05);
  }

  public handleVisualEvent(event: VisualEvent): void {
    switch (event.type) {
      case 'LASER':
        this.playLaserBurst(event.intensity ?? 1);
        break;
      case 'COMBAT_HIT':
        if (event.unitType === 'LIGHT_TANK') {
          this.playExplosion(0.65);
        }
        break;
      case 'DEFENSE_FIRE':
        if (event.defenseType === 'LASER_OBELISK') {
          this.playObeliskBeam();
        } else {
          this.playTurretBurst();
        }
        break;
      case 'AIRSTRIKE':
        this.playAirstrike();
        break;
      case 'ION_CANNON':
        this.playIonCannon();
        break;
      case 'EXPLOSION':
        this.playExplosion(event.intensity ?? 1);
        break;
      case 'BUILD_COMPLETE':
        this.playBuildComplete();
        break;
      case 'UNIT_READY':
        this.playUnitReady();
        break;
      case 'LOW_POWER_ALERT':
        this.playLowPowerAlarm();
        break;
      case 'SECTOR_CAPTURED':
        this.playCapture(event.faction === 'PLAYER');
        break;
      case 'DEPLOY':
        this.playUiClick(520);
        break;
    }
  }
}
