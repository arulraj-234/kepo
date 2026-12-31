import {
  BarChart3,
  Home,
  Library,
  Mic2,
  Pause,
  Play,
  Repeat,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../api';
import type { SearchResults } from '../types';
import { usePlayer } from '../../modules/player/PlayerContext';
import { EqualizerModal } from '../../modules/player/EqualizerModal';

interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  icon: typeof Home;
  run: () => void;
}

/** Ctrl+K / Cmd+K global command palette (Spotify/Linear-grade quick control + instant track play). */
export function CommandPalette() {
  const navigate = useNavigate();
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    playNext,
    playPrev,
    toggleShuffle,
    cycleRepeat,
    openLyricsView,
    playTrack,
  } = usePlayer();
  const [open, setOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [songHits, setSongHits] = useState<SearchResults['tracks']>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery('');
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setSongHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      apiRequest<SearchResults>(`/v2/catalog/search?q=${encodeURIComponent(q)}&type=tracks&limit=5`)
        .then((res) => {
          if (!cancelled) setSongHits(res.tracks || []);
        })
        .catch(() => {
          if (!cancelled) setSongHits([]);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, open]);

  const actions = useMemo<CommandAction[]>(() => {
    const closeAnd = (fn: () => void) => () => {
      setOpen(false);
      fn();
    };
    const base: CommandAction[] = [
      { id: 'nav-discover', label: 'Go to Discover', hint: 'Home', icon: Home, run: closeAnd(() => navigate('/discover')) },
      { id: 'nav-search', label: 'Go to Search', hint: '/', icon: Search, run: closeAnd(() => navigate('/search')) },
      { id: 'nav-library', label: 'Go to Library', icon: Library, run: closeAnd(() => navigate('/library')) },
      { id: 'nav-stats', label: 'Go to Stats', icon: BarChart3, run: closeAnd(() => navigate('/stats')) },
      { id: 'nav-settings', label: 'Go to Settings', icon: Settings, run: closeAnd(() => navigate('/settings')) },
      { id: 'audio-eq', label: 'Open Audio & Equalizer', hint: 'EQ', icon: SlidersHorizontal, run: closeAnd(() => setEqOpen(true)) },
    ];
    if (currentTrack) {
      base.unshift(
        { id: 'play-toggle', label: isPlaying ? 'Pause Playback' : 'Resume Playback', hint: 'Space', icon: isPlaying ? Pause : Play, run: closeAnd(togglePlay) },
        { id: 'play-next', label: 'Next Track', hint: 'N', icon: SkipForward, run: closeAnd(() => void playNext()) },
        { id: 'play-prev', label: 'Previous Track', hint: 'P', icon: SkipBack, run: closeAnd(playPrev) },
        { id: 'toggle-shuffle', label: 'Toggle Shuffle', icon: Shuffle, run: closeAnd(toggleShuffle) },
        { id: 'cycle-repeat', label: 'Cycle Repeat Mode', icon: Repeat, run: closeAnd(cycleRepeat) },
        { id: 'open-lyrics', label: 'Open Synced Lyrics', icon: Mic2, run: closeAnd(openLyricsView) },
      );
    }
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((a) => a.label.toLowerCase().includes(q));
  }, [currentTrack, isPlaying, navigate, query, togglePlay, playNext, playPrev, toggleShuffle, cycleRepeat, openLyricsView]);

  return (
    <>
      <EqualizerModal open={eqOpen} isPlaying={isPlaying} onClose={() => setEqOpen(false)} />
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[14vh] p-4"
        >
          <div className="animate-pop-in w-full max-w-lg rounded-2xl bg-[#16161a]/98 border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
              <Search className="w-4 h-4 text-brand-muted shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command or search a song..."
                className="flex-1 bg-transparent text-sm text-white placeholder:text-brand-muted outline-none"
              />
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[10px] text-white/55">ESC</kbd>
            </div>

            <div className="max-h-[55vh] overflow-y-auto sleek-scroll p-2 space-y-2">
              {songHits && songHits.length > 0 && (
                <div className="space-y-0.5">
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">Play Song</p>
                  {songHits.map((t) => (
                    <button
                      key={`${t.source}:${t.id}`}
                      type="button"
                      onClick={() => {
                        playTrack(t, [t], { type: 'single', title: 'Single Track' });
                        setOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left cursor-pointer"
                    >
                      <img src={t.cover_url} alt="" className="w-8 h-8 rounded object-cover shrink-0 bg-white/[0.05]" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                        <p className="text-[11px] text-brand-muted truncate">{t.artist_name}</p>
                      </div>
                      <Play className="w-3.5 h-3.5 text-white/50 fill-current shrink-0" />
                    </button>
                  ))}
                </div>
              )}

              {actions.length > 0 && (
                <div className="space-y-0.5">
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">Commands</p>
                  {actions.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={a.run}
                      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left cursor-pointer"
                    >
                      <a.icon className="w-4 h-4 text-white/70 shrink-0" />
                      <span className="text-xs font-medium text-white flex-1">{a.label}</span>
                      {a.hint && (
                        <kbd className="px-1.5 py-0.5 rounded bg-white/[0.07] font-mono text-[9px] text-white/55">
                          {a.hint}
                        </kbd>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {actions.length === 0 && (!songHits || songHits.length === 0) && (
                <p className="text-xs text-brand-muted text-center py-6">No matching commands or songs.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
