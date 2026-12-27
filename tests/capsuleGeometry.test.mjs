import assert from 'node:assert/strict';
import test from 'node:test';
import { isPointInsideRoundedRect } from '../electron/capsuleGeometry.ts';

const capsule = { left: 100, top: 50, right: 340, bottom: 90, radius: 20 };

test('accepts the center and straight edge areas', () => {
  assert.equal(isPointInsideRoundedRect(220, 70, capsule), true);
  assert.equal(isPointInsideRoundedRect(220, 50, capsule), true);
  assert.equal(isPointInsideRoundedRect(100, 70, capsule), true);
  assert.equal(isPointInsideRoundedRect(340, 70, capsule), true);
  assert.equal(isPointInsideRoundedRect(220, 90, capsule), true);
});

test('accepts points on the rounded-corner arc and rejects points outside it', () => {
  assert.equal(isPointInsideRoundedRect(120, 50, capsule), true);
  assert.equal(isPointInsideRoundedRect(106, 56, capsule), true);
  assert.equal(isPointInsideRoundedRect(105, 55, capsule), false);
  assert.equal(isPointInsideRoundedRect(334, 56, capsule), true);
  assert.equal(isPointInsideRoundedRect(335, 55, capsule), false);
  assert.equal(isPointInsideRoundedRect(106, 84, capsule), true);
  assert.equal(isPointInsideRoundedRect(105, 85, capsule), false);
  assert.equal(isPointInsideRoundedRect(334, 84, capsule), true);
  assert.equal(isPointInsideRoundedRect(335, 85, capsule), false);
});

test('rejects points 5–10 px beyond every straight edge and diagonal corner', () => {
  for (const offset of [5, 10]) {
    assert.equal(isPointInsideRoundedRect(capsule.left - offset, 70, capsule), false);
    assert.equal(isPointInsideRoundedRect(capsule.right + offset, 70, capsule), false);
    assert.equal(isPointInsideRoundedRect(220, capsule.top - offset, capsule), false);
    assert.equal(isPointInsideRoundedRect(220, capsule.bottom + offset, capsule), false);
  }
  const diagonalOffset = (20 + 5) / Math.sqrt(2);
  assert.equal(isPointInsideRoundedRect(120 - diagonalOffset, 70 - diagonalOffset, capsule), false);
  assert.equal(isPointInsideRoundedRect(320 + diagonalOffset, 70 - diagonalOffset, capsule), false);
  assert.equal(isPointInsideRoundedRect(120 - diagonalOffset, 70 + diagonalOffset, capsule), false);
  assert.equal(isPointInsideRoundedRect(320 + diagonalOffset, 70 + diagonalOffset, capsule), false);
  assert.equal(isPointInsideRoundedRect(95, 45, capsule), false);
  assert.equal(isPointInsideRoundedRect(345, 45, capsule), false);
  assert.equal(isPointInsideRoundedRect(95, 95, capsule), false);
  assert.equal(isPointInsideRoundedRect(345, 95, capsule), false);
});

test('clamps oversized radii and rejects invalid rectangles', () => {
  assert.equal(isPointInsideRoundedRect(100, 50, { ...capsule, radius: 9999 }), false);
  assert.equal(isPointInsideRoundedRect(220, 70, { ...capsule, radius: 9999 }), true);
  assert.equal(isPointInsideRoundedRect(120, 50, { ...capsule, radius: 0 }), true);
  assert.equal(isPointInsideRoundedRect(100, 70, { ...capsule, right: 100 }), false);
});
