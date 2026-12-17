import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { IndexDivergenceResponse } from '../types/scanner';

interface IndexDivergenceMiniCardsProps {
  data: IndexDivergenceResponse | null;
  loading?: boolean;
  onOpenFullView: () => void;
}

function fmtSpot(val: number): string {
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtPts(val: number): string {
  return `${val > 0 ? '+' : ''}${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPct(val: number): string {
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`;
}

export function IndexDivergenceMiniCards({
  data,
  loading = false,
  onOpenFullView,
}: IndexDivergenceMiniCardsProps) {
  if (!data && !loading) return null;

  if (!data && loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className={`${i === 2 ? 'col-span-2 md:col-span-1 ' : ''}rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5`}
          >
            <div className="h-3 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-5 w-28 bg-slate-100 dark:bg-slate-800/70 rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (!data) return null;

  const { nifty, bankNifty, currentDivergence, summary } = data;
  const isDiv = currentDivergence.isDivergence;
  const isNiftyGreenBnRed = currentDivergence.direction === 'NIFTY_GREEN_BN_RED';

  const niftyTone =
    nifty.color === 'GREEN'
      ? 'text-emerald-700 dark:text-emerald-400'
      : nifty.color === 'RED'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-400';

  const bnTone =
    bankNifty.color === 'GREEN'
      ? 'text-emerald-700 dark:text-emerald-400'
      : bankNifty.color === 'RED'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-400';

  const divCardSurface = isDiv
    ? isNiftyGreenBnRed
      ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-50 dark:hover:bg-amber-950/45'
      : 'border-red-300 dark:border-red-800/80 bg-red-50/80 dark:bg-red-950/30 hover:bg-red-50 dark:hover:bg-red-950/45'
    : 'border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/35';

  const divTextColor = isDiv
    ? isNiftyGreenBnRed
      ? 'text-amber-900 dark:text-amber-300'
      : 'text-red-800 dark:text-red-300'
    : 'text-emerald-800 dark:text-emerald-300';

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
      {/* Small Card 1: Nifty 50 Spot */}
      <button
        type="button"
        onClick={onOpenFullView}
        className={`rounded-xl border bg-white dark:bg-slate-900 p-3 text-left shadow-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${
          nifty.color === 'GREEN'
            ? 'border-emerald-200 dark:border-emerald-800/70'
            : nifty.color === 'RED'
            ? 'border-red-200 dark:border-red-800/70'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Nifty 50
          </span>
          <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${niftyTone}`}>
            {nifty.color === 'GREEN' ? (
              <TrendingUp className="w-3 h-3" />
            ) : nifty.color === 'RED' ? (
              <TrendingDown className="w-3 h-3" />
            ) : (
              <Activity className="w-3 h-3" />
            )}
            {nifty.color}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {fmtSpot(nifty.spotPrice)}
          </span>
          <span className={`text-xs font-mono tabular-nums font-bold ${niftyTone}`}>
            {fmtPct(nifty.changePct)}
          </span>
        </div>

        <div className="mt-0.5 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
          {fmtPts(nifty.changePts)} pts · {nifty.lastTickTime} IST
        </div>
      </button>

      {/* Small Card 2: Bank Nifty Spot */}
      <button
        type="button"
        onClick={onOpenFullView}
        className={`rounded-xl border bg-white dark:bg-slate-900 p-3 text-left shadow-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${
          bankNifty.color === 'GREEN'
            ? 'border-emerald-200 dark:border-emerald-800/70'
            : bankNifty.color === 'RED'
            ? 'border-red-200 dark:border-red-800/70'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Bank Nifty
          </span>
          <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${bnTone}`}>
            {bankNifty.color === 'GREEN' ? (
              <TrendingUp className="w-3 h-3" />
            ) : bankNifty.color === 'RED' ? (
              <TrendingDown className="w-3 h-3" />
            ) : (
              <Activity className="w-3 h-3" />
            )}
            {bankNifty.color}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {fmtSpot(bankNifty.spotPrice)}
          </span>
          <span className={`text-xs font-mono tabular-nums font-bold ${bnTone}`}>
            {fmtPct(bankNifty.changePct)}
          </span>
        </div>

        <div className="mt-0.5 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
          {fmtPts(bankNifty.changePts)} pts · {bankNifty.lastTickTime} IST
        </div>
      </button>

      {/* Small Card 3: Diversion Alert Status */}
      <button
        type="button"
        onClick={onOpenFullView}
        className={`col-span-2 md:col-span-1 rounded-xl border p-3 text-left shadow-xs transition-colors cursor-pointer ${divCardSurface}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide ${divTextColor}`}>
            {isDiv ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            {isDiv ? 'Diversion Alert' : 'Index Aligned'}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-400 shrink-0">
            Tick Cards
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className={`mt-1 text-xs sm:text-sm font-bold truncate ${divTextColor}`}>
          {currentDivergence.label}
        </div>

        <div className="mt-0.5 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 truncate">
          Spread {currentDivergence.spreadPct.toFixed(2)}% · {summary.divergenceTicks}/{summary.totalTicks} div ticks · till 15:30
        </div>
      </button>
    </div>
  );
}
