import type { Track } from '../../shared/types';

export type RepeatMode = 'off' | 'all' | 'one';

export type QueueContextType =
  | 'playlist'
  | 'album'
  | 'artist'
  | 'mix'
  | 'likes'
  | 'single'
  | 'recent'
  | 'queue';

export interface QueueContextMeta {
  type: QueueContextType;
  title: string;
  id?: string;
}

export interface QueueItem {
  uid: string;
  track: Track;
}

export type QueueBucket = 'user' | 'context' | 'autoplay';

export interface QueueState {
  currentItem: QueueItem | null;
  currentOrigin: QueueBucket | null;
  userQueue: QueueItem[];
  contextTracks: QueueItem[];
  originalContext: QueueItem[];
  contextIndex: number;
  contextMeta: QueueContextMeta | null;
  autoplayTracks: QueueItem[];
  history: QueueItem[];
  shuffle: boolean;
}

export interface TransitionResult {
  state: QueueState;
  action: 'play' | 'restart' | 'need_autoplay' | 'stop';
  track: Track | null;
}

export const MAX_HISTORY = 30;

let uidCounter = 0;
export function makeQueueUid(): string {
  uidCounter += 1;
  return `q_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function wrapTrack(track: Track): QueueItem {
  return { uid: makeQueueUid(), track };
}

export function createEmptyQueueState(shuffle = false): QueueState {
  return {
    currentItem: null,
    currentOrigin: null,
    userQueue: [],
    contextTracks: [],
    originalContext: [],
    contextIndex: -1,
    contextMeta: null,
    autoplayTracks: [],
    history: [],
    shuffle,
  };
}

/** Pure Fisher–Yates shuffle (does not mutate input). */
export function fisherYatesShuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pushHistory(history: QueueItem[], item: QueueItem | null): QueueItem[] {
  if (!item) return history;
  const next = [...history, item];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

/**
 * Starts a track within an optional context list.
 * - Preserves `userQueue` across context switches (Spotify rule).
 * - Clears `autoplayTracks` so previous radio tracks never bleed in.
 * - Assigns unique `uid`s so duplicate songs inside a playlist never collide.
 */
export function startContext(
  state: QueueState,
  track: Track,
  list?: Track[],
  meta?: QueueContextMeta,
  rng: () => number = Math.random,
): QueueState {
  const rawList = list && list.length > 0 ? list : [track];
  const originalContext = rawList.map(wrapTrack);
  let startIdx = originalContext.findIndex((item) => item.track.id === track.id && item.track.source === track.source);
  if (startIdx < 0) startIdx = 0;

  const currentItem = originalContext[startIdx];
  const contextMeta: QueueContextMeta = meta ?? (
    rawList.length === 1 ? { type: 'single', title: 'Single Track' } : { type: 'queue', title: 'Queue' }
  );

  let contextTracks = originalContext;
  let contextIndex = startIdx;

  if (state.shuffle && originalContext.length > 1) {
    const rest = originalContext.filter((_, idx) => idx !== startIdx);
    contextTracks = [currentItem, ...fisherYatesShuffle(rest, rng)];
    contextIndex = 0;
  }

  return {
    ...state,
    currentItem,
    currentOrigin: 'context',
    contextTracks,
    originalContext,
    contextIndex,
    contextMeta,
    autoplayTracks: [],
    history: pushHistory(state.history, state.currentItem),
  };
}

/** Appends one or more tracks to the end of `userQueue`. */
export function enqueueUser(state: QueueState, tracks: Track[]): QueueState {
  if (!tracks.length) return state;
  return {
    ...state,
    userQueue: [...state.userQueue, ...tracks.map(wrapTrack)],
  };
}

/** Inserts a track at the front of `userQueue` ("Play Next"). */
export function playNextUser(state: QueueState, track: Track): QueueState {
  return {
    ...state,
    userQueue: [wrapTrack(track), ...state.userQueue],
  };
}

/**
 * Toggles Fisher–Yates shuffle strictly inside `contextTracks`.
 * - Does NOT touch `userQueue`.
 * - When ON: pins active context track at index `0` and shuffles remaining tracks.
 * - When OFF: restores `originalContext` and locates active context track by `uid`.
 */
export function setShuffleEnabled(
  state: QueueState,
  enabled: boolean,
  rng: () => number = Math.random,
): QueueState {
  if (enabled === state.shuffle) return state;
  if (state.originalContext.length <= 1) {
    return { ...state, shuffle: enabled };
  }

  const activeContextItem =
    state.currentOrigin === 'context' && state.currentItem
      ? state.currentItem
      : state.contextTracks[state.contextIndex] ?? null;

  if (enabled) {
    if (activeContextItem) {
      const rest = state.originalContext.filter((item) => item.uid !== activeContextItem.uid);
      return {
        ...state,
        shuffle: true,
        contextTracks: [activeContextItem, ...fisherYatesShuffle(rest, rng)],
        contextIndex: 0,
      };
    }
    return {
      ...state,
      shuffle: true,
      contextTracks: fisherYatesShuffle(state.originalContext, rng),
      contextIndex: 0,
    };
  }

  const restoredIndex = activeContextItem
    ? state.originalContext.findIndex((item) => item.uid === activeContextItem.uid)
    : 0;
  return {
    ...state,
    shuffle: false,
    contextTracks: [...state.originalContext],
    contextIndex: restoredIndex >= 0 ? restoredIndex : 0,
  };
}

/** Removes an item by its unique `uid` from a specific bucket. */
export function removeFromBucket(state: QueueState, bucket: QueueBucket, uid: string): QueueState {
  if (bucket === 'user') {
    return { ...state, userQueue: state.userQueue.filter((item) => item.uid !== uid) };
  }
  if (bucket === 'autoplay') {
    return { ...state, autoplayTracks: state.autoplayTracks.filter((item) => item.uid !== uid) };
  }
  const idx = state.contextTracks.findIndex((item) => item.uid === uid);
  if (idx < 0) return state;
  const contextTracks = state.contextTracks.filter((item) => item.uid !== uid);
  const originalContext = state.originalContext.filter((item) => item.uid !== uid);
  let contextIndex = state.contextIndex;
  if (idx < state.contextIndex) contextIndex -= 1;
  else if (idx === state.contextIndex) contextIndex = Math.min(contextIndex, contextTracks.length - 1);
  return { ...state, contextTracks, originalContext, contextIndex };
}

/** Moves an item within a bucket while preserving `contextIndex`. */
export function moveInBucket(
  state: QueueState,
  bucket: QueueBucket,
  fromIndex: number,
  toIndex: number,
): QueueState {
  if (fromIndex === toIndex) return state;
  const list = bucket === 'user' ? state.userQueue : bucket === 'autoplay' ? state.autoplayTracks : state.contextTracks;
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) return state;

  const nextList = [...list];
  const [moved] = nextList.splice(fromIndex, 1);
  nextList.splice(toIndex, 0, moved);

  if (bucket === 'user') return { ...state, userQueue: nextList };
  if (bucket === 'autoplay') return { ...state, autoplayTracks: nextList };

  let contextIndex = state.contextIndex;
  if (contextIndex === fromIndex) contextIndex = toIndex;
  else if (fromIndex < contextIndex && toIndex >= contextIndex) contextIndex -= 1;
  else if (fromIndex > contextIndex && toIndex <= contextIndex) contextIndex += 1;

  return {
    ...state,
    contextTracks: nextList,
    originalContext: state.shuffle ? state.originalContext : nextList,
    contextIndex,
  };
}

export function clearUserQueue(state: QueueState): QueueState {
  return { ...state, userQueue: [] };
}

/** Adds deduplicated radio suggestions to the separate `autoplayTracks` bucket. */
export function appendAutoplayTracks(state: QueueState, tracks: Track[]): QueueState {
  if (!tracks.length) return state;
  const seen = new Set<string>();
  if (state.currentItem) seen.add(`${state.currentItem.track.source}:${state.currentItem.track.id}`);
  for (const item of state.userQueue) seen.add(`${item.track.source}:${item.track.id}`);
  for (const item of state.contextTracks) seen.add(`${item.track.source}:${item.track.id}`);
  for (const item of state.autoplayTracks) seen.add(`${item.track.source}:${item.track.id}`);

  const fresh: QueueItem[] = [];
  for (const track of tracks) {
    const key = `${track.source}:${track.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      fresh.push(wrapTrack(track));
    }
  }
  if (!fresh.length) return state;
  return { ...state, autoplayTracks: [...state.autoplayTracks, ...fresh] };
}

/** Jumps directly to a specific item inside one of the 3 buckets. */
export function jumpToBucketItem(state: QueueState, bucket: QueueBucket, uid: string): TransitionResult {
  if (bucket === 'user') {
    const idx = state.userQueue.findIndex((i) => i.uid === uid);
    if (idx < 0) return { state, action: 'stop', track: null };
    const picked = state.userQueue[idx];
    return {
      state: {
        ...state,
        currentItem: picked,
        currentOrigin: 'user',
        userQueue: state.userQueue.slice(idx + 1),
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: picked.track,
    };
  }
  if (bucket === 'autoplay') {
    const idx = state.autoplayTracks.findIndex((i) => i.uid === uid);
    if (idx < 0) return { state, action: 'stop', track: null };
    const picked = state.autoplayTracks[idx];
    return {
      state: {
        ...state,
        currentItem: picked,
        currentOrigin: 'autoplay',
        autoplayTracks: state.autoplayTracks.slice(idx + 1),
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: picked.track,
    };
  }
  const idx = state.contextTracks.findIndex((i) => i.uid === uid);
  if (idx < 0) return { state, action: 'stop', track: null };
  const picked = state.contextTracks[idx];
  return {
    state: {
      ...state,
      currentItem: picked,
      currentOrigin: 'context',
      contextIndex: idx,
      history: pushHistory(state.history, state.currentItem),
    },
    action: 'play',
    track: picked.track,
  };
}

/**
 * Advances playback according to the 3-layer priority rules:
 * 1. Repeat-one on natural end → restart current track.
 * 2. `userQueue` (highest priority; preserves `contextIndex`).
 * 3. Next track in `contextTracks`.
 * 4. Repeat-all loops `contextTracks` (reshuffling if shuffle ON; Autoplay never fires).
 * 5. `autoplayTracks` (only when `repeatMode === 'off'`).
 * 6. Otherwise returns `need_autoplay` if `repeatMode === 'off'`, or `stop`.
 */
export function advanceNext(
  state: QueueState,
  repeatMode: RepeatMode,
  isManualSkip = true,
  rng: () => number = Math.random,
): TransitionResult {
  if (!isManualSkip && repeatMode === 'one' && state.currentItem) {
    return { state, action: 'restart', track: state.currentItem.track };
  }

  // 1. User manual queue always wins
  if (state.userQueue.length > 0) {
    const [nextItem, ...rest] = state.userQueue;
    return {
      state: {
        ...state,
        currentItem: nextItem,
        currentOrigin: 'user',
        userQueue: rest,
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: nextItem.track,
    };
  }

  // 2. Remaining context tracks
  const nextContextIdx = state.contextIndex + 1;
  if (nextContextIdx >= 0 && nextContextIdx < state.contextTracks.length) {
    const nextItem = state.contextTracks[nextContextIdx];
    return {
      state: {
        ...state,
        currentItem: nextItem,
        currentOrigin: 'context',
        contextIndex: nextContextIdx,
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: nextItem.track,
    };
  }

  // 3. Repeat All loops context (Autoplay NEVER fires when Repeat is ON)
  if (repeatMode === 'all' && state.contextTracks.length > 0) {
    const nextContext = state.shuffle && state.originalContext.length > 1
      ? fisherYatesShuffle(state.originalContext, rng)
      : state.contextTracks;
    const first = nextContext[0];
    return {
      state: {
        ...state,
        currentItem: first,
        currentOrigin: 'context',
        contextTracks: nextContext,
        contextIndex: 0,
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: first.track,
    };
  }

  // 4. Repeat One on manual skip: if context ended, restart first or current
  if (repeatMode === 'one' && state.currentItem) {
    return { state, action: 'restart', track: state.currentItem.track };
  }

  // 5. Autoplay queue (only when repeat === 'off')
  if (state.autoplayTracks.length > 0) {
    const [nextAuto, ...restAuto] = state.autoplayTracks;
    return {
      state: {
        ...state,
        currentItem: nextAuto,
        currentOrigin: 'autoplay',
        autoplayTracks: restAuto,
        history: pushHistory(state.history, state.currentItem),
      },
      action: 'play',
      track: nextAuto.track,
    };
  }

  // 6. Ask caller to fetch autoplay recommendations
  return { state, action: 'need_autoplay', track: null };
}

/**
 * Previous track rule:
 * - `>= 3s` into current track → restart at `0:00`.
 * - `< 3s` → pop exact previous item from `history` (if any), else restart at `0:00`.
 */
export function goPrevious(state: QueueState, currentTimeSec: number): TransitionResult {
  if (!state.currentItem) return { state, action: 'stop', track: null };
  if (currentTimeSec >= 3 || state.history.length === 0) {
    return { state, action: 'restart', track: state.currentItem.track };
  }
  const prevItem = state.history[state.history.length - 1];
  const remainingHistory = state.history.slice(0, -1);
  const ctxIdx = state.contextTracks.findIndex((item) => item.uid === prevItem.uid);
  return {
    state: {
      ...state,
      currentItem: prevItem,
      currentOrigin: ctxIdx >= 0 ? 'context' : state.currentOrigin,
      contextIndex: ctxIdx >= 0 ? ctxIdx : state.contextIndex,
      history: remainingHistory,
    },
    action: 'play',
    track: prevItem.track,
  };
}

/**
 * Accurate next-track peek for pre-buffering:
 * `userQueue[0]` → `contextTracks[contextIndex + 1]` → `repeat === 'all' ? contextTracks[0] : autoplayTracks[0]`.
 */
export function peekNextTrack(state: QueueState, repeatMode: RepeatMode): Track | null {
  if (state.userQueue.length > 0) return state.userQueue[0].track;
  const nextIdx = state.contextIndex + 1;
  if (nextIdx >= 0 && nextIdx < state.contextTracks.length) {
    return state.contextTracks[nextIdx].track;
  }
  if (repeatMode === 'all' && state.contextTracks.length > 0) {
    return state.contextTracks[0].track;
  }
  if (repeatMode === 'off' && state.autoplayTracks.length > 0) {
    return state.autoplayTracks[0].track;
  }
  return null;
}
