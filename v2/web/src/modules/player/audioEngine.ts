/**
 * Kepo Web Audio API Engine:
 * - Automatic negative preamp headroom (prevents digital clipping when boosting EQ bands)
 * - 5-band equalizer (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz)
 * - Gentle loudness normalization (DynamicsCompressorNode tuned for acoustic dynamics)
 * - Transparent safety limiter when EQ boosts are active with normalization off
 * - Clean bypass of filter/compressor nodes when EQ is flat and normalization is off
 * - AudioContext({ latencyHint: 'playback' }) for glitch-free listening
 * - Real-time AnalyserNode for live spectrum visualizers
 * Persists user preferences in localStorage.
 */

export const EQ_BANDS = [
  { freq: 60, label: '60', type: 'lowshelf' as BiquadFilterType },
  { freq: 230, label: '230', type: 'peaking' as BiquadFilterType },
  { freq: 910, label: '910', type: 'peaking' as BiquadFilterType },
  { freq: 3600, label: '3.6k', type: 'peaking' as BiquadFilterType },
  { freq: 14000, label: '14k', type: 'highshelf' as BiquadFilterType },
] as const;

export type EqPresetName =
  | 'flat'
  | 'bass_boost'
  | 'vocal'
  | 'electronic'
  | 'rock'
  | 'late_night'
  | 'acoustic'
  | 'custom';

export const EQ_PRESETS: Record<Exclude<EqPresetName, 'custom'>, { label: string; gains: number[] }> = {
  flat: { label: 'Flat', gains: [0, 0, 0, 0, 0] },
  bass_boost: { label: 'Bass Boost', gains: [6, 4, 0, 0, 1] },
  vocal: { label: 'Vocal', gains: [-2, 1, 4, 3, 1] },
  electronic: { label: 'Electronic', gains: [5, 2, -1, 3, 4] },
  rock: { label: 'Rock', gains: [4, 2, -1, 3, 4] },
  late_night: { label: 'Late Night', gains: [3, 2, 0, -1, -2] },
  acoustic: { label: 'Acoustic', gains: [2, 1, 2, 2, 3] },
};

const STORAGE_KEY = 'kepo_audio_eq_v1';

export interface EqSettings {
  preset: EqPresetName;
  gains: number[]; // 5 numbers in [-12, 12] dB
  normalize: boolean;
}

export interface AudioDiagnostics {
  sampleRate: number | null;
  preampDb: number;
  bypassed: boolean;
  normalize: boolean;
  state: AudioContextState | 'inactive';
  latencyHint: string;
}

/**
 * Pure helper: computes negative preamp gain in dB to protect headroom
 * against digital clipping whenever any EQ band has positive boost.
 */
export function computePreampDb(gains: readonly number[]): number {
  const maxBoost = gains.reduce((max, g) => (g > max ? g : max), 0);
  if (maxBoost <= 0) return 0;
  return -Math.min(12, Math.round(maxBoost * 10) / 10);
}

export function isEqFlat(gains: readonly number[]): boolean {
  return gains.every((g) => Math.abs(g) < 0.01);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function loadEqSettings(): EqSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { preset: 'flat', gains: [0, 0, 0, 0, 0], normalize: true };
    const parsed = JSON.parse(raw) as Partial<EqSettings>;
    const gains =
      Array.isArray(parsed.gains) && parsed.gains.length === 5
        ? parsed.gains.map((g) => Math.max(-12, Math.min(12, Number(g) || 0)))
        : [0, 0, 0, 0, 0];
    const preset: EqPresetName =
      parsed.preset && (parsed.preset === 'custom' || parsed.preset in EQ_PRESETS) ? parsed.preset : 'flat';
    return { preset, gains, normalize: parsed.normalize !== false };
  } catch {
    return { preset: 'flat', gains: [0, 0, 0, 0, 0], normalize: true };
  }
}

export function saveEqSettings(settings: EqSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

class KepoAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private preamp: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private attachedEl: HTMLAudioElement | null = null;
  private settings: EqSettings = loadEqSettings();
  private disabled = false;

  attach(audio: HTMLAudioElement): void {
    if (this.disabled || this.attachedEl === audio) {
      if (this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        this.disabled = true;
        return;
      }
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }
      const source = ctx.createMediaElementSource(audio);

      const preamp = ctx.createGain();
      preamp.gain.value = dbToLinear(computePreampDb(this.settings.gains));

      const filters = EQ_BANDS.map((band, idx) => {
        const node = ctx.createBiquadFilter();
        node.type = band.type;
        node.frequency.value = band.freq;
        node.Q.value = band.type === 'peaking' ? 1.0 : 0.707;
        node.gain.value = this.settings.gains[idx] ?? 0;
        return node;
      });

      // Gentler loudness normalization to preserve acoustic/classical dynamics
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 24;
      compressor.ratio.value = 2;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.22;

      // Transparent peak limiter at -0.5 dBFS when EQ boosts are active without normalization
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -0.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.8;

      this.ctx = ctx;
      this.source = source;
      this.preamp = preamp;
      this.filters = filters;
      this.compressor = compressor;
      this.limiter = limiter;
      this.analyser = analyser;
      this.attachedEl = audio;
      this.rewire();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      this.disabled = true;
    }
  }

  private rewire(): void {
    if (!this.source || !this.preamp || !this.ctx || !this.analyser || !this.compressor || !this.limiter) return;
    try {
      this.source.disconnect();
      this.preamp.disconnect();
      this.filters.forEach((f) => f.disconnect());
      this.compressor.disconnect();
      this.limiter.disconnect();
      this.analyser.disconnect();

      const flat = isEqFlat(this.settings.gains);
      let current: AudioNode = this.source;

      if (!flat || this.settings.normalize) {
        if (!flat) {
          current.connect(this.preamp);
          current = this.preamp;
          for (const f of this.filters) {
            current.connect(f);
            current = f;
          }
        }
        if (this.settings.normalize) {
          current.connect(this.compressor);
          current = this.compressor;
        } else if (!flat && computePreampDb(this.settings.gains) < 0) {
          current.connect(this.limiter);
          current = this.limiter;
        }
      }

      // Clean bypass when flat & normalize=false: source -> analyser -> destination
      current.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    } catch {
      // ignore graph disconnect edge cases
    }
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  getSettings(): EqSettings {
    return this.settings;
  }

  updateSettings(next: EqSettings): void {
    this.settings = next;
    saveEqSettings(next);
    if (this.ctx && this.preamp && this.filters.length === 5) {
      const now = this.ctx.currentTime;
      const preampLinear = dbToLinear(computePreampDb(next.gains));
      this.preamp.gain.setTargetAtTime(preampLinear, now, 0.02);
      next.gains.forEach((g, idx) => {
        this.filters[idx].gain.setTargetAtTime(g, now, 0.02);
      });
      this.rewire();
    }
  }

  getDiagnostics(): AudioDiagnostics {
    const flat = isEqFlat(this.settings.gains);
    return {
      sampleRate: this.ctx?.sampleRate ?? null,
      preampDb: computePreampDb(this.settings.gains),
      bypassed: flat && !this.settings.normalize,
      normalize: this.settings.normalize,
      state: this.ctx ? this.ctx.state : 'inactive',
      latencyHint: 'playback',
    };
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  isActive(): boolean {
    return Boolean(this.analyser && this.ctx && this.ctx.state === 'running');
  }
}

export const audioEngine = new KepoAudioEngine();
