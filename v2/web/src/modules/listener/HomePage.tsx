import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Play, Shuffle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest, getStoredUser, getToken } from '../../shared/api';
import { extractCoverAccent } from '../../shared/color';
import { useToast } from '../../shared/ToastContext';
import { prefetchAlbum, prefetchArtist, prefetchPlaylist } from '../../shared/prefetch';
import { MediaCard } from '../../shared/components/MediaCard';
import { MixCoverCard } from '../../shared/components/MixCoverCard';
import { ShelfRow } from '../../shared/components/ShelfRow';
import { SpotlightCard } from '../../shared/components/Effects';
import { EqualizerBars } from '../../shared/components/EqualizerBars';
import { EmptyState, ErrorState, ShelfSkeleton } from '../../shared/components/StateViews';
import { TrackRow } from '../../shared/components/TrackRow';
import type { ArtistSummary, HomeFeed, Track, User } from '../../shared/types';
import { usePlayer } from '../player/PlayerContext';

const MOODS = [
  { id: '', label: 'All' },
  { id: 'chill', label: 'Chill' },
  { id: 'workout', label: 'Workout' },
  { id: 'late night', label: 'Late Night' },
  { id: 'focus', label: 'Focus' },
  { id: 'party', label: 'Party' },
  { id: 'acoustic', label: 'Acoustic' },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getStoredFirstName(): string {
  const u = getStoredUser<Partial<User>>();
  return u?.first_name?.trim() || u?.username?.trim() || '';
}

export function HomePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentTrack, isPlaying, likedIds, playTrack, addManyToQueue, toggleLike, setIsNowPlayingOpen } = usePlayer();
  const { showToast } = useToast();
  const [hoverRgb, setHoverRgb] = useState<string | null>(null);
  const hoverAccentCacheRef = useRef<Map<string, string>>(new Map());
  const deepLinkHandledRef = useRef<string | null>(null);

  const handleTileHover = (imageUrl: string, seed: string) => {
    if (!imageUrl) return;
    const cached = hoverAccentCacheRef.current.get(imageUrl);
    if (cached) {
      setHoverRgb(cached);
      return;
    }
    extractCoverAccent(imageUrl, seed).then((rgb) => {
      hoverAccentCacheRef.current.set(imageUrl, rgb);
      setHoverRgb(rgb);
    });
  };
  const playParam = searchParams.get('play') || '';
  const mood = searchParams.get('mood') || '';

  // Deep link support: /discover?play=<track_id> loads & plays the shared track immediately
  useEffect(() => {
    if (!playParam || deepLinkHandledRef.current === playParam) return;
    deepLinkHandledRef.current = playParam;
    let cancelled = false;
    apiRequest<{ track: Track }>(`/v2/catalog/tracks/${encodeURIComponent(playParam)}`)
      .then((res) => {
        if (cancelled || !res.track) return;
        playTrack(res.track, [res.track], { type: 'single', title: 'Shared Track' });
        setIsNowPlayingOpen(true);
      })
      .catch(() => {
        if (!cancelled) showToast("Couldn't open shared track", 'error');
      })
      .finally(() => {
        if (cancelled) return;
        const next = new URLSearchParams(searchParams);
        next.delete('play');
        setSearchParams(next, { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [playParam, playTrack, setIsNowPlayingOpen, searchParams, setSearchParams, showToast]);
  const setMood = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set('mood', next);
    else params.delete('mood');
    setSearchParams(params, { replace: true });
  };
  const loggedIn = Boolean(getToken());
  const firstName = getStoredFirstName();

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['home', mood],
    queryFn: () =>
      apiRequest<HomeFeed>(mood ? `/v2/catalog/home?mood=${encodeURIComponent(mood)}` : '/v2/catalog/home'),
    placeholderData: (prev) => prev,
  });

  const recentQuery = useQuery({
    queryKey: ['playback', 'recent'],
    queryFn: () => apiRequest<{ tracks: Track[] }>('/v2/playback/recent'),
    enabled: loggedIn,
  });

  const followingQuery = useQuery({
    queryKey: ['library', 'following'],
    queryFn: () => apiRequest<{ artists: ArtistSummary[] }>('/v2/library/following'),
    enabled: loggedIn,
  });

  const recentTracks = recentQuery.data?.tracks ?? [];

  // Merge followed artists + featured discovery artists without duplicates
  const artistsShelf = useMemo(() => {
    const merged: ArtistSummary[] = [];
    const seen = new Set<string>();
    for (const a of [...(followingQuery.data?.artists ?? []), ...(data?.featured_artists ?? [])]) {
      if (!a.id || seen.has(a.id)) continue;
      seen.add(a.id);
      merged.push(a);
    }
    return merged.slice(0, 12);
  }, [followingQuery.data?.artists, data?.featured_artists]);

  // 2x3 "Jump Back In" quick-pick items (recent tracks first, fallback to personalized mixes + playlists + trending)
  const quickPicks = useMemo(() => {
    const items: { key: string; title: string; subtitle: string; image: string; isActive?: boolean; onClick: () => void }[] = [];
    const seen = new Set<string>();

    for (const t of recentTracks) {
      if (items.length >= 8) break;
      const k = `track:${t.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push({
        key: k,
        title: t.title,
        subtitle: t.artist_name || 'Recent',
        image: t.cover_url,
        isActive: currentTrack?.id === t.id && currentTrack?.source === t.source,
        onClick: () => playTrack(t, recentTracks, { type: 'recent', title: 'Jump Back In' }),
      });
    }

    if (items.length < 8 && data) {
      for (const m of data.mixes) {
        if (items.length >= 8 || !m.tracks.length) break;
        const k = `mix:${m.key}`;
        if (seen.has(k)) continue;
        seen.add(k);
        items.push({
          key: k,
          title: m.title,
          subtitle: `${m.tracks.length} tracks`,
          image: m.tracks[0].cover_url,
          isActive: m.tracks.some((mt) => mt.id === currentTrack?.id && mt.source === currentTrack?.source),
          onClick: () => playTrack(m.tracks[0], m.tracks, { type: 'mix', title: m.title, id: m.key }),
        });
      }
      for (const pl of data.featured_playlists) {
        if (items.length >= 8) break;
        const k = `pl:${pl.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        items.push({
          key: k,
          title: pl.title,
          subtitle: 'Playlist',
          image: pl.cover_url,
          onClick: () => navigate(`/playlist/${pl.id}`),
        });
      }
      for (const t of data.trending_tracks) {
        if (items.length >= 8) break;
        const k = `track:${t.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        items.push({
          key: k,
          title: t.title,
          subtitle: t.artist_name || 'Track',
          image: t.cover_url,
          isActive: currentTrack?.id === t.id && currentTrack?.source === t.source,
          onClick: () => playTrack(t, data.trending_tracks, { type: 'mix', title: 'Trending Today' }),
        });
      }
    }
    return items;
  }, [recentTracks, data, navigate, playTrack, currentTrack]);

  if (isError) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl md:text-3xl font-black tracking-tight">{getGreeting()}</h1>
        <ErrorState message="Couldn't load your home feed." onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="relative space-y-9 pb-8">
      {/* Hover-reactive living ambient wash (shifts smoothly to hovered quick-pick cover!) */}
      <div
        aria-hidden="true"
        style={{
          background: hoverRgb
            ? `radial-gradient(ellipse 75% 240px at 30% 0%, rgba(${hoverRgb}, 0.24), transparent 72%)`
            : undefined,
        }}
        className="pointer-events-none absolute -top-20 -inset-x-7 h-[280px] transition-all duration-500"
      />

      {/* Greeting + Quick Shuffle + Mood Filter Pills */}
      <header className="relative space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl md:text-3xl font-black tracking-tight">
              {getGreeting()}
              {firstName ? `, ${firstName}` : ''}
            </h1>
            {isFetching && !isLoading && (
              <span className="w-3.5 h-3.5 rounded-full border-2 border-white/25 border-t-white animate-spin" aria-label="Updating feed" />
            )}
          </div>
          {(data?.trending_tracks.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => {
                const list = [...data!.trending_tracks];
                const pick = list[Math.floor(Math.random() * list.length)];
                playTrack(pick, list);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Surprise me
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {MOODS.map((m) => {
            const active = mood === m.id;
            return (
              <button
                key={m.id || 'all'}
                type="button"
                onClick={() => setMood(m.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-[background-color,color] duration-100 cursor-pointer ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-white/[0.08] text-white/90 hover:bg-white/[0.14] hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Jump Back In (balanced 2x3 rectangle on lg/xl, 2x4 on 2xl; strict equal column widths) */}
      {quickPicks.length > 0 && !mood && (
        <section
          onMouseLeave={() => setHoverRgb(null)}
          className="relative grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2.5"
        >
          {quickPicks.map((item, idx) => (
            <div
              key={item.key}
              onMouseEnter={() => handleTileHover(item.image, item.key)}
              className={`min-w-0 ${idx >= 6 ? 'hidden 2xl:block' : ''}`}
            >
              <SpotlightCard
                onClick={item.onClick}
                className={`group w-full flex items-center gap-3 pr-2.5 rounded-lg overflow-hidden border text-left transition-colors cursor-pointer ${
                  item.isActive
                    ? 'bg-white/[0.12] border-white/[0.18]'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.04]'
                }`}
              >
                <img
                  src={item.image}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="w-14 h-14 object-cover bg-white/[0.06] shrink-0"
                />
                <div className="relative z-10 min-w-0 flex-1">
                  <p className="text-xs md:text-[13px] font-bold truncate text-white">{item.title}</p>
                  <p className="text-[11px] text-brand-muted truncate">{item.subtitle}</p>
                </div>
                {item.isActive ? (
                  <span className="relative z-10 pr-1 shrink-0">
                    <EqualizerBars playing={isPlaying} />
                  </span>
                ) : (
                  <span className="relative z-10 hidden sm:flex w-8 h-8 rounded-full bg-white text-black items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0 shadow-lg">
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </span>
                )}
              </SpotlightCard>
            </div>
          ))}
        </section>
      )}

      {/* Editorial "Made For" Mix Cover Cards (MIX 01 - 04) */}
      {!mood && (data?.mixes.length ?? 0) > 0 && (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-brand-muted">
                Made For
              </p>
              <h2 className="text-xl md:text-2xl font-black tracking-tight text-white">
                {firstName || 'You'}
              </h2>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-brand-muted">
              Daily Rotation
            </span>
          </div>
          <ShelfRow>
            {data!.mixes.slice(0, 6).map((mix, idx) => (
              <MixCoverCard
                key={`cover:${mix.key}`}
                mix={mix}
                index={idx}
                onClick={() => mix.tracks[0] && playTrack(mix.tracks[0], mix.tracks, { type: 'mix', title: mix.title, id: mix.key })}
              />
            ))}
          </ShelfRow>
        </section>
      )}

      {/* Personalized Mixes (Artist & Genre Mixes built from user choices) */}
      {data?.mixes.map((mix) => (
        <section key={mix.key} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-lg md:text-xl font-bold tracking-tight truncate">{mix.title}</h2>
              {mix.tracks.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => playTrack(mix.tracks[0], mix.tracks, { type: 'mix', title: mix.title, id: mix.key })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-bold hover:scale-105 transition-transform cursor-pointer"
                    title={`Play ${mix.title}`}
                  >
                    <Play className="w-3 h-3 fill-current" /> Play all
                  </button>
                  <button
                    type="button"
                    onClick={() => addManyToQueue(mix.tracks)}
                    className="p-1.5 rounded-full text-brand-muted hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                    title={`Add ${mix.title} to queue`}
                    aria-label={`Add ${mix.title} to queue`}
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
            <span className="text-[10px] uppercase tracking-widest text-brand-muted font-semibold shrink-0">
              {mix.type === 'artist' ? 'Artist Mix' : mix.type === 'mood' ? 'Mood Mix' : 'Made For You'}
            </span>
          </div>
          <ShelfRow>
            {mix.tracks.map((track) => (
              <MediaCard
                key={`${mix.key}:${track.id}`}
                title={track.title}
                subtitle={track.artist_name}
                image={track.cover_url}
                onClick={() => playTrack(track, mix.tracks, { type: 'mix', title: mix.title, id: mix.key })}
              />
            ))}
          </ShelfRow>
        </section>
      ))}

      {/* Artists (hidden in mood mode when empty so users don't see a dead empty state) */}
      {(!mood || isLoading || artistsShelf.length > 0) && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">{loggedIn && followingQuery.data?.artists?.length ? 'Your Artists' : 'Artists'}</h2>
          {isLoading ? (
            <ShelfSkeleton round />
          ) : artistsShelf.length ? (
            <ShelfRow>
              {artistsShelf.map((artist) => (
                <MediaCard
                  key={artist.id}
                  title={artist.name}
                  subtitle="Artist"
                  image={artist.image}
                  round
                  onHover={() => prefetchArtist(qc, artist.id)}
                  onClick={() => navigate(`/artist/${artist.id}`)}
                />
              ))}
            </ShelfRow>
          ) : (
            <EmptyState title="No artists available right now" description="Try searching for your favorite artists." />
          )}
        </section>
      )}

      {/* Trending Tracks */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight">Trending Now</h2>
        {isLoading ? (
          <div className="space-y-2 animate-pulse">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
            ))}
          </div>
        ) : data?.trending_tracks.length ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-1">
            {data.trending_tracks.slice(0, 10).map((track, idx) => (
              <TrackRow
                key={`${track.source}:${track.id}`}
                track={track}
                index={idx}
                isActive={currentTrack?.id === track.id && currentTrack?.source === track.source}
                isPlaying={isPlaying}
                isLiked={likedIds.has(`${track.source}:${track.id}`)}
                onPlay={() => playTrack(track, data.trending_tracks, { type: 'mix', title: 'Trending Today' })}
                onToggleLike={() => toggleLike(track)}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="No trending tracks right now" />
        )}
      </section>

      {/* Featured Playlists */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight">
          {mood ? `${mood.charAt(0).toUpperCase() + mood.slice(1)} Playlists` : 'Featured Playlists'}
        </h2>
        {isLoading ? (
          <ShelfSkeleton />
        ) : data?.featured_playlists.length ? (
          <ShelfRow>
            {data.featured_playlists.map((pl) => (
              <MediaCard
                key={pl.id}
                title={pl.title}
                subtitle={pl.song_count ? `${pl.song_count} tracks` : 'Playlist'}
                image={pl.cover_url}
                onHover={() => prefetchPlaylist(qc, pl.id)}
                onClick={() => navigate(`/playlist/${pl.id}`)}
              />
            ))}
          </ShelfRow>
        ) : (
          <EmptyState title="No playlists loaded" description="Check back shortly or search for playlists." />
        )}
      </section>

      {/* New Releases */}
      {(!isLoading && data?.new_releases.length ? true : isLoading) && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">New Releases</h2>
          {isLoading ? (
            <ShelfSkeleton />
          ) : (
            <ShelfRow>
              {data!.new_releases.map((album) => (
                <MediaCard
                  key={album.id}
                  title={album.title}
                  subtitle={album.artist_name || album.year || 'Album'}
                  image={album.cover_url}
                  onHover={() => prefetchAlbum(qc, album.id)}
                  onClick={() => navigate(`/album/${album.id}`)}
                />
              ))}
            </ShelfRow>
          )}
        </section>
      )}

      {/* Recently Played */}
      {recentTracks.length > 0 && !mood && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">Recently Played</h2>
          <ShelfRow>
            {recentTracks.slice(0, 12).map((track) => (
              <MediaCard
                key={`recent:${track.source}:${track.id}`}
                title={track.title}
                subtitle={track.artist_name}
                image={track.cover_url}
                onClick={() => playTrack(track, recentTracks, { type: 'recent', title: 'Recently Played' })}
              />
            ))}
          </ShelfRow>
        </section>
      )}

      {/* Kepo Originals — local artist uploads shown only when non-empty */}
      {Boolean(data?.originals.length) && !mood && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">Kepo Originals</h2>
          <ShelfRow>
            {data!.originals.map((track) => (
              <MediaCard
                key={track.id}
                title={track.title}
                subtitle={track.artist_name}
                image={track.cover_url}
                onClick={() => playTrack(track, data!.originals, { type: 'mix', title: 'Kepo Originals' })}
              />
            ))}
          </ShelfRow>
        </section>
      )}
    </div>
  );
}
