import type { ScanMode, SectorSummary } from '../types/scanner';
import { getPercentHeatmapClasses } from '../utils/heatmap';

interface SectorPanelProps {
  sectorSummary: SectorSummary;
  mode: ScanMode;
}

export function SectorPanel({ sectorSummary, mode }: SectorPanelProps) {
  return (
    <aside className="space-y-4">
      <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
              Top 3 Gainer Sectors
            </h3>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {mode === 'bullish' ? 'Confirms Bullish entries' : 'Avoid shorting these sectors'}
            </p>
          </div>
          {mode === 'bullish' && (
            <span className="text-[11px] font-semibold text-green-700">BULLISH CHECK</span>
          )}
        </div>

        <div className="divide-y divide-slate-200/70">
          {sectorSummary.topGainers.map((sec) => (
            <div key={sec.symbol} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">
                  #{sec.rank} {sec.name}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {sec.close.toFixed(1)}
                </div>
              </div>
              <div
                className={`px-2 py-0.5 rounded font-mono tabular-nums font-semibold shrink-0 ${getPercentHeatmapClasses(
                  sec.changePct
                )}`}
              >
                {sec.changePct >= 0 ? '+' : ''}
                {sec.changePct.toFixed(2)}%
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
              Top 3 Loser Sectors
            </h3>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {mode === 'bearish' ? 'Confirms Bearish entries' : 'Weak sectors to watch'}
            </p>
          </div>
          {mode === 'bearish' && (
            <span className="text-[11px] font-semibold text-red-700">BEARISH CHECK</span>
          )}
        </div>

        <div className="divide-y divide-slate-200/70">
          {sectorSummary.topLosers.map((sec) => (
            <div key={sec.symbol} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">
                  #{sec.rank} {sec.name}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {sec.close.toFixed(1)}
                </div>
              </div>
              <div
                className={`px-2 py-0.5 rounded font-mono tabular-nums font-semibold shrink-0 ${getPercentHeatmapClasses(
                  sec.changePct
                )}`}
              >
                {sec.changePct >= 0 ? '+' : ''}
                {sec.changePct.toFixed(2)}%
              </div>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
