import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

/** Horizontal media shelf with Spotify-style hover prev/next arrows on desktop. */
export function ShelfRow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);

  const scrollByDir = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <div className="relative group/shelf">
      <div ref={ref} className="flex gap-3 overflow-x-auto no-scrollbar pb-1 scroll-smooth snap-x snap-mandatory md:snap-none [&>*]:snap-start">
        {children}
      </div>
      <button
        type="button"
        onClick={() => scrollByDir(-1)}
        aria-label="Scroll left"
        className="hidden md:flex absolute left-1 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/80 hover:bg-black border border-white/15 text-white items-center justify-center opacity-0 group-hover/shelf:opacity-100 transition-opacity shadow-xl cursor-pointer"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={() => scrollByDir(1)}
        aria-label="Scroll right"
        className="hidden md:flex absolute right-1 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/80 hover:bg-black border border-white/15 text-white items-center justify-center opacity-0 group-hover/shelf:opacity-100 transition-opacity shadow-xl cursor-pointer"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}
