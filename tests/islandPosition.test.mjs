import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateIslandDragPosition } from '../electron/islandPosition.ts';

const area = { x: 0, y: 0, width: 1920, height: 1080 };
const start = { x: 680, y: 16, width: 560, height: 64 };
const homeY = 16;
const centeredX = (area.width - start.width) / 2;

test('snaps the island to horizontal center when dragged close to it', () => {
  const nearCenter = calculateIslandDragPosition(start, centeredX - start.x + 42, 0, area, homeY);
  assert.equal(nearCenter.x, centeredX);

  const outsideSnap = calculateIslandDragPosition(start, centeredX - start.x + 55, 0, area, homeY);
  assert.equal(outsideSnap.x, centeredX + 55);
});

test('snaps vertically back to its top anchor when released nearby', () => {
  const nearHome = calculateIslandDragPosition(start, 0, 24, area, homeY);
  assert.equal(nearHome.y, homeY);

  const movedDown = calculateIslandDragPosition(start, 0, 40, area, homeY);
  assert.equal(movedDown.y, homeY + 40);
});

test('clamps the full window inside the display work area', () => {
  const leftTop = calculateIslandDragPosition(start, -5000, -5000, area, homeY);
  assert.deepEqual(leftTop, { x: 0, y: 0, width: 560, height: 64 });

  const rightBottom = calculateIslandDragPosition(start, 5000, 5000, area, homeY);
  assert.deepEqual(rightBottom, { x: 1360, y: 1016, width: 560, height: 64 });
});
