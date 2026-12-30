export function clampPagerIndex(index: number, count: number): number {
  if (!Number.isFinite(index) || count < 1) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

export function pagerIndexFromScrollOffset(offset: number, width: number, count: number): number {
  return width > 0 && Number.isFinite(width) ? clampPagerIndex(offset / width, count) : 0;
}
