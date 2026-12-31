import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE, apiRequest, getStoredUser, getToken } from '../../shared/api';
import { extractCoverAccent } from '../../shared/color';
import { useToast } from '../../shared/ToastContext';
import type { Track, User } from '../../shared/types';
import { audioEngine } from './audioEngine';
import {
  type QueueBucket,
  type QueueContextMeta,
  type QueueItem,
  type QueueState,
  type RepeatMode,
  advanceNext,
  appendAutoplayTracks,
  clearUserQueue as clearUserQueueEngine,
  createEmptyQueueState,
  enqueueUser,
  goPrevious,
  jumpToBucketItem,
  moveInBucket as moveInBucketEngine,
  peekNextTrack,
  playNextUser,
  removeFromBucket as removeFromBucketEngine,
  setShuffleEnabled,
  startContext,
} from './queueEngine';

export type { QueueBucket, QueueContextMeta, QueueItem, RepeatMode };

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

function getNetworkInfo(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  return nav.connection || null;
}

function shouldPrebufferNext(): boolean {
  const conn = getNetworkInfo();
  if (conn?.saveData) return false;
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return false;
  return true;
}

const ensureAudioGraph = (audio: HTMLAudioElement, url: string) => {
  if (url.includes('saavncdn.com') || url.startsWith(window.location.origin)) {
    if (audio.crossOrigin !== 'anonymous') {
      audio.crossOrigin = 'anonymous';
    }
    audioEngine.attach(audio);
    audioEngine.resume();
  }
};

const resolveQualitySuffix = (pref: string): string => {
  if (pref === 'low') return '_96.';
  if (pref === 'medium') return '_160.';
  if (pref === 'auto') {
    const conn = getNetworkInfo();
    if (conn?.saveData || conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return '_96.';
    if (conn?.effectiveType === '3g') return '_160.';
  }
  return '_320.';
};

const applyQualityPreference = (url: string): string => {
  if (!url.includes('saavncdn.com')) return url;
  const pref = getStoredUser<User>()?.streaming_quality || localStorage.getItem('kepo_streaming_quality') || 'high';
  return url.replace(/_(96|160|320)\./, resolveQualitySuffix(pref));
};

const PLAYER_STATE_KEY = 'kepo_player_state_v2';

interface SavedPlayerStateV2 {
  queueState: QueueState;
}

function readSavedPlayerState(initialShuffle: boolean): QueueState {
  try {
    const raw = localStorage.getItem(PLAYER_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPlayerStateV2>;
      if (parsed.queueState && typeof parsed.queueState === 'object') {
        const qs = parsed.queueState;
        return {
          currentItem: qs.currentItem?.track?.id ? qs.currentItem : null,
          currentOrigin: qs.currentOrigin ?? null,
          userQueue: Array.isArray(qs.userQueue) ? qs.userQueue.slice(0, 60) : [],
          contextTracks: Array.isArray(qs.contextTracks) ? qs.contextTracks.slice(0, 120) : [],
          originalContext: Array.isArray(qs.originalContext) ? qs.originalContext.slice(0, 120) : [],
          contextIndex: typeof qs.contextIndex === 'number' ? qs.contextIndex : -1,
          contextMeta: qs.contextMeta ?? null,
          autoplayTracks: Array.isArray(qs.autoplayTracks) ? qs.autoplayTracks.slice(0, 40) : [],
          history: Array.isArray(qs.history) ? qs.history.slice(-30) : [],
          shuffle: initialShuffle,
        };
      }
    }
    // Migrate legacy v1 state seamlessly if present
    const legacyRaw = localStorage.getItem('kepo_player_state_v1');
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as { currentTrack?: Track | null; queue?: Track[]; queueIndex?: number };
      const track = legacy.currentTrack?.id ? legacy.currentTrack : legacy.queue?.[legacy.queueIndex || 0] || null;
      if (track) {
        return startContext(
          createEmptyQueueState(initialShuffle),
          track,
          Array.isArray(legacy.queue) && legacy.queue.length > 0 ? legacy.queue.slice(0, 60) : [track],
          { type: 'queue', title: 'Queue' },
        );
      }
    }
  } catch {
    // ignore corrupt saved state
  }
  return createEmptyQueueState(initialShuffle);
}

interface PlayerContextValue {
  currentTrack: Track | null;
  isPlaying: boolean;
  duration: number;
  volume: number;
  /** Flattened view `[current, ...userQueue, ...upcomingContext, ...autoplay]` for backwards compatibility. */
  queue: Track[];
  queueIndex: number;
  /** 3-layer isolated buckets */
  userQueue: QueueItem[];
  contextTracks: QueueItem[];
  contextIndex: number;
  contextMeta: QueueContextMeta | null;
  autoplayTracks: QueueItem[];
  likedIds: Set<string>;
  isQueueOpen: boolean;
  isRightRailOpen: boolean;
  isNowPlayingOpen: boolean;
  nowPlayingTab: 'lyrics' | 'queue' | null;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  crossfadeSec: number;
  sleepMinutesLeft: number | null;
  playbackError: string;
  isBuffering: boolean;
  resolvedTrackId: string;
  audioQuality: string;
  playTrack: (track: Track, list?: Track[], meta?: QueueContextMeta) => void;
  addToQueue: (track: Track) => void;
  addManyToQueue: (tracks: Track[]) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  moveInQueue: (fromIndex: number, toIndex: number) => void;
  removeFromBucket: (bucket: QueueBucket, uid: string) => void;
  moveInBucket: (bucket: QueueBucket, fromIndex: number, toIndex: number) => void;
  playFromBucket: (bucket: QueueBucket, uid: string) => void;
  clearUserQueue: () => void;
  clearQueue: () => void;
  playFromQueue: (index: number) => void;
  toggleQueue: () => void;
  toggleRightRail: () => void;
  setIsNowPlayingOpen: (open: boolean) => void;
  setNowPlayingTab: (tab: 'lyrics' | 'queue' | null) => void;
  openLyricsView: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleAutoplay: () => void;
  setCrossfadeSec: (sec: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  togglePlay: () => void;
  playNext: () => void;
  playPrev: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  toggleLike: (track: Track) => Promise<void>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlaybackTimeContext = createContext<number>(0);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  const initialShuffle = useMemo(() => {
    try {
      return localStorage.getItem('kepo_shuffle') === '1';
    } catch {
      return false;
    }
  }, []);
  const initialQueueState = useMemo(() => readSavedPlayerState(initialShuffle), [initialShuffle]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadRef = useRef<HTMLAudioElement | null>(null);
  const fadeOutRef = useRef<HTMLAudioElement | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const crossfadeFiredForRef = useRef<string>('');
  const [queueState, setQueueStateRaw] = useState<QueueState>(initialQueueState);
  const queueStateRef = useRef<QueueState>(initialQueueState);

  const commitQueueState = useCallback((next: QueueState) => {
    queueStateRef.current = next;
    setQueueStateRaw(next);
  }, []);

  const currentTrack = queueState.currentItem?.track ?? null;

  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isRightRailOpen, setIsRightRailOpen] = useState(() => {
    try {
      return localStorage.getItem('kepo_right_rail_open') !== '0';
    } catch {
      return true;
    }
  });
  const [isNowPlayingOpen, setIsNowPlayingOpenState] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<'lyrics' | 'queue' | null>(null);

  const setIsNowPlayingOpen = useCallback((open: boolean) => {
    setIsNowPlayingOpenState(open);
    if (open) setIsQueueOpen(false);
  }, []);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialQueueState.currentItem?.track.duration_sec || 0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    const saved = localStorage.getItem('kepo_repeat');
    return saved === 'all' || saved === 'one' ? saved : 'off';
  });
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem('kepo_autoplay') !== '0');
  const [crossfadeSec, setCrossfadeSecState] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('kepo_crossfade_sec') || '0');
      return Number.isFinite(saved) ? Math.min(12, Math.max(0, Math.round(saved))) : 0;
    } catch {
      return 0;
    }
  });
  const [sleepEndMs, setSleepEndMs] = useState<number | null>(null);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [volume, setVolumeState] = useState(() => {
    const saved = localStorage.getItem('kepo_volume');
    return saved ? Math.min(1, Math.max(0, Number(saved))) : 0.8;
  });
  const volumeRef = useRef(volume);
  const prevVolumeRef = useRef(0.8);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [playbackError, setPlaybackError] = useState('');
  const [isBuffering, setIsBuffering] = useState(false);
  const [resolvedTrackId, setResolvedTrackId] = useState('');
  const [audioQuality, setAudioQuality] = useState('');

  const trackKey = (t: Track) => `${t.source}:${t.id}`;

  const resolvedCache = useRef<Map<string, { url: string; id: string; quality: string }>>(new Map());
  const activeReqRef = useRef(0);
  const activeTrackRef = useRef<Track | null>(null);
  const activeUrlRef = useRef('');
  const shouldPlayRef = useRef(false);
  const retryCountRef = useRef(0);
  const consecutiveSkipRef = useRef(0);
  const stallTimerRef = useRef<number | null>(null);
  const recoverFnRef = useRef<((reason: 'error' | 'stall') => void) | null>(null);
  const activeStreamIdRef = useRef<number | null>(null);
  const listenAccumRef = useRef<number>(0);
  const lastPlayingTickRef = useRef<number | null>(null);
  const lastFlushedSecRef = useRef<number>(0);

  const flushListenProgress = useCallback(() => {
    if (lastPlayingTickRef.current !== null) {
      listenAccumRef.current += (Date.now() - lastPlayingTickRef.current) / 1000;
      lastPlayingTickRef.current = null;
    }
    const streamId = activeStreamIdRef.current;
    const secs = Math.floor(listenAccumRef.current);
    if (!streamId || !getToken() || secs <= lastFlushedSecRef.current || secs < 2) return;
    lastFlushedSecRef.current = secs;
    apiRequest(`/v2/playback/stream/${streamId}`, {
      method: 'PATCH',
      body: JSON.stringify({ listen_seconds: secs }),
    }).catch(() => {});
  }, []);

  const recordSkipIfEarly = useCallback(() => {
    const track = activeTrackRef.current;
    if (!track || !getToken()) return;
    const listened =
      listenAccumRef.current + (lastPlayingTickRef.current !== null ? (Date.now() - lastPlayingTickRef.current) / 1000 : 0);
    const dur = track.duration_sec || 0;
    const earlyThreshold = dur > 0 ? Math.min(30, dur * 0.5) : 30;
    if (listened > 0 && listened < earlyThreshold) {
      apiRequest('/v2/playback/skip', {
        method: 'POST',
        body: JSON.stringify({ source: track.source, external_id: track.id }),
      }).catch(() => {});
    }
  }, []);

  // Persist 3-layer queue state across refreshes
  useEffect(() => {
    try {
      localStorage.setItem(
        PLAYER_STATE_KEY,
        JSON.stringify({
          queueState: {
            ...queueState,
            userQueue: queueState.userQueue.slice(0, 60),
            contextTracks: queueState.contextTracks.slice(0, 120),
            originalContext: queueState.originalContext.slice(0, 120),
            autoplayTracks: queueState.autoplayTracks.slice(0, 40),
            history: queueState.history.slice(-30),
          },
        } satisfies SavedPlayerStateV2),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [queueState]);

  // Flush listening seconds when tab closes/hides
  useEffect(() => {
    const onHide = () => flushListenProgress();
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
    };
  }, [flushListenProgress]);

  const stopCrossfade = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (fadeOutRef.current) {
      fadeOutRef.current.pause();
      fadeOutRef.current.removeAttribute('src');
      fadeOutRef.current.load();
    }
    if (audioRef.current) {
      audioRef.current.volume = volumeRef.current;
    }
  }, []);

  const setCrossfadeSec = useCallback((sec: number) => {
    const clamped = Math.min(12, Math.max(0, Math.round(sec)));
    setCrossfadeSecState(clamped);
    try {
      localStorage.setItem('kepo_crossfade_sec', String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = 'auto';
    }
    const audio = audioRef.current;
    audio.volume = volume;

    const armStallWatchdog = () => {
      if (!audio.getAttribute('src') || !shouldPlayRef.current) return;
      if (stallTimerRef.current !== null) return;
      const frozenAt = audio.currentTime || 0;
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        if (
          shouldPlayRef.current
          && audio.getAttribute('src')
          && !audio.ended
          && Math.abs((audio.currentTime || 0) - frozenAt) < 0.25
        ) {
          recoverFnRef.current?.('stall');
        }
      }, 9000);
    };

    const onTime = () => {
      setCurrentTime(audio.currentTime || 0);
      if (!audio.paused && audio.readyState >= 3) {
        clearStallTimer();
      }
    };
    const onMeta = () => setDuration(audio.duration || 0);
    const onPlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
      clearStallTimer();
    };
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
      setPlaybackError('');
      retryCountRef.current = 0;
      consecutiveSkipRef.current = 0;
      if (lastPlayingTickRef.current === null) {
        lastPlayingTickRef.current = Date.now();
      }
      clearStallTimer();
    };
    const onPause = () => {
      setIsPlaying(false);
      flushListenProgress();
      clearStallTimer();
    };
    const onWaiting = () => {
      if (audio.getAttribute('src')) {
        setIsBuffering(true);
        armStallWatchdog();
      }
    };
    const onCanPlay = () => setIsBuffering(false);
    const onError = () => {
      if (!audio.getAttribute('src')) return;
      clearStallTimer();
      recoverFnRef.current?.('error');
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('error', onError);
    return () => {
      clearStallTimer();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('error', onError);
    };
  }, [clearStallTimer, flushListenProgress]);

  // Update subtle --kepo-accent CSS variable from active track cover art
  useEffect(() => {
    if (!currentTrack) return;
    let cancelled = false;
    extractCoverAccent(currentTrack.cover_url, `${currentTrack.id}:${currentTrack.title}`).then((rgb) => {
      if (!cancelled) {
        document.documentElement.style.setProperty('--kepo-accent', rgb);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  // Load/clear liked IDs on mount and whenever auth state changes
  useEffect(() => {
    const syncLikes = () => {
      if (!getToken()) {
        setLikedIds(new Set());
        return;
      }
      apiRequest<{ tracks: Track[] }>('/v2/library/likes')
        .then((res) => setLikedIds(new Set(res.tracks.map(trackKey))))
        .catch(() => {});
    };
    syncLikes();
    window.addEventListener('kepo-auth-change', syncLikes);
    window.addEventListener('storage', syncLikes);
    return () => {
      window.removeEventListener('kepo-auth-change', syncLikes);
      window.removeEventListener('storage', syncLikes);
    };
  }, []);

  // Sleep timer tick
  useEffect(() => {
    if (!sleepEndMs) {
      setSleepMinutesLeft(null);
      return;
    }
    const tick = () => {
      const remaining = sleepEndMs - Date.now();
      if (remaining <= 0) {
        audioRef.current?.pause();
        setSleepEndMs(null);
        setSleepMinutesLeft(null);
      } else {
        setSleepMinutesLeft(Math.ceil(remaining / 60000));
      }
    };
    tick();
    const id = window.setInterval(tick, 10000);
    return () => window.clearInterval(id);
  }, [sleepEndMs]);

  const setSleepTimer = useCallback((minutes: number | null) => {
    setSleepEndMs(minutes && minutes > 0 ? Date.now() + minutes * 60000 : null);
  }, []);

  const recordStream = useCallback((track: Track) => {
    if (!getToken()) return;
    const reqId = activeReqRef.current;
    apiRequest<{ stream_id?: number }>('/v2/playback/stream', {
      method: 'POST',
      body: JSON.stringify({
        source: track.source,
        external_id: track.id,
        title: track.title,
        artist_names: track.artist_name,
        genre: '',
        language: track.language || '',
        cover_url: track.cover_url,
        listen_seconds: 0,
        duration_seconds: track.duration_sec || 0,
        snapshot: track,
      }),
    })
      .then((res) => {
        if (reqId === activeReqRef.current && res?.stream_id) {
          activeStreamIdRef.current = res.stream_id;
        }
      })
      .catch(() => {});
  }, []);

  const inferBitrate = (url: string) =>
    url.includes('_320.') ? '320kbps AAC' : url.includes('_160.') ? '160kbps AAC' : url.includes('_96.') ? '96kbps AAC' : 'Original';

  const normalizeAudioUrl = (url: string) =>
    url.startsWith('/api/') ? `${API_BASE}${url}` : url;

  const resolveAudio = useCallback(async (track: Track, forceFresh = false): Promise<{ url: string; id: string; quality: string }> => {
    if (!forceFresh && track.audio_url) {
      const url = applyQualityPreference(normalizeAudioUrl(track.audio_url));
      return { url, id: track.id, quality: inferBitrate(url) };
    }
    if (!forceFresh) {
      const cached = resolvedCache.current.get(track.id);
      if (cached) {
        const url = applyQualityPreference(cached.url);
        return { ...cached, url, quality: inferBitrate(url) };
      }
    } else {
      resolvedCache.current.delete(track.id);
    }
    try {
      const res = await apiRequest<{ audio_url: string; resolved_id?: string; audio_quality?: string }>('/v2/catalog/resolve', {
        method: 'POST',
        body: JSON.stringify({
          id: track.id,
          title: track.title,
          artist_name: track.artist_name,
          duration_sec: track.duration_sec || 0,
        }),
      });
      if (res.audio_url) {
        const adjusted = applyQualityPreference(res.audio_url);
        const entry = {
          url: adjusted,
          id: res.resolved_id || track.id,
          quality: inferBitrate(adjusted),
        };
        resolvedCache.current.set(track.id, entry);
        return entry;
      }
    } catch {
      // unresolvable track
    }
    return { url: '', id: '', quality: '' };
  }, []);

  const skipFallbackRef = useRef<(() => void) | null>(null);

  const attachAndResume = useCallback(
    (audio: HTMLAudioElement, url: string, resumeAt: number, reqId: number) => {
      activeUrlRef.current = url;
      setAudioQuality(inferBitrate(url));
      ensureAudioGraph(audio, url);
      audio.src = url;
      const seekAndPlay = () => {
        if (reqId !== activeReqRef.current) return;
        if (resumeAt > 1) {
          try {
            audio.currentTime = resumeAt;
          } catch {
            // ignore seek before ready
          }
        }
        audio.play().catch(() => {
          if (reqId === activeReqRef.current) setIsPlaying(false);
        });
      };
      if (resumeAt > 1) {
        audio.addEventListener('loadedmetadata', seekAndPlay, { once: true });
        audio.load();
      } else {
        seekAndPlay();
      }
    },
    [],
  );

  // Seamless adaptive stall fallback: retry -> 320→160→96 fallback -> fresh /resolve -> auto-skip (max 3x)
  useEffect(() => {
    recoverFnRef.current = async (reason) => {
      const audio = audioRef.current;
      const track = activeTrackRef.current;
      if (!audio || !track || !shouldPlayRef.current) return;
      const reqId = activeReqRef.current;
      const resumeAt = audio.currentTime || 0;
      const attempt = ++retryCountRef.current;

      if (attempt <= 3) {
        setIsBuffering(true);
        setPlaybackError(reason === 'stall' ? 'Reconnecting stream...' : `Retrying audio (${attempt}/3)...`);
        await new Promise((r) => window.setTimeout(r, attempt * 600));
        if (reqId !== activeReqRef.current || !shouldPlayRef.current || !audioRef.current) return;

        let nextUrl = activeUrlRef.current;
        if (attempt === 2 && nextUrl.includes('_320.mp4')) {
          nextUrl = nextUrl.replace('_320.mp4', '_160.mp4');
        } else if (attempt === 3 && nextUrl.includes('_160.mp4')) {
          nextUrl = nextUrl.replace('_160.mp4', '_96.mp4');
        } else if (attempt >= 2) {
          const fresh = await resolveAudio(track, true);
          if (reqId !== activeReqRef.current || !shouldPlayRef.current || !audioRef.current) return;
          if (fresh.url) {
            setResolvedTrackId(fresh.id);
            nextUrl = fresh.url;
          }
        }
        if (nextUrl) {
          attachAndResume(audioRef.current, nextUrl, resumeAt, reqId);
          return;
        }
      }

      setIsBuffering(false);
      setIsPlaying(false);
      if (consecutiveSkipRef.current < 3 && skipFallbackRef.current) {
        consecutiveSkipRef.current += 1;
        setPlaybackError(`Skipped "${track.title}" — stream unavailable`);
        skipFallbackRef.current();
      } else {
        setPlaybackError(`Playback interrupted for "${track.title}" — tap play to retry`);
      }
    };
  }, [attachAndResume, resolveAudio]);

  const startAudio = useCallback(
    async (track: Track, opts?: { initialVolume?: number; keepFadeOut?: boolean }) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (!opts?.keepFadeOut) {
        stopCrossfade();
      }
      crossfadeFiredForRef.current = '';
      flushListenProgress();
      activeStreamIdRef.current = null;
      listenAccumRef.current = 0;
      lastPlayingTickRef.current = null;
      lastFlushedSecRef.current = 0;
      clearStallTimer();
      const reqId = ++activeReqRef.current;
      activeTrackRef.current = track;
      activeUrlRef.current = '';
      shouldPlayRef.current = true;
      retryCountRef.current = 0;

      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.volume = typeof opts?.initialVolume === 'number' ? opts.initialVolume : volumeRef.current;

      setCurrentTime(0);
      setDuration(track.duration_sec || 0);
      setPlaybackError('');
      setIsBuffering(true);
      setResolvedTrackId(track.source === 'jiosaavn' ? track.id : '');
      setAudioQuality('');
      let resolved = await resolveAudio(track, false);
      if (reqId !== activeReqRef.current || !audioRef.current) return;
      if (!resolved.url && track.audio_url) {
        resolved = await resolveAudio(track, true);
        if (reqId !== activeReqRef.current || !audioRef.current) return;
      }
      if (!resolved.url) {
        setIsBuffering(false);
        setIsPlaying(false);
        if (consecutiveSkipRef.current < 3 && skipFallbackRef.current) {
          consecutiveSkipRef.current += 1;
          setPlaybackError(`Skipped unavailable track "${track.title}"`);
          skipFallbackRef.current();
        } else {
          setPlaybackError(`Original audio unavailable for "${track.title}"`);
        }
        return;
      }
      setResolvedTrackId(resolved.id);
      setAudioQuality(resolved.quality);
      activeUrlRef.current = resolved.url;
      ensureAudioGraph(audioRef.current, resolved.url);
      audioRef.current.src = resolved.url;
      audioRef.current.play().catch(() => {
        if (reqId === activeReqRef.current) {
          setIsBuffering(false);
          setIsPlaying(false);
        }
      });
      recordStream({ ...track, audio_url: resolved.url });
    },
    [clearStallTimer, flushListenProgress, recordStream, resolveAudio, stopCrossfade],
  );

  // Accurate pre-buffering using 3-layer peek (respects Data Saver / 2G)
  useEffect(() => {
    if (!shouldPrebufferNext()) return;
    const nextTrack = peekNextTrack(queueState, repeatMode);
    if (!nextTrack) return;
    let cancelled = false;
    void resolveAudio(nextTrack).then((entry) => {
      if (cancelled || !entry.url) return;
      if (!preloadRef.current) {
        preloadRef.current = new Audio();
        preloadRef.current.preload = 'auto';
        preloadRef.current.muted = true;
      }
      if (entry.url.includes('saavncdn.com') || entry.url.startsWith(window.location.origin)) {
        preloadRef.current.crossOrigin = 'anonymous';
      } else {
        preloadRef.current.removeAttribute('crossorigin');
      }
      if (preloadRef.current.src !== entry.url) {
        preloadRef.current.src = entry.url;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [queueState, repeatMode, resolveAudio]);

  // Flat view for backwards-compatible consumers
  const flatQueue = useMemo<Track[]>(() => {
    const items: Track[] = [];
    if (queueState.currentItem) items.push(queueState.currentItem.track);
    for (const i of queueState.userQueue) items.push(i.track);
    for (let idx = Math.max(0, queueState.contextIndex + 1); idx < queueState.contextTracks.length; idx++) {
      items.push(queueState.contextTracks[idx].track);
    }
    for (const i of queueState.autoplayTracks) items.push(i.track);
    return items;
  }, [queueState]);

  const flatQueueIndex = queueState.currentItem ? 0 : -1;

  const playTrack = useCallback(
    (track: Track, list?: Track[], meta?: QueueContextMeta) => {
      const next = startContext(queueStateRef.current, track, list, meta);
      commitQueueState(next);
      void startAudio(track);
    },
    [commitQueueState, startAudio],
  );

  const addToQueue = useCallback((track: Track) => {
    commitQueueState(enqueueUser(queueStateRef.current, [track]));
    showToast(`Added "${track.title}" to queue`);
  }, [commitQueueState, showToast]);

  const addManyToQueue = useCallback((tracks: Track[]) => {
    if (!tracks.length) return;
    commitQueueState(enqueueUser(queueStateRef.current, tracks));
    showToast(`Queued ${tracks.length} tracks`);
  }, [commitQueueState, showToast]);

  const playNextInQueue = useCallback(
    (track: Track) => {
      if (!queueStateRef.current.currentItem) {
        playTrack(track, [track], { type: 'single', title: 'Single Track' });
        return;
      }
      commitQueueState(playNextUser(queueStateRef.current, track));
      showToast(`Playing "${track.title}" next`);
    },
    [commitQueueState, playTrack, showToast],
  );

  const removeFromBucket = useCallback((bucket: QueueBucket, uid: string) => {
    commitQueueState(removeFromBucketEngine(queueStateRef.current, bucket, uid));
  }, [commitQueueState]);

  const moveInBucket = useCallback((bucket: QueueBucket, fromIndex: number, toIndex: number) => {
    commitQueueState(moveInBucketEngine(queueStateRef.current, bucket, fromIndex, toIndex));
  }, [commitQueueState]);

  const playFromBucket = useCallback((bucket: QueueBucket, uid: string) => {
    const res = jumpToBucketItem(queueStateRef.current, bucket, uid);
    if (res.action === 'play' && res.track) {
      commitQueueState(res.state);
      void startAudio(res.track);
    }
  }, [commitQueueState, startAudio]);

  const clearUserQueue = useCallback(() => {
    commitQueueState(clearUserQueueEngine(queueStateRef.current));
  }, [commitQueueState]);

  // Legacy flat adapters
  const resolveFlatIndex = (flatIdx: number): { bucket: QueueBucket; item: QueueItem; bucketIdx: number } | null => {
    const st = queueStateRef.current;
    let cursor = st.currentItem ? 1 : 0;
    if (flatIdx < cursor) return null;
    if (flatIdx < cursor + st.userQueue.length) {
      const bucketIdx = flatIdx - cursor;
      return { bucket: 'user', item: st.userQueue[bucketIdx], bucketIdx };
    }
    cursor += st.userQueue.length;
    const ctxUpcomingStart = Math.max(0, st.contextIndex + 1);
    const ctxUpcomingLen = Math.max(0, st.contextTracks.length - ctxUpcomingStart);
    if (flatIdx < cursor + ctxUpcomingLen) {
      const bucketIdx = ctxUpcomingStart + (flatIdx - cursor);
      return { bucket: 'context', item: st.contextTracks[bucketIdx], bucketIdx };
    }
    cursor += ctxUpcomingLen;
    if (flatIdx < cursor + st.autoplayTracks.length) {
      const bucketIdx = flatIdx - cursor;
      return { bucket: 'autoplay', item: st.autoplayTracks[bucketIdx], bucketIdx };
    }
    return null;
  };

  const removeFromQueue = useCallback((index: number) => {
    const hit = resolveFlatIndex(index);
    if (hit) removeFromBucket(hit.bucket, hit.item.uid);
  }, [removeFromBucket]);

  const moveInQueue = useCallback((fromIndex: number, toIndex: number) => {
    const a = resolveFlatIndex(fromIndex);
    const b = resolveFlatIndex(toIndex);
    if (a && b && a.bucket === b.bucket) {
      moveInBucket(a.bucket, a.bucketIdx, b.bucketIdx);
    }
  }, [moveInBucket]);

  const clearQueue = useCallback(() => {
    const st = queueStateRef.current;
    commitQueueState({
      ...st,
      userQueue: [],
      autoplayTracks: [],
      contextTracks: st.currentItem ? [st.currentItem] : [],
      originalContext: st.currentItem ? [st.currentItem] : [],
      contextIndex: st.currentItem ? 0 : -1,
    });
  }, [commitQueueState]);

  const playFromQueue = useCallback((index: number) => {
    if (index === 0 && queueStateRef.current.currentItem) {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      }
      return;
    }
    const hit = resolveFlatIndex(index);
    if (hit) playFromBucket(hit.bucket, hit.item.uid);
  }, [playFromBucket]);

  const toggleQueue = useCallback(() => setIsQueueOpen((v) => !v), []);

  const toggleRightRail = useCallback(() => {
    setIsRightRailOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kepo_right_rail_open', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const openLyricsView = useCallback(() => {
    setNowPlayingTab('lyrics');
    setIsNowPlayingOpen(true);
  }, [setIsNowPlayingOpen]);

  const toggleShuffle = useCallback(() => {
    const next = setShuffleEnabled(queueStateRef.current, !queueStateRef.current.shuffle);
    localStorage.setItem('kepo_shuffle', next.shuffle ? '1' : '0');
    commitQueueState(next);
  }, [commitQueueState]);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      localStorage.setItem('kepo_repeat', next);
      return next;
    });
  }, []);

  const toggleAutoplay = useCallback(() => {
    setAutoplay((prev) => {
      const next = !prev;
      localStorage.setItem('kepo_autoplay', next ? '1' : '0');
      return next;
    });
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const track = queueStateRef.current.currentItem?.track;
    if (!audio || !track) return;
    if (audio.paused) {
      shouldPlayRef.current = true;
      retryCountRef.current = 0;
      if (!audio.getAttribute('src')) {
        void startAudio(track);
        return;
      }
      audio.play().catch(() => {
        recoverFnRef.current?.('error');
      });
    } else {
      shouldPlayRef.current = false;
      stopCrossfade();
      clearStallTimer();
      audio.pause();
    }
  }, [clearStallTimer, startAudio, stopCrossfade]);

  const playNext = useCallback(async (isManualSkip = true) => {
    if (isManualSkip) {
      recordSkipIfEarly();
    }
    const res = advanceNext(queueStateRef.current, repeatMode, isManualSkip);
    if (res.action === 'restart' && audioRef.current) {
      flushListenProgress();
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (res.action === 'play' && res.track) {
      commitQueueState(res.state);
      void startAudio(res.track);
      return;
    }
    if (res.action === 'need_autoplay' && autoplay && repeatMode === 'off') {
      const active = queueStateRef.current.currentItem?.track;
      const radioSeedId = resolvedTrackId || (active?.source === 'jiosaavn' ? active.id : '');
      if (radioSeedId) {
        try {
          const data = await apiRequest<{ tracks: Track[] }>(
            `/v2/catalog/tracks/${encodeURIComponent(radioSeedId)}/suggestions?limit=15`,
          );
          const candidates = (data.tracks || []).filter((t) => Boolean(t.audio_url));
          const enriched = appendAutoplayTracks(queueStateRef.current, candidates);
          if (enriched.autoplayTracks.length > 0) {
            const after = advanceNext(enriched, 'off', false);
            if (after.action === 'play' && after.track) {
              commitQueueState(after.state);
              void startAudio(after.track);
              return;
            }
          }
        } catch {
          // ignore autoplay errors
        }
      }
    }
    shouldPlayRef.current = false;
    setIsPlaying(false);
  }, [repeatMode, autoplay, resolvedTrackId, commitQueueState, startAudio, flushListenProgress, recordSkipIfEarly]);

  useEffect(() => {
    const hasUpcoming =
      queueState.userQueue.length > 0
      || queueState.contextIndex + 1 < queueState.contextTracks.length
      || queueState.autoplayTracks.length > 0
      || autoplay;
    skipFallbackRef.current = hasUpcoming
      ? () => {
          void playNext(false);
        }
      : null;
  }, [queueState, autoplay, playNext]);

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    const elapsed = audio?.currentTime || 0;
    const res = goPrevious(queueStateRef.current, elapsed);
    if (res.action === 'restart' && audio) {
      audio.currentTime = 0;
      return;
    }
    if (res.action === 'play' && res.track) {
      commitQueueState(res.state);
      void startAudio(res.track);
    }
  }, [commitQueueState, startAudio]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.onended = () => {
      flushListenProgress();
      void playNext(false);
    };
  }, [flushListenProgress, playNext]);

  const seek = useCallback((seconds: number) => {
    if (!audioRef.current) return;
    stopCrossfade();
    audioRef.current.currentTime = seconds;
    setCurrentTime(seconds);
  }, [stopCrossfade]);

  // Equal-power dual-deck crossfade when approaching the end of a track
  useEffect(() => {
    if (!isPlaying || crossfadeSec < 2 || repeatMode === 'one' || !currentTrack) return;
    if (duration <= crossfadeSec + 8) return;
    const remaining = duration - currentTime;
    if (remaining <= 0 || remaining > crossfadeSec) return;
    if (crossfadeFiredForRef.current === currentTrack.id) return;
    const nextPeek = peekNextTrack(queueStateRef.current, repeatMode);
    if (!nextPeek || !activeUrlRef.current || !audioRef.current) return;

    crossfadeFiredForRef.current = currentTrack.id;
    const fadeMs = Math.max(1200, Math.min(crossfadeSec, remaining) * 1000);
    const baseVol = volumeRef.current;

    if (!fadeOutRef.current) {
      fadeOutRef.current = new Audio();
      fadeOutRef.current.preload = 'auto';
    }
    const outEl = fadeOutRef.current;
    outEl.src = activeUrlRef.current;
    try {
      outEl.currentTime = audioRef.current.currentTime;
    } catch {
      // ignore
    }
    outEl.volume = baseVol;
    outEl.play().catch(() => {});

    const res = advanceNext(queueStateRef.current, repeatMode, false);
    if (res.action !== 'play' || !res.track) {
      outEl.pause();
      return;
    }
    commitQueueState(res.state);
    void startAudio(res.track, { initialVolume: 0, keepFadeOut: true });

    const startedAt = Date.now();
    if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
    fadeTimerRef.current = window.setInterval(() => {
      const t = Math.min(1, (Date.now() - startedAt) / fadeMs);
      const outGain = Math.cos(t * Math.PI * 0.5);
      const inGain = Math.sin(t * Math.PI * 0.5);
      const targetVol = volumeRef.current;
      if (fadeOutRef.current) fadeOutRef.current.volume = Math.max(0, targetVol * outGain);
      if (audioRef.current) audioRef.current.volume = Math.min(1, targetVol * inGain);
      if (t >= 1) {
        stopCrossfade();
      }
    }, 50);
  }, [isPlaying, currentTime, duration, crossfadeSec, repeatMode, currentTrack, commitQueueState, startAudio, stopCrossfade]);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    volumeRef.current = clamped;
    if (clamped > 0) prevVolumeRef.current = clamped;
    setVolumeState(clamped);
    localStorage.setItem('kepo_volume', String(clamped));
    if (audioRef.current && fadeTimerRef.current === null) audioRef.current.volume = clamped;
  }, []);

  // Browser Media Session API
  useEffect(() => {
    if (!currentTrack || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist_name,
      album: currentTrack.album_name || 'Kepo',
      artwork: currentTrack.cover_url
        ? [{ src: currentTrack.cover_url, sizes: '500x500', type: 'image/jpeg' }]
        : [],
    });
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('previoustrack', playPrev);
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      void playNext();
    });
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') seek(details.seekTime);
    });
  }, [currentTrack, isPlaying, togglePlay, playPrev, playNext, seek]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (!currentTrack) return;
      if (e.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'A' || target?.getAttribute('role') === 'button') return;
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const now = audioRef.current?.currentTime || 0;
        seek(Math.min(duration || 0, now + 10));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const now = audioRef.current?.currentTime || 0;
        seek(Math.max(0, now - 10));
      } else if (e.key.toLowerCase() === 'n') {
        void playNext();
      } else if (e.key.toLowerCase() === 'p') {
        playPrev();
      } else if (e.key.toLowerCase() === 'm') {
        setVolume(volume > 0 ? 0 : prevVolumeRef.current || 0.8);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTrack, duration, volume, togglePlay, seek, playNext, playPrev, setVolume]);

  const toggleLike = useCallback(
    async (track: Track) => {
      if (!getToken()) return;
      const key = trackKey(track);
      const wasLiked = likedIds.has(key);
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.delete(key);
        else next.add(key);
        return next;
      });
      try {
        const res = await apiRequest<{ liked: boolean }>('/v2/library/likes/toggle', {
          method: 'POST',
          body: JSON.stringify({ source: track.source, external_id: track.id, snapshot: track }),
        });
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (res.liked) next.add(key);
          else next.delete(key);
          return next;
        });
      } catch {
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (wasLiked) next.add(key);
          else next.delete(key);
          return next;
        });
      }
    },
    [likedIds],
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      currentTrack,
      isPlaying,
      duration,
      volume,
      queue: flatQueue,
      queueIndex: flatQueueIndex,
      userQueue: queueState.userQueue,
      contextTracks: queueState.contextTracks,
      contextIndex: queueState.contextIndex,
      contextMeta: queueState.contextMeta,
      autoplayTracks: queueState.autoplayTracks,
      likedIds,
      isQueueOpen,
      isRightRailOpen,
      isNowPlayingOpen,
      nowPlayingTab,
      shuffle: queueState.shuffle,
      repeatMode,
      autoplay,
      crossfadeSec,
      sleepMinutesLeft,
      playbackError,
      isBuffering,
      resolvedTrackId,
      audioQuality,
      playTrack,
      addToQueue,
      addManyToQueue,
      playNextInQueue,
      removeFromQueue,
      moveInQueue,
      removeFromBucket,
      moveInBucket,
      playFromBucket,
      clearUserQueue,
      clearQueue,
      playFromQueue,
      toggleQueue,
      toggleRightRail,
      setIsNowPlayingOpen,
      setNowPlayingTab,
      openLyricsView,
      toggleShuffle,
      cycleRepeat,
      toggleAutoplay,
      setCrossfadeSec,
      setSleepTimer,
      togglePlay,
      playNext,
      playPrev,
      seek,
      setVolume,
      toggleLike,
    }),
    [
      currentTrack,
      isPlaying,
      duration,
      volume,
      flatQueue,
      flatQueueIndex,
      queueState,
      likedIds,
      isQueueOpen,
      isRightRailOpen,
      isNowPlayingOpen,
      nowPlayingTab,
      repeatMode,
      autoplay,
      crossfadeSec,
      sleepMinutesLeft,
      playbackError,
      isBuffering,
      resolvedTrackId,
      audioQuality,
      playTrack,
      addToQueue,
      addManyToQueue,
      playNextInQueue,
      removeFromQueue,
      moveInQueue,
      removeFromBucket,
      moveInBucket,
      playFromBucket,
      clearUserQueue,
      clearQueue,
      playFromQueue,
      toggleQueue,
      toggleRightRail,
      setIsNowPlayingOpen,
      openLyricsView,
      toggleShuffle,
      cycleRepeat,
      toggleAutoplay,
      setCrossfadeSec,
      setSleepTimer,
      togglePlay,
      playNext,
      playPrev,
      seek,
      setVolume,
      toggleLike,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlaybackTimeContext.Provider value={currentTime}>
        {children}
      </PlaybackTimeContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function usePlaybackTime() {
  return useContext(PlaybackTimeContext);
}
