export function getPercentHeatmapClasses(pct: number): string {
  if (pct >= 4) return 'bg-green-700 text-white';
  if (pct >= 2.5) return 'bg-green-600 text-white';
  if (pct >= 1.25) return 'bg-green-200 text-green-950';
  if (pct > 0) return 'bg-green-100 text-green-900';
  if (pct === 0) return 'bg-slate-100 text-slate-700';
  if (pct <= -4) return 'bg-red-700 text-white';
  if (pct <= -2.5) return 'bg-red-600 text-white';
  if (pct <= -1.25) return 'bg-red-200 text-red-950';
  return 'bg-red-100 text-red-900';
}
