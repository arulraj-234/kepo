import { ArrowRight, Play, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../api';
import { prefetchAlbum, prefetchArtist, prefetchPlaylist } from '../prefetch';
import type { SearchResults } from '../types';
import { usePlayer } from '../../modules/player/PlayerContext';

export function TopSearchBar() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { playTrack } = usePlayer();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      apiRequest<SearchResults>(`/v2/catalog/search?q=${encodeURIComponent(trimmed)}&type=all&limit=6`)
        .then((res) => {
          if (!cancelled) setResults(res);
        })
        .catch(() => {
          if (!cancelled) setResults(null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const goSearchPage = () => {
    const trimmed = query.trim();
    setOpen(false);
    inputRef.current?.blur();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  const trimmed = query.trim();
  const tracks = (results?.tracks ?? []).slice(0, 4);
  const artists = (results?.artists ?? [])
    .filter((a, i, arr) => arr.findIndex((x) => x.name.trim().toLowerCase() === a.name.trim().toLowerCase()) === i)
    .slice(0, 3);
  const albums = (results?.albums ?? []).slice(0, 2);
  const playlists = (results?.playlists ?? []).slice(0, 2);
  const hasAny = tracks.length > 0 || artists.length > 0 || albums.length > 0 || playlists.length > 0;
  const showDropdown = open && trimmed.length >= 2;

  return (
    <div ref={containerRef} className="relative w-full max-w-md mx-auto">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          goSearchPage();
        }}
        className="relative"
      >
        <Search className="w-4 h-4 text-brand-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          data-kepo-top-search
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="What do you want to listen to?"
          className="w-full bg-white/[0.07] hover:bg-white/[0.1] focus:bg-[#222227] border border-white/[0.06] focus:border-white/25 rounded-full py-2.5 pl-10 pr-9 text-xs text-white placeholder:text-brand-muted outline-none transition-colors"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults(null);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="p-1 rounded-full text-brand-muted hover:text-white absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none hidden lg:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[9px] text-white/50 absolute right-3 top-1/2 -translate-y-1/2">
            /
          </kbd>
        )}
      </form>

      {showDropdown && (
        <div className="animate-pop-in absolute left-0 right-0 top-12 z-50 rounded-2xl bg-[#18181b]/98 backdrop-blur-xl border border-white/[0.1] shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden">
          <div className="max-h-[65vh] overflow-y-auto sleek-scroll p-2 space-y-2">
            {loading && !results ? (
              <div className="space-y-1.5 p-1 animate-pulse">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-11 rounded-lg bg-white/[0.05]" />
                ))}
              </div>
            ) : !hasAny ? (
              <p className="text-xs text-brand-muted text-center py-6">No quick matches for &ldquo;{trimmed}&rdquo;</p>
            ) : (
              <>
                {tracks.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">Songs</p>
                    {tracks.map((track) => (
                      <button
                        key={`${track.source}:${track.id}`}
                        type="button"
                        onClick={() => {
                          playTrack(track, [track], { type: 'single', title: 'Single Track' });
                          setOpen(false);
                        }}
                        className="group w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
                      >
                        <div className="relative w-9 h-9 rounded-md overflow-hidden shrink-0 bg-white/[0.05]">
                          <img src={track.cover_url} alt="" className="w-full h-full object-cover" />
                          <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Play className="w-3.5 h-3.5 text-white fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                          <p className="text-[11px] text-brand-muted truncate">{track.artist_name}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {artists.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">Artists</p>
                    {artists.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onMouseEnter={() => prefetchArtist(qc, a.id)}
                        onClick={() => {
                          setOpen(false);
                          navigate(`/artist/${a.id}`);
                        }}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
                      >
                        {a.image ? (
                          <img src={a.image} alt="" className="w-9 h-9 rounded-full object-cover shrink-0 bg-white/[0.05]" />
                        ) : (
                          <span className="w-9 h-9 rounded-full bg-white/[0.08] text-xs font-bold flex items-center justify-center shrink-0">
                            {a.name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{a.name}</p>
                          <p className="text-[11px] text-brand-muted">Artist</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {(playlists.length > 0 || albums.length > 0) && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">
                      Playlists &amp; Albums
                    </p>
                    {playlists.map((pl) => (
                      <button
                        key={`pl:${pl.id}`}
                        type="button"
                        onMouseEnter={() => prefetchPlaylist(qc, pl.id)}
                        onClick={() => {
                          setOpen(false);
                          navigate(`/playlist/${pl.id}`);
                        }}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
                      >
                        <img src={pl.cover_url} alt="" className="w-9 h-9 rounded-md object-cover shrink-0 bg-white/[0.05]" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{pl.title}</p>
                          <p className="text-[11px] text-brand-muted">Playlist</p>
                        </div>
                      </button>
                    ))}
                    {albums.map((al) => (
                      <button
                        key={`al:${al.id}`}
                        type="button"
                        onMouseEnter={() => prefetchAlbum(qc, al.id)}
                        onClick={() => {
                          setOpen(false);
                          navigate(`/album/${al.id}`);
                        }}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
                      >
                        <img src={al.cover_url} alt="" className="w-9 h-9 rounded-md object-cover shrink-0 bg-white/[0.05]" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{al.title}</p>
                          <p className="text-[11px] text-brand-muted truncate">Album · {al.artist_name}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={goSearchPage}
            className="w-full px-4 py-2.5 border-t border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.08] flex items-center justify-between text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <span className="truncate">See all results for &ldquo;{trimmed}&rdquo;</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      )}
    </div>
  );
}
