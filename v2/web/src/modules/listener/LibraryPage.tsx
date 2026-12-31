import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getToken } from '../../shared/api';
import { prefetchArtist, prefetchPlaylist } from '../../shared/prefetch';
import { MediaCard } from '../../shared/components/MediaCard';
import { EmptyState, ErrorState, ShelfSkeleton } from '../../shared/components/StateViews';
import { TrackRow } from '../../shared/components/TrackRow';
import type { ArtistSummary, PlaylistSummary, Track } from '../../shared/types';
import { usePlayer } from '../player/PlayerContext';

export function LibraryPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { currentTrack, isPlaying, likedIds, playTrack, toggleLike } = usePlayer();
  const loggedIn = Boolean(getToken());
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [actionError, setActionError] = useState('');
  const [likesFilter, setLikesFilter] = useState('');

  const likesQuery = useQuery({
    queryKey: ['library', 'likes'],
    queryFn: () => apiRequest<{ tracks: Track[] }>('/v2/library/likes'),
    enabled: loggedIn,
  });

  const playlistsQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn,
  });

  const followingQuery = useQuery({
    queryKey: ['library', 'following'],
    queryFn: () => apiRequest<{ artists: ArtistSummary[] }>('/v2/library/following'),
    enabled: loggedIn,
  });

  const createPlaylist = useMutation({
    mutationFn: (title: string) =>
      apiRequest('/v2/library/playlists', {
        method: 'POST',
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      setCreateOpen(false);
      setNewTitle('');
      setActionError('');
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to create playlist');
    },
  });

  if (!loggedIn) {
    return (
      <EmptyState
        title="Sign in to save your library"
        description="Like tracks, create playlists, and follow artists across web and mobile."
        actionLabel="Sign in"
        onAction={() => navigate('/login')}
      />
    );
  }

  return (
    <div className="space-y-10 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl md:text-3xl font-black tracking-tight">Library</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/stats')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-white text-xs font-semibold transition-colors"
          >
            <BarChart3 className="w-4 h-4" />
            Stats
          </button>
          <button
            type="button"
            onClick={() => {
              setActionError('');
              setNewTitle('');
              setCreateOpen(true);
            }}
            style={{ backgroundColor: 'rgb(var(--kepo-accent))' }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-black text-xs font-bold hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            New Playlist
          </button>
        </div>
      </div>

      {createOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTitle.trim()) return;
              createPlaylist.mutate(newTitle.trim());
            }}
            className="w-full max-w-sm rounded-2xl bg-brand-surface border border-white/[0.1] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">New Playlist</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 rounded-full text-brand-muted hover:text-white"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={120}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Playlist name"
              className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
            />
            {actionError && <p className="text-xs text-red-300">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-brand-muted hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newTitle.trim() || createPlaylist.isPending}
                style={{ backgroundColor: 'rgb(var(--kepo-accent))' }}
                className="px-5 py-2 rounded-full text-black text-xs font-bold disabled:opacity-50"
              >
                {createPlaylist.isPending ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Your Playlists (0, 1, 2+ tracks always shown) */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Your Playlists</h2>
        {playlistsQuery.isLoading ? (
          <ShelfSkeleton />
        ) : playlistsQuery.isError ? (
          <ErrorState onRetry={() => playlistsQuery.refetch()} />
        ) : playlistsQuery.data?.owned.length ? (
          <div className="flex gap-3 overflow-x-auto no-scrollbar">
            {playlistsQuery.data.owned.map((pl) => (
              <MediaCard
                key={pl.id}
                title={pl.title}
                subtitle={`${pl.song_count} ${pl.song_count === 1 ? 'track' : 'tracks'}`}
                image={pl.cover_url}
                images={pl.cover_urls}
                onHover={() => prefetchPlaylist(qc, pl.id, true)}
                onClick={() => navigate(`/library/playlist/${pl.id}`)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="No playlists yet" description="Create your first playlist — even 1 or 2 tracks works." />
        )}
      </section>

      {/* Saved External Playlists */}
      {Boolean(playlistsQuery.data?.saved.length) && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Saved Playlists</h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar">
            {playlistsQuery.data!.saved.map((pl) => (
              <MediaCard
                key={`${pl.source}:${pl.id}`}
                title={pl.title}
                subtitle={pl.song_count ? `${pl.song_count} tracks` : 'Saved'}
                image={pl.cover_url}
                onHover={() => prefetchPlaylist(qc, pl.id)}
                onClick={() => navigate(`/playlist/${pl.id}`)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Followed Artists */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Following</h2>
        {followingQuery.data?.artists.length ? (
          <div className="flex gap-3 overflow-x-auto no-scrollbar">
            {followingQuery.data.artists.map((a) => (
              <MediaCard key={a.id} title={a.name} subtitle="Artist" image={a.image} round onHover={() => prefetchArtist(qc, a.id)} onClick={() => navigate(`/artist/${a.id}`)} />
            ))}
          </div>
        ) : (
          <EmptyState title="You aren't following any artists yet" description="Tap any artist from Home or Search to follow them." />
        )}
      </section>

      {/* Liked Tracks */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Liked Tracks</h2>
          {(likesQuery.data?.tracks.length ?? 0) > 4 && (
            <input
              type="search"
              value={likesFilter}
              onChange={(e) => setLikesFilter(e.target.value)}
              placeholder="Filter liked tracks..."
              className="w-full sm:w-56 bg-white/[0.05] border border-white/[0.09] rounded-full px-3.5 py-1.5 text-xs text-white outline-none focus:border-white/25"
            />
          )}
        </div>
        {likesQuery.isLoading ? (
          <div className="space-y-2 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
            ))}
          </div>
        ) : likesQuery.isError ? (
          <ErrorState onRetry={() => likesQuery.refetch()} />
        ) : likesQuery.data?.tracks.length ? (
          <div className="space-y-1">
            {likesQuery.data.tracks
              .filter((t) => {
                const q = likesFilter.trim().toLowerCase();
                if (!q) return true;
                return t.title.toLowerCase().includes(q) || t.artist_name.toLowerCase().includes(q);
              })
              .map((track, idx) => (
              <TrackRow
                key={`${track.source}:${track.id}`}
                track={track}
                index={idx}
                isActive={currentTrack?.id === track.id && currentTrack?.source === track.source}
                isPlaying={isPlaying}
                isLiked={likedIds.has(`${track.source}:${track.id}`)}
                onPlay={() => playTrack(track, likesQuery.data!.tracks, { type: 'likes', title: 'Liked Tracks' })}
                onToggleLike={() => toggleLike(track)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="No liked tracks yet" description="Tap the heart icon on any track to save it here." />
        )}
      </section>
    </div>
  );
}
