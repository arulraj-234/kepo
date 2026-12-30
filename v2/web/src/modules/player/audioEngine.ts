/**
 * Kepo Web Audio API Engine:
 * - 5-band equalizer (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz)
 * - Spotify-style loudness normalization (DynamicsCompressorNode)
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
  private filters: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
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
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        this.disabled = true;
        return;
      }
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const filters = EQ_BANDS.map((band, idx) => {
        const node = ctx.createBiquadFilter();
        node.type = band.type;
        node.frequency.value = band.freq;
        node.Q.value = band.type === 'peaking' ? 1.1 : 0.7;
        node.gain.value = this.settings.gains[idx] ?? 0;
        return node;
      });
      const compressor = ctx.createDynamicsCompressor();
      // Subtle Spotify-style loudness normalization (gentler dynamic peaks)
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.8;

      // Chain: source -> filters -> (compressor if normalized) -> analyser -> destination
      this.ctx = ctx;
      this.source = source;
      this.filters = filters;
      this.compressor = compressor;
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
    if (!this.source || !this.ctx || !this.analyser || !this.compressor) return;
    try {
      this.source.disconnect();
      this.filters.forEach((f) => f.disconnect());
      this.compressor.disconnect();
      this.analyser.disconnect();

      let current: AudioNode = this.source;
      for (const f of this.filters) {
        current.connect(f);
        current = f;
      }
      if (this.settings.normalize) {
        current.connect(this.compressor);
        current = this.compressor;
      }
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
    if (this.ctx && this.filters.length === 5) {
      const now = this.ctx.currentTime;
      next.gains.forEach((g, idx) => {
        this.filters[idx].gain.setTargetAtTime(g, now, 0.02);
      });
      this.rewire();
    }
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
