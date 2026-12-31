import assert from 'node:assert/strict';
import test from 'node:test';
import type { Track } from '../src/shared/types.ts';
import {
  advanceNext,
  appendAutoplayTracks,
  clearUserQueue,
  createEmptyQueueState,
  enqueueUser,
  goPrevious,
  moveInBucket,
  peekNextTrack,
  playNextUser,
  removeFromBucket,
  setShuffleEnabled,
  startContext,
} from '../src/modules/player/queueEngine.ts';
import { computePreampDb, dbToLinear, isEqFlat } from '../src/modules/player/audioEngine.ts';

function mkTrack(id: string, title = `Track ${id}`): Track {
  return {
    id,
    source: 'jiosaavn',
    title,
    artist_name: 'Test Artist',
    artists: [],
    cover_url: '',
    audio_url: `https://aac.saavncdn.com/${id}_320.mp4`,
    duration_sec: 200,
  };
}

// Deterministic pseudo-RNG for repeatable Fisher-Yates tests
function seededRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test('single-track playlist transitions to need_autoplay when repeat=off and loops when repeat=all', () => {
  const t1 = mkTrack('1');
  const st = startContext(createEmptyQueueState(), t1, [t1], { type: 'single', title: 'Single Track' });
  assert.equal(st.currentItem?.track.id, '1');

  const offRes = advanceNext(st, 'off', false);
  assert.equal(offRes.action, 'need_autoplay');

  const allRes = advanceNext(st, 'all', false);
  assert.equal(allRes.action, 'play');
  assert.equal(allRes.track?.id, '1');

  const oneNat = advanceNext(st, 'one', false);
  assert.equal(oneNat.action, 'restart');
});

test('repeat=one restarts on natural end and advances on manual skip when context has more tracks', () => {
  const tracks = [mkTrack('a'), mkTrack('b')];
  const st = startContext(createEmptyQueueState(), tracks[0], tracks, { type: 'playlist', title: 'Mix' });

  const natural = advanceNext(st, 'one', false);
  assert.equal(natural.action, 'restart');

  const manual = advanceNext(st, 'one', true);
  assert.equal(manual.action, 'play');
  assert.equal(manual.track?.id, 'b');
});

test('userQueue has highest priority, survives playlist switches, and is untouched by shuffle', () => {
  const p1 = [mkTrack('p1a'), mkTrack('p1b'), mkTrack('p1c')];
  const p2 = [mkTrack('p2a'), mkTrack('p2b')];
  const q1 = mkTrack('u1');
  const q2 = mkTrack('u2');

  let st = startContext(createEmptyQueueState(), p1[0], p1, { type: 'playlist', title: 'P1' });
  st = enqueueUser(st, [q1]);
  st = playNextUser(st, q2); // q2 goes to front

  assert.deepEqual(st.userQueue.map((i) => i.track.id), ['u2', 'u1']);

  // Shuffle ON does not touch userQueue
  st = setShuffleEnabled(st, true, seededRng(7));
  assert.deepEqual(st.userQueue.map((i) => i.track.id), ['u2', 'u1']);

  // Switching context preserves userQueue
  st = startContext(st, p2[0], p2, { type: 'playlist', title: 'P2' }, seededRng(9));
  assert.deepEqual(st.userQueue.map((i) => i.track.id), ['u2', 'u1']);

  // Next plays u2, then u1, then resumes context
  const r1 = advanceNext(st, 'off', true);
  assert.equal(r1.track?.id, 'u2');
  const r2 = advanceNext(r1.state, 'off', true);
  assert.equal(r2.track?.id, 'u1');
  const r3 = advanceNext(r2.state, 'off', true);
  assert.equal(r3.state.currentOrigin, 'context');
  assert.equal(r3.track?.id, 'p2b');
});

test('Fisher-Yates shuffle pins current track at index 0 and restores exact original order on OFF', () => {
  const tracks = ['1', '2', '3', '4', '5'].map((id) => mkTrack(id));
  let st = startContext(createEmptyQueueState(), tracks[2], tracks, { type: 'album', title: 'Album' });
  assert.equal(st.contextIndex, 2);

  st = setShuffleEnabled(st, true, seededRng(123));
  assert.equal(st.contextIndex, 0);
  assert.equal(st.contextTracks[0].track.id, '3');
  assert.equal(st.contextTracks.length, 5);

  const restored = setShuffleEnabled(st, false);
  assert.deepEqual(restored.contextTracks.map((i) => i.track.id), ['1', '2', '3', '4', '5']);
  assert.equal(restored.contextIndex, 2);
});

test('starting a playlist while shuffle is already ON pins clicked track at 0', () => {
  const tracks = ['a', 'b', 'c', 'd'].map((id) => mkTrack(id));
  const st = startContext(createEmptyQueueState(true), tracks[3], tracks, { type: 'playlist', title: 'Shuffled' }, seededRng(99));
  assert.equal(st.shuffle, true);
  assert.equal(st.contextIndex, 0);
  assert.equal(st.contextTracks[0].track.id, 'd');
  assert.equal(new Set(st.contextTracks.map((i) => i.track.id)).size, 4);
});

test('duplicate songs inside a playlist use unique queueUids and restore accurately', () => {
  const dup = mkTrack('same');
  const other = mkTrack('other');
  const list = [other, dup, mkTrack('mid'), dup];

  let st = startContext(createEmptyQueueState(), dup, list, { type: 'playlist', title: 'Dups' });
  // Assigns distinct UIDs
  assert.notEqual(list[1], undefined);
  assert.equal(new Set(st.originalContext.map((i) => i.uid)).size, 4);

  const uidAt3 = st.originalContext[3].uid;
  st = removeFromBucket(st, 'context', uidAt3);
  assert.equal(st.contextTracks.length, 3);
  assert.equal(st.originalContext.length, 3);
  assert.equal(st.contextTracks.some((i) => i.uid === uidAt3), false);
});

test('remove and reorder while shuffled keep contextIndex accurate', () => {
  const tracks = ['1', '2', '3', '4'].map((id) => mkTrack(id));
  let st = startContext(createEmptyQueueState(), tracks[0], tracks, { type: 'playlist', title: 'PL' });
  st = setShuffleEnabled(st, true, seededRng(5));
  const activeUid = st.currentItem!.uid;

  // Move active track from 0 -> 2
  st = moveInBucket(st, 'context', 0, 2);
  assert.equal(st.contextIndex, 2);
  assert.equal(st.contextTracks[st.contextIndex].uid, activeUid);

  // Remove item before active track (index 0) -> contextIndex shifts 2 -> 1
  const beforeUid = st.contextTracks[0].uid;
  st = removeFromBucket(st, 'context', beforeUid);
  assert.equal(st.contextIndex, 1);
  assert.equal(st.contextTracks[st.contextIndex].uid, activeUid);
});

test('previous rule restarts at >=3s and pops exact history item at <3s', () => {
  const [a, b] = [mkTrack('a'), mkTrack('b')];
  let st = startContext(createEmptyQueueState(), a, [a, b], { type: 'album', title: 'AB' });
  st = advanceNext(st, 'off', true).state;
  assert.equal(st.currentItem?.track.id, 'b');

  const restart = goPrevious(st, 3.2);
  assert.equal(restart.action, 'restart');
  assert.equal(restart.track?.id, 'b');

  const back = goPrevious(st, 1.5);
  assert.equal(back.action, 'play');
  assert.equal(back.track?.id, 'a');
});

test('autoplay tracks are isolated, deduplicated, and never fire when repeat is ON', () => {
  const a = mkTrack('a');
  const b = mkTrack('b');
  const r1 = mkTrack('r1');

  let st = startContext(createEmptyQueueState(), a, [a], { type: 'single', title: 'Single' });
  st = appendAutoplayTracks(st, [a, r1, r1, b]);
  assert.deepEqual(st.autoplayTracks.map((i) => i.track.id), ['r1', 'b']);
  assert.deepEqual(st.originalContext.map((i) => i.track.id), ['a']);

  // Repeat ALL ignores autoplay
  const looped = advanceNext(st, 'all', false);
  assert.equal(looped.track?.id, 'a');
  assert.equal(looped.state.autoplayTracks.length, 2);

  // Repeat OFF plays autoplay
  const auto = advanceNext(st, 'off', false);
  assert.equal(auto.track?.id, 'r1');
  assert.equal(auto.state.currentOrigin, 'autoplay');
});

test('peekNextTrack follows userQueue -> context -> repeat/autoplay priority', () => {
  const [a, b] = [mkTrack('a'), mkTrack('b')];
  const u = mkTrack('u');
  const r = mkTrack('r');

  let st = startContext(createEmptyQueueState(), a, [a, b], { type: 'playlist', title: 'PL' });
  assert.equal(peekNextTrack(st, 'off')?.id, 'b');

  st = enqueueUser(st, [u]);
  assert.equal(peekNextTrack(st, 'off')?.id, 'u');

  st = clearUserQueue(st);
  st = advanceNext(st, 'off', true).state; // now at b (end of context)
  assert.equal(peekNextTrack(st, 'all')?.id, 'a');
  assert.equal(peekNextTrack(st, 'off'), null);

  st = appendAutoplayTracks(st, [r]);
  assert.equal(peekNextTrack(st, 'off')?.id, 'r');
});

test('audioEngine DSP headroom helpers prevent clipping on boosts', () => {
  assert.equal(isEqFlat([0, 0, 0, 0, 0]), true);
  assert.equal(isEqFlat([0, 0.5, 0, 0, 0]), false);
  assert.equal(computePreampDb([0, 0, 0, 0, 0]), 0);
  assert.equal(computePreampDb([-2, -1, 0, -3, 0]), 0);
  assert.equal(computePreampDb([6, 4, 0, 0, 1]), -6); // Bass Boost
  assert.ok(Math.abs(dbToLinear(-6) - 0.501187) < 0.001);
});
