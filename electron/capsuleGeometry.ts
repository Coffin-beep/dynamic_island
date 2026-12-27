export type RoundedRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  radius: number;
};

export function isPointInsideRoundedRect(x: number, y: number, rect: RoundedRect): boolean {
  const { left, top, right, bottom } = rect;
  const width = right - left;
  const height = bottom - top;
  if (![x, y, left, top, right, bottom, rect.radius].every(Number.isFinite) || width <= 0 || height <= 0) return false;
  if (x < left || x > right || y < top || y > bottom) return false;

  const radius = Math.max(0, Math.min(rect.radius, width / 2, height / 2));
  const centerX = left + width / 2;
  const centerY = top + height / 2;
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const distanceX = Math.abs(x - centerX);
  const distanceY = Math.abs(y - centerY);

  if (distanceX <= halfWidth - radius || distanceY <= halfHeight - radius) return true;
  const cornerX = distanceX - (halfWidth - radius);
  const cornerY = distanceY - (halfHeight - radius);
  return cornerX * cornerX + cornerY * cornerY <= radius * radius;
}
