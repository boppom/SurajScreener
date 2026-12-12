export function getPercentHeatmapClasses(pct: number): string {
  if (pct >= 4) return 'bg-green-700 text-white dark:bg-emerald-600 dark:text-white';
  if (pct >= 2.5) return 'bg-green-600 text-white dark:bg-emerald-700 dark:text-emerald-50';
  if (pct >= 1.25) return 'bg-green-200 text-green-950 dark:bg-emerald-900/75 dark:text-emerald-200';
  if (pct > 0) return 'bg-green-100 text-green-900 dark:bg-emerald-950/70 dark:text-emerald-300';
  if (pct === 0) return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  if (pct <= -4) return 'bg-red-700 text-white dark:bg-red-600 dark:text-white';
  if (pct <= -2.5) return 'bg-red-600 text-white dark:bg-red-700 dark:text-red-50';
  if (pct <= -1.25) return 'bg-red-200 text-red-950 dark:bg-red-950/80 dark:text-red-200';
  return 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-300';
}
