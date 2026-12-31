export function estimateMediaPosition(
  position: number,
  duration: number,
  isPlaying: boolean,
  receivedAt: number,
  now: number,
): number {
  const safePosition = Number.isFinite(position) ? Math.max(0, position) : 0;
  const elapsed = isPlaying && Number.isFinite(now) && Number.isFinite(receivedAt)
    ? Math.max(0, (now - receivedAt) / 1000)
    : 0;
  const estimated = safePosition + elapsed;
  return Number.isFinite(duration) && duration > 0
    ? Math.min(duration, estimated)
    : estimated;
}

/**
 * Browser media sessions sometimes repeat the same position snapshot for several polls.
 * Do not reset the renderer's interpolation anchor for those stale samples, or the
 * displayed clock appears to stall and then jump. Always accept seeks and state changes.
 */
export function shouldAcceptMediaPosition(
  previousPosition: number,
  nextPosition: number,
  wasPlaying: boolean,
  isPlaying: boolean,
  seekCompleted = false,
): boolean {
  if (!Number.isFinite(nextPosition)) return false;
  if (!Number.isFinite(previousPosition)) return true;
  if (seekCompleted || wasPlaying !== isPlaying || !isPlaying) return true;
  return Math.abs(nextPosition - previousPosition) >= 0.25;
}
