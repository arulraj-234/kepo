import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Check, Heart, Mic2, Play, Sparkles, UserPlus, Video, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest, formatDuration, getToken } from '../../shared/api';
import { extractCoverAccent, fallbackAccent } from '../../shared/color';
import type { ArtistDetail, ArtistSummary } from '../../shared/types';
import { LiveCanvas } from './LiveCanvas';
import { usePlaybackTime, usePlayer } from './PlayerContext';

type VisualMode = 'art' | 'live' | 'video';

/**
 * Collapsible desktop right-side "Now Playing" bento rail.
 * Includes: Art / Live audio-reactive Canvas / optional YouTube Video embed,
 * live cover-tinted Lyrics preview card, About the Artist card, and Up Next peek.
 */
export function RightRailPanel() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const currentTime = usePlaybackTime();
  const {
    currentTrack,
    isPlaying,
    queue,
    queueIndex,
    likedIds,
    isRightRailOpen,
    resolvedTrackId,
    toggleRightRail,
    toggleLike,
    togglePlay,
    openLyricsView,
    playFromQueue,
  } = usePlayer();

  const [mode, setMode] = useState<VisualMode>(() => {
    try {
      const saved = localStorage.getItem('kepo_rail_visual_mode');
      return saved === 'live' ? 'live' : 'art';
    } catch {
      return 'art';
    }
  });
  const [accentRgb, setAccentRgb] = useState('244, 244, 245');
  const loggedIn = Boolean(getToken());

  useEffect(() => {
    if (!currentTrack) return;
    let cancelled = false;
    setAccentRgb(fallbackAccent(currentTrack.id));
    if (currentTrack.cover_url) {
      extractCoverAccent(currentTrack.cover_url, currentTrack.id).then((rgb) => {
        if (!cancelled) setAccentRgb(rgb);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.cover_url]);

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
        lines: string[];
        synced?: { time: number; text: string }[];
        has_lyrics: boolean;
      }>(`/v2/catalog/tracks/${encodeURIComponent(lyricsId)}/lyrics${qs ? `?${qs}` : ''}`);
    },
    enabled: Boolean(isRightRailOpen && currentTrack && lyricsId),
    staleTime: 1000 * 60 * 10,
  });

  // Optional env-gated YouTube Video lookup (0ms no-op on backend unless YOUTUBE_API_KEY is set)
  const videoQuery = useQuery({
    queryKey: ['video', currentTrack?.id],
    queryFn: () => {
      const params = new URLSearchParams();
      if (currentTrack?.title) params.set('title', currentTrack.title);
      if (currentTrack?.artist_name) params.set('artist', currentTrack.artist_name);
      return apiRequest<{ available: boolean; video_id: string | null }>(
        `/v2/catalog/tracks/${encodeURIComponent(currentTrack!.id)}/video?${params.toString()}`,
      );
    },
    enabled: Boolean(isRightRailOpen && currentTrack),
    staleTime: 1000 * 60 * 60,
  });

  const primaryArtistId = currentTrack?.artists?.find(
    (a) => a.id && (a.source === 'jiosaavn' || a.source === 'deezer'),
  )?.id;

  const artistQuery = useQuery({
    queryKey: ['artist', primaryArtistId],
    queryFn: () => apiRequest<ArtistDetail>(`/v2/catalog/artists/${primaryArtistId}`),
    enabled: Boolean(isRightRailOpen && primaryArtistId),
    staleTime: 1000 * 60 * 15,
  });

  const followingQuery = useQuery({
    queryKey: ['library', 'following'],
    queryFn: () => apiRequest<{ artists: ArtistSummary[] }>('/v2/library/following'),
    enabled: loggedIn && Boolean(primaryArtistId) && isRightRailOpen,
  });

  const isFollowing = Boolean(
    primaryArtistId && followingQuery.data?.artists.some((a) => a.id === primaryArtistId),
  );

  const followMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ following: boolean }>('/v2/library/following/toggle', {
        method: 'POST',
        body: JSON.stringify({
          source: artistQuery.data!.source || 'jiosaavn',
          external_id: artistQuery.data!.id,
          snapshot: {
            name: artistQuery.data!.name,
            image: artistQuery.data!.image,
            source: artistQuery.data!.source || 'jiosaavn',
          },
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library', 'following'] }),
  });

  const previewLines = useMemo(() => {
    const synced = lyricsQuery.data?.synced ?? [];
    if (synced.length > 0) {
      let idx = 0;
      for (let i = 0; i < synced.length; i++) {
        if (synced[i].time <= currentTime + 0.15) idx = i;
        else break;
      }
      return {
        synced: true,
        items: synced.slice(idx, idx + 3).map((l) => l.text).filter(Boolean),
      };
    }
    const plain = (lyricsQuery.data?.lines ?? []).filter(Boolean);
    return {
      synced: false,
      items: plain.slice(0, 3),
    };
  }, [lyricsQuery.data, currentTime]);

  // If user switches to a track without a video, drop back from video mode cleanly
  useEffect(() => {
    if (mode === 'video' && videoQuery.data && !videoQuery.data.available) {
      setMode('art');
    }
  }, [mode, videoQuery.data]);

  const setVisualMode = (next: VisualMode) => {
    setMode(next);
    if (next !== 'video') {
      try {
        localStorage.setItem('kepo_rail_visual_mode', next);
      } catch {
        // ignore
      }
    } else if (isPlaying) {
      // Avoid double audio if user switches to official YouTube Video embed
      togglePlay();
    }
  };

  if (!isRightRailOpen || !currentTrack) return null;

  const isLiked = likedIds.has(`${currentTrack.source}:${currentTrack.id}`);
  const upNext = queue.slice(queueIndex + 1, queueIndex + 4);
  const videoId = videoQuery.data?.available ? videoQuery.data.video_id : null;

  return (
    <aside
      aria-label="Now playing panel"
      className="hidden xl:flex shrink-0 flex-col w-[292px] 2xl:w-[340px] rounded-xl bg-[#121212] border border-white/[0.04] mb-[84px] overflow-hidden"
    >
      {/* Top Rail Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-brand-muted truncate">
          {currentTrack.album_name || 'Now Playing'}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-full bg-white/[0.06]">
            <button
              type="button"
              onClick={() => setVisualMode('art')}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                mode === 'art' ? 'bg-white text-black' : 'text-brand-muted hover:text-white'
              }`}
              title="Artwork"
            >
              Art
            </button>
            <button
              type="button"
              onClick={() => setVisualMode('live')}
              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                mode === 'live' ? 'bg-white text-black' : 'text-brand-muted hover:text-white'
              }`}
              title="Audio-reactive Live Canvas"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Live
            </button>
            {videoId && (
              <button
                type="button"
                onClick={() => setVisualMode('video')}
                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                  mode === 'video' ? 'bg-white text-black' : 'text-brand-muted hover:text-white'
                }`}
                title="Watch Music Video"
              >
                <Video className="w-2.5 h-2.5" />
                Video
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={toggleRightRail}
            aria-label="Hide now playing panel"
            title="Hide panel"
            className="w-7 h-7 rounded-full text-brand-muted hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Independent Scrollable Body */}
      <div className="flex-1 overflow-y-auto sleek-scroll px-4 pb-5 space-y-4">
        {/* Visual Hero */}
        {mode === 'video' && videoId ? (
          <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black ring-1 ring-white/[0.1]">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`}
              title={`${currentTrack.title} music video`}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
        ) : mode === 'live' ? (
          <LiveCanvas
            coverUrl={currentTrack.cover_url}
            title={currentTrack.title}
            isPlaying={isPlaying}
            accentRgb={accentRgb}
          />
        ) : (
          <button
            type="button"
            onClick={openLyricsView}
            className="group relative block w-full aspect-square rounded-2xl overflow-hidden bg-white/[0.05] shadow-[0_18px_40px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.06] cursor-pointer"
            title="Open fullscreen player"
          >
            <img
              src={currentTrack.cover_url}
              alt={currentTrack.title}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
            />
          </button>
        )}

        {/* Track Title + Artists + Like */}
        <div className="flex items-start justify-between gap-2.5 pt-0.5">
          <div className="min-w-0">
            <button
              type="button"
              onClick={openLyricsView}
              className="block text-left text-lg font-black tracking-tight text-white truncate max-w-full hover:underline cursor-pointer"
            >
              {currentTrack.title}
            </button>
            <p className="text-xs text-brand-muted truncate mt-0.5">
              {currentTrack.artists?.length
                ? currentTrack.artists.slice(0, 3).map((a, i) => (
                    <span key={`${a.id || a.name}-${i}`}>
                      {i > 0 && ', '}
                      {a.id && (a.source === 'jiosaavn' || a.source === 'deezer') ? (
                        <Link to={`/artist/${a.id}`} className="hover:text-white hover:underline">
                          {a.name}
                        </Link>
                      ) : (
                        a.name
                      )}
                    </span>
                  ))
                : currentTrack.artist_name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggleLike(currentTrack)}
            aria-label={isLiked ? 'Unlike' : 'Like'}
            className={`p-2 rounded-full transition-colors shrink-0 cursor-pointer ${
              isLiked ? 'text-accent-like' : 'text-brand-muted hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <Heart className={`w-4.5 h-4.5 ${isLiked ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Cover-Tinted Mini Lyrics Preview Card */}
        {previewLines.items.length > 0 && (
          <button
            type="button"
            onClick={openLyricsView}
            style={{
              background: `linear-gradient(155deg, rgba(${accentRgb}, 0.24) 0%, rgba(18, 18, 22, 0.92) 95%)`,
            }}
            className="w-full text-left rounded-2xl p-4 border border-white/[0.08] hover:border-white/[0.18] transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between mb-2.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-white/75">
                <Mic2 className="w-3 h-3" />
                {previewLines.synced ? 'Lyrics · Live' : 'Lyrics preview'}
              </span>
              <span className="text-[10px] font-semibold text-white/55 group-hover:text-white transition-colors">
                Expand
              </span>
            </div>
            <div className="space-y-1.5">
              {previewLines.items.map((line, i) => (
                <p
                  key={`${i}-${line.slice(0, 12)}`}
                  className={`text-sm font-bold leading-snug line-clamp-2 transition-colors ${
                    i === 0 ? 'text-white' : 'text-white/55'
                  }`}
                >
                  {line}
                </p>
              ))}
            </div>
          </button>
        )}

        {/* About the Artist Card */}
        {artistQuery.data && (
          <div className="rounded-2xl bg-[#18181c] border border-white/[0.05] overflow-hidden">
            {artistQuery.data.image && (
              <Link to={`/artist/${artistQuery.data.id}`} className="relative block h-36 overflow-hidden">
                <img
                  src={artistQuery.data.image}
                  alt={artistQuery.data.name}
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#18181c] via-[#18181c]/20 to-transparent" />
                <span className="absolute top-2.5 left-3 font-mono text-[9px] font-bold uppercase tracking-widest text-white/90 drop-shadow">
                  About the artist
                </span>
              </Link>
            )}
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Link
                  to={`/artist/${artistQuery.data.id}`}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-white hover:underline min-w-0"
                >
                  <span className="truncate">{artistQuery.data.name}</span>
                  {artistQuery.data.is_verified && (
                    <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                </Link>
                <button
                  type="button"
                  onClick={() => (loggedIn ? followMutation.mutate() : navigate('/login'))}
                  disabled={followMutation.isPending}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors shrink-0 cursor-pointer ${
                    isFollowing
                      ? 'bg-white/[0.12] border-white/25 text-white'
                      : 'border-white/20 text-white/90 hover:border-white/50'
                  }`}
                >
                  {isFollowing ? <Check className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
              {artistQuery.data.fan_count > 0 && (
                <p className="font-mono text-[10px] text-brand-muted">
                  {artistQuery.data.fan_count.toLocaleString()} listeners
                </p>
              )}
              {artistQuery.data.bio && (
                <p className="text-[11px] text-brand-muted leading-relaxed line-clamp-3">
                  {artistQuery.data.bio}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Up Next Peek */}
        {upNext.length > 0 && (
          <div className="rounded-2xl bg-[#18181c] border border-white/[0.05] p-3.5 space-y-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-brand-muted">
              Next in queue
            </p>
            <div className="space-y-1">
              {upNext.map((t, offset) => {
                const targetIdx = queueIndex + 1 + offset;
                return (
                  <button
                    key={`${t.source}:${t.id}:${targetIdx}`}
                    type="button"
                    onClick={() => playFromQueue(targetIdx)}
                    className="group w-full flex items-center gap-2.5 p-1.5 -mx-1.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors cursor-pointer"
                  >
                    <div className="relative w-9 h-9 rounded-md overflow-hidden shrink-0 bg-white/[0.06]">
                      <img src={t.cover_url} alt="" className="w-full h-full object-cover" />
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Play className="w-3 h-3 text-white fill-current ml-0.5" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                      <p className="text-[10px] text-brand-muted truncate">{t.artist_name}</p>
                    </div>
                    <span className="font-mono text-[10px] text-brand-muted tabular-nums shrink-0">
                      {formatDuration(t.duration_sec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
