export type WorkArea = { x: number; y: number; width: number; height: number };
export type WindowRect = { x: number; y: number; width: number; height: number };

export function calculateIslandDragPosition(
  start: WindowRect,
  deltaX: number,
  deltaY: number,
  workArea: WorkArea,
  homeY: number,
  centerSnapDistance = 48,
  verticalSnapDistance = 28,
): WindowRect {
  const centeredX = Math.round(workArea.x + (workArea.width - start.width) / 2);
  let x = start.x + deltaX;
  let y = start.y + deltaY;

  if (Math.abs(x - centeredX) <= centerSnapDistance) x = centeredX;
  if (Math.abs(y - homeY) <= verticalSnapDistance) y = homeY;

  const maxX = Math.max(workArea.x, workArea.x + workArea.width - start.width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - start.height);
  x = Math.max(workArea.x, Math.min(maxX, x));
  y = Math.max(workArea.y, Math.min(maxY, y));
  return { x: Math.round(x), y: Math.round(y), width: start.width, height: start.height };
}
