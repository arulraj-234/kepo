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
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDuration, getToken } from '../../shared/api';
import { EqualizerBars } from '../../shared/components/EqualizerBars';
import { useToast } from '../../shared/ToastContext';
import type { PlaylistSummary } from '../../shared/types';
import { usePlaybackTime, usePlayer } from './PlayerContext';

type PanelTab = 'lyrics' | 'queue';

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

export function NowPlayingModal() {
  const currentTime = usePlaybackTime();
  const {
    currentTrack,
    isPlaying,
    duration,
    volume,
    queue,
    queueIndex,
    likedIds,
    isNowPlayingOpen,
    shuffle,
    repeatMode,
    autoplay,
    sleepMinutesLeft,
    isBuffering,
    resolvedTrackId,
    audioQuality,
    setIsNowPlayingOpen,
    togglePlay,
    playNext,
    playPrev,
    playFromQueue,
    toggleShuffle,
    cycleRepeat,
    toggleAutoplay,
    setSleepTimer,
    seek,
    setVolume,
    toggleLike,
  } = usePlayer();

  const [tab, setTab] = useState<PanelTab>('lyrics');
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [addedTo, setAddedTo] = useState<string | null>(null);
  const [sharedOk, setSharedOk] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const headerTouchYRef = useRef<number | null>(null);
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
    enabled: Boolean(isNowPlayingOpen && lyricsId),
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
  useEffect(() => {
    if (tab === 'lyrics' && isNowPlayingOpen && activeLyricIdx >= 0) {
      activeLineRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeLyricIdx, tab, isNowPlayingOpen]);

  const playlistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn && playlistMenuOpen,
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
    const text = `${currentTrack.title} — ${currentTrack.artist_name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: currentTrack.title, text });
      } else {
        await navigator.clipboard.writeText(text);
        showToast('Track info copied');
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
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col bg-[#08080a]"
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
        className="relative z-20 shrink-0 grid grid-cols-[1fr_auto_1fr] items-center w-full max-w-7xl mx-auto px-5 md:px-10 py-3 gap-2"
      >
        <div className="flex justify-start">
          <button
            type="button"
            onClick={() => setIsNowPlayingOpen(false)}
            className="w-10 h-10 rounded-full bg-black/25 hover:bg-white/15 backdrop-blur-md text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Minimize player"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>

        <div className="text-center min-w-0 max-w-[56vw]">
          <p className="text-[10px] uppercase tracking-[0.22em] font-semibold text-white/60">
            Playing from {currentTrack.album_name ? 'Album' : 'Queue'}
          </p>
          {currentTrack.album_name && (
            currentTrack.album_id ? (
              <Link
                to={`/album/${currentTrack.album_id}`}
                onClick={() => setIsNowPlayingOpen(false)}
                className="block text-xs md:text-sm font-bold text-white/95 truncate hover:underline mt-0.5"
              >
                {currentTrack.album_name}
              </Link>
            ) : (
              <p className="text-xs md:text-sm font-bold text-white/95 truncate mt-0.5">{currentTrack.album_name}</p>
            )
          )}
        </div>

        <div className="relative flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setSleepMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full backdrop-blur-md text-xs font-semibold transition-colors cursor-pointer ${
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
          )}
        </div>
      </header>

      {/* Main Cinema Stage (no outer scrollbar — lyrics/queue scroll smoothly inside their own canvas) */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-7xl mx-auto px-5 md:px-10 flex flex-col lg:grid lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-14 xl:gap-20 items-center overflow-y-auto lg:overflow-hidden no-scrollbar">
        {/* Left: Crisp Unadorned Artwork + Track Identity */}
        <div className="w-full max-w-[340px] sm:max-w-[380px] lg:max-w-[400px] mx-auto flex flex-col shrink-0 py-3 lg:py-0">
          <div
            onTouchStart={(e) => {
              touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchMove={(e) => {
              if (!touchStartRef.current) return;
              const dx = e.touches[0].clientX - touchStartRef.current.x;
              const dy = e.touches[0].clientY - touchStartRef.current.y;
              if (Math.abs(dx) > Math.abs(dy)) setDragX(dx * 0.6);
            }}
            onTouchEnd={() => {
              if (dragX < -55) void playNext();
              else if (dragX > 55) playPrev();
              setDragX(0);
              touchStartRef.current = null;
            }}
            style={{
              transform: dragX ? `translateX(${dragX}px) rotate(${dragX * 0.02}deg)` : undefined,
              transition: dragX === 0 ? 'transform 200ms ease-out' : 'none',
            }}
            className="w-full aspect-square rounded-xl overflow-hidden bg-black/30 shadow-[0_32px_80px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/10 touch-pan-y select-none"
          >
            <img
              src={currentTrack.cover_url}
              alt={currentTrack.title}
              draggable={false}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="mt-6 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white truncate leading-tight">
                {currentTrack.title}
              </h2>
              <div className="text-sm sm:text-base text-white/70 truncate mt-1 font-medium">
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

            <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
              {loggedIn && (
                <div className="relative">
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
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={handleShare}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Share track"
                title="Share"
              >
                {sharedOk ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors hover:bg-white/10 cursor-pointer ${
                  isLiked ? 'text-accent-like' : 'text-white/70 hover:text-white'
                }`}
                aria-label={isLiked ? 'Unlike' : 'Like'}
              >
                <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Open Floating Lyrics / Up Next Canvas (ZERO boxy border, Spotify-scale typography!) */}
        <div className="w-full min-h-[260px] lg:min-h-0 lg:h-[calc(100%-1rem)] flex flex-col overflow-hidden mt-4 lg:mt-0 pb-6 lg:pb-0">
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
          </div>

          {/* Faded Edge Scroll Canvas */}
          <div className="flex-1 min-h-0 overflow-y-auto sleek-scroll lyrics-fade-mask pr-3 py-8">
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
                <div className="space-y-3 text-xl sm:text-2xl lg:text-[1.75rem] font-bold leading-[1.5] tracking-tight text-white/90 animate-blur-fade py-2">
                  {lyricsQuery.data.lines.map((line, i) => (
                    <p key={i} className={line ? '' : 'h-5'}>
                      {line}
                    </p>
                  ))}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <Mic2 className="w-8 h-8 text-white/25 mb-3" />
                  <p className="text-base font-bold text-white/70">No lyrics for this track</p>
                  <p className="text-xs text-white/45 mt-1">Enjoy the music — lyrics aren&apos;t available yet.</p>
                </div>
              )
            ) : queue.length === 0 ? (
              <p className="text-sm text-white/55 py-10 text-center">Your queue is empty.</p>
            ) : (
              <div className="space-y-1 py-2">
                {queue.map((t, idx) => {
                  const active = idx === queueIndex;
                  return (
                    <button
                      key={`${t.source}:${t.id}:${idx}`}
                      type="button"
                      onClick={() => playFromQueue(idx)}
                      className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        active ? 'bg-white/14' : 'hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="w-5 text-center font-mono text-xs text-white/50 shrink-0 flex items-center justify-center">
                        {active ? <EqualizerBars playing={isPlaying} /> : idx + 1}
                      </span>
                      <img
                        src={t.cover_url}
                        alt={t.title}
                        className="w-11 h-11 rounded-md object-cover shrink-0 shadow-md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${active ? 'text-white' : 'text-white/90'}`}>
                          {t.title}
                        </p>
                        <p className="text-xs text-white/55 truncate mt-0.5">{t.artist_name}</p>
                      </div>
                      <span className="font-mono text-xs text-white/45 tabular-nums shrink-0">
                        {formatDuration(t.duration_sec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Anchored Full-Width Bottom Transport Dock (Spotify Fullscreen signature) */}
      <footer className="relative z-20 shrink-0 w-full max-w-7xl mx-auto px-5 md:px-10 pt-3 pb-2 space-y-2.5 border-t border-white/[0.08] bg-black/25 backdrop-blur-md lg:bg-transparent lg:border-t-0 lg:backdrop-blur-none">
        {/* Full-width custom scrubber */}
        <div className="flex items-center gap-3">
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

        {/* 3-Column Transport Row */}
        <div className="grid grid-cols-3 items-center gap-3">
          {/* Left: Autoplay + subtle audio quality */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={toggleAutoplay}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                autoplay
                  ? 'bg-white/16 text-white hover:bg-white/22'
                  : 'text-white/55 hover:text-white hover:bg-white/10'
              }`}
              title="Toggle Autoplay Radio"
            >
              <Radio className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Radio {autoplay ? 'On' : 'Off'}</span>
            </button>
            {audioQuality && (
              <span className="hidden md:inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-white/45">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
                {audioQuality}
              </span>
            )}
          </div>

          {/* Center: Crisp Pure White Play/Pause */}
          <div className="flex items-center justify-center gap-4 sm:gap-6">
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
              <SkipBack className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-[0_8px_28px_rgba(0,0,0,0.45)] cursor-pointer shrink-0"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-5 h-5 sm:w-6 sm:h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playNext()}
              className="text-white/85 hover:text-white hover:scale-105 transition-all cursor-pointer"
              aria-label="Next"
            >
              <SkipForward className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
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

          {/* Right: Sleek Custom Volume Slider */}
          <div className="flex items-center justify-end gap-2">
            <div className="hidden sm:flex items-center gap-2 w-32">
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
    </div>
  );
}
