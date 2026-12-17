import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Clock,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  IndexDivergenceResponse,
  IndexSpotSnapshot,
  IndexTickPoint,
} from '../types/scanner';

interface IndexDivergenceViewProps {
  data: IndexDivergenceResponse | null;
  loading: boolean;
  error: string | null;
  isMarketLive: boolean;
  audioAlertsEnabled: boolean;
  onToggleAudioAlerts: () => void;
  onRefresh: (force?: boolean) => void;
}

type TickFilter = 'all' | 'divergence' | 'aligned';

function formatIndexNum(val: number): string {
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatSignedPts(val: number): string {
  return `${val > 0 ? '+' : ''}${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatSignedPct(val: number, decimals = 2): string {
  return `${val > 0 ? '+' : ''}${val.toFixed(decimals)}%`;
}

function IndexSpotCard({
  index,
  accentLabel,
}: {
  index: IndexSpotSnapshot;
  accentLabel: string;
}) {
  const isGreen = index.color === 'GREEN';
  const isRed = index.color === 'RED';
  const cardBorder = isGreen
    ? 'border-emerald-300/90 dark:border-emerald-700/80'
    : isRed
    ? 'border-red-300/90 dark:border-red-800/80'
    : 'border-slate-200 dark:border-slate-700';
  const toneText = isGreen
    ? 'text-emerald-700 dark:text-emerald-400'
    : isRed
    ? 'text-red-700 dark:text-red-400'
    : 'text-slate-600 dark:text-slate-400';
  const badgeClasses = isGreen
    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
    : isRed
    ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';

  return (
    <div
      className={`rounded-2xl md:rounded-xl border ${cardBorder} bg-white dark:bg-slate-900 shadow-sm p-4 sm:p-5 space-y-4`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span className="font-mono">{index.symbol}</span>
            <span aria-hidden="true">·</span>
            <span>{accentLabel}</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight mt-0.5">
            {index.name}
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold tracking-wide shrink-0 ${badgeClasses}`}
        >
          {isGreen ? (
            <TrendingUp className="w-3.5 h-3.5" />
          ) : isRed ? (
            <TrendingDown className="w-3.5 h-3.5" />
          ) : (
            <Activity className="w-3.5 h-3.5" />
          )}
          {index.color}
        </span>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-50">
          {formatIndexNum(index.spotPrice)}
        </div>
        <div className={`text-right font-mono tabular-nums ${toneText}`}>
          <div className="text-base sm:text-lg font-bold">
            {formatSignedPts(index.changePts)} ({formatSignedPct(index.changePct)})
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Tick {index.lastTickTime} IST
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
            Prev Close
          </div>
          <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
            {formatIndexNum(index.prevClose)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
            Open
          </div>
          <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
            {formatIndexNum(index.open)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
            Day High
          </div>
          <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
            {formatIndexNum(index.high)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
            Day Low
          </div>
          <div className="font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 mt-0.5">
            {formatIndexNum(index.low)}
          </div>
        </div>
      </div>
    </div>
  );
}

function DivergencePercentChart({ ticks }: { ticks: IndexTickPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartModel = useMemo(() => {
    if (ticks.length === 0) return null;
    const width = 760;
    const height = 220;
    const padLeft = 48;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    let minPct = 0;
    let maxPct = 0;
    for (const t of ticks) {
      minPct = Math.min(minPct, t.niftyChangePct, t.bankNiftyChangePct);
      maxPct = Math.max(maxPct, t.niftyChangePct, t.bankNiftyChangePct);
    }
    const span = Math.max(0.4, maxPct - minPct);
    minPct -= span * 0.14;
    maxPct += span * 0.14;

    const toX = (i: number) =>
      ticks.length <= 1 ? padLeft + plotW / 2 : padLeft + (i / (ticks.length - 1)) * plotW;
    const toY = (pct: number) =>
      padTop + ((maxPct - pct) / Math.max(0.001, maxPct - minPct)) * plotH;

    const niftyPath = ticks
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(t.niftyChangePct).toFixed(1)}`)
      .join(' ');
    const bnPath = ticks
      .map(
        (t, i) =>
          `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(t.bankNiftyChangePct).toFixed(1)}`
      )
      .join(' ');

    const divBands: Array<{ x1: number; x2: number; dir: IndexTickPoint['divergenceDirection'] }> = [];
    let bandStart: number | null = null;
    let bandDir: IndexTickPoint['divergenceDirection'] = 'FLAT';
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.isDivergence) {
        if (bandStart === null || bandDir !== t.divergenceDirection) {
          if (bandStart !== null) {
            divBands.push({ x1: toX(bandStart), x2: toX(i - 1) + 2, dir: bandDir });
          }
          bandStart = i;
          bandDir = t.divergenceDirection;
        }
      } else if (bandStart !== null) {
        divBands.push({ x1: toX(bandStart), x2: toX(i - 1) + 2, dir: bandDir });
        bandStart = null;
      }
    }
    if (bandStart !== null) {
      divBands.push({ x1: toX(bandStart), x2: toX(ticks.length - 1), dir: bandDir });
    }

    const zeroY = toY(0);
    const labelStep = Math.max(1, Math.floor(ticks.length / 6));
    const xLabels = ticks
      .map((t, i) => ({ idx: i, x: toX(i), hhmm: t.hhmm }))
      .filter((_, i) => i === 0 || i === ticks.length - 1 || i % labelStep === 0);

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      minPct,
      maxPct,
      zeroY,
      niftyPath,
      bnPath,
      divBands,
      xLabels,
      toX,
      toY,
    };
  }, [ticks]);

  if (!chartModel || ticks.length === 0) return null;

  const activeTick = hoverIdx !== null ? ticks[hoverIdx] : ticks[ticks.length - 1];
  const activeIdx = hoverIdx !== null ? hoverIdx : ticks.length - 1;
  const activeX = chartModel.toX(activeIdx);

  return (
    <div className="rounded-2xl md:rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-sm p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Intraday % Curve · Nifty 50 vs Bank Nifty (Shaded = Divergence)
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            0.00% dashed line marks Previous Close · Opposite signs trigger Divergence Alert
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-semibold">
            <span className="w-3 h-0.5 bg-amber-600 dark:bg-amber-400 inline-block" />
            Nifty 50: {formatSignedPct(activeTick.niftyChangePct)}
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-semibold">
            <span className="w-3 h-0.5 bg-blue-600 dark:bg-blue-400 inline-block" />
            Bank Nifty: {formatSignedPct(activeTick.bankNiftyChangePct)}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {activeTick.hhmm} IST · Spread {activeTick.spreadPct.toFixed(2)}%
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
          className="w-full min-w-[460px] sm:min-w-0 h-52 select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * chartModel.width;
            const ratio = Math.max(
              0,
              Math.min(1, (relX - chartModel.padLeft) / Math.max(1, chartModel.plotW))
            );
            setHoverIdx(Math.round(ratio * Math.max(0, ticks.length - 1)));
          }}
        >
          {/* Shaded Divergence Zones */}
          {chartModel.divBands.map((band, idx) => (
            <rect
              key={idx}
              x={band.x1}
              y={chartModel.padTop}
              width={Math.max(2, band.x2 - band.x1)}
              height={chartModel.plotH}
              fill={band.dir === 'NIFTY_GREEN_BN_RED' ? 'rgba(245, 158, 11, 0.14)' : 'rgba(239, 68, 68, 0.12)'}
            />
          ))}

          {/* 0.00% Prev Close Baseline */}
          <line
            x1={chartModel.padLeft}
            x2={chartModel.width - chartModel.padRight}
            y1={chartModel.zeroY}
            y2={chartModel.zeroY}
            stroke="currentColor"
            className="text-slate-400 dark:text-slate-600"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {/* Y-axis min / 0 / max */}
          <text
            x={chartModel.padLeft - 6}
            y={chartModel.padTop + 9}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {formatSignedPct(chartModel.maxPct, 2)}
          </text>
          <text
            x={chartModel.padLeft - 6}
            y={chartModel.zeroY + 3}
            textAnchor="end"
            className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono font-semibold"
          >
            0.00%
          </text>
          <text
            x={chartModel.padLeft - 6}
            y={chartModel.height - chartModel.padBottom}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {formatSignedPct(chartModel.minPct, 2)}
          </text>

          {/* X-axis times */}
          {chartModel.xLabels.map((xl) => (
            <text
              key={xl.idx}
              x={xl.x}
              y={chartModel.height - 6}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
            >
              {xl.hhmm}
            </text>
          ))}

          {/* Bank Nifty Curve */}
          <path
            d={chartModel.bnPath}
            fill="none"
            stroke="#2563eb"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Nifty 50 Curve */}
          <path
            d={chartModel.niftyPath}
            fill="none"
            stroke="#d97706"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Hover Vertical Crosshair */}
          <line
            x1={activeX}
            x2={activeX}
            y1={chartModel.padTop}
            y2={chartModel.height - chartModel.padBottom}
            stroke="currentColor"
            className="text-slate-400/70 dark:text-slate-500/70"
            strokeWidth="1"
          />
          <circle
            cx={activeX}
            cy={chartModel.toY(activeTick.niftyChangePct)}
            r="3.5"
            fill="#d97706"
          />
          <circle
            cx={activeX}
            cy={chartModel.toY(activeTick.bankNiftyChangePct)}
            r="3.5"
            fill="#2563eb"
          />
        </svg>
      </div>
    </div>
  );
}

export function IndexDivergenceView({
  data,
  loading,
  error,
  isMarketLive,
  audioAlertsEnabled,
  onToggleAudioAlerts,
  onRefresh,
}: IndexDivergenceViewProps) {
  const [tickFilter, setTickFilter] = useState<TickFilter>('all');
  const [latestFirst, setLatestFirst] = useState<boolean>(true);
  const [showAllTicks, setShowAllTicks] = useState<boolean>(false);

  const filteredTicks = useMemo(() => {
    if (!data?.ticks) return [];
    const base = data.ticks.filter((t) => {
      if (tickFilter === 'divergence') return t.isDivergence;
      if (tickFilter === 'aligned') return !t.isDivergence;
      return true;
    });
    return latestFirst ? [...base].reverse() : base;
  }, [data?.ticks, tickFilter, latestFirst]);

  const visibleTicks = useMemo(
    () => (showAllTicks ? filteredTicks : filteredTicks.slice(0, 60)),
    [filteredTicks, showAllTicks]
  );

  if (loading && !data) {
    return (
      <div className="rounded-2xl md:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2 shadow-sm">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Loading today&apos;s Nifty 50 &amp; Bank Nifty 1-minute spot ticks...
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Checking divergence from 09:15 IST through current tick / 15:30 market close.
        </p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl md:rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-red-800 dark:text-red-300">
            Unable to load Nifty 50 vs Bank Nifty spot ticks
          </h3>
          <p className="text-xs text-red-700 dark:text-red-400 mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={() => onRefresh(true)}
          className="px-4 py-2 min-h-[44px] text-xs font-semibold bg-red-700 text-white rounded-lg hover:bg-red-800 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const isDiv = data.currentDivergence.isDivergence;
  const isNiftyGreenBnRed = data.currentDivergence.direction === 'NIFTY_GREEN_BN_RED';
  const isNiftyRedBnGreen = data.currentDivergence.direction === 'NIFTY_RED_BN_GREEN';

  const alertBannerStyle = isDiv
    ? isNiftyGreenBnRed
      ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/40'
      : 'border-red-300 dark:border-red-700/80 bg-red-50/90 dark:bg-red-950/40'
    : 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/30';

  const alertTitleColor = isDiv
    ? isNiftyGreenBnRed
      ? 'text-amber-900 dark:text-amber-300'
      : 'text-red-900 dark:text-red-300'
    : 'text-emerald-900 dark:text-emerald-300';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Divergence Alert Status Card */}
      <div
        className={`rounded-2xl md:rounded-xl border ${alertBannerStyle} p-4 sm:p-5 shadow-sm space-y-3`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {isDiv ? (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    isNiftyGreenBnRed
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              )}
              <span>
                INDEX DIVERGENCE MONITOR · {data.sessionDate} ({isMarketLive ? 'LIVE TILL 15:30 IST' : 'SESSION CLOSE 15:30 IST'})
              </span>
            </div>

            <h1 className={`text-lg sm:text-2xl font-bold tracking-tight ${alertTitleColor}`}>
              {isDiv
                ? `DIVERGENCE ALERT: ${
                    isNiftyGreenBnRed
                      ? 'Nifty 50 GREEN · Bank Nifty RED'
                      : 'Nifty 50 RED · Bank Nifty GREEN'
                  }`
                : `NO ACTIVE DIVERGENCE: ${data.currentDivergence.label}`}
            </h1>

            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">
              {isDiv ? (
                <>
                  Divergence active since{' '}
                  <span className="font-mono font-bold">
                    {data.currentDivergence.activeWindowStart ?? data.currentDivergence.asOfTime} IST
                  </span>{' '}
                  · Live spread{' '}
                  <span className="font-mono font-bold">
                    {data.currentDivergence.spreadPct.toFixed(2)}%
                  </span>{' '}
                  (as of {data.currentDivergence.asOfTime} IST · monitors continuously till market close 15:30 IST).
                </>
              ) : (
                <>
                  Both indices currently move in the same direction ({data.currentDivergence.asOfTime} IST).{' '}
                  {data.summary.hasDivergenceToday
                    ? `Detected ${data.summary.divergenceTicks} divergence 1m ticks earlier today (Peak spread ${data.summary.peakSpreadPct.toFixed(2)}% at ${data.summary.peakSpreadTime} IST).`
                    : 'Zero opposite Green/Red divergence ticks recorded today.'}
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleAudioAlerts}
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold rounded-xl md:rounded-md border transition-colors cursor-pointer ${
                audioAlertsEnabled
                  ? 'border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              {audioAlertsEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>{audioAlertsEnabled ? 'Sound ON' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => onRefresh(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold rounded-xl md:rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Updating...' : 'Refresh Ticks'}</span>
            </button>
          </div>
        </div>

        {/* Unboxed KPI Session Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-300/60 dark:border-slate-700/60 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
              Session Ticks (1m)
            </div>
            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {data.summary.totalTicks} ({data.summary.firstTickTime}–{data.summary.lastTickTime})
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
              Divergence Ticks
            </div>
            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {data.summary.divergenceTicks} ({data.summary.divergencePctOfSession.toFixed(1)}%)
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
              Split Direction
            </div>
            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              N↑/BN↓: {data.summary.niftyGreenBnRedTicks} · N↓/BN↑: {data.summary.niftyRedBnGreenTicks}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
              Peak Spread
            </div>
            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {data.summary.peakSpreadPct.toFixed(2)}% at {data.summary.peakSpreadTime} IST
            </div>
          </div>
        </div>
      </div>

      {/* Separate Spot Cards: Nifty 50 & Bank Nifty */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <IndexSpotCard index={data.nifty} accentLabel="NSE Benchmark Index" />
        <IndexSpotCard index={data.bankNifty} accentLabel="NSE Banking Index" />
      </div>

      {/* Dual % Intraday Divergence Curve */}
      <DivergencePercentChart ticks={data.ticks} />

      {/* Contiguous Divergence Windows Cards */}
      {data.divergenceWindows.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Today&apos;s Divergence Episodes ({data.divergenceWindows.length})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Condition: Nifty Green &amp; BN Red OR Vice-Versa
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.divergenceWindows.map((win, idx) => {
              const isNiftyUp = win.direction === 'NIFTY_GREEN_BN_RED';
              return (
                <div
                  key={`${win.startTime}-${idx}`}
                  className={`rounded-xl border p-3.5 bg-white dark:bg-slate-900 shadow-xs space-y-2 ${
                    isNiftyUp
                      ? 'border-amber-200 dark:border-amber-800/80'
                      : 'border-red-200 dark:border-red-800/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold font-mono text-slate-900 dark:text-slate-100">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {win.startTime} – {win.endTime} IST
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-400">
                      {win.tickCount} min ticks
                    </span>
                  </div>

                  <div
                    className={`text-xs font-bold ${
                      isNiftyUp
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {win.label}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Nifty 50</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatIndexNum(win.startNifty)} → {formatIndexNum(win.endNifty)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Bank Nifty</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatIndexNum(win.startBankNifty)} → {formatIndexNum(win.endBankNifty)}
                      </span>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    Peak Spread:{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {win.peakSpreadPct.toFixed(2)}%
                    </span>{' '}
                    at {win.peakSpreadTime} IST
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Separate Card View Grid: Minute-by-Minute Tick Spot Prices */}
      <div className="rounded-2xl md:rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Tick-by-Tick Spot Price Cards ({filteredTicks.length} of {data.ticks.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              1-minute spot snapshots from {data.summary.firstTickTime} IST till {data.summary.lastTickTime} IST
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
              {(
                [
                  ['all', `All (${data.summary.totalTicks})`],
                  ['divergence', `Divergence (${data.summary.divergenceTicks})`],
                  ['aligned', `Aligned (${data.summary.totalTicks - data.summary.divergenceTicks})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTickFilter(id);
                    setShowAllTicks(false);
                  }}
                  className={`px-2.5 py-1.5 min-h-[34px] rounded-md font-semibold transition-colors cursor-pointer ${
                    tickFilter === id
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setLatestFirst((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowDownUp className="w-3.5 h-3.5" />
              {latestFirst ? 'Latest First' : '09:15 First'}
            </button>
          </div>
        </div>

        <div className="p-3.5 sm:p-4">
          {visibleTicks.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No ticks match this filter for {data.sessionDate}.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {visibleTicks.map((tick) => {
                const divBorder = tick.isDivergence
                  ? tick.divergenceDirection === 'NIFTY_GREEN_BN_RED'
                    ? 'border-amber-300/90 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-red-300/90 dark:border-red-800/80 bg-red-50/40 dark:bg-red-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900';

                return (
                  <div
                    key={tick.time}
                    className={`rounded-xl border ${divBorder} p-3 space-y-2 transition-colors`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {tick.hhmm} IST
                      </span>
                      {tick.isDivergence ? (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            tick.divergenceDirection === 'NIFTY_GREEN_BN_RED'
                              ? 'bg-amber-100 dark:bg-amber-950/80 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-300'
                              : 'bg-red-100 dark:bg-red-950/80 border-red-300 dark:border-red-800 text-red-900 dark:text-red-300'
                          }`}
                        >
                          DIVERGENCE · {tick.spreadPct.toFixed(2)}%
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {tick.divergenceDirection === 'BOTH_GREEN'
                            ? 'Both Green'
                            : tick.divergenceDirection === 'BOTH_RED'
                            ? 'Both Red'
                            : 'Flat'}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400 font-sans font-medium">
                          Nifty 50
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {formatIndexNum(tick.niftyPrice)}
                          </span>
                          <span
                            className={`font-semibold ${
                              tick.niftyColor === 'GREEN'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : tick.niftyColor === 'RED'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatSignedPct(tick.niftyChangePct)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400 font-sans font-medium">
                          Bank Nifty
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {formatIndexNum(tick.bankNiftyPrice)}
                          </span>
                          <span
                            className={`font-semibold ${
                              tick.bankNiftyColor === 'GREEN'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : tick.bankNiftyColor === 'RED'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatSignedPct(tick.bankNiftyChangePct)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredTicks.length > 60 && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setShowAllTicks((prev) => !prev)}
                className="px-4 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl md:rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {showAllTicks
                  ? 'Show Latest 60 Tick Cards'
                  : `Show All ${filteredTicks.length} Tick Cards`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
