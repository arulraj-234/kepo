import { Play } from 'lucide-react';
import type { HomeMix } from '../types';

const MIX_ACCENTS = [
  '#f4f4f5', // Monochrome White
  '#94a3b8', // Cool Slate
  '#e11d48', // Editorial Crimson
  '#a1a1aa', // Silver Zinc
];

/**
 * Editorial Kepo Mix cover card ("MIX 01" - "MIX 04") with Space Mono stamp
 * and top-3 artist subtitle — inspired by curated radio sleeves, not neon stripes.
 */
export function MixCoverCard({
  mix,
  index,
  onClick,
}: {
  mix: HomeMix;
  index: number;
  onClick: () => void;
}) {
  const num = String(index + 1).padStart(2, '0');
  const accent = MIX_ACCENTS[index % MIX_ACCENTS.length];
  const cover = mix.tracks[0]?.cover_url || '';

  const artistNames = Array.from(
    new Set(
      mix.tracks
        .flatMap((t) => (t.artist_name || '').split(','))
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  );
  const subtitle =
    artistNames.length > 3
      ? `${artistNames.slice(0, 3).join(', ')} and more`
      : artistNames.join(', ') || mix.title;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-[158px] sm:w-[172px] shrink-0 text-left p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-transparent hover:border-white/[0.06] transition-colors cursor-pointer"
    >
      <div className="relative aspect-square rounded-lg overflow-hidden bg-[#1b1b20] shadow-lg">
        {cover && (
          <img
            src={cover}
            alt={mix.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/30" />

        {/* Tiny Kepo mark top-left */}
        <img
          src="/kepo-mark-light.png"
          alt=""
          aria-hidden="true"
          className="absolute top-2.5 left-2.5 w-4 h-4 object-contain opacity-85 drop-shadow"
        />

        {/* Editorial Space Mono stamp bottom-left */}
        <div className="absolute inset-x-0 bottom-0 p-2.5 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <span className="block font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-white/75">
              {mix.type === 'artist' ? 'ARTIST MIX' : 'DAILY MIX'}
            </span>
            <p className="text-sm font-black text-white leading-tight truncate mt-0.5">
              {mix.title.replace(/\s+Mix$/i, '')}
            </p>
          </div>
          <span
            className="font-mono text-2xl font-bold leading-none tracking-tighter shrink-0 drop-shadow"
            style={{ color: accent }}
          >
            {num}
          </span>
        </div>

        {/* Hover play button */}
        <span className="absolute right-2.5 top-2.5 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150">
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </span>

        {/* Thin editorial color bar */}
        <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ backgroundColor: accent }} />
      </div>

      <p className="mt-2.5 text-xs text-brand-muted line-clamp-2 leading-snug">{subtitle}</p>
    </button>
  );
}
