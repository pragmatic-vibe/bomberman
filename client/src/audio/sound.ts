/**
 * Zero-asset Web Audio synth. Every sound effect is generated procedurally
 * with oscillators, filtered noise, and envelopes — no audio files to load.
 *
 * Browsers only allow audio after a user gesture, so call `unlock()` from a
 * click/keydown handler (App does this on the first interaction).
 */

const STORAGE_KEY = 'pragmatic-bomberman-muted';
const MASTER_VOLUME = 0.85;

interface ToneOptions {
  freq: number;
  start?: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  endFreq?: number;
  attack?: number;
}

interface NoiseOptions {
  start?: number;
  duration: number;
  gain?: number;
  filterType?: BiquadFilterType;
  freq?: number;
  endFreq?: number;
  q?: number;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private _muted = false;

  constructor() {
    try {
      this._muted = window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      this._muted = false;
    }
  }

  get isMuted(): boolean {
    return this._muted;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    try {
      window.localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Storage can be unavailable in private browsing; mute still works in-memory.
    }

    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, now, 0.015);
    }
    if (!muted) this.unlock();
  }

  toggleMuted(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /** Creates/resumes the AudioContext. Must be triggered by a user gesture. */
  unlock(): void {
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // The next user interaction will retry.
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const audioWindow = window as typeof window & { webkitAudioContext?: typeof AudioContext };
    const AudioContextCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!AudioContextCtor) return null;

    try {
      const ctx = new AudioContextCtor();
      const master = ctx.createGain();
      master.gain.value = this._muted ? 0 : MASTER_VOLUME;
      master.connect(ctx.destination);

      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
      this.master = master;
      this.noiseBuffer = buffer;
      return ctx;
    } catch {
      return null;
    }
  }

  private canPlay(): boolean {
    return !this._muted && this.ctx !== null && this.master !== null;
  }

  private tone(options: ToneOptions): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;

    const startTime = ctx.currentTime + (options.start ?? 0);
    const endFreq = options.endFreq ?? options.freq;
    const attack = Math.min(options.attack ?? 0.008, options.duration * 0.45);
    const peak = Math.max(0.0002, options.gain ?? 0.15);

    const osc = ctx.createOscillator();
    osc.type = options.type ?? 'triangle';
    osc.frequency.setValueAtTime(Math.max(20, options.freq), startTime);
    if (options.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + options.duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peak, startTime + Math.max(0.002, attack));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + options.duration);

    osc.connect(gain);
    gain.connect(master);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(startTime);
    osc.stop(startTime + options.duration + 0.04);
  }

  private noise(options: NoiseOptions): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.noiseBuffer) return;

    const startTime = ctx.currentTime + (options.start ?? 0);
    const duration = options.duration;
    const startFreq = Math.max(30, options.freq ?? 1000);
    const endFreq = Math.max(30, options.endFreq ?? startFreq);
    const peak = Math.max(0.0002, options.gain ?? 0.2);

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType ?? 'lowpass';
    filter.Q.value = options.q ?? 0.8;
    filter.frequency.setValueAtTime(startFreq, startTime);
    if (options.endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(startTime);
    source.stop(startTime + duration + 0.05);
  }

  /* ------------------------------------------------------------------ */
  /* Game sound effects                                                  */
  /* ------------------------------------------------------------------ */

  /** Short arcade "bloop" when a bomb is planted. */
  bombDrop(local = true): void {
    if (!this.canPlay()) return;
    const volume = local ? 1 : 0.55;
    this.tone({
      freq: local ? 640 : 540,
      endFreq: 150,
      duration: 0.13,
      type: 'triangle',
      gain: 0.16 * volume,
    });
    this.tone({
      freq: 320,
      endFreq: 110,
      duration: 0.1,
      type: 'sine',
      gain: 0.1 * volume,
      start: 0.01,
    });
    this.noise({ duration: 0.045, gain: 0.05 * volume, filterType: 'highpass', freq: 2400 });
  }

  /** Deep bass explosion rumble with filtered noise and sub-bass thump. */
  explosion(intensity = 1): void {
    if (!this.canPlay()) return;
    const weight = Math.min(1.35, 0.72 + intensity * 0.14);
    const detune = 0.94 + Math.random() * 0.12;

    this.noise({
      duration: 0.78,
      gain: 0.52 * weight,
      filterType: 'lowpass',
      freq: 1500 * detune,
      endFreq: 70,
      q: 0.7,
    });
    this.tone({
      freq: 105 * detune,
      endFreq: 32,
      duration: 0.68,
      type: 'sine',
      gain: 0.58 * weight,
    });
    this.tone({
      freq: 68 * detune,
      endFreq: 26,
      duration: 0.55,
      type: 'triangle',
      gain: 0.28 * weight,
    });
    this.noise({
      duration: 0.16,
      gain: 0.2 * weight,
      filterType: 'bandpass',
      freq: 1100,
      endFreq: 420,
      q: 1.2,
    });
  }

  /** Ascending 4-note chime with a soft octave sparkle. */
  powerUp(): void {
    if (!this.canPlay()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, index) => {
      const start = index * 0.065;
      this.tone({ freq, start, duration: 0.28, type: 'triangle', gain: 0.13 });
      this.tone({ freq: freq * 2, start, duration: 0.2, type: 'sine', gain: 0.035 });
    });
    this.tone({ freq: 1568, start: 0.26, duration: 0.32, type: 'sine', gain: 0.055 });
  }

  /** Descending "wah-wah" when a bomber is eliminated. */
  elimination(): void {
    if (!this.canPlay()) return;
    this.tone({ freq: 440, endFreq: 220, duration: 0.2, type: 'triangle', gain: 0.14 });
    this.tone({ freq: 260, endFreq: 66, duration: 0.55, type: 'sawtooth', gain: 0.11, start: 0.13 });
    this.noise({
      start: 0.1,
      duration: 0.42,
      gain: 0.13,
      filterType: 'lowpass',
      freq: 900,
      endFreq: 160,
    });
  }

  kick(): void {
    if (!this.canPlay()) return;
    this.tone({ freq: 180, endFreq: 55, duration: 0.12, type: 'sine', gain: 0.2 });
    this.noise({ duration: 0.08, gain: 0.13, filterType: 'lowpass', freq: 650, endFreq: 180 });
  }

  blockFall(): void {
    if (!this.canPlay()) return;
    this.tone({ freq: 110, endFreq: 36, duration: 0.34, type: 'sine', gain: 0.36 });
    this.noise({
      duration: 0.32,
      gain: 0.26,
      filterType: 'lowpass',
      freq: 850,
      endFreq: 100,
      q: 0.6,
    });
  }

  /** Bright victory fanfare ending in a sustained major chord. */
  victory(): void {
    if (!this.canPlay()) return;
    const melody = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    melody.forEach((freq, index) => {
      const start = index * 0.115;
      this.tone({ freq, start, duration: 0.3, type: 'triangle', gain: 0.16 });
      this.tone({ freq, start, duration: 0.22, type: 'square', gain: 0.035 });
    });

    const chordStart = 0.64;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq) => {
      this.tone({ freq, start: chordStart, duration: 1.05, type: 'triangle', gain: 0.105, attack: 0.02 });
      this.tone({ freq: freq * 2, start: chordStart, duration: 0.85, type: 'sine', gain: 0.03 });
    });
    this.tone({ freq: 1568, start: chordStart + 0.04, duration: 0.8, type: 'sine', gain: 0.05 });
    this.noise({ start: chordStart, duration: 0.35, gain: 0.035, filterType: 'highpass', freq: 5000 });
  }

  defeat(): void {
    if (!this.canPlay()) return;
    const notes = [392, 329.63, 261.63, 196];
    notes.forEach((freq, index) => {
      this.tone({
        freq,
        start: index * 0.19,
        duration: index === notes.length - 1 ? 0.75 : 0.34,
        type: 'triangle',
        gain: 0.12,
      });
    });
    this.tone({ freq: 98, start: 0.57, duration: 0.8, type: 'sine', gain: 0.12 });
  }
}

export const sound = new SoundEngine();
