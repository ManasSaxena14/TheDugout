// Sound for the auction room. A preset may ship its own sale music (presets/<id>/sold.mp3, kept
// out of the repository); otherwise a short original fanfare is synthesised: gavel strike, crowd
// swell and a rising brass chord. Browsers only allow audio after a click, so it starts muted.

// Seconds from the sale to the gavel meeting the block; the sale overlay strikes at the same moment
export const STRIKE = 0.22;

// The ringing of a hardwood gavel: [pitch, sharpness, decay in seconds, level]
const WOOD: [number, number, number, number][] = [
  [620, 9, 0.11, 0.9],
  [1350, 12, 0.08, 0.55],
  [2550, 14, 0.05, 0.35],
];

export class RoomSound {
  private context: AudioContext | null = null;
  private custom: HTMLAudioElement | null = null;
  enabled = false;

  // On from the moment the room opens. A browser keeps audio suspended until the first tap or key
  // press on the page, so this never waits for it; unlock() resumes it then.
  async enable(presetId: string | null): Promise<void> {
    this.context ??= new AudioContext();
    this.enabled = true;
    void this.context.resume().catch(() => undefined);
    if (presetId && !this.custom) {
      const url = `/presets/${presetId}/sold.mp3`;
      try {
        const response = await fetch(url, { method: 'HEAD' });
        const type = response.headers.get('content-type') ?? '';
        if (response.ok && type.startsWith('audio')) {
          this.custom = new Audio(url);
          this.custom.preload = 'auto';
        }
      } catch {
        // No custom track; the synthesised fanfare plays instead
      }
    }
  }

  unlock(): void {
    if (this.enabled && this.context?.state === 'suspended') void this.context.resume();
  }

  disable(): void {
    this.enabled = false;
    this.custom?.pause();
  }

  // The gavel swings for STRIKE seconds before it meets the block, in step with the sale overlay.
  // A record sale gets a longer roar and a second, higher chord.
  sold(record = false): void {
    if (!this.enabled) return;
    const ctx = this.context;
    if (this.custom) {
      this.custom.currentTime = 0;
      void this.custom.play().catch(() => undefined);
      if (ctx) this.gavel(ctx.currentTime + STRIKE);
      return;
    }
    if (!ctx) return;
    const t = ctx.currentTime;
    this.swing(t, STRIKE);
    const hit = t + STRIKE;
    this.gavel(hit);
    this.crowd(hit + 0.04, record ? 2.6 : 1.6, record ? 0.3 : 0.22);
    // Major chord, root then third, fifth and octave, like a stadium horn
    [261.63, 329.63, 392, 523.25].forEach((frequency, i) =>
      this.brass(hit + 0.1 + i * 0.07, frequency, 0.9),
    );
    if (record) {
      // Up a fourth and held, so the room hears that this one was different
      [349.23, 440, 523.25, 698.46].forEach((frequency, i) =>
        this.brass(hit + 0.75 + i * 0.05, frequency, 1.3),
      );
      this.gavel(hit + 0.75, 0.6);
    }
  }

  // Nobody bid: the gavel taps once, softly, and two falling notes say it is over
  unsold(): void {
    if (!this.enabled || !this.context) return;
    const t = this.context.currentTime;
    this.gavel(t + 0.3, 0.45);
    this.tone(t + 0.42, 311.13, 0.32, 'triangle', 0.12);
    this.tone(t + 0.66, 233.08, 0.6, 'triangle', 0.12, 220);
  }

  bid(): void {
    if (!this.enabled || !this.context) return;
    this.tone(this.context.currentTime, 880, 0.07, 'triangle', 0.12);
  }

  tick(): void {
    if (!this.enabled || !this.context) return;
    this.tone(this.context.currentTime, 1320, 0.04, 'square', 0.05);
  }

  // Hardwood on a sound block: a hard click, the knock of the wood ringing at a few pitches that
  // die away within a tenth of a second, and the thump of the block underneath
  private gavel(t: number, level = 1): void {
    const ctx = this.context!;
    const click = this.noise(0.012);
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 3000;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.5 * level, t);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
    click.connect(high).connect(clickGain).connect(ctx.destination);
    click.start(t);

    for (const [frequency, q, decay, gain] of WOOD) {
      const knock = this.noise(decay);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = frequency;
      band.Q.value = q;
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(gain * level, t);
      amp.gain.exponentialRampToValueAtTime(0.001, t + decay);
      knock.connect(band).connect(amp).connect(ctx.destination);
      knock.start(t);
    }

    this.tone(t, 150, 0.16, 'sine', 0.85 * level, 62);
    this.tone(t, 420, 0.06, 'triangle', 0.25 * level, 300);
  }

  // Air moving as the gavel comes down
  private swing(t: number, length: number): void {
    const ctx = this.context!;
    const air = this.noise(length);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(400, t);
    band.frequency.exponentialRampToValueAtTime(2400, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + length * 0.9);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    air.connect(band).connect(gain).connect(ctx.destination);
    air.start(t);
  }

  private crowd(t: number, length: number, peak: number): void {
    const ctx = this.context!;
    const noise = this.noise(length);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(500, t);
    filter.frequency.linearRampToValueAtTime(1600, t + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
  }

  private brass(t: number, frequency: number, length: number): void {
    const ctx = this.context!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, t);
    filter.frequency.exponentialRampToValueAtTime(3200, t + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.09, t + 0.04);
    gain.gain.setValueAtTime(0.09, t + length * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    filter.connect(gain).connect(ctx.destination);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + length);
    }
  }

  private tone(
    t: number,
    frequency: number,
    length: number,
    type: OscillatorType,
    level: number,
    endFrequency?: number,
  ): void {
    const ctx = this.context!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    if (endFrequency) osc.frequency.exponentialRampToValueAtTime(endFrequency, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private noise(length: number): AudioBufferSourceNode {
    const ctx = this.context!;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    return source;
  }
}
