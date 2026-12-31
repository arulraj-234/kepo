import {
  Check,
  CornerDownRight,
  Flag,
  Heart,
  ListPlus,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, formatDuration, getToken } from '../api';
import type { PlaylistSummary, Track } from '../types';
import { useToast } from '../ToastContext';
import { usePlayer } from '../../modules/player/PlayerContext';
import { BottomSheet } from './BottomSheet';
import { EqualizerBars } from './EqualizerBars';

export function TrackRow({
  track,
  index,
  isActive,
  isPlaying,
  isLiked,
  onPlay,
  onToggleLike,
  onRemove,
}: {
  track: Track;
  index?: number;
  isActive: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: () => void;
  onToggleLike?: () => void;
  onRemove?: () => void;
}) {
  const navigate = useNavigate();
  const { addToQueue, playNextInQueue } = usePlayer();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetView, setSheetView] = useState<'main' | 'playlist' | 'flag'>('main');
  const [addedTo, setAddedTo] = useState<string | null>(null);
  const [swipeX, setSwipeX] = useState(0);
  const swipeOriginRef = useRef<{ x: number; y: number } | null>(null);
  const loggedIn = Boolean(getToken());

  const playlistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn && (menuOpen || (sheetOpen && sheetView === 'playlist')),
  });

  const addMutation = useMutation({
    mutationFn: (playlistId: string) =>
      apiRequest(`/v2/library/playlists/${playlistId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
          source: track.source,
          external_id: track.id,
          snapshot: track,
        }),
      }),
    onSuccess: (_data, playlistId) => {
      setAddedTo(playlistId);
      const plName = playlistsQuery.data?.owned.find((p) => p.id === playlistId)?.title;
      showToast(plName ? `Added to "${plName}"` : 'Added to playlist');
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      qc.invalidateQueries({ queryKey: ['playlist', 'local', playlistId] });
      setTimeout(() => {
        setAddedTo(null);
        setMenuOpen(false);
        setSheetOpen(false);
        setSheetView('main');
      }, 550);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Failed to add to playlist', 'error');
    },
  });

  const flagMutation = useMutation({
    mutationFn: (reason: 'instrumental' | 'wrong_song' | 'low_quality') =>
      apiRequest('/v2/catalog/tracks/flag', {
        method: 'POST',
        body: JSON.stringify({
          source: track.source,
          external_id: track.id,
          reason,
          title: track.title,
          artist_name: track.artist_name,
        }),
      }),
    onSuccess: () => {
      showToast('Track reported — thanks for keeping Kepo clean');
      setSheetOpen(false);
      setSheetView('main');
    },
    onError: (err) => showToast(err instanceof Error ? err.message : 'Could not report track', 'error'),
  });

  const handleShare = async () => {
    const url = `${window.location.origin}/discover?play=${encodeURIComponent(track.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: track.title, text: `${track.title} — ${track.artist_name}`, url });
      } else {
        await navigator.clipboard.writeText(url);
        showToast('Share link copied');
      }
    } catch {
      // cancelled
    }
    setSheetOpen(false);
  };

  const primaryArtist = track.artists?.find((a) => a.id && (a.source === 'jiosaavn' || a.source === 'deezer'));

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (Math.abs(swipeX) > 12) return;
          onPlay();
        }}
        onTouchStart={(e) => {
          swipeOriginRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchMove={(e) => {
          const orig = swipeOriginRef.current;
          if (!orig) return;
          const dx = e.touches[0].clientX - orig.x;
          const dy = e.touches[0].clientY - orig.y;
          if (dx > 8 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            setSwipeX(Math.min(82, dx * 0.72));
          }
        }}
        onTouchEnd={() => {
          if (swipeX >= 56) {
            addToQueue(track);
          }
          setSwipeX(0);
          swipeOriginRef.current = null;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlay();
          }
        }}
        style={{
          ...(isActive
            ? {
                backgroundColor: 'rgba(var(--kepo-accent), 0.08)',
                borderColor: 'rgba(var(--kepo-accent), 0.22)',
              }
            : undefined),
          transform: swipeX > 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swipeX === 0 ? 'transform 180ms ease-out' : 'none',
        }}
        className={`group relative flex items-center gap-3 px-2.5 sm:px-3 py-2 min-h-[58px] rounded-xl border cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/40 touch-pan-y ${
          isActive ? '' : 'border-transparent hover:bg-white/[0.05] active:bg-white/[0.07]'
        }`}
      >
        {typeof index === 'number' && (
          <span className="hidden sm:flex w-6 text-center text-xs text-brand-muted font-mono tabular-nums shrink-0 items-center justify-center">
            {isActive ? <EqualizerBars playing={isPlaying} /> : index + 1}
          </span>
        )}

        <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-white/[0.05] shrink-0 flex items-center justify-center">
          {track.cover_url ? (
            <img
              src={track.cover_url}
              alt={track.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : (
            <Music className="w-4 h-4 text-brand-muted" />
          )}
          <span
            className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity ${
              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isActive && isPlaying ? (
              <Pause className="w-4 h-4 text-white fill-current" />
            ) : (
              <Play className="w-4 h-4 text-white fill-current ml-0.5" />
            )}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="text-sm font-semibold line-clamp-1 sm:truncate"
            style={isActive ? { color: 'rgb(var(--kepo-accent))' } : undefined}
          >
            {track.title}
          </div>
          <div className="text-xs text-brand-muted truncate mt-0.5">
            {track.explicit && (
              <span
                className="inline-block align-middle mr-1.5 px-1 py-0.5 rounded-[3px] bg-white/[0.14] font-mono text-[9px] font-bold leading-none text-white/80"
                title="Explicit"
              >
                E
              </span>
            )}
            {track.artists && track.artists.length > 0 ? (
              track.artists.slice(0, 2).map((a, i) => (
                <span key={`${a.id || a.name}-${i}`}>
                  {i > 0 && ', '}
                  {a.id && (a.source === 'jiosaavn' || a.source === 'deezer') ? (
                    <Link
                      to={`/artist/${a.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:text-white hover:underline"
                    >
                      {a.name}
                    </Link>
                  ) : (
                    a.name
                  )}
                </span>
              ))
            ) : (
              <span>{track.artist_name}</span>
            )}
          </div>
        </div>

        {/* Desktop hover actions */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            playNextInQueue(track);
          }}
          className="hidden md:inline-flex p-1.5 rounded-full text-brand-muted opacity-0 group-hover:opacity-100 hover:text-white transition-all cursor-pointer"
          title="Play next"
          aria-label="Play next"
        >
          <CornerDownRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addToQueue(track);
          }}
          className="hidden md:inline-flex p-1.5 rounded-full text-brand-muted opacity-0 group-hover:opacity-100 hover:text-white transition-all cursor-pointer"
          title="Add to queue"
          aria-label="Add to queue"
        >
          <Plus className="w-4 h-4" />
        </button>

        {loggedIn && (
          <div className="hidden md:block relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="p-1.5 rounded-full text-brand-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-white transition-all cursor-pointer"
              title="Add to playlist"
              aria-label="Add to playlist"
            >
              <ListPlus className="w-4 h-4" />
            </button>

            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden="true" />
                <div className="absolute right-0 top-9 z-50 w-52 rounded-xl bg-brand-surface border border-white/[0.1] shadow-2xl p-1.5 space-y-0.5">
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-muted">
                    Add to playlist
                  </p>
                  {playlistsQuery.isLoading ? (
                    <p className="px-2.5 py-2 text-xs text-brand-muted">Loading...</p>
                  ) : playlistsQuery.data?.owned.length ? (
                    playlistsQuery.data.owned.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => addMutation.mutate(pl.id)}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs text-brand-primary hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <span className="truncate">{pl.title}</span>
                        {addedTo === pl.id && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                      </button>
                    ))
                  ) : (
                    <p className="px-2.5 py-2 text-xs text-brand-muted">No playlists yet.</p>
                  )}
                  <div className="border-t border-white/[0.07] mt-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setSheetView('flag');
                        setSheetOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs text-brand-muted hover:text-white hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" /> Report track
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {onToggleLike && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike();
            }}
            className={`hidden sm:inline-flex p-2 rounded-full transition-colors cursor-pointer ${
              isLiked ? 'text-accent-like' : 'text-brand-muted opacity-70 hover:opacity-100 hover:text-white'
            }`}
            aria-label={isLiked ? 'Remove like' : 'Like track'}
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
          </button>
        )}

        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="hidden md:inline-flex p-1.5 rounded-full text-brand-muted opacity-0 group-hover:opacity-100 hover:text-red-300 transition-all cursor-pointer"
            title="Remove from playlist"
            aria-label="Remove from playlist"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}

        {/* Mobile / universal ⋯ bottom-sheet trigger (clean 40x40 touch target) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSheetView('main');
            setSheetOpen(true);
          }}
          aria-label="More options"
          className="md:hidden w-10 h-10 -mr-1.5 rounded-full flex items-center justify-center text-brand-muted hover:text-white active:bg-white/10 shrink-0 cursor-pointer"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>

        <span className="hidden sm:inline-block text-xs text-brand-muted font-mono tabular-nums w-10 text-right shrink-0">
          {formatDuration(track.duration_sec)}
        </span>
      </div>

      {/* Native Slide-Up Action Sheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setSheetView('main');
        }}
        title={sheetView === 'playlist' ? 'Add to playlist' : sheetView === 'flag' ? 'Report track' : track.title}
        subtitle={sheetView === 'main' ? track.artist_name : `${track.title} · ${track.artist_name}`}
      >
        {sheetView === 'main' && (
          <div className="space-y-1 pb-2">
            {onToggleLike && (
              <button
                type="button"
                onClick={() => {
                  onToggleLike();
                  setSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <Heart className={`w-5 h-5 ${isLiked ? 'text-accent-like fill-current' : 'text-brand-muted'}`} />
                {isLiked ? 'Remove from Liked' : 'Like track'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playNextInQueue(track);
                setSheetOpen(false);
              }}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <CornerDownRight className="w-5 h-5 text-brand-muted" />
              Play Next
            </button>
            <button
              type="button"
              onClick={() => {
                addToQueue(track);
                setSheetOpen(false);
              }}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <Plus className="w-5 h-5 text-brand-muted" />
              Add to Queue
            </button>
            {loggedIn && (
              <button
                type="button"
                onClick={() => setSheetView('playlist')}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <ListPlus className="w-5 h-5 text-brand-muted" />
                Add to Playlist
              </button>
            )}
            {primaryArtist && (
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  navigate(`/artist/${primaryArtist.id}`);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <UserIcon className="w-5 h-5 text-brand-muted" />
                Go to {primaryArtist.name}
              </button>
            )}
            <button
              type="button"
              onClick={handleShare}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <Share2 className="w-5 h-5 text-brand-muted" />
              Share track
            </button>
            <button
              type="button"
              onClick={() => setSheetView('flag')}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-white/80 hover:bg-white/[0.08] cursor-pointer"
            >
              <Flag className="w-5 h-5 text-brand-muted" />
              Report (instrumental / wrong song)
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={() => {
                  onRemove();
                  setSheetOpen(false);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-red-300 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
                Remove from playlist
              </button>
            )}
          </div>
        )}

        {sheetView === 'playlist' && (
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

        {sheetView === 'flag' && (
          <div className="space-y-1.5 pb-2">
            {(
              [
                { id: 'instrumental', label: 'Music only / Instrumental' },
                { id: 'wrong_song', label: 'Wrong song / Wrong version' },
                { id: 'low_quality', label: 'Bad audio / Distorted' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={flagMutation.isPending}
                onClick={() => flagMutation.mutate(opt.id)}
                className="w-full text-left px-3.5 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] text-sm font-medium text-white cursor-pointer disabled:opacity-50"
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </BottomSheet>
    </>
  );
}
