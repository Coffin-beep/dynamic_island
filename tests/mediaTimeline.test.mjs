import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMediaPosition, shouldAcceptMediaPosition } from '../src/ui/mediaTimeline.ts';

test('advances the displayed position between provider timeline updates', () => {
  assert.equal(estimateMediaPosition(24, 180, true, 1_000, 2_500), 25.5);
});

test('does not estimate elapsed time while playback is paused', () => {
  assert.equal(estimateMediaPosition(24, 180, false, 1_000, 5_000), 24);
});

test('does not move backwards if a clock sample predates the provider event', () => {
  assert.equal(estimateMediaPosition(24, 180, true, 2_000, 1_000), 24);
});

test('clamps the estimate to the track duration', () => {
  assert.equal(estimateMediaPosition(59.8, 60, true, 1_000, 2_000), 60);
});

test('sanitizes invalid and negative provider positions', () => {
  assert.equal(estimateMediaPosition(Number.NaN, 0, false, 0, 1_000), 0);
  assert.equal(estimateMediaPosition(-3, 0, false, 0, 1_000), 0);
});

test('does not reset interpolation on repeated stale browser position samples', () => {
  assert.equal(shouldAcceptMediaPosition(24, 24, true, true), false);
  assert.equal(estimateMediaPosition(24, 60, true, 1_000, 4_000), 27);
});

test('accepts advancing samples, seeks, and playback state changes as new anchors', () => {
  assert.equal(shouldAcceptMediaPosition(24, 25, true, true), true);
  assert.equal(shouldAcceptMediaPosition(24, 10, true, true, true), true);
  assert.equal(shouldAcceptMediaPosition(24, 24, true, false), true);
});
