import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Mic2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDuration, getToken } from '../../shared/api';
import { BottomSheet } from '../../shared/components/BottomSheet';
import { lockBodyScroll } from '../../shared/scrollLock';
import { useToast } from '../../shared/ToastContext';
import type { PlaylistSummary } from '../../shared/types';
import { usePlaybackTime, usePlayer } from './PlayerContext';
import { UpNextSections } from './UpNextSections';

function SlimSlider({
  value,
  max,
  step = 0.5,
  onChange,
  ariaLabel,
  className = '',
}: {
  value: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
  ariaLabel: string;
  className?: string;
}) {
  const safeMax = max > 0 ? max : 1;
  const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
  return (
    <div className={`group/slider relative flex items-center h-4 ${className}`}>
      <div className="pointer-events-none absolute inset-x-0 h-[4px] group-hover/slider:h-[5px] rounded-full bg-white/20 overflow-hidden transition-[height] duration-150">
        <div
          className="h-full rounded-full bg-white group-hover/slider:bg-white transition-colors"
          style={{ width: `${pct}%` }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={safeMax}
        step={step}
        value={Math.min(value, safeMax)}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={ariaLabel}
        className="kepo-slider relative z-10 w-full"
      />
    </div>
  );
}

export function NowPlayingModal({
  isEqOpen = false,
  onOpenEq,
}: {
  isEqOpen?: boolean;
  onOpenEq?: () => void;
} = {}) {
  const currentTime = usePlaybackTime();
  const {
    currentTrack,
    isPlaying,
    duration,
    volume,
    queue,
    userQueue,
    contextTracks,
    contextIndex,
    contextMeta,
    autoplayTracks,
    likedIds,
    isNowPlayingOpen,
    nowPlayingTab: tab,
    shuffle,
    repeatMode,
    autoplay,
    sleepMinutesLeft,
    isBuffering,
    resolvedTrackId,
    setIsNowPlayingOpen,
    setNowPlayingTab: setTab,
    togglePlay,
    playNext,
    playPrev,
    playFromBucket,
    removeFromBucket,
    moveInBucket,
    clearUserQueue,
    toggleShuffle,
    cycleRepeat,
    setSleepTimer,
    seek,
    setVolume,
    toggleLike,
  } = usePlayer();

  const [autoScroll, setAutoScroll] = useState(true);
  const [userScrolled, setUserScrolled] = useState(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [moreView, setMoreView] = useState<'main' | 'timer' | 'playlist'>('main');
  const [addedTo, setAddedTo] = useState<string | null>(null);
  const [sharedOk, setSharedOk] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const headerTouchYRef = useRef<number | null>(null);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const qc = useQueryClient();
  const { showToast } = useToast();
  const loggedIn = Boolean(getToken());

  const lyricsId =
    currentTrack?.source === 'jiosaavn'
      ? currentTrack.id
      : resolvedTrackId && !resolvedTrackId.startsWith('dz_')
        ? resolvedTrackId
        : currentTrack?.id || '';

  const lyricsQuery = useQuery({
    queryKey: ['lyrics', lyricsId, currentTrack?.title, currentTrack?.artist_name],
    queryFn: () => {
      const params = new URLSearchParams();
      if (currentTrack?.title) params.set('title', currentTrack.title);
      if (currentTrack?.artist_name) params.set('artist', currentTrack.artist_name);
      if (currentTrack?.duration_sec) params.set('duration', String(Math.round(currentTrack.duration_sec)));
      const qs = params.toString();
      return apiRequest<{
        lyrics: string;
        lines: string[];
        synced?: { time: number; text: string }[];
        has_synced?: boolean;
        has_lyrics: boolean;
      }>(`/v2/catalog/tracks/${encodeURIComponent(lyricsId)}/lyrics${qs ? `?${qs}` : ''}`);
    },
    enabled: Boolean(isNowPlayingOpen && tab === 'lyrics' && lyricsId),
  });

  const syncedLines = lyricsQuery.data?.synced ?? [];
  const activeLyricIdx = useMemo(() => {
    if (!syncedLines.length) return -1;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i++) {
      if (syncedLines[i].time <= currentTime + 0.15) idx = i;
      else break;
    }
    return idx;
  }, [syncedLines, currentTime]);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  // Lock background page scroll & reset menus whenever fullscreen modal opens/closes
  useEffect(() => {
    if (!isNowPlayingOpen) {
      setSleepMenuOpen(false);
      setPlaylistMenuOpen(false);
      return;
    }
    const unlock = lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEqOpen) return;
        if (sleepMenuOpen) setSleepMenuOpen(false);
        else if (playlistMenuOpen) setPlaylistMenuOpen(false);
        else setIsNowPlayingOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlock();
      window.removeEventListener('keydown', onKey);
    };
  }, [isNowPlayingOpen, isEqOpen, sleepMenuOpen, playlistMenuOpen, setIsNowPlayingOpen]);

  // Reset scroll position & resume auto-scroll whenever track changes
  useEffect(() => {
    setUserScrolled(false);
    if (lyricsScrollRef.current) {
      lyricsScrollRef.current.scrollTop = 0;
    }
  }, [currentTrack?.id]);

  // Smooth container-only auto-scroll for SYNCED (LRC) lyrics
  useEffect(() => {
    const container = lyricsScrollRef.current;
    const el = activeLineRef.current;
    if (!container || !el || tab !== 'lyrics' || !isNowPlayingOpen || !autoScroll || userScrolled || !syncedLines.length || activeLyricIdx < 0) {
      return;
    }
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    programmaticScrollRef.current = true;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 450);
  }, [activeLyricIdx, tab, isNowPlayingOpen, autoScroll, userScrolled, syncedLines.length]);

  // Smart proportional auto-scroll for PLAIN (unsynced) lyrics so tracks like Hindi/Bollywood also flow smoothly!
  const plainLines = lyricsQuery.data?.lines ?? [];
  const estimatedPlainIdx = useMemo(() => {
    if (syncedLines.length > 0 || !plainLines.length || duration <= 0) return -1;
    const startPct = 0.06;
    const endPct = 0.92;
    const norm = Math.max(0, Math.min(1, (currentTime / duration - startPct) / (endPct - startPct)));
    return Math.min(plainLines.length - 1, Math.floor(norm * plainLines.length));
  }, [syncedLines.length, plainLines.length, currentTime, duration]);

  useEffect(() => {
    const container = lyricsScrollRef.current;
    if (
      !container ||
      tab !== 'lyrics' ||
      !isNowPlayingOpen ||
      !isPlaying ||
      !autoScroll ||
      userScrolled ||
      syncedLines.length > 0 ||
      !plainLines.length ||
      estimatedPlainIdx < 0
    ) {
      return;
    }
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxScroll <= 0) return;
    const norm = plainLines.length > 1 ? estimatedPlainIdx / (plainLines.length - 1) : 0;
    const targetTop = norm * maxScroll;
    if (Math.abs(container.scrollTop - targetTop) < 8) return;
    programmaticScrollRef.current = true;
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
    window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 450);
  }, [estimatedPlainIdx, isPlaying, tab, isNowPlayingOpen, autoScroll, userScrolled, syncedLines.length, plainLines.length]);

  const handleUserScroll = () => {
    if (programmaticScrollRef.current || tab !== 'lyrics' || !autoScroll) return;
    setUserScrolled(true);
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    // Resume auto-scroll gently after 5s of no manual scrolling
    resumeTimerRef.current = window.setTimeout(() => {
      setUserScrolled(false);
    }, 5000);
  };

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    };
  }, []);

  const playlistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn && (playlistMenuOpen || (moreSheetOpen && moreView === 'playlist')),
  });

  const addMutation = useMutation({
    mutationFn: (playlistId: string) =>
      apiRequest(`/v2/library/playlists/${playlistId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
          source: currentTrack!.source,
          external_id: currentTrack!.id,
          snapshot: currentTrack,
        }),
      }),
    onSuccess: (_d, playlistId) => {
      setAddedTo(playlistId);
      const plName = playlistsQuery.data?.owned.find((p) => p.id === playlistId)?.title;
      showToast(plName ? `Added to "${plName}"` : 'Added to playlist');
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      qc.invalidateQueries({ queryKey: ['playlist', 'local', playlistId] });
      setTimeout(() => {
        setAddedTo(null);
        setPlaylistMenuOpen(false);
      }, 650);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Failed to add to playlist', 'error');
    },
  });

  if (!isNowPlayingOpen || !currentTrack) return null;
  const isLiked = likedIds.has(`${currentTrack.source}:${currentTrack.id}`);

  const handleShare = async () => {
    const shareId =
      currentTrack.source === 'jiosaavn'
        ? currentTrack.id
        : resolvedTrackId && !resolvedTrackId.startsWith('dz_')
          ? resolvedTrackId
          : currentTrack.id;
    const shareUrl = `${window.location.origin}/discover?play=${encodeURIComponent(shareId)}`;
    const text = `${currentTrack.title} — ${currentTrack.artist_name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: currentTrack.title, text, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Share link copied');
      }
      setSharedOk(true);
      setTimeout(() => setSharedOk(false), 1200);
    } catch {
      // cancelled
    }
  };

  return (
    <div
      style={{
        paddingTop: 'calc(var(--safe-top) + 0.5rem)',
        paddingBottom: 'calc(var(--safe-bottom) + 0.75rem)',
        transform: dragY > 0 ? `translateY(${Math.min(dragY, 180)}px)` : undefined,
        transition: dragY === 0 ? 'transform 180ms ease-out' : 'none',
      }}
      className="animate-modal-enter fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col bg-[#08080a]"
    >
      {/* Full-bleed atmospheric blurred artwork backdrop (Spotify / Apple Music style) */}
      {currentTrack.cover_url && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src={currentTrack.cover_url}
            alt=""
            className="w-full h-full object-cover scale-125 blur-[95px] saturate-150 opacity-50 transition-all duration-700"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 90% 70% at 30% 35%, rgba(0,0,0,0.22), rgba(0,0,0,0.68) 70%, rgba(0,0,0,0.88) 100%)',
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/45" />
        </div>
      )}

      {/* Top Bar — drag down to dismiss on mobile */}
      <header
        onTouchStart={(e) => {
          headerTouchYRef.current = e.touches[0].clientY;
        }}
        onTouchMove={(e) => {
          if (headerTouchYRef.current === null) return;
          const dy = e.touches[0].clientY - headerTouchYRef.current;
          if (dy > 0) setDragY(dy);
        }}
        onTouchEnd={() => {
          if (dragY > 85) setIsNowPlayingOpen(false);
          setDragY(0);
          headerTouchYRef.current = null;
        }}
        className="relative z-20 shrink-0 grid grid-cols-[44px_1fr_44px] lg:grid-cols-[1fr_auto_1fr] items-center w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-2 lg:py-3 gap-2"
      >
        <div className="flex justify-start">
          <button
            type="button"
            onClick={() => setIsNowPlayingOpen(false)}
            className="w-11 h-11 lg:w-10 lg:h-10 rounded-full lg:bg-black/25 hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Minimize player"
          >
            <ChevronDown className="w-6 h-6 lg:w-5 lg:h-5" />
          </button>
        </div>

        <div className="text-center min-w-0 max-w-[66vw] lg:max-w-[56vw] mx-auto">
          <p className="text-[10px] uppercase tracking-[0.18em] font-semibold text-white/60">
            Playing from {currentTrack.album_name ? 'Album' : contextMeta?.title || 'Queue'}
          </p>
          {currentTrack.album_name && (
            currentTrack.album_id ? (
              <Link
                to={`/album/${currentTrack.album_id}`}
                onClick={() => setIsNowPlayingOpen(false)}
                className="block text-xs sm:text-sm font-bold text-white/95 truncate hover:underline mt-0.5"
              >
                {currentTrack.album_name}
              </Link>
            ) : (
              <p className="text-xs sm:text-sm font-bold text-white/95 truncate mt-0.5">{currentTrack.album_name}</p>
            )
          )}
        </div>

        <div className="relative flex items-center justify-end gap-2">
          {/* Mobile minimal `⋯` button -> BottomSheet with Timer, EQ, Playlist, Share */}
          <button
            type="button"
            onClick={() => {
              setMoreView('main');
              setMoreSheetOpen(true);
            }}
            className="lg:hidden relative w-11 h-11 rounded-full hover:bg-white/15 text-white/90 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="More options"
          >
            <MoreHorizontal className="w-5 h-5" />
            {sleepMinutesLeft && (
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-white" aria-hidden="true" />
            )}
          </button>

          {/* Desktop Sleep Timer pill */}
          <button
            type="button"
            onClick={() => setSleepMenuOpen((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full backdrop-blur-md text-xs font-semibold transition-colors cursor-pointer ${
              sleepMinutesLeft
                ? 'bg-white text-black'
                : 'bg-black/25 hover:bg-white/15 text-white/90'
            }`}
            title="Sleep timer"
          >
            <Moon className="w-3.5 h-3.5" />
            <span>{sleepMinutesLeft ? `${sleepMinutesLeft}m` : 'Timer'}</span>
          </button>
          {sleepMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setSleepMenuOpen(false)} aria-hidden="true" />
              <div className="absolute right-0 top-11 z-50 w-40 rounded-xl bg-[#161618]/95 backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 space-y-0.5">
              {[15, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setSleepTimer(m);
                    setSleepMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium hover:bg-white/10 text-white cursor-pointer"
                >
                  {m} minutes
                </button>
              ))}
              {sleepMinutesLeft && (
                <button
                  type="button"
                  onClick={() => {
                    setSleepTimer(null);
                    setSleepMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-red-300 hover:bg-white/10 cursor-pointer"
                >
                  Turn off
                </button>
              )}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Main Cinema Stage — centered hero art by default; smoothly splits when Lyrics or Up Next is toggled on */}
      <div
        className={`relative z-10 flex-1 min-h-0 w-full max-w-7xl mx-auto px-6 lg:px-10 flex flex-col items-center justify-center overflow-y-auto lg:overflow-hidden no-scrollbar ${
          tab ? 'lg:grid lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-14 xl:gap-20' : ''
        }`}
      >
        {/* Left / Center: Crisp Unadorned Artwork (8px radius on large/hero) + Track Identity */}
        <div
          className={`w-full mx-auto flex flex-col shrink-0 py-1 lg:py-0 transition-all duration-300 ${
            tab ? 'max-w-[200px] sm:max-w-[240px] lg:max-w-[380px]' : 'max-w-[min(308px,80vw,42vh)] sm:max-w-[360px] lg:max-w-[min(460px,54vh)]'
          }`}
        >
          <div
            onTouchStart={(e) => {
              touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchMove={(e) => {
              if (!touchStartRef.current) return;
              const dx = e.touches[0].clientX - touchStartRef.current.x;
              const dy = e.touches[0].clientY - touchStartRef.current.y;
              if (Math.abs(dx) > Math.abs(dy)) {
                setDragX(dx * 0.6);
              } else if (dy > 0) {
                setDragY(dy * 0.8);
              }
            }}
            onTouchEnd={(e) => {
              const start = touchStartRef.current;
              const endTouch = e.changedTouches[0];
              const dyTotal = start && endTouch ? endTouch.clientY - start.y : 0;
              if (dragX < -55) void playNext();
              else if (dragX > 55) playPrev();
              else if (dragY > 85) setIsNowPlayingOpen(false);
              else if (dyTotal < -70 && !tab) setTab('lyrics');
              setDragX(0);
              setDragY(0);
              touchStartRef.current = null;
            }}
            style={{
              transform: dragX ? `translateX(${dragX}px) rotate(${dragX * 0.025}deg)` : undefined,
              transition: dragX === 0 ? 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
            }}
            className="w-full aspect-square rounded-lg overflow-hidden bg-black/30 shadow-[0_28px_72px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/10 touch-pan-y select-none"
          >
            <img
              src={currentTrack.cover_url}
              alt={currentTrack.title}
              draggable={false}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="mt-5 lg:mt-6 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[22px] sm:text-2xl lg:text-3xl font-black tracking-tight text-white truncate leading-tight">
                {currentTrack.title}
              </h2>
              <div className="text-sm lg:text-base text-white/70 truncate mt-0.5 font-medium">
                {currentTrack.artists?.length ? (
                  currentTrack.artists.slice(0, 3).map((a, i) => (
                    <span key={`${a.id || a.name}-${i}`}>
                      {i > 0 && ', '}
                      {a.id && (a.source === 'jiosaavn' || a.source === 'deezer') ? (
                        <Link
                          to={`/artist/${a.id}`}
                          onClick={() => setIsNowPlayingOpen(false)}
                          className="hover:text-white hover:underline transition-colors"
                        >
                          {a.name}
                        </Link>
                      ) : (
                        a.name
                      )}
                    </span>
                  ))
                ) : (
                  currentTrack.artist_name
                )}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {loggedIn && (
                <div className="hidden lg:block relative">
                  <button
                    type="button"
                    onClick={() => setPlaylistMenuOpen((v) => !v)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    aria-label="Add to playlist"
                    title="Add to playlist"
                  >
                    <ListPlus className="w-5 h-5" />
                  </button>
                  {playlistMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setPlaylistMenuOpen(false)} aria-hidden="true" />
                      <div className="absolute right-0 bottom-11 z-50 w-56 rounded-xl bg-[#161618]/95 backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 space-y-0.5">
                      <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/50">
                        Add to playlist
                      </p>
                      {playlistsQuery.isLoading ? (
                        <p className="px-2.5 py-2 text-xs text-white/60">Loading...</p>
                      ) : playlistsQuery.data?.owned.length ? (
                        playlistsQuery.data.owned.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => addMutation.mutate(pl.id)}
                            className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs text-white hover:bg-white/10 cursor-pointer"
                          >
                            <span className="truncate">{pl.title}</span>
                            {addedTo === pl.id && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                          </button>
                        ))
                      ) : (
                        <p className="px-2.5 py-2 text-xs text-white/60">No playlists yet.</p>
                      )}
                      </div>
                    </>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={handleShare}
                className="hidden lg:flex w-9 h-9 rounded-full items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Share track"
                title="Share"
              >
                {sharedOk ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                className={`w-11 h-11 lg:w-9 lg:h-9 rounded-full flex items-center justify-center transition-colors hover:bg-white/10 cursor-pointer ${
                  isLiked ? 'text-accent-like' : 'text-white/75 hover:text-white'
                }`}
                aria-label={isLiked ? 'Unlike' : 'Like'}
              >
                <Heart className={`w-6 h-6 lg:w-5 lg:h-5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Optional Floating Lyrics / Up Next Canvas (only shown when toggled on!) */}
        {tab && (
          <div className="w-full min-h-[260px] lg:min-h-0 lg:h-[calc(100%-1rem)] flex flex-col overflow-hidden mt-4 lg:mt-0 pb-6 lg:pb-0 animate-blur-fade">
            {/* Sleek Glass Switcher */}
            <div className="shrink-0 flex items-center gap-6 pb-3 border-b border-white/10">
              <button
                type="button"
                onClick={() => setTab('lyrics')}
                className={`relative pb-1 inline-flex items-center gap-2 text-sm font-bold tracking-tight transition-colors cursor-pointer ${
                  tab === 'lyrics' ? 'text-white' : 'text-white/50 hover:text-white/80'
                }`}
              >
                <Mic2 className="w-4 h-4" />
                Lyrics
                {syncedLines.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-white/12 font-mono text-[9px] uppercase tracking-wider text-white/85">
                    Synced
                  </span>
                )}
                {tab === 'lyrics' && (
                  <span className="absolute -bottom-[13px] inset-x-0 h-[2px] rounded-full bg-white" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('queue')}
                className={`relative pb-1 inline-flex items-center gap-2 text-sm font-bold tracking-tight transition-colors cursor-pointer ${
                  tab === 'queue' ? 'text-white' : 'text-white/50 hover:text-white/80'
                }`}
              >
                <ListMusic className="w-4 h-4" />
                Up Next
                <span className="font-mono text-xs text-white/55">{queue.length}</span>
                {tab === 'queue' && (
                  <span className="absolute -bottom-[13px] inset-x-0 h-[2px] rounded-full bg-white" />
                )}
              </button>

              {tab === 'lyrics' && (syncedLines.length > 0 || lyricsQuery.data?.has_lyrics) && (
                <button
                  type="button"
                  onClick={() => {
                    if (userScrolled) {
                      setUserScrolled(false);
                      setAutoScroll(true);
                    } else {
                      setAutoScroll((v) => !v);
                    }
                  }}
                  className={`ml-auto px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                    userScrolled
                      ? 'bg-white text-black'
                      : autoScroll
                        ? 'bg-white/14 text-white/90 hover:bg-white/20'
                        : 'text-white/45 hover:text-white/80 hover:bg-white/10'
                  }`}
                  title="Toggle automatic lyrics scrolling"
                >
                  {userScrolled ? 'Resume Sync' : autoScroll ? 'Auto-Scroll On' : 'Auto-Scroll Off'}
                </button>
              )}
            </div>

            {/* Faded Edge Scroll Canvas */}
            <div
              ref={lyricsScrollRef}
              onWheel={handleUserScroll}
              onTouchMove={handleUserScroll}
              className="flex-1 min-h-0 overflow-y-auto sleek-scroll lyrics-fade-mask pr-3 py-8"
            >
            {tab === 'lyrics' ? (
              lyricsQuery.isLoading ? (
                <div className="space-y-4 animate-pulse pt-4">
                  {[70, 55, 80, 48, 66, 60].map((w, i) => (
                    <div key={i} className="h-7 rounded-lg bg-white/10" style={{ width: `${w}%` }} />
                  ))}
                </div>
              ) : syncedLines.length > 0 ? (
                <div className="space-y-4 py-8">
                  {syncedLines.map((line, i) => {
                    const isActive = i === activeLyricIdx;
                    const isPast = activeLyricIdx >= 0 && i < activeLyricIdx;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() => seek(line.time)}
                        className={`block w-full text-left text-2xl sm:text-3xl lg:text-[2.05rem] leading-[1.38] tracking-tight transition-all duration-300 cursor-pointer origin-left ${
                          isActive
                            ? 'text-white font-extrabold scale-[1.015] drop-shadow-[0_2px_18px_rgba(255,255,255,0.22)]'
                            : isPast
                              ? 'text-white/32 font-bold hover:text-white/75'
                              : 'text-white/48 font-bold hover:text-white/85'
                        }`}
                      >
                        {line.text || '♪'}
                      </button>
                    );
                  })}
                </div>
              ) : lyricsQuery.data?.has_lyrics ? (
                <div className="space-y-3.5 text-xl sm:text-2xl lg:text-[1.8rem] font-bold leading-[1.48] tracking-tight animate-blur-fade py-4">
                  {plainLines.map((line, i) => {
                    const isEstActive = autoScroll && estimatedPlainIdx === i;
                    const isEstPast = autoScroll && estimatedPlainIdx >= 0 && i < estimatedPlainIdx;
                    return (
                      <p
                        key={i}
                        className={
                          !line
                            ? 'h-5'
                            : isEstActive
                              ? 'text-white transition-colors duration-300'
                              : isEstPast
                                ? 'text-white/45 transition-colors duration-300'
                                : 'text-white/70 transition-colors duration-300'
                        }
                      >
                        {line}
                      </p>
                    );
                  })}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <Mic2 className="w-8 h-8 text-white/25 mb-3" />
                  <p className="text-base font-bold text-white/70">No lyrics for this track</p>
                  <p className="text-xs text-white/45 mt-1">Enjoy the music — lyrics aren&apos;t available yet.</p>
                </div>
              )
            ) : (
              <div className="py-2">
                <UpNextSections
                  userQueue={userQueue}
                  contextTracks={contextTracks}
                  contextIndex={contextIndex}
                  contextMeta={contextMeta}
                  autoplayTracks={autoplayTracks}
                  autoplayEnabled={autoplay}
                  repeatMode={repeatMode}
                  onPlayItem={playFromBucket}
                  onRemoveItem={removeFromBucket}
                  onMoveItem={moveInBucket}
                  onClearUserQueue={clearUserQueue}
                />
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Anchored Bottom Transport Dock — True Spotify Mobile 3-row hierarchy (< lg) + 3-col Desktop (lg+) */}
      <footer className="relative z-20 shrink-0 w-full max-w-7xl mx-auto px-6 lg:px-10 pt-3 pb-2 space-y-2 lg:space-y-2.5">
        {/* Mobile Scrubber (slider above timestamps, full width) */}
        <div className="lg:hidden space-y-1">
          <SlimSlider
            value={currentTime}
            max={duration || 1}
            step={0.5}
            onChange={seek}
            ariaLabel="Playback progress"
            className="w-full"
          />
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/60">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Mobile Balanced 5-Icon Primary Transport Deck (44–64px touch targets) */}
        <div className="lg:hidden flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={toggleShuffle}
            className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              shuffle ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
            aria-label="Toggle shuffle"
          >
            <Shuffle className="w-5 h-5" />
            {shuffle && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />}
          </button>

          <button
            type="button"
            onClick={playPrev}
            className="w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-95 transition-transform cursor-pointer"
            aria-label="Previous"
          >
            <SkipBack className="w-7 h-7 fill-current" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center active:scale-95 transition-transform shadow-[0_8px_28px_rgba(0,0,0,0.5)] cursor-pointer shrink-0"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 className="w-7 h-7 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-7 h-7 fill-current" />
            ) : (
              <Play className="w-7 h-7 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void playNext()}
            className="w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-95 transition-transform cursor-pointer"
            aria-label="Next"
          >
            <SkipForward className="w-7 h-7 fill-current" />
          </button>

          <button
            type="button"
            onClick={cycleRepeat}
            className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
            aria-label={`Repeat: ${repeatMode}`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
            {repeatMode !== 'off' && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />}
          </button>
        </div>

        {/* Mobile Minimal Secondary Bottom Row (Lyrics left · Share + Queue right) */}
        <div className="lg:hidden flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setTab(tab === 'lyrics' ? null : 'lyrics')}
            className={`inline-flex items-center gap-2 px-3.5 h-10 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'lyrics' ? 'bg-white text-black' : 'bg-white/[0.1] text-white/90 hover:bg-white/[0.16]'
            }`}
            aria-label="Toggle Lyrics"
          >
            <Mic2 className="w-4 h-4" />
            <span>Lyrics</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleShare}
              className="w-11 h-11 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Share track"
            >
              {sharedOk ? <Check className="w-5 h-5 text-emerald-400" /> : <Share2 className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setTab(tab === 'queue' ? null : 'queue')}
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                tab === 'queue' ? 'bg-white text-black' : 'text-white/75 hover:text-white hover:bg-white/10'
              }`}
              aria-label="Toggle Up Next Queue"
            >
              <ListMusic className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Desktop Scrubber + 3-Column Transport Row (unchanged) */}
        <div className="hidden lg:flex items-center gap-3">
          <span className="w-10 text-right text-[11px] font-mono tabular-nums text-white/65 shrink-0">
            {formatDuration(currentTime)}
          </span>
          <SlimSlider
            value={currentTime}
            max={duration || 1}
            step={0.5}
            onChange={seek}
            ariaLabel="Playback progress"
            className="flex-1"
          />
          <span className="w-10 text-[11px] font-mono tabular-nums text-white/65 shrink-0">
            {formatDuration(duration)}
          </span>
        </div>

        <div className="hidden lg:grid grid-cols-3 items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45 truncate">
              {contextMeta?.title ? contextMeta.title : 'Now Playing'}
            </span>
          </div>

          <div className="flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={toggleShuffle}
              className={`relative p-1.5 transition-colors cursor-pointer ${
                shuffle ? 'text-white' : 'text-white/55 hover:text-white'
              }`}
              title="Shuffle"
              aria-label="Toggle shuffle"
            >
              <Shuffle className="w-4 h-4" />
              {shuffle && <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />}
            </button>

            <button
              type="button"
              onClick={playPrev}
              className="text-white/85 hover:text-white hover:scale-105 transition-all cursor-pointer"
              aria-label="Previous"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-[0_8px_28px_rgba(0,0,0,0.45)] cursor-pointer shrink-0"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playNext()}
              className="text-white/85 hover:text-white hover:scale-105 transition-all cursor-pointer"
              aria-label="Next"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              className={`relative p-1.5 transition-colors cursor-pointer ${
                repeatMode !== 'off' ? 'text-white' : 'text-white/55 hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
              aria-label={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              {repeatMode !== 'off' && <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />}
            </button>
          </div>

          <div className="flex items-center justify-end gap-2">
            {onOpenEq && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenEq();
                }}
                className="p-2 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Audio & Equalizer"
                aria-label="Open Equalizer (Fullscreen)"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab(tab === 'lyrics' ? null : 'lyrics')}
              className={`relative p-2 rounded-full transition-colors cursor-pointer ${
                tab === 'lyrics' ? 'text-white bg-white/15' : 'text-white/60 hover:text-white hover:bg-white/10'
              }`}
              title="Toggle Lyrics"
              aria-label="Toggle Lyrics"
            >
              <Mic2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTab(tab === 'queue' ? null : 'queue')}
              className={`relative p-2 rounded-full transition-colors cursor-pointer ${
                tab === 'queue' ? 'text-white bg-white/15' : 'text-white/60 hover:text-white hover:bg-white/10'
              }`}
              title="Toggle Up Next Queue"
              aria-label="Toggle Up Next Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 w-28 ml-1">
              <button
                type="button"
                onClick={() => setVolume(volume > 0 ? 0 : 0.8)}
                className="text-white/70 hover:text-white transition-colors cursor-pointer"
                aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              >
                {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <SlimSlider
                value={volume}
                max={1}
                step={0.02}
                onChange={setVolume}
                ariaLabel="Volume"
                className="flex-1"
              />
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile More Options BottomSheet (Sleep Timer, Equalizer, Add to Playlist, Share) */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => {
          setMoreSheetOpen(false);
          setMoreView('main');
        }}
        title={
          moreView === 'timer'
            ? 'Sleep timer'
            : moreView === 'playlist'
              ? 'Add to playlist'
              : currentTrack.title
        }
        subtitle={moreView === 'main' ? currentTrack.artist_name : undefined}
        zClass="z-[80]"
      >
        {moreView === 'main' && (
          <div className="space-y-1 pb-2">
            <button
              type="button"
              onClick={() => setMoreView('timer')}
              className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <span className="inline-flex items-center gap-3.5">
                <Moon className="w-5 h-5 text-brand-muted" />
                Sleep timer
              </span>
              {sleepMinutesLeft && <span className="font-mono text-xs text-white/70">{sleepMinutesLeft}m</span>}
            </button>
            {onOpenEq && (
              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  onOpenEq();
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <SlidersHorizontal className="w-5 h-5 text-brand-muted" />
                Audio &amp; Equalizer
              </button>
            )}
            {loggedIn && (
              <button
                type="button"
                onClick={() => setMoreView('playlist')}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <ListPlus className="w-5 h-5 text-brand-muted" />
                Add to playlist
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                void handleShare();
              }}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <Share2 className="w-5 h-5 text-brand-muted" />
              Share track
            </button>
          </div>
        )}

        {moreView === 'timer' && (
          <div className="space-y-1 pb-2">
            {[15, 30, 60].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setSleepTimer(m);
                  showToast(`Sleep timer set for ${m}m`);
                  setMoreSheetOpen(false);
                  setMoreView('main');
                }}
                className="w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                {m} minutes
              </button>
            ))}
            {sleepMinutesLeft && (
              <button
                type="button"
                onClick={() => {
                  setSleepTimer(null);
                  showToast('Sleep timer turned off');
                  setMoreSheetOpen(false);
                  setMoreView('main');
                }}
                className="w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium text-red-300 hover:bg-red-500/10 cursor-pointer"
              >
                Turn off timer
              </button>
            )}
          </div>
        )}

        {moreView === 'playlist' && (
          <div className="space-y-1 pb-2">
            {playlistsQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-brand-muted">Loading playlists...</p>
            ) : playlistsQuery.data?.owned.length ? (
              playlistsQuery.data.owned.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => addMutation.mutate(pl.id)}
                  className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
                >
                  <span className="truncate">{pl.title}</span>
                  {addedTo === pl.id && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                </button>
              ))
            ) : (
              <p className="py-6 text-center text-xs text-brand-muted">No playlists yet. Create one in Library.</p>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
