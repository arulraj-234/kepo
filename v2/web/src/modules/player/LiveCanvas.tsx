import { useEffect, useRef } from 'react';
import { audioEngine } from './audioEngine';

/**
 * Audio-reactive ambient cover canvas ("Kepo Live Canvas").
 * Works on 100% of tracks at $0 using our existing Web Audio AnalyserNode.
 */
export function LiveCanvas({
  coverUrl,
  title,
  isPlaying,
  accentRgb,
}: {
  coverUrl: string;
  title: string;
  isPlaying: boolean;
  accentRgb: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const cardImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const data = new Uint8Array(new ArrayBuffer(32));
    let raf = 0;
    let phase = 0;
    let smoothBass = 0;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let bass = 0;
      const hasAudio = isPlaying && !prefersReduced && audioEngine.getFrequencyData(data);
      if (hasAudio) {
        let sum = 0;
        for (let i = 0; i < 6; i++) sum += data[i];
        bass = sum / (6 * 255);
      } else if (isPlaying && !prefersReduced) {
        phase += 0.035;
        bass = 0.22 + Math.sin(phase) * 0.08 + Math.sin(phase * 1.9) * 0.04;
      }
      smoothBass += (bass - smoothBass) * 0.16;

      // Ambient pulsing halo driven by bass energy
      const pulseR = Math.min(w, h) * (0.48 + smoothBass * 0.22);
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.44, 8, w * 0.5, h * 0.44, pulseR);
      grad.addColorStop(0, `rgba(${accentRgb}, ${0.28 + smoothBass * 0.35})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Gently scale blurred background & crisp center art via CSS transforms for 60fps GPU rendering
      if (bgImgRef.current) {
        bgImgRef.current.style.transform = `scale(${(1.18 + smoothBass * 0.14).toFixed(3)})`;
      }
      if (cardImgRef.current) {
        cardImgRef.current.style.transform = `scale(${(1 + smoothBass * 0.035).toFixed(3)})`;
      }

      // Subtle floating bottom spectrum ribbon
      const bars = 28;
      const gap = 3;
      const totalW = w - 28;
      const barW = (totalW - gap * (bars - 1)) / bars;
      const baseY = h - 12;

      for (let i = 0; i < bars; i++) {
        const binIdx = Math.min(data.length - 1, Math.floor((i / bars) * 24));
        const val = hasAudio
          ? data[binIdx] / 255
          : isPlaying && !prefersReduced
            ? Math.max(0.08, 0.2 + Math.sin(phase * 1.6 + i * 0.45) * 0.15)
            : 0.08;
        const barH = Math.max(2, val * 30);
        const x = 14 + i * (barW + gap);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.22 + val * 0.62).toFixed(2)})`;
        ctx.beginPath();
        ctx.roundRect(x, baseY - barH, barW, barH, 2);
        ctx.fill();
      }

      if (isPlaying && !prefersReduced) {
        raf = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, accentRgb, coverUrl]);

  return (
    <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-black/50 ring-1 ring-white/[0.08] select-none">
      {/* Blurred reactive backdrop */}
      {coverUrl && (
        <img
          ref={bgImgRef}
          src={coverUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-55 transition-transform duration-75 will-change-transform"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/35" />

      {/* Centered floating crisp artwork */}
      {coverUrl && (
        <div className="absolute inset-0 flex items-center justify-center p-8 pb-12">
          <img
            ref={cardImgRef}
            src={coverUrl}
            alt={title}
            draggable={false}
            className="w-full h-full object-cover rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.75)] ring-1 ring-white/15 will-change-transform"
          />
        </div>
      )}

      {/* Audio-reactive canvas overlay (halo + spectrum ribbon) */}
      <canvas
        ref={canvasRef}
        width={300}
        height={300}
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Subtle LIVE badge */}
      <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15">
        <span
          className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-white animate-pulse' : 'bg-white/40'}`}
        />
        <span className="font-mono text-[9px] font-bold tracking-widest text-white/90">
          {isPlaying ? 'LIVE CANVAS' : 'PAUSED'}
        </span>
      </div>
    </div>
  );
}
