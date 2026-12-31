import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Bookmark, Check, Pencil, Play, Share2, Trash2, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiRequest, getToken } from '../../shared/api';
import { useToast } from '../../shared/ToastContext';
import { prefetchAlbum } from '../../shared/prefetch';
import { MediaCard } from '../../shared/components/MediaCard';
import { EmptyState, ErrorState } from '../../shared/components/StateViews';
import { TrackRow } from '../../shared/components/TrackRow';
import type { AlbumDetail, ArtistDetail, ArtistSummary, PlaylistDetail, PlaylistSummary, Track } from '../../shared/types';
import { usePlayer } from '../player/PlayerContext';

function DetailSkeleton({ round = false }: { round?: boolean }) {
  return (
    <div className="space-y-8 pb-8 animate-pulse">
      <div className="h-4 w-16 rounded bg-white/[0.06]" />
      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        <div className={`w-40 h-40 bg-white/[0.06] shrink-0 ${round ? 'rounded-full' : 'rounded-2xl'}`} />
        <div className="space-y-3 w-full max-w-sm">
          <div className="h-3 w-20 rounded bg-white/[0.06]" />
          <div className="h-9 w-3/4 rounded bg-white/[0.08]" />
          <div className="h-4 w-1/2 rounded bg-white/[0.05]" />
          <div className="h-9 w-28 rounded-full bg-white/[0.08] mt-2" />
        </div>
      </div>
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}

function ShareLinkButton({ title, text }: { title: string; text: string }) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url });
      } else {
        await navigator.clipboard.writeText(url);
        showToast('Link copied');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // cancelled
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold border border-white/20 text-brand-primary hover:border-white/40 hover:text-white transition-colors cursor-pointer"
      title="Copy share link"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
      {copied ? 'Copied' : 'Share'}
    </button>
  );
}

export function ArtistDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { currentTrack, isPlaying, likedIds, playTrack, toggleLike } = usePlayer();
  const loggedIn = Boolean(getToken());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['artist', id],
    queryFn: () => apiRequest<ArtistDetail>(`/v2/catalog/artists/${id}`),
    enabled: Boolean(id),
  });

  const followingQuery = useQuery({
    queryKey: ['library', 'following'],
    queryFn: () => apiRequest<{ artists: ArtistSummary[] }>('/v2/library/following'),
    enabled: loggedIn,
  });

  const isFollowing = Boolean(
    id && followingQuery.data?.artists.some((a) => a.id === id),
  );

  const followMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ following: boolean }>('/v2/library/following/toggle', {
        method: 'POST',
        body: JSON.stringify({
          source: data!.source || 'jiosaavn',
          external_id: data!.id,
          snapshot: {
            name: data!.name,
            image: data!.image,
            source: data!.source || 'jiosaavn',
          },
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library', 'following'] }),
  });

  if (isLoading) return <DetailSkeleton round />;
  if (isError || !data) return <ErrorState message="Couldn't load this artist." onRetry={() => refetch()} />;

  return (
    <div className="space-y-8 pb-28">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        {data.image ? (
          <img src={data.image} alt={data.name} className="w-36 h-36 md:w-44 md:h-44 rounded-full object-cover shadow-2xl" />
        ) : (
          <div className="w-36 h-36 md:w-44 md:h-44 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-4xl font-black text-white/60 shadow-2xl">
            {data.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="text-center sm:text-left min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-brand-muted font-semibold">
            {data.is_verified && <BadgeCheck className="w-4 h-4 text-sky-400" />}
            <span>{data.is_verified ? 'Verified Artist' : (data.role || 'Artist')}</span>
          </div>
          <h1 className="text-3xl md:text-5xl font-black tracking-tight mt-1">{data.name}</h1>
          {data.fan_count > 0 && (
            <p className="text-xs text-brand-muted mt-2">{data.fan_count.toLocaleString()} listeners</p>
          )}
          {data.bio && (
            <p className="text-xs text-brand-muted/90 mt-2 max-w-2xl line-clamp-3 leading-relaxed whitespace-pre-line">
              {data.bio}
            </p>
          )}
          <div className="mt-4 flex items-center justify-center sm:justify-start gap-2.5">
            {data.top_tracks.length > 0 && (
              <button
                onClick={() => playTrack(data.top_tracks[0], data.top_tracks, { type: 'artist', title: data.name, id: data.id })}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90"
              >
                <Play className="w-4 h-4 fill-current" /> Play
              </button>
            )}
            <button
              onClick={() => (loggedIn ? followMutation.mutate() : navigate('/login'))}
              disabled={followMutation.isPending}
              className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold border transition-colors ${
                isFollowing
                  ? 'bg-white/[0.12] border-white/25 text-white hover:bg-white/[0.18]'
                  : 'bg-transparent border-white/20 text-brand-primary hover:border-white/40 hover:text-white'
              }`}
            >
              {isFollowing ? <Check className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {isFollowing ? 'Following' : 'Follow'}
            </button>
            <ShareLinkButton title={data.name} text={`Listen to ${data.name} on Kepo`} />
          </div>
        </div>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-bold">Top Tracks</h2>
        {data.top_tracks.length ? (
          data.top_tracks.map((track, idx) => (
            <TrackRow
              key={`${track.source}:${track.id}`}
              track={track}
              index={idx}
              isActive={currentTrack?.id === track.id && currentTrack?.source === track.source}
              isPlaying={isPlaying}
              isLiked={likedIds.has(`${track.source}:${track.id}`)}
              onPlay={() => playTrack(track, data.top_tracks, { type: 'artist', title: data.name, id: data.id })}
              onToggleLike={() => toggleLike(track)}
            />
          ))
        ) : (
          <EmptyState title="No top tracks returned for this artist" />
        )}
      </section>

      {data.top_albums.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Albums</h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar">
            {data.top_albums.map((al) => (
              <MediaCard key={al.id} title={al.title} subtitle={al.year || 'Album'} image={al.cover_url} onHover={() => prefetchAlbum(qc, al.id)} onClick={() => navigate(`/album/${al.id}`)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function AlbumDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currentTrack, isPlaying, likedIds, playTrack, toggleLike } = usePlayer();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['album', id],
    queryFn: () => apiRequest<AlbumDetail>(`/v2/catalog/albums/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError || !data) return <ErrorState message="Couldn't load this album." onRetry={() => refetch()} />;

  return (
    <div className="space-y-8 pb-28">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        <img src={data.cover_url} alt={data.title} className="w-40 h-40 rounded-2xl object-cover shadow-2xl" />
        <div className="text-center sm:text-left">
          <p className="text-xs uppercase tracking-widest text-brand-muted font-semibold">Album</p>
          <h1 className="text-3xl md:text-4xl font-black tracking-tight mt-1">{data.title}</h1>
          <p className="text-sm text-brand-muted mt-1">{data.artist_name} {data.year ? `· ${data.year}` : ''}</p>
          <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
            {data.tracks.length > 0 && (
              <button
                onClick={() => playTrack(data.tracks[0], data.tracks, { type: 'album', title: data.title, id: data.id })}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" /> Play Album
              </button>
            )}
            <ShareLinkButton title={data.title} text={`${data.title} by ${data.artist_name} on Kepo`} />
          </div>
        </div>
      </div>

      {data.tracks.length ? (
        <div className="space-y-1">
          {data.tracks.map((track, idx) => (
            <TrackRow
              key={`${track.source}:${track.id}`}
              track={track}
              index={idx}
              isActive={currentTrack?.id === track.id && currentTrack?.source === track.source}
              isPlaying={isPlaying}
              isLiked={likedIds.has(`${track.source}:${track.id}`)}
              onPlay={() => playTrack(track, data.tracks, { type: 'album', title: data.title, id: data.id })}
              onToggleLike={() => toggleLike(track)}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="No tracks available in this album" actionLabel="Retry" onAction={() => refetch()} />
      )}
    </div>
  );
}

export function PlaylistDetailPage({ isLocal = false }: { isLocal?: boolean }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { currentTrack, isPlaying, likedIds, playTrack, toggleLike } = usePlayer();
  const loggedIn = Boolean(getToken());

  const endpoint = isLocal ? `/v2/library/playlists/${id}` : `/v2/catalog/playlists/${id}`;
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [trackFilter, setTrackFilter] = useState('');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['playlist', isLocal ? 'local' : 'catalog', id],
    queryFn: () => apiRequest<PlaylistDetail>(endpoint),
    enabled: Boolean(id),
  });

  const savedQuery = useQuery({
    queryKey: ['library', 'playlists'],
    queryFn: () => apiRequest<{ owned: PlaylistSummary[]; saved: PlaylistSummary[] }>('/v2/library/playlists'),
    enabled: loggedIn && !isLocal,
  });

  const isSaved = Boolean(id && savedQuery.data?.saved.some((p) => p.id === id));

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ saved: boolean }>('/v2/library/playlists/saved/toggle', {
        method: 'POST',
        body: JSON.stringify({
          source: data!.source || 'jiosaavn',
          external_id: data!.id,
          snapshot: {
            id: data!.id,
            source: data!.source || 'jiosaavn',
            title: data!.title,
            cover_url: data!.cover_url,
            song_count: data!.song_count,
          },
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library', 'playlists'] }),
  });

  const renameMutation = useMutation({
    mutationFn: (title: string) =>
      apiRequest(`/v2/library/playlists/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['playlist', 'local', id] });
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      setRenameOpen(false);
      setActionError('');
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to rename playlist');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest(`/v2/library/playlists/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      navigate('/library', { replace: true });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to delete playlist');
    },
  });

  const removeTrackMutation = useMutation({
    mutationFn: (track: Track) =>
      apiRequest(`/v2/library/playlists/${id}/tracks?source=${encodeURIComponent(track.source)}&external_id=${encodeURIComponent(track.id)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['playlist', 'local', id] });
      qc.invalidateQueries({ queryKey: ['library', 'playlists'] });
      setActionError('');
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to remove track');
    },
  });

  if (isLoading) return <DetailSkeleton />;
  if (isError || !data) return <ErrorState message="Couldn't load this playlist." onRetry={() => refetch()} />;

  return (
    <div className="space-y-8 pb-8">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
        {data.cover_url ? (
          <img src={data.cover_url} alt={data.title} className="w-40 h-40 rounded-2xl object-cover shadow-2xl" />
        ) : (() => {
          const collage = data.tracks.map((t) => t.cover_url).filter(Boolean).slice(0, 4);
          if (collage.length >= 4) {
            return (
              <div className="w-40 h-40 rounded-2xl overflow-hidden grid grid-cols-2 grid-rows-2 shadow-2xl shrink-0">
                {collage.map((src, i) => (
                  <img key={`${src}-${i}`} src={src} alt="" className="w-full h-full object-cover" />
                ))}
              </div>
            );
          }
          if (collage.length > 0) {
            return <img src={collage[0]} alt={data.title} className="w-40 h-40 rounded-2xl object-cover shadow-2xl" />;
          }
          return (
            <div className="w-40 h-40 rounded-2xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-4xl font-black text-white/40 shadow-2xl shrink-0">
              {data.title.slice(0, 1).toUpperCase()}
            </div>
          );
        })()}
        <div className="text-center sm:text-left">
          <p className="text-xs uppercase tracking-widest text-brand-muted font-semibold">
            {isLocal ? 'Your Playlist' : 'Playlist'}
          </p>
          <h1 className="text-3xl md:text-4xl font-black tracking-tight mt-1">{data.title}</h1>
          {data.description && <p className="text-sm text-brand-muted mt-1 max-w-lg">{data.description}</p>}
          <p className="text-xs text-brand-muted mt-1 font-mono">
            {data.tracks.length} {data.tracks.length === 1 ? 'track' : 'tracks'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
            {data.tracks.length > 0 && (
              <button
                onClick={() => playTrack(data.tracks[0], data.tracks, { type: 'playlist', title: data.title, id: data.id })}
                style={{ backgroundColor: 'rgb(var(--kepo-accent))' }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-black text-xs font-bold hover:opacity-90"
              >
                <Play className="w-4 h-4 fill-current" /> Play
              </button>
            )}
            {!isLocal && (
              <>
                <button
                  type="button"
                  onClick={() => (loggedIn ? saveMutation.mutate() : navigate('/login'))}
                  disabled={saveMutation.isPending}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold border transition-colors ${
                    isSaved
                      ? 'bg-white/[0.12] border-white/25 text-white'
                      : 'border-white/20 text-brand-primary hover:border-white/40 hover:text-white'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                  {isSaved ? 'Saved' : 'Save'}
                </button>
                <ShareLinkButton title={data.title} text={`Listen to ${data.title} on Kepo`} />
              </>
            )}
            {isLocal && data.is_user_owned && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setRenameTitle(data.title);
                    setRenameOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold border border-white/20 text-brand-primary hover:border-white/40 hover:text-white"
                >
                  <Pencil className="w-3.5 h-3.5" /> Rename
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold border border-red-500/30 text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </>
            )}
          </div>
          {actionError && !renameOpen && !deleteOpen && (
            <p className="text-xs text-red-300 mt-2">{actionError}</p>
          )}
        </div>
      </div>

      {renameOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setRenameOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameTitle.trim() || renameTitle.trim() === data.title) {
                setRenameOpen(false);
                return;
              }
              renameMutation.mutate(renameTitle.trim());
            }}
            className="w-full max-w-sm rounded-2xl bg-brand-surface border border-white/[0.1] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Rename Playlist</h2>
              <button type="button" onClick={() => setRenameOpen(false)} className="p-1 text-brand-muted hover:text-white" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={120}
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/30"
            />
            {actionError && <p className="text-xs text-red-300">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameOpen(false)} className="px-4 py-2 rounded-full text-xs font-semibold text-brand-muted hover:text-white">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!renameTitle.trim() || renameMutation.isPending}
                style={{ backgroundColor: 'rgb(var(--kepo-accent))' }}
                className="px-5 py-2 rounded-full text-black text-xs font-bold disabled:opacity-50"
              >
                {renameMutation.isPending ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-brand-surface border border-white/[0.1] p-5 space-y-4 shadow-2xl">
            <h2 className="text-base font-bold text-white">Delete &ldquo;{data.title}&rdquo;?</h2>
            <p className="text-xs text-brand-muted">This removes the playlist from your library permanently.</p>
            {actionError && <p className="text-xs text-red-300">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteOpen(false)} className="px-4 py-2 rounded-full text-xs font-semibold text-brand-muted hover:text-white">
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
                className="px-5 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {data.tracks.length ? (
        <div className="space-y-2">
          {data.tracks.length > 6 && (
            <input
              type="search"
              value={trackFilter}
              onChange={(e) => setTrackFilter(e.target.value)}
              placeholder="Filter tracks in playlist..."
              className="w-full sm:w-64 bg-white/[0.05] border border-white/[0.09] rounded-full px-3.5 py-1.5 text-xs text-white outline-none focus:border-white/25"
            />
          )}
          <div className="space-y-1">
            {data.tracks
              .filter((t) => {
                const q = trackFilter.trim().toLowerCase();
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
                onPlay={() => playTrack(track, data.tracks, { type: 'playlist', title: data.title, id: data.id })}
                onToggleLike={() => toggleLike(track)}
                onRemove={isLocal && data.is_user_owned ? () => removeTrackMutation.mutate(track) : undefined}
              />
            ))}
          </div>
        </div>
      ) : (
        <EmptyState
          title={isLocal ? 'This playlist is empty' : "Couldn't load tracks"}
          description={isLocal ? 'Search for tracks to start building your playlist.' : 'The upstream playlist returned no playable tracks right now.'}
          actionLabel={isLocal ? 'Search tracks' : 'Retry'}
          onAction={() => (isLocal ? navigate('/search') : refetch())}
        />
      )}
    </div>
  );
}
