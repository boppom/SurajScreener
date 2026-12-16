import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Play, Search, SlidersHorizontal, X } from 'lucide-react';
import type {
  SwingHighScope,
  SwingKcBar,
  SwingScanResponse,
  SwingStockMatch,
  SwingUniverseId,
} from '../types/scanner';
import { CopySymbolButton } from './CopySymbolButton';

interface SwingScreenerViewProps {
  externalScanTick?: number;
  initialData?: SwingScanResponse | null;
  onDataLoaded?: (data: SwingScanResponse) => void;
  onLoadingChange?: (loading: boolean) => void;
}

function formatVolume(vol: number): string {
  if (vol >= 10000000) return `${(vol / 10000000).toFixed(2)}Cr`;
  if (vol >= 100000) return `${(vol / 100000).toFixed(2)}L`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(1)}K`;
  return String(vol);
}

function SwingKcChart({ stock }: { stock: SwingStockMatch }) {
  const bars: SwingKcBar[] = stock.hourly.bars ?? [];
  if (bars.length < 5) {
    return (
      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        Insufficient 1-hour bars to plot Keltner Channel (50, 5).
      </div>
    );
  }

  const width = 920;
  const height = 320;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const plan = stock.swingPlan;
  const vals: number[] = [];
  for (const b of bars) {
    vals.push(b.high, b.low);
    if (b.kcUpper !== null) vals.push(b.kcUpper);
    if (b.kcLower !== null) vals.push(b.kcLower);
  }
  if (plan?.entryPrice) vals.push(plan.entryPrice);
  if (plan?.stopLossPrice) vals.push(plan.stopLossPrice);
  const minRaw = Math.min(...vals);
  const maxRaw = Math.max(...vals);
  const padVal = Math.max((maxRaw - minRaw) * 0.08, maxRaw * 0.004, 0.5);
  const minP = minRaw - padVal;
  const maxP = maxRaw + padVal;
  const rangeP = maxP - minP || 1;

  const yOf = (price: number) => padTop + ((maxP - price) / rangeP) * plotH;
  const stepX = plotW / bars.length;
  const candleW = Math.max(3, Math.min(11, stepX * 0.62));
  const xOf = (idx: number) => padLeft + idx * stepX + stepX / 2;

  const entryBarIdx = plan?.entryTime ? bars.findIndex((b) => b.time === plan.entryTime) : -1;
  const signalBarIdx = plan?.signalTime ? bars.findIndex((b) => b.time === plan.signalTime) : -1;

  const buildPath = (getter: (b: SwingKcBar) => number | null) => {
    const parts: string[] = [];
    bars.forEach((b, idx) => {
      const v = getter(b);
      if (v === null) return;
      parts.push(`${parts.length === 0 ? 'M' : 'L'}${xOf(idx).toFixed(1)},${yOf(v).toFixed(1)}`);
    });
    return parts.join(' ');
  };

  const upperPath = buildPath((b) => b.kcUpper);
  const midPath = buildPath((b) => b.kcMiddle);
  const lowerPath = buildPath((b) => b.kcLower);

  const upperPts: string[] = [];
  const lowerPts: string[] = [];
  bars.forEach((b, idx) => {
    if (b.kcUpper !== null && b.kcLower !== null) {
      upperPts.push(`${xOf(idx).toFixed(1)},${yOf(b.kcUpper).toFixed(1)}`);
      lowerPts.unshift(`${xOf(idx).toFixed(1)},${yOf(b.kcLower).toFixed(1)}`);
    }
  });
  const bandFillPoints = upperPts.length > 1 ? [...upperPts, ...lowerPts].join(' ') : '';

  const gridTicks = Array.from({ length: 5 }, (_, i) => minP + (rangeP * i) / 4);
  const lastIdx = bars.length - 1;
  const labelIndices = [
    0,
    Math.floor(lastIdx * 0.25),
    Math.floor(lastIdx * 0.5),
    Math.floor(lastIdx * 0.75),
    lastIdx,
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {stock.displaySymbol} · 1-Hour Candles &amp; Keltner Channel (50, 5)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-600 inline-block" />
            KC Upper (₹{stock.hourly.kcUpper.toFixed(2)})
          </span>
          <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400 font-medium">
            <span className="w-3 h-0.5 bg-red-600 inline-block" />
            SL · KC Middle (₹{stock.hourly.kcMiddle.toFixed(2)})
          </span>
          {plan?.entryPrice && (
            <span className="inline-flex items-center gap-1.5 text-green-700 dark:text-emerald-400 font-medium">
              <span className="w-3 h-0.5 bg-green-700 dark:bg-emerald-500 inline-block" />
              Next-Candle Entry (₹{plan.entryPrice.toFixed(2)})
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-400 dark:bg-slate-500 inline-block" />
            KC Lower (₹{stock.hourly.kcLower.toFixed(2)})
          </span>
        </div>
        <span
          className={`font-mono tabular-nums font-semibold ${
            stock.hourly.noTouchAboveKc ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
          }`}
        >
          {stock.hourly.noTouchAboveKc
            ? `1H Low ₹${stock.hourly.low.toFixed(2)} > KC Upper (+${stock.hourly.aboveKcGapPct.toFixed(2)}%, Zero Touch)`
            : `1H Low ₹${stock.hourly.low.toFixed(2)} touching/below KC Upper`}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[460px] sm:min-w-0 h-auto select-none"
          role="img"
          aria-label={`${stock.displaySymbol} 1-Hour Keltner Channel chart`}
        >
          {gridTicks.map((val, idx) => {
            const y = yOf(val);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {val.toFixed(1)}
                </text>
              </g>
            );
          })}

          {bandFillPoints && (
            <polygon points={bandFillPoints} className="fill-blue-100/40 dark:fill-blue-900/25" />
          )}
          {upperPath && <path d={upperPath} fill="none" stroke="#2563EB" strokeWidth={1.75} />}
          {midPath && (
            <path d={midPath} fill="none" stroke="#DC2626" strokeWidth={1.5} strokeDasharray="5 3" />
          )}
          {lowerPath && <path d={lowerPath} fill="none" stroke="#94A3B8" strokeWidth={1.25} />}
          {plan?.entryPrice && (
            <g>
              <line
                x1={entryBarIdx >= 0 ? xOf(entryBarIdx) : padLeft}
                y1={yOf(plan.entryPrice)}
                x2={width - padRight}
                y2={yOf(plan.entryPrice)}
                stroke="#16A34A"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
              <text
                x={width - padRight - 4}
                y={yOf(plan.entryPrice) - 5}
                textAnchor="end"
                className="fill-green-800 dark:fill-emerald-400 text-[10px] font-mono font-semibold"
              >
                ENTRY ₹{plan.entryPrice.toFixed(2)}
              </text>
            </g>
          )}

          {bars.map((b, idx) => {
            const cx = xOf(idx);
            const isUp = b.close >= b.open;
            const color = isUp ? '#16A34A' : '#DC2626';
            const bodyTop = yOf(Math.max(b.open, b.close));
            const bodyBot = yOf(Math.min(b.open, b.close));
            const bodyH = Math.max(1.5, bodyBot - bodyTop);
            const completelyAbove =
              b.kcUpper !== null && b.low > b.kcUpper && b.close > b.kcUpper;
            const isSignal = idx === signalBarIdx;
            const isEntry = idx === entryBarIdx;
            return (
              <g key={`${b.time}-${idx}`}>
                {completelyAbove && (
                  <rect
                    x={cx - stepX * 0.42}
                    y={padTop}
                    width={stepX * 0.84}
                    height={plotH}
                    className="fill-green-100/50 dark:fill-emerald-900/25"
                  />
                )}
                <line
                  x1={cx}
                  y1={yOf(b.high)}
                  x2={cx}
                  y2={yOf(b.low)}
                  stroke={color}
                  strokeWidth={1.2}
                />
                <rect
                  x={cx - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  fill={color}
                  rx={1}
                />
                {isSignal && (
                  <text
                    x={cx}
                    y={Math.max(padTop + 10, yOf(b.high) - 5)}
                    textAnchor="middle"
                    className="fill-blue-700 dark:fill-blue-400 text-[9px] font-mono font-bold"
                  >
                    SIG
                  </text>
                )}
                {isEntry && (
                  <circle
                    cx={cx}
                    cy={yOf(b.open)}
                    r={4}
                    fill="#16A34A"
                    className="stroke-white dark:stroke-slate-900"
                    strokeWidth={1.5}
                  />
                )}
              </g>
            );
          })}

          {labelIndices.map((idx, pos) => {
            const b = bars[idx];
            if (!b) return null;
            return (
              <text
                key={`${pos}-${b.time}`}
                x={xOf(idx)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
              >
                {b.date.slice(5)} {b.hhmm}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function SwingScreenerView({
  externalScanTick = 0,
  initialData = null,
  onDataLoaded,
  onLoadingChange,
}: SwingScreenerViewProps) {
  const [universe, setUniverse] = useState<SwingUniverseId>('mc_nse_52w');
  const [highScope, setHighScope] = useState<SwingHighScope>('ath_or_52w');
  const [volLookback, setVolLookback] = useState<number>(20);
  const [includeNear, setIncludeNear] = useState<boolean>(false);
  const [forceRefresh, setForceRefresh] = useState<boolean>(false);
  const [onlyReadyToEnter, setOnlyReadyToEnter] = useState<boolean>(true);
  const [customInput, setCustomInput] = useState<string>(
    'GRSE, RAILTEL, APARINDS, NETWEB, SCHNEIDER, VOLTAMP, MEDANTA, KARURVYSYA'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SwingScanResponse | null>(initialData);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(
    initialData?.results[0]?.symbol ?? null
  );
  const mountedTickRef = useRef(externalScanTick);
  const detailCardRef = useRef<HTMLDivElement | null>(null);

  const isSwingReady = (item: SwingStockMatch) =>
    Boolean(
      item.swingPlan &&
        (item.swingPlan.status === 'ACTIVE' ||
          item.swingPlan.status === 'PENDING_NEXT_CANDLE') &&
        !item.swingPlan.slTouched
    );

  const runSwingScan = async (override?: {
    universe?: SwingUniverseId;
    highScope?: SwingHighScope;
    volLookback?: number;
    includeNear?: boolean;
    forceRefresh?: boolean;
  }) => {
    setLoading(true);
    onLoadingChange?.(true);
    setError(null);
    const targetUniverse = override?.universe ?? universe;
    const customSymbols = customInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch('/api/swing-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universe: targetUniverse,
          customSymbols: targetUniverse === 'custom' ? customSymbols : [],
          highScope: override?.highScope ?? highScope,
          volLookback: override?.volLookback ?? volLookback,
          includeNear: override?.includeNear ?? includeNear,
          forceRefresh: override?.forceRefresh ?? forceRefresh,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Swing scanner request failed');
      }
      const typed = payload as SwingScanResponse;
      setData(typed);
      onDataLoaded?.(typed);
      if (typed.results.length > 0) {
        const firstReady = typed.results.find(isSwingReady) ?? typed.results[0];
        setSelectedSymbol(firstReady.symbol);
      } else {
        setSelectedSymbol(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute Swing Screener');
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  useEffect(() => {
    if (initialData && !data) {
      setData(initialData);
      if (initialData.results.length > 0) {
        const firstReady = initialData.results.find(isSwingReady) ?? initialData.results[0];
        setSelectedSymbol((prev) => prev ?? firstReady.symbol);
      }
    }
  }, [initialData, data]);

  useEffect(() => {
    if (externalScanTick > mountedTickRef.current) {
      mountedTickRef.current = externalScanTick;
      void runSwingScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalScanTick]);

  const readyEntryCount = useMemo(
    () => (data?.results ?? []).filter(isSwingReady).length,
    [data]
  );

  const filteredResults = useMemo(() => {
    const list = data?.results ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((item) => {
      if (onlyReadyToEnter && !isSwingReady(item)) return false;
      if (!q) return true;
      return (
        item.displaySymbol.toLowerCase().includes(q) ||
        item.sector.toLowerCase().includes(q)
      );
    });
  }, [data, searchQuery, onlyReadyToEnter]);

  const activeStock =
    filteredResults.find((r) => r.symbol === selectedSymbol) ?? filteredResults[0] ?? null;

  const handleSelectRow = (symbol: string) => {
    setSelectedSymbol(symbol);
    window.requestAnimationFrame(() => {
      detailCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[276px_1fr] gap-5 sm:gap-6 items-start">
      <aside className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Cash Swing Filters</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Pure Cash Stocks · Non-Derivatives Only
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {mobileFiltersOpen ? 'Hide' : 'Filters'}
            {mobileFiltersOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} lg:block p-4 sm:p-5 space-y-5`}>
          <div>
            <label
              htmlFor="swing-universe"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Cash Stock Universe
            </label>
            <select
              id="swing-universe"
              value={universe}
              onChange={(e) => {
                const nextU = e.target.value as SwingUniverseId;
                setUniverse(nextU);
                if (nextU !== 'custom') {
                  void runSwingScan({ universe: nextU });
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="mc_nse_52w">Moneycontrol All-NSE 52W/ATH Cash</option>
              <option value="all_cash">All Curated Cash Stocks (200+)</option>
              <option value="focus_cash">Top 100 Cash Movers</option>
              <option value="custom">Custom Cash Watchlist</option>
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Syncs Moneycontrol All-NSE 52-Week High (id=-2) and excludes all derivative stocks.
            </p>
          </div>

          {universe === 'custom' && (
            <div>
              <label
                htmlFor="swing-custom-symbols"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Cash Symbols (comma separated)
              </label>
              <textarea
                id="swing-custom-symbols"
                rows={3}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <div>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">High Reference</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setHighScope('ath_or_52w');
                  void runSwingScan({ highScope: 'ath_or_52w' });
                }}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                  highScope === 'ath_or_52w'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                ATH / 52W
              </button>
              <button
                type="button"
                onClick={() => {
                  setHighScope('ath_only');
                  void runSwingScan({ highScope: 'ath_only' });
                }}
                className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                  highScope === 'ath_only'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Strict ATH
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="swing-vol-lookback"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Highest Volume Comparison
            </label>
            <select
              id="swing-vol-lookback"
              value={volLookback}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolLookback(v);
                void runSwingScan({ volLookback: v });
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value={10}>Highest vs Prior 10 Days / Weeks</option>
              <option value={20}>Highest vs Prior 20 Days / Weeks</option>
              <option value={30}>Highest vs Prior 30 Days / Weeks</option>
              <option value={50}>Highest vs Prior 50 Days / Weeks</option>
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Current candle volume must exceed every individual candle in the selected lookback window.
            </p>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNear}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIncludeNear(next);
                  void runSwingScan({ includeNear: next });
                }}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
              />
              Show 2/3 &amp; Near-Breakout Watchlist
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={forceRefresh}
                onChange={(e) => setForceRefresh(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
              />
              Bypass 5-minute cache
            </label>

            <button
              type="button"
              onClick={() => void runSwingScan()}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {loading ? 'Scanning Cash Stocks...' : 'Scan Cash Stocks'}
            </button>
          </div>
        </div>
      </aside>

      <section className="space-y-5 min-w-0">
        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Non-Derivatives Cash Swing · ATH / 52W High + Keltner Channel (50, 5)
            </h1>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              KC Middle: EMA(50) · Upper: EMA(50) + 5×ATR(50)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 text-xs">
            <div className="p-4">
              <div className="font-semibold text-slate-900 dark:text-slate-100">01. Weekly High + Highest Weekly Vol</div>
              <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Weekly candle at {highScope === 'ath_only' ? 'All-Time High' : 'ATH or 52-Week High'} with weekly volume higher than all prior {volLookback} weeks.
              </p>
            </div>
            <div className="p-4">
              <div className="font-semibold text-slate-900 dark:text-slate-100">02. Daily Breakout + Highest Daily Vol</div>
              <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Daily candle breaks out above prior {highScope === 'ath_only' ? 'All-Time High' : 'ATH / 52W High'} with daily volume exceeding all prior {volLookback} trading days.
              </p>
            </div>
            <div className="p-4">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                03. 1H Out of KC (50, 5) + Next Candle Entry &amp; KC Mid SL
              </div>
              <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                1H candle closes completely above KC Upper with volume beating prior {volLookback} 1H bars. Enter on the <span className="font-semibold text-slate-800 dark:text-slate-200">next 1H candle open</span>; Stop Loss whenever price touches <span className="font-semibold text-red-700 dark:text-red-400">KC Middle line (EMA 50)</span>.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded-lg px-4 py-3 text-sm shadow-sm">
            {error}
          </div>
        )}

        {data && data.excludedFnoCount > 0 && universe === 'custom' && (
          <div className="border border-amber-200 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-lg px-4 py-2.5 text-xs">
            Filtered out {data.excludedFnoCount} derivative-listed symbol
            {data.excludedFnoCount > 1 ? 's' : ''} from custom input so only pure Cash stocks are evaluated.
          </div>
        )}

        {!data && !loading && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Cash Swing Screener (Manual Run)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                  Click Scan Cash Stocks to check Moneycontrol All-NSE 52W/ATH non-F&amp;O stocks and show only entries ready on the 1H Keltner Channel (50, 5) breakout with KC Middle SL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runSwingScan()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Scan Cash Stocks
              </button>
            </div>
          </div>
        )}

        {loading && !data && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Scanning Moneycontrol All-NSE 52W/ATH Cash stocks for 1H Keltner (50, 5) entries...
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Weekly + Daily + 1H KC</span>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="px-5 py-3 flex items-center gap-4">
                  <div className="h-4 w-24 bg-slate-200/70 dark:bg-slate-700 rounded" />
                  <div className="h-4 w-20 bg-slate-100 dark:bg-slate-800 rounded" />
                  <div className="h-4 flex-1 bg-slate-100 dark:bg-slate-800 rounded" />
                  <div className="h-4 w-20 bg-slate-200/70 dark:bg-slate-700 rounded" />
                </div>
              ))}
            </div>
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
              <div className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Ready to Enter (Cash Swing)
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-green-700 dark:text-emerald-400 mt-1">
                  {readyEntryCount}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {data.strictCount} strict 3/3 · {data.matchedCount} total matched
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Pure Cash Universe
                </div>
                <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                  {data.universeCount} Cash Stocks
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {data.universeLabel}
                  {data.excludedFnoCount > 0 ? ` · ${data.excludedFnoCount} F&O excluded` : ''}
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Last Session Bar
                </div>
                <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                  {data.lastTradingBarTime}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono">
                  Scanned in {(data.durationMs / 1000).toFixed(2)}s
                </div>
              </div>
            </div>

            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                  <div className="relative w-full sm:w-auto">
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter cash symbol or sector"
                      className="pl-8 pr-3 py-2 min-h-[40px] text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 w-full sm:w-52"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-green-800 dark:text-emerald-400 cursor-pointer min-h-[38px]">
                    <input
                      type="checkbox"
                      checked={onlyReadyToEnter}
                      onChange={(e) => setOnlyReadyToEnter(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-green-600 focus:ring-green-600"
                    />
                    Ready to Enter Only ({readyEntryCount}/{data.matchedCount})
                  </label>
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  KC(50, 5) · Vol &gt; Prior {data.volLookback}-Bar High
                </span>
              </div>

              {loading ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Checking Weekly ATH/52W High, Daily Breakout, and 1H Keltner Channel (50, 5) across non-derivatives cash stocks...
                </div>
              ) : filteredResults.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {onlyReadyToEnter && data.matchedCount > 0
                      ? 'No cash stocks currently have an active KC(50,5) next-candle entry.'
                      : 'No cash stocks matched all 3 strict rules right now.'}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                    {onlyReadyToEnter && data.matchedCount > 0
                      ? `${data.matchedCount} cash stock${data.matchedCount > 1 ? 's' : ''} matched scanner criteria (either watching signal or SL touched). Toggle below to view all.`
                      : `Requiring the current Weekly, Daily, and 1H candle volume to be the highest across all prior ${volLookback} candles while closing completely above KC (50, 5) at ATH / 52W High is strict.`}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {onlyReadyToEnter && data.matchedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setOnlyReadyToEnter(false)}
                        className="px-4 py-2 min-h-[44px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        Show All {data.matchedCount} Matched Stocks
                      </button>
                    )}
                    {volLookback > 10 && (
                      <button
                        type="button"
                        onClick={() => {
                          setVolLookback(10);
                          void runSwingScan({ volLookback: 10 });
                        }}
                        className="px-4 py-2 min-h-[44px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        Compare vs Prior 10 Bars
                      </button>
                    )}
                    {!includeNear && (
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeNear(true);
                          setOnlyReadyToEnter(false);
                          void runSwingScan({ includeNear: true });
                        }}
                        className="px-4 py-2 min-h-[44px] text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 cursor-pointer"
                      >
                        Show 2/3 Near-Breakout Watchlist
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                {/* Mobile Cards for Ready Swing Entries */}
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredResults.map((stock) => {
                    const isSelected = activeStock?.symbol === stock.symbol;
                    const plan = stock.swingPlan;
                    return (
                      <div
                        key={`m-${stock.symbol}`}
                        onClick={() => handleSelectRow(stock.symbol)}
                        className={`p-4 space-y-2.5 cursor-pointer ${
                          isSelected ? 'bg-blue-50/50 dark:bg-blue-950/30' : 'bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {stock.displaySymbol}
                              </span>
                              <CopySymbolButton text={stock.displaySymbol} stopPropagation />
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {stock.sector} · {stock.highTag} · {stock.checksPassed}/3
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              ₹{stock.lastPrice.toFixed(2)}
                            </div>
                            <div
                              className={`text-xs font-semibold ${
                                stock.changePct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {stock.changePct >= 0 ? '+' : ''}
                              {stock.changePct.toFixed(2)}%
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded border border-slate-200 dark:border-slate-700/80">
                          <div>
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Next 1H Entry</div>
                            <div className="font-semibold text-green-700 dark:text-emerald-400">
                              {plan?.entryPrice ? `₹${plan.entryPrice.toFixed(2)}` : 'Wait'}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {plan?.status === 'PENDING_NEXT_CANDLE' ? 'Next Open' : plan?.entryTime?.slice(5) ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">SL (KC Mid)</div>
                            <div className="font-semibold text-red-700 dark:text-red-400">
                              ₹{(plan?.stopLossPrice ?? stock.hourly.kcMiddle).toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              +{plan?.slBufferPct?.toFixed(1) ?? '0.0'}%
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">1H Vol Ratio</div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {stock.hourly.volumeRatio.toFixed(1)}×
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {plan?.pnlFromEntryPct !== null && plan?.pnlFromEntryPct !== undefined
                                ? `${plan.pnlFromEntryPct >= 0 ? '+' : ''}${plan.pnlFromEntryPct.toFixed(1)}%`
                                : 'Signal'}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3">Cash Stock</th>
                        <th className="py-2.5 px-3 text-right">LTP (₹)</th>
                        <th className="py-2.5 px-3 text-right">1D %</th>
                        <th className="py-2.5 px-3">1. Weekly High + Peak Vol</th>
                        <th className="py-2.5 px-3">2. Daily Breakout + Peak Vol</th>
                        <th className="py-2.5 px-3">3. 1H &gt; KC(50,5) + Peak Vol</th>
                        <th className="py-2.5 px-3 text-right">Next 1H Entry</th>
                        <th className="py-2.5 px-3 text-right">SL (KC Middle)</th>
                        <th className="py-2.5 px-3 text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {filteredResults.map((stock) => {
                        const isSelected = activeStock?.symbol === stock.symbol;
                        const plan = stock.swingPlan;
                        return (
                          <tr
                            key={stock.symbol}
                            onClick={() => handleSelectRow(stock.symbol)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {stock.displaySymbol}
                                </span>
                                <CopySymbolButton text={stock.displaySymbol} stopPropagation />
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {stock.sector} · {stock.highTag}
                                {stock.sourceTag ? ` · ${stock.sourceTag}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              ₹{stock.lastPrice.toFixed(2)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                stock.changePct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {stock.changePct >= 0 ? '+' : ''}
                              {stock.changePct.toFixed(2)}%
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              <div
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  stock.weekly.passed ? 'text-green-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {stock.weekly.passed ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                                )}
                                {formatVolume(stock.weekly.volume)}{' '}
                                {stock.weekly.volumePassed ? '>' : '<'}{' '}
                                {formatVolume(stock.weekly.priorHighestVolume)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Beat {stock.weekly.beatBarsCount}/{stock.weekly.lookbackBars} wks · 52W ₹{stock.weekly.w52High.toFixed(0)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              <div
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  stock.daily.passed ? 'text-green-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {stock.daily.passed ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                                )}
                                {formatVolume(stock.daily.volume)}{' '}
                                {stock.daily.volumePassed ? '>' : '<'}{' '}
                                {formatVolume(stock.daily.priorHighestVolume)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Beat {stock.daily.beatBarsCount}/{stock.daily.lookbackBars} days · B/O ₹{stock.daily.breakoutLevel.toFixed(0)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              <div
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  stock.hourly.passed ? 'text-green-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {stock.hourly.passed ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                                )}
                                {stock.hourly.noTouchAboveKc ? 'No Touch' : 'Touching'} ·{' '}
                                {formatVolume(stock.hourly.volume)}{' '}
                                {stock.hourly.volumePassed ? '>' : '<'}{' '}
                                {formatVolume(stock.hourly.priorHighestVolume)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Beat {stock.hourly.beatBarsCount}/{stock.hourly.lookbackBars} hrs · {stock.hourly.time}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {plan?.entryPrice ? (
                                <>
                                  <div className="font-semibold text-green-700 dark:text-emerald-400">
                                    ₹{plan.entryPrice.toFixed(2)}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {plan.status === 'PENDING_NEXT_CANDLE'
                                      ? 'Next 1H Open'
                                      : plan.entryTime?.slice(5) ?? 'Triggered'}
                                  </div>
                                </>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">Wait Signal</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div
                                className={`font-semibold ${
                                  plan?.slTouched ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                ₹{(plan?.stopLossPrice ?? stock.hourly.kcMiddle).toFixed(2)}
                              </div>
                              <div
                                className={`text-[11px] ${
                                  plan?.slTouched ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {plan?.slTouched
                                  ? 'SL Touched'
                                  : `+${(plan?.slBufferPct ?? 0).toFixed(1)}% above`}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                              <span
                                className={
                                  stock.allPassed ? 'text-green-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {stock.checksPassed}/3
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>

            {activeStock && (
              <div
                ref={detailCardRef}
                className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden scroll-mt-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      1H Signal Candle (&gt; KC 50,5)
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-1">
                      {activeStock.swingPlan?.signalTime ?? 'Pending 1H Signal'}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono">
                      {activeStock.swingPlan?.signalVolume
                        ? `Vol ${formatVolume(activeStock.swingPlan.signalVolume)} (Peak)`
                        : 'Requires no-touch 1H close + peak vol'}
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Next 1H Candle Entry
                    </div>
                    <div className="text-lg font-mono tabular-nums font-semibold text-green-700 dark:text-emerald-400 mt-0.5">
                      {activeStock.swingPlan?.entryPrice
                        ? `₹${activeStock.swingPlan.entryPrice.toFixed(2)}`
                        : 'Waiting'}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      {activeStock.swingPlan?.status === 'ACTIVE'
                        ? `Entered ${activeStock.swingPlan.entryTime}`
                        : activeStock.swingPlan?.status === 'PENDING_NEXT_CANDLE'
                        ? 'Enter at next 1H candle open'
                        : 'Waiting for 1H breakout bar'}
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Stop Loss (KC Middle Line)
                    </div>
                    <div className="text-lg font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 mt-0.5">
                      ₹{(activeStock.swingPlan?.stopLossPrice ?? activeStock.hourly.kcMiddle).toFixed(2)}
                    </div>
                    <div
                      className={`text-[11px] font-mono ${
                        activeStock.swingPlan?.slTouched ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {activeStock.swingPlan?.slTouched
                        ? 'EXIT: Price touched KC Middle'
                        : `Safe (+${(activeStock.swingPlan?.slBufferPct ?? 0).toFixed(2)}% above EMA 50)`}
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Risk to KC Middle
                    </div>
                    <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeStock.swingPlan?.riskPerShare !== null &&
                      activeStock.swingPlan?.riskPerShare !== undefined
                        ? `₹${activeStock.swingPlan.riskPerShare.toFixed(2)} (${activeStock.swingPlan.riskPct?.toFixed(1)}%)`
                        : '—'}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      {activeStock.swingPlan?.pnlFromEntryPct !== null &&
                      activeStock.swingPlan?.pnlFromEntryPct !== undefined
                        ? `Live vs Entry: ${activeStock.swingPlan.pnlFromEntryPct >= 0 ? '+' : ''}${activeStock.swingPlan.pnlFromEntryPct.toFixed(2)}%`
                        : 'Trailing along EMA(50)'}
                    </div>
                  </div>
                </div>

                <div className="p-5">
                  <SwingKcChart stock={activeStock} />
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
