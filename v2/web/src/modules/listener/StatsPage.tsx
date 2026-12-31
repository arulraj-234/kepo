import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getToken } from '../../shared/api';
import { NumberTicker } from '../../shared/components/Effects';
import { EmptyState, ErrorState } from '../../shared/components/StateViews';
import { TrackRow } from '../../shared/components/TrackRow';
import type { Track } from '../../shared/types';
import { usePlayer } from '../player/PlayerContext';

interface StatsResponse {
  summary: {
    total_streams: number;
    total_minutes: number;
    unique_tracks: number;
    liked_count: number;
    following_count: number;
    playlists_count: number;
  };
  top_tracks: Track[];
  top_artists: { name: string; play_count: number }[];
  top_languages: { language: string; play_count: number }[];
}

export function StatsPage() {
  const navigate = useNavigate();
  const { currentTrack, isPlaying, likedIds, playTrack, toggleLike } = usePlayer();
  const [range, setRange] = useState<'7d' | '30d' | 'all'>('all');
  const loggedIn = Boolean(getToken());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['playback', 'stats', range],
    queryFn: () => apiRequest<StatsResponse>(`/v2/playback/stats?range=${range}`),
    enabled: loggedIn,
  });

  if (!loggedIn) {
    return (
      <EmptyState
        title="Sign in to see your stats"
        description="Your listening history, top tracks, and top artists live here."
        actionLabel="Sign in"
        onAction={() => navigate('/login')}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-8 pb-8 animate-pulse">
        <div className="h-8 w-56 rounded bg-white/[0.06]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      </div>
    );
  }
  if (isError || !data) return <ErrorState message="Couldn't load stats." onRetry={() => refetch()} />;

  const cards = [
    { label: 'Total Streams', value: data.summary.total_streams },
    { label: 'Minutes Listened', value: data.summary.total_minutes },
    { label: 'Unique Tracks', value: data.summary.unique_tracks },
    { label: 'Liked Tracks', value: data.summary.liked_count },
  ];

  return (
    <div className="space-y-8 pb-8 relative">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-blur-fade">
        <div>
          <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs text-brand-muted hover:text-white mb-2">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">Your Listening Stats</h1>
        </div>
        <div className="flex items-center gap-1.5">
          {([['7d', '7 Days'], ['30d', '30 Days'], ['all', 'All Time']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRange(id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                range === id ? 'bg-white text-black' : 'bg-white/[0.06] text-brand-muted hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-muted">{c.label}</p>
            <p className="text-2xl md:text-3xl font-black font-mono tabular-nums" style={{ color: 'rgb(var(--kepo-accent))' }}>
              <NumberTicker value={c.value} />
            </p>
          </div>
        ))}
      </section>

      {data.top_tracks.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">Top Tracks</h2>
          {data.top_tracks.map((track, idx) => (
            <TrackRow
              key={`${track.source}:${track.id}`}
              track={track}
              index={idx}
              isActive={currentTrack?.id === track.id && currentTrack?.source === track.source}
              isPlaying={isPlaying}
              isLiked={likedIds.has(`${track.source}:${track.id}`)}
              onPlay={() => playTrack(track, data.top_tracks, { type: 'recent', title: 'Top Tracks' })}
              onToggleLike={() => toggleLike(track)}
            />
          ))}
        </section>
      ) : (
        <EmptyState title="No listening history yet" description="Play a few tracks and your top songs & artists will appear here." />
      )}

      {data.top_artists.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3">
            <h2 className="text-base font-bold">Top Artists</h2>
            <div className="space-y-2">
              {data.top_artists.map((a, i) => (
                <div key={a.name} className="flex items-center justify-between text-sm">
                  <span className="truncate font-medium">
                    <span className="font-mono text-xs text-brand-muted mr-2">{i + 1}.</span>
                    {a.name}
                  </span>
                  <span className="font-mono text-xs text-brand-muted">{a.play_count} plays</span>
                </div>
              ))}
            </div>
          </div>

          {data.top_languages.length > 0 && (
            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3">
              <h2 className="text-base font-bold">Languages</h2>
              <div className="flex flex-wrap gap-2">
                {data.top_languages.map((l) => (
                  <span
                    key={l.language}
                    className="px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-xs font-semibold capitalize"
                  >
                    {l.language} <span className="font-mono text-brand-muted ml-1">{l.play_count}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
