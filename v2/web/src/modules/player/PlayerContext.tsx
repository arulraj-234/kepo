import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE, apiRequest, getStoredUser, getToken } from '../../shared/api';
import { extractCoverAccent } from '../../shared/color';
import { useToast } from '../../shared/ToastContext';
import type { Track, User } from '../../shared/types';
import { audioEngine } from './audioEngine';

const ensureAudioGraph = (audio: HTMLAudioElement, url: string) => {
  if (url.includes('saavncdn.com') || url.startsWith(window.location.origin)) {
    if (audio.crossOrigin !== 'anonymous') {
      audio.crossOrigin = 'anonymous';
    }
    audioEngine.attach(audio);
    audioEngine.resume();
  }
};

const applyQualityPreference = (url: string): string => {
  if (!url.includes('saavncdn.com')) return url;
  const pref = getStoredUser<User>()?.streaming_quality || 'high';
  const targetSuffix = pref === 'low' ? '_96.' : pref === 'medium' ? '_160.' : '_320.';
  return url.replace(/_(96|160|320)\./, targetSuffix);
};

const PLAYER_STATE_KEY = 'kepo_player_state_v1';

interface SavedPlayerState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
}

function readSavedPlayerState(): SavedPlayerState {
  try {
    const raw = localStorage.getItem(PLAYER_STATE_KEY);
    if (!raw) return { currentTrack: null, queue: [], queueIndex: -1 };
    const parsed = JSON.parse(raw) as Partial<SavedPlayerState>;
    const queue = Array.isArray(parsed.queue) ? parsed.queue.slice(0, 60) : [];
    const queueIndex =
      typeof parsed.queueIndex === 'number' && parsed.queueIndex >= 0 && parsed.queueIndex < queue.length
        ? parsed.queueIndex
        : queue.length > 0
          ? 0
          : -1;
    const currentTrack = parsed.currentTrack && parsed.currentTrack.id ? parsed.currentTrack : queue[queueIndex] || null;
    return { currentTrack, queue, queueIndex };
  } catch {
    return { currentTrack: null, queue: [], queueIndex: -1 };
  }
}

export type RepeatMode = 'off' | 'all' | 'one';

interface PlayerContextValue {
  currentTrack: Track | null;
  isPlaying: boolean;
  duration: number;
  volume: number;
  queue: Track[];
  queueIndex: number;
  likedIds: Set<string>;
  isQueueOpen: boolean;
  isRightRailOpen: boolean;
  isNowPlayingOpen: boolean;
  nowPlayingTab: 'lyrics' | 'queue' | null;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  sleepMinutesLeft: number | null;
  playbackError: string;
  isBuffering: boolean;
  resolvedTrackId: string;
  audioQuality: string;
  playTrack: (track: Track, list?: Track[]) => void;
  addToQueue: (track: Track) => void;
  addManyToQueue: (tracks: Track[]) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  moveInQueue: (fromIndex: number, toIndex: number) => void;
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
  const initialState = useMemo(() => readSavedPlayerState(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadRef = useRef<HTMLAudioElement | null>(null);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(initialState.currentTrack);
  const [queue, setQueue] = useState<Track[]>(initialState.queue);
  const [queueIndex, setQueueIndex] = useState(initialState.queueIndex);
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
  const [duration, setDuration] = useState(initialState.currentTrack?.duration_sec || 0);
  const [shuffle, setShuffle] = useState(() => localStorage.getItem('kepo_shuffle') === '1');
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    const saved = localStorage.getItem('kepo_repeat');
    return saved === 'all' || saved === 'one' ? saved : 'off';
  });
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem('kepo_autoplay') !== '0');
  const [sleepEndMs, setSleepEndMs] = useState<number | null>(null);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [volume, setVolumeState] = useState(() => {
    const saved = localStorage.getItem('kepo_volume');
    return saved ? Math.min(1, Math.max(0, Number(saved))) : 0.8;
  });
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

  // Persist currentTrack & queue across page reloads
  useEffect(() => {
    try {
      localStorage.setItem(
        PLAYER_STATE_KEY,
        JSON.stringify({
          currentTrack,
          queue: queue.slice(0, 60),
          queueIndex: queueIndex < 60 ? queueIndex : 0,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [currentTrack, queue, queueIndex]);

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

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      // Buffer ahead aggressively so brief Wi-Fi/5G dips don't stop songs mid-playback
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
    url.includes('_320.') ? '320kbps' : url.includes('_160.') ? '160kbps' : url.includes('_96.') ? '96kbps' : 'HQ';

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

  // Seamless mid-song retry: reload -> 160kbps fallback -> fresh /resolve -> auto-skip (max 3x)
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
          // Drop to 160kbps if 320kbps is choking on slow/flaky mobile data
          nextUrl = nextUrl.replace('_320.mp4', '_160.mp4');
        } else if (attempt >= 2) {
          // Force re-resolve a fresh URL from bom1 API (replaces stale/expired snapshot URLs)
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
    async (track: Track) => {
      const audio = audioRef.current;
      if (!audio) return;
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

      // Immediately stop previous audio so no stale track bleeds or overlaps during switch
      audio.pause();
      audio.removeAttribute('src');
      audio.load();

      setCurrentTrack(track);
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
    [clearStallTimer, flushListenProgress, recordStream, resolveAudio],
  );

  // Background pre-resolve + pre-buffer the next track's audio bytes for near-gapless transitions
  useEffect(() => {
    const nextTrack = queue[queueIndex + 1];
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
  }, [queue, queueIndex, resolveAudio]);

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (list && list.length > 0) {
        setQueue(list);
        const idx = list.findIndex((t) => t.id === track.id && t.source === track.source);
        setQueueIndex(idx >= 0 ? idx : 0);
      } else {
        setQueue([track]);
        setQueueIndex(0);
      }
      void startAudio(track);
    },
    [startAudio],
  );

  const addToQueue = useCallback((track: Track) => {
    setQueue((prev) => [...prev, track]);
    showToast(`Added "${track.title}" to queue`);
  }, [showToast]);

  const addManyToQueue = useCallback((tracks: Track[]) => {
    if (!tracks.length) return;
    setQueue((prev) => [...prev, ...tracks]);
    showToast(`Queued ${tracks.length} tracks`);
  }, [showToast]);

  const playNextInQueue = useCallback(
    (track: Track) => {
      if (!currentTrack) {
        playTrack(track);
        return;
      }
      setQueue((prev) => {
        const next = [...prev];
        const insertAt = Math.max(0, queueIndex + 1);
        next.splice(insertAt, 0, track);
        return next;
      });
      showToast(`Playing "${track.title}" next`);
    },
    [currentTrack, queueIndex, playTrack, showToast],
  );

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => prev.filter((_, i) => i !== index));
    setQueueIndex((prevIdx) => (index < prevIdx ? prevIdx - 1 : prevIdx));
  }, []);

  const moveInQueue = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setQueue((prev) => {
      if (fromIndex < 0 || fromIndex >= prev.length || toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      return next;
    });
    setQueueIndex((prevIdx) => {
      if (prevIdx === fromIndex) return toIndex;
      if (fromIndex < prevIdx && toIndex >= prevIdx) return prevIdx - 1;
      if (fromIndex > prevIdx && toIndex <= prevIdx) return prevIdx + 1;
      return prevIdx;
    });
  }, []);

  const clearQueue = useCallback(() => {
    if (!currentTrack) {
      setQueue([]);
      setQueueIndex(-1);
      return;
    }
    setQueue([currentTrack]);
    setQueueIndex(0);
  }, [currentTrack]);

  const playFromQueue = useCallback(
    (index: number) => {
      const target = queue[index];
      if (!target) return;
      setQueueIndex(index);
      startAudio(target);
    },
    [queue, startAudio],
  );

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
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      localStorage.setItem('kepo_shuffle', next ? '1' : '0');
      return next;
    });
  }, []);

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
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      shouldPlayRef.current = true;
      retryCountRef.current = 0;
      if (!audio.getAttribute('src')) {
        void startAudio(currentTrack);
        return;
      }
      audio.play().catch(() => {
        recoverFnRef.current?.('error');
      });
    } else {
      shouldPlayRef.current = false;
      clearStallTimer();
      audio.pause();
    }
  }, [clearStallTimer, currentTrack, startAudio]);

  const playNext = useCallback(async (isManualSkip = true) => {
    if (isManualSkip) {
      recordSkipIfEarly();
    }
    if (repeatMode === 'one' && currentTrack && audioRef.current && !isManualSkip) {
      flushListenProgress();
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (queue.length === 0) return;

    if (shuffle && queue.length > 1) {
      let randIdx = Math.floor(Math.random() * queue.length);
      if (randIdx === queueIndex) randIdx = (randIdx + 1) % queue.length;
      setQueueIndex(randIdx);
      startAudio(queue[randIdx]);
      return;
    }

    const nextIdx = queueIndex + 1;
    if (nextIdx < queue.length) {
      setQueueIndex(nextIdx);
      startAudio(queue[nextIdx]);
      return;
    }

    if (repeatMode === 'all') {
      setQueueIndex(0);
      startAudio(queue[0]);
      return;
    }

    // Autoplay Radio when queue ends (uses resolvedTrackId so Deezer-sourced tracks also continue seamlessly)
    const radioSeedId = resolvedTrackId || (currentTrack?.source === 'jiosaavn' ? currentTrack.id : '');
    if (autoplay && radioSeedId) {
      try {
        const res = await apiRequest<{ tracks: Track[] }>(
          `/v2/catalog/tracks/${encodeURIComponent(radioSeedId)}/suggestions?limit=15`,
        );
        const existingIds = new Set(queue.map((t) => t.id));
        const fresh = (res.tracks || []).filter((t) => t.audio_url && !existingIds.has(t.id));
        if (fresh.length > 0) {
          const newQueue = [...queue, ...fresh];
          setQueue(newQueue);
          setQueueIndex(queue.length);
          startAudio(fresh[0]);
          return;
        }
      } catch {
        // ignore autoplay errors
      }
    }

    shouldPlayRef.current = false;
    setIsPlaying(false);
  }, [repeatMode, currentTrack, resolvedTrackId, queue, queueIndex, shuffle, autoplay, startAudio, flushListenProgress, recordSkipIfEarly]);

  // Wire auto-skip fallback so an unplayable track in a queue/playlist never halts the session
  useEffect(() => {
    skipFallbackRef.current = queue.length > 1 || autoplay
      ? () => {
          void playNext(false);
        }
      : null;
  }, [queue.length, autoplay, playNext]);

  const playPrev = useCallback(() => {
    if (queue.length === 0) return;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(prevIdx);
    startAudio(queue[prevIdx]);
  }, [queue, queueIndex, startAudio]);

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
    audioRef.current.currentTime = seconds;
    setCurrentTime(seconds);
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    if (clamped > 0) prevVolumeRef.current = clamped;
    setVolumeState(clamped);
    localStorage.setItem('kepo_volume', String(clamped));
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  // Browser Media Session API (Lockscreen & Bluetooth/Hardware keys)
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
        // Never steal Space from focused buttons/links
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
      queue,
      queueIndex,
      likedIds,
      isQueueOpen,
      isRightRailOpen,
      isNowPlayingOpen,
      nowPlayingTab,
      shuffle,
      repeatMode,
      autoplay,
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
      queue,
      queueIndex,
      likedIds,
      isQueueOpen,
      isRightRailOpen,
      isNowPlayingOpen,
      nowPlayingTab,
      shuffle,
      repeatMode,
      autoplay,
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
      clearQueue,
      playFromQueue,
      toggleQueue,
      toggleRightRail,
      setIsNowPlayingOpen,
      openLyricsView,
      toggleShuffle,
      cycleRepeat,
      toggleAutoplay,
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
