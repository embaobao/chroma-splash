/** 用 WebAudio 程序化合成街机音效，避免引入任何外部音频素材。 */
export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private enabled = true;

  unlock(): void {
    if (!this.enabled) return;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gain: number, slide = 0): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), now + duration);
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  shoot(): void {
    this.tone(420, 0.09, 'square', 0.035, 260);
  }

  pop(): void {
    this.tone(620, 0.16, 'triangle', 0.07, -380);
  }

  jump(): void {
    this.tone(300, 0.18, 'sine', 0.06, 420);
  }

  swap(): void {
    this.tone(760, 0.12, 'sine', 0.05, 240);
  }

  special(): void {
    this.tone(180, 0.45, 'sawtooth', 0.055, 640);
  }

  ui(): void {
    this.tone(880, 0.05, 'sine', 0.025, 120);
  }

  countdown(final = false): void {
    this.tone(final ? 1040 : 520, final ? 0.3 : 0.12, 'square', 0.05, final ? 260 : 0);
  }

  levelUp(): void {
    this.tone(520, 0.12, 'sine', 0.05, 180);
    window.setTimeout(() => this.tone(780, 0.28, 'sine', 0.05, 260), 110);
  }

  dryFire(): void {
    this.tone(160, 0.07, 'square', 0.02, -60);
  }
}
