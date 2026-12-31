import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
  PanelRight,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDuration } from '../../shared/api';
import { EqualizerModal } from './EqualizerModal';
import { NowPlayingModal } from './NowPlayingModal';
import { usePlaybackTime, usePlayer } from './PlayerContext';
import { UpNextSections } from './UpNextSections';

export function BottomPlayer() {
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
    autoplay,
    likedIds,
    isQueueOpen,
    isRightRailOpen,
    isNowPlayingOpen,
    shuffle,
    repeatMode,
    sleepMinutesLeft,
    playbackError,
    isBuffering,
    togglePlay,
    playNext,
    playPrev,
    playFromBucket,
    removeFromBucket,
    moveInBucket,
    clearUserQueue,
    clearQueue,
    toggleQueue,
    toggleRightRail,
    setIsNowPlayingOpen,
    openLyricsView,
    toggleShuffle,
    cycleRepeat,
    seek,
    setVolume,
    toggleLike,
  } = usePlayer();

  const swipeStartX = useRef<number | null>(null);
  const [eqOpen, setEqOpen] = useState(false);

  useEffect(() => {
    if (!isQueueOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggleQueue();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isQueueOpen, toggleQueue]);

  if (!currentTrack) return null;
  const isLiked = likedIds.has(`${currentTrack.source}:${currentTrack.id}`);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const primaryArtist = currentTrack.artists?.[0];

  return (
    <>
      <NowPlayingModal isEqOpen={eqOpen} onOpenEq={() => setEqOpen(true)} />
      <EqualizerModal open={eqOpen} isPlaying={isPlaying} onClose={() => setEqOpen(false)} />

      {playbackError && (
        <div
          style={{ bottom: 'calc(var(--safe-bottom) + 8.95rem)' }}
          className="fixed md:!bottom-22 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-[#1a1112]/95 border border-[#d92027]/60 text-[11px] font-medium text-[#ff8a8e] shadow-xl whitespace-nowrap max-w-[92vw] truncate"
        >
          {playbackError}
        </div>
      )}

      {isQueueOpen && !isNowPlayingOpen && (
        <>
          <div className="fixed inset-0 z-[60]" onClick={toggleQueue} aria-hidden="true" />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Up Next queue"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 0.5rem)' }}
            className="animate-sheet-up md:animate-pop-in fixed bottom-0 left-0 right-0 md:bottom-22 md:left-auto md:right-4 z-[65] md:w-80 max-h-[72vh] md:max-h-[55vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-[#16161a]/98 backdrop-blur-xl border-t md:border border-white/[0.1] shadow-2xl overflow-hidden md:!pb-0"
          >
            <div className="pt-2.5 md:hidden flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-white/25" />
            </div>
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
            <div>
              <h3 className="text-sm font-bold text-white">Up Next</h3>
              <p className="text-[11px] text-brand-muted font-mono">
                {queue.length} {queue.length === 1 ? 'track' : 'tracks'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={clearQueue}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold text-brand-muted hover:text-white hover:bg-white/[0.08]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={toggleQueue}
                className="p-1.5 rounded-full text-brand-muted hover:text-white hover:bg-white/[0.08]"
                aria-label="Close queue"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            <UpNextSections
              userQueue={userQueue}
              contextTracks={contextTracks}
              contextIndex={contextIndex}
              contextMeta={contextMeta}
              autoplayTracks={autoplayTracks}
              autoplayEnabled={autoplay}
              repeatMode={repeatMode}
              compact
              onPlayItem={playFromBucket}
              onRemoveItem={removeFromBucket}
              onMoveItem={moveInBucket}
              onClearUserQueue={clearUserQueue}
            />
          </div>
        </aside>
        </>
      )}

      <footer
        aria-hidden={isNowPlayingOpen}
        onTouchStart={(e) => {
          swipeStartX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (swipeStartX.current === null) return;
          const dx = e.changedTouches[0].clientX - swipeStartX.current;
          if (dx < -55) void playNext();
          else if (dx > 55) playPrev();
          swipeStartX.current = null;
        }}
        style={{
          bottom: 'calc(var(--safe-bottom) + 4.45rem)',
          borderColor: 'rgba(var(--kepo-accent), 0.22)',
          boxShadow: '0 10px 35px -10px rgba(var(--kepo-accent), 0.18)',
        }}
        className={`fixed left-3 right-3 md:!bottom-0 md:left-0 md:right-0 z-40 h-16 md:h-[82px] rounded-2xl md:rounded-none bg-brand-surface/95 md:bg-black/95 backdrop-blur-xl border md:border-0 px-3 md:px-5 flex items-center justify-between gap-3 md:gap-4 overflow-hidden transition-[border-color,box-shadow] duration-500 ${
          isNowPlayingOpen ? 'invisible pointer-events-none' : ''
        }`}
      >
        {/* Mobile bottom hairline progress indicator */}
        <div className="md:hidden absolute bottom-0 inset-x-0 h-[2px] bg-white/[0.08]">
          <div
            className="h-full transition-[width] duration-200"
            style={{ width: `${progressPct}%`, backgroundColor: 'rgb(var(--kepo-accent))' }}
          />
        </div>

        {/* Left: Cover + Title (click to expand Now Playing, artist name navigates directly) */}
        <div className="flex items-center gap-3 min-w-0 flex-1 md:flex-none md:w-1/3">
          <div className="flex items-center gap-3 min-w-0 text-left group">
            <img
              src={currentTrack.cover_url}
              alt={currentTrack.title}
              onClick={() => setIsNowPlayingOpen(true)}
              className="w-10 h-10 md:w-12 md:h-12 rounded-lg object-cover bg-white/[0.06] shrink-0 group-hover:brightness-90 transition cursor-pointer"
            />
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => setIsNowPlayingOpen(true)}
                className="block max-w-full text-left text-xs md:text-sm font-semibold truncate text-white hover:underline cursor-pointer"
              >
                {currentTrack.title}
              </button>
              {primaryArtist?.id && (primaryArtist.source === 'jiosaavn' || primaryArtist.source === 'deezer') ? (
                <Link
                  to={`/artist/${primaryArtist.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="block max-w-full text-[11px] md:text-xs text-brand-muted truncate hover:text-white hover:underline"
                >
                  {currentTrack.artist_name}
                </Link>
              ) : (
                <p
                  onClick={() => setIsNowPlayingOpen(true)}
                  className="text-[11px] md:text-xs text-brand-muted truncate cursor-pointer"
                >
                  {currentTrack.artist_name}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => toggleLike(currentTrack)}
            className={`flex p-1.5 rounded-full transition-colors cursor-pointer ${
              isLiked ? 'text-accent-like' : 'text-brand-muted hover:text-white'
            }`}
            aria-label={isLiked ? 'Unlike' : 'Like'}
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Center: Controls + Scrubber */}
        <div className="flex flex-col items-center gap-1.5 md:flex-1 md:max-w-md shrink-0">
          <div className="flex items-center gap-2.5 md:gap-4">
            <button
              type="button"
              onClick={toggleShuffle}
              style={shuffle ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              className={`hidden md:inline-flex transition-colors ${shuffle ? '' : 'text-brand-muted hover:text-white'}`}
              title="Shuffle"
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button type="button" onClick={playPrev} className="hidden sm:inline-flex text-brand-muted hover:text-white transition-colors" aria-label="Previous">
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-all cursor-pointer"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button type="button" onClick={() => void playNext()} className="text-brand-muted hover:text-white transition-colors p-1" aria-label="Next">
              <SkipForward className="w-4 h-4 md:w-5 md:h-5" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              style={repeatMode !== 'off' ? { color: 'rgb(var(--kepo-accent))' } : undefined}
              className={`hidden md:inline-flex transition-colors ${
                repeatMode !== 'off' ? '' : 'text-brand-muted hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>
          </div>
          <div className="w-full hidden md:flex items-center gap-2.5 text-[11px] text-brand-muted font-mono tabular-nums">
            <span className="w-9 text-right">{formatDuration(currentTime)}</span>
            <div className="group/slider relative flex-1 flex items-center h-4">
              <div className="pointer-events-none absolute inset-x-0 h-[4px] rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.5}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Seek"
                className="kepo-slider relative z-10 w-full"
              />
            </div>
            <span className="w-9">{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Right: Lyrics + Queue + Volume + Expand */}
        <div className="flex items-center justify-end gap-1 md:gap-1.5 w-auto md:w-1/3">
          {sleepMinutesLeft && (
            <button
              type="button"
              onClick={() => setIsNowPlayingOpen(true)}
              className="hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 text-[10px] font-mono text-white/80 hover:bg-white/15 cursor-pointer"
              title="Sleep timer active"
            >
              <Moon className="w-3 h-3" /> {sleepMinutesLeft}m
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEqOpen(true);
            }}
            className="hidden sm:inline-flex p-2 rounded-full text-brand-muted hover:text-white transition-colors cursor-pointer"
            title="Audio & Equalizer"
            aria-label="Open Equalizer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={openLyricsView}
            className="hidden sm:inline-flex p-2 rounded-full text-brand-muted hover:text-white transition-colors cursor-pointer"
            title="Lyrics"
            aria-label="Open Lyrics"
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleQueue}
            className={`p-2 rounded-full transition-colors cursor-pointer ${
              isQueueOpen ? 'bg-white/[0.12] text-white' : 'text-brand-muted hover:text-white'
            }`}
            aria-label="Toggle queue"
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVolume(volume > 0 ? 0 : 0.8)}
              className="text-brand-muted hover:text-white transition-colors"
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              title={volume === 0 ? 'Unmute (M)' : 'Mute (M)'}
            >
              {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <div className="group/slider relative w-24 flex items-center h-4">
              <div className="pointer-events-none absolute inset-x-0 h-[4px] rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white"
                  style={{ width: `${Math.min(100, Math.max(0, volume * 100))}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="kepo-slider relative z-10 w-full"
                aria-label="Volume"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={toggleRightRail}
            className={`hidden xl:inline-flex p-2 rounded-full transition-colors cursor-pointer ${
              isRightRailOpen ? 'bg-white/[0.12] text-white' : 'text-brand-muted hover:text-white'
            }`}
            title={isRightRailOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
            aria-label={isRightRailOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
          >
            <PanelRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsNowPlayingOpen(true)}
            className="hidden md:inline-flex p-2 rounded-full text-brand-muted hover:text-white transition-colors"
            title="Now Playing & Lyrics"
            aria-label="Expand player"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </>
  );
}
