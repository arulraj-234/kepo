import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  EQ_BANDS,
  EQ_PRESETS,
  audioEngine,
  type EqPresetName,
  type EqSettings,
} from './audioEngine';

function SpectrumCanvas({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = new Uint8Array(new ArrayBuffer(32));
    let raf = 0;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const hasAudio = active && audioEngine.getFrequencyData(data);
      const bars = 24;
      const gap = 3;
      const barW = (w - gap * (bars - 1)) / bars;

      for (let i = 0; i < bars; i++) {
        const val = hasAudio ? data[i] / 255 : 0.08;
        const barH = Math.max(3, val * h);
        const x = i * (barW + gap);
        const y = h - barH;
        ctx.fillStyle = hasAudio
          ? `rgba(255, 255, 255, ${0.28 + val * 0.68})`
          : 'rgba(255, 255, 255, 0.14)';
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 2);
        ctx.fill();
      }
      if (active) {
        raf = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={52}
      className="w-full h-[52px] rounded-xl bg-black/35 border border-white/[0.06] px-2 py-1"
      aria-hidden="true"
    />
  );
}

export function EqualizerModal({
  open,
  isPlaying,
  onClose,
}: {
  open: boolean;
  isPlaying: boolean;
  onClose: () => void;
}) {
  const [eq, setEq] = useState<EqSettings>(() => audioEngine.getSettings());
  const diagnostics = audioEngine.getDiagnostics();

  useEffect(() => {
    if (!open) return;
    setEq(audioEngine.getSettings());
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const applyPreset = (preset: Exclude<EqPresetName, 'custom'>) => {
    const next: EqSettings = { ...eq, preset, gains: [...EQ_PRESETS[preset].gains] };
    setEq(next);
    audioEngine.updateSettings(next);
  };

  const setBand = (index: number, value: number) => {
    const gains = [...eq.gains];
    gains[index] = value;
    const next: EqSettings = { ...eq, preset: 'custom', gains };
    setEq(next);
    audioEngine.updateSettings(next);
  };

  const toggleNormalize = () => {
    const next: EqSettings = { ...eq, normalize: !eq.normalize };
    setEq(next);
    audioEngine.updateSettings(next);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kepo-eq-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 1.25rem)' }}
        className="animate-sheet-up sm:animate-pop-in w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#141418]/98 border-t sm:border border-white/[0.12] p-5 sm:p-6 sm:!pb-6 shadow-2xl space-y-5"
      >
        <div className="mx-auto w-10 h-1 rounded-full bg-white/25 sm:hidden -mt-1" />
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
              <SlidersHorizontal className="w-4 h-4 text-white" />
            </span>
            <div>
              <h2 id="kepo-eq-title" className="text-base font-bold text-white leading-tight">
                Audio &amp; Equalizer
              </h2>
              <p className="text-[11px] text-brand-muted">5-band studio EQ · live processing</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close equalizer"
            className="p-1.5 rounded-full text-brand-muted hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <SpectrumCanvas active={open && isPlaying} />

        {/* Preset Chips */}
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(EQ_PRESETS) as Exclude<EqPresetName, 'custom'>[]).map((key) => {
            const active = eq.preset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'bg-white text-black' : 'bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'
                }`}
              >
                {EQ_PRESETS[key].label}
              </button>
            );
          })}
        </div>

        {/* 5-Band EQ Sliders */}
        <div className="space-y-2.5 pt-1">
          {EQ_BANDS.map((band, idx) => {
            const val = eq.gains[idx] ?? 0;
            const pct = ((val + 12) / 24) * 100;
            return (
              <div key={band.freq} className="grid grid-cols-[44px_1fr_44px] items-center gap-3">
                <span className="font-mono text-[11px] text-brand-muted">{band.label}Hz</span>
                <div className="group/slider relative flex items-center h-4">
                  <div className="pointer-events-none absolute inset-x-0 h-[4px] rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) => setBand(idx, Number(e.target.value))}
                    aria-label={`${band.label} Hz gain`}
                    className="kepo-slider relative z-10 w-full"
                  />
                </div>
                <span className="font-mono text-[11px] text-right tabular-nums text-white/85">
                  {val > 0 ? `+${val}` : val}dB
                </span>
              </div>
            );
          })}
        </div>

        {/* Volume Normalization Toggle + Reset */}
        <div className="space-y-3 pt-3 border-t border-white/[0.08]">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={eq.normalize}
                onChange={toggleNormalize}
                className="accent-white w-4 h-4 rounded cursor-pointer"
              />
              <div>
                <p className="text-xs font-semibold text-white">Normalize volume</p>
                <p className="text-[10px] text-brand-muted">Gentle dynamic leveling (-12 dB, 2:1)</p>
              </div>
            </label>
            <button
              type="button"
              onClick={() => applyPreset('flat')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-semibold text-brand-muted hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-brand-muted">
            <span>
              {diagnostics.bypassed ? 'DSP: Bypassed (clean path)' : `Preamp: ${diagnostics.preampDb} dB`}
            </span>
            {diagnostics.sampleRate && <span>{(diagnostics.sampleRate / 1000).toFixed(1)} kHz</span>}
            <span>Latency: {diagnostics.latencyHint}</span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
