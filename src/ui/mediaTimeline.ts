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
