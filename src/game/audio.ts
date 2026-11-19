export type SoundEffect =
  | 'jump'
  | 'wallJump'
  | 'land'
  | 'dash'
  | 'attack'
  | 'windowOpen'
  | 'windowClose'
  | 'coopLaunch'
  | 'startToggle'
  | 'hurt'
  | 'cursorGrab'
  | 'drawStroke'
  | 'creatureAwake'
  | 'swordSwing'
  | 'swordPickup';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public play(fx: SoundEffect): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    switch (fx) {
      case 'jump': {
        this.tone(ctx, 'sine', 240 * jitter, 520 * jitter, now, 0.11, 0.11);
        break;
      }
      case 'wallJump': {
        this.tone(ctx, 'triangle', 190 * jitter, 620 * jitter, now, 0.13, 0.13);
        break;
      }
      case 'land': {
        this.tone(ctx, 'sine', 130 * jitter, 65, now, 0.07, 0.08);
        break;
      }
      case 'dash': {
        this.tone(ctx, 'sawtooth', 420 * jitter, 140, now, 0.12, 0.07);
        break;
      }
      case 'attack': {
        this.tone(ctx, 'triangle', 540 * jitter, 170, now, 0.09, 0.11);
        break;
      }
      case 'windowOpen': {
        this.tone(ctx, 'sine', 440, 660, now, 0.09, 0.12);
        this.tone(ctx, 'sine', 660, 880, now + 0.06, 0.11, 0.1);
        break;
      }
      case 'windowClose': {
        this.tone(ctx, 'square', 210, 95, now, 0.07, 0.08);
        this.tone(ctx, 'sine', 520, 260, now + 0.03, 0.13, 0.11);
        break;
      }
      case 'coopLaunch': {
        this.tone(ctx, 'sine', 280, 780, now, 0.16, 0.14);
        this.tone(ctx, 'triangle', 560, 1040, now + 0.05, 0.15, 0.09);
        break;
      }
      case 'startToggle': {
        this.tone(ctx, 'sine', 380, 520, now, 0.08, 0.09);
        break;
      }
      case 'hurt': {
        this.tone(ctx, 'sawtooth', 190, 75, now, 0.16, 0.14);
        this.tone(ctx, 'square', 140, 55, now + 0.03, 0.14, 0.09);
        break;
      }
      case 'cursorGrab': {
        this.tone(ctx, 'triangle', 320 * jitter, 180, now, 0.09, 0.1);
        break;
      }
      case 'drawStroke': {
        this.tone(ctx, 'sine', 640 * jitter, 760 * jitter, now, 0.045, 0.05);
        break;
      }
      case 'creatureAwake': {
        this.tone(ctx, 'sawtooth', 220, 480, now, 0.12, 0.1);
        this.tone(ctx, 'triangle', 480, 320, now + 0.07, 0.14, 0.1);
        break;
      }
      case 'swordSwing': {
        this.tone(ctx, 'triangle', 680 * jitter, 190, now, 0.095, 0.11);
        this.tone(ctx, 'sawtooth', 320 * jitter, 110, now + 0.01, 0.08, 0.05);
        break;
      }
      case 'swordPickup': {
        this.tone(ctx, 'sine', 520, 880, now, 0.09, 0.1);
        this.tone(ctx, 'triangle', 880, 1180, now + 0.06, 0.11, 0.09);
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
