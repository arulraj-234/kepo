import { Play } from 'lucide-react';
import { useState } from 'react';

export function MediaCard({
  title,
  subtitle,
  image,
  images,
  round = false,
  onClick,
  onHover,
}: {
  title: string;
  subtitle?: string;
  image?: string;
  images?: string[];
  round?: boolean;
  onClick: () => void;
  onHover?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const initial = (title || 'K').trim().slice(0, 1).toUpperCase();
  const collage = !round && images ? images.filter(Boolean).slice(0, 4) : [];

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onHover}
      onFocus={onHover}
      className="group w-36 md:w-44 shrink-0 text-left p-3 rounded-xl bg-[#18181b]/90 hover:bg-[#242429] active:scale-[0.985] border border-transparent hover:border-white/[0.06] transition-[background-color,border-color,transform] duration-150 cursor-pointer flex flex-col"
    >
      <div
        className={`relative aspect-square w-full overflow-hidden bg-gradient-to-br from-white/[0.09] via-white/[0.04] to-black/60 mb-2.5 flex items-center justify-center shadow-lg ${
          round ? 'rounded-full' : 'rounded-lg'
        }`}
      >
        {collage.length >= 4 ? (
          <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
            {collage.map((src, i) => (
              <img
                key={`${src}-${i}`}
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            ))}
          </div>
        ) : image && !failed ? (
          <img
            src={image}
            alt={title}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
              round ? 'object-top' : 'object-center'
            }`}
          />
        ) : (
          <span className="text-3xl font-black text-white/35 select-none">{initial}</span>
        )}
        {!round && (
          <span
            style={{ backgroundColor: 'rgb(var(--kepo-accent))' }}
            className="absolute bottom-2 right-2 w-11 h-11 rounded-full text-black flex items-center justify-center opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 shadow-2xl"
          >
            <Play className="w-4.5 h-4.5 fill-current ml-0.5" />
          </span>
        )}
      </div>
      <div className="text-xs md:text-sm font-semibold leading-snug line-clamp-2 text-brand-primary">{title}</div>
      {subtitle && <div className="text-[11px] leading-snug text-brand-muted line-clamp-2 mt-0.5">{subtitle}</div>}
    </button>
  );
}
