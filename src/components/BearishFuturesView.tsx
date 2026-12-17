import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  History,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BearishFuturesMatch,
  BearishFuturesResponse,
  BearishFuturesUniverseId,
  IndexDivergenceResponse,
} from '../types/scanner';
import { CopySymbolButton } from './CopySymbolButton';
import { IndexDivergenceMiniCards } from './IndexDivergenceMiniCards';
import { SectorPanel } from './SectorPanel';
import { getPercentHeatmapClasses } from '../utils/heatmap';
import { isBearishCrossCurrent } from '../utils/soundAlerts';

interface BearishFuturesViewProps {
  externalScanTick?: number;
  initialData?: BearishFuturesResponse | null;
  indexDivergence?: IndexDivergenceResponse | null;
  onOpenDivergence?: () => void;
  onDataLoaded?: (data: BearishFuturesResponse) => void;
  onLoadingChange?: (loading: boolean) => void;
  onInspectAtmPe: (symbol: string) => void;
  onOpenBacktest?: () => void;
}

const CHARTINK_CONDITIONS = [
  { id: '01', expr: 'Daily Low < 1 day ago Low', note: 'Spot Low Breakdown' },
  { id: '02', expr: 'Daily Close < 1 day ago Close', note: 'Bearish Follow-Through' },
  { id: '03', expr: 'Daily EMA(close, 4) < Daily EMA(close, 7)', note: 'Daily Trend' },
  { id: '04', expr: 'Weekly EMA(close, 4) < Weekly EMA(close, 7)', note: 'Weekly Trend' },
  { id: '05', expr: 'Daily Close >= 100', note: 'Price Floor' },
  { id: '06', expr: 'Daily Volume >= 500,000', note: 'Liquidity Filter' },
];

function formatInr(val: number): string {
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatVolume(vol: number): string {
  if (vol >= 10000000) return `${(vol / 10000000).toFixed(2)}Cr`;
  if (vol >= 100000) return `${(vol / 100000).toFixed(2)}L`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(1)}K`;
  return String(vol);
}

function isBfEntryReady(stock: BearishFuturesMatch): boolean {
  const moveOk = stock.spotMove150Passed ?? stock.changePct <= -1.5;
  const spotBroken = Boolean(stock.first15mLowBroken ?? stock.first1hLowBroken);
  const optBroken = Boolean(stock.optFirst15mHighBroken ?? stock.optFirst1hHighBroken);
  return spotBroken && optBroken && moveOk;
}

function formatBfTriggerBadge(
  stock: BearishFuturesMatch,
  fallbackDate?: string,
  marketStatus?: 'LIVE' | 'CLOSED'
): string {
  const spotOk = Boolean(stock.first15mLowBroken ?? stock.first1hLowBroken);
  const optOk = Boolean(stock.optFirst15mHighBroken ?? stock.optFirst1hHighBroken);
  const low15 = Number(stock.first15mLow ?? stock.first1hLow ?? 0);
  const high15 = Number(stock.first15mHigh ?? stock.spotStopLoss?.level ?? 0);
  const optHigh15 = Number(stock.optFirst15mHigh ?? stock.optFirst1hHigh ?? 0);
  const moveOk = stock.spotMove150Passed ?? stock.changePct <= -1.5;
  const crossTime =
    stock.entryTriggeredAt ??
    stock.first15mLowBrokenAt ??
    stock.optFirst15mHighBrokenAt ??
    stock.first1hLowBrokenAt;
  if (spotOk && optOk && !moveOk) {
    return `Spot & Opt 15m Broken · Waiting ≤ -1.50% (Now ${stock.changePct.toFixed(2)}%)`;
  }
  const isCur = isBearishCrossCurrent(
    crossTime,
    stock.sessionDate ?? fallbackDate,
    marketStatus,
    60
  );
  const tag = isCur ? 'Current' : 'Earlier (>1h · No Alert)';
  if (spotOk && optOk) {
    return `${tag} · ${crossTime ?? '—'} IST · Spot < ₹${low15.toFixed(2)} & Opt > ₹${optHigh15.toFixed(2)} · SL ₹${high15.toFixed(2)}`;
  }
  if (spotOk && !optOk) {
    return `Spot 15m Low Broken · Wait Opt 15m High > ₹${optHigh15.toFixed(2)}`;
  }
  if (!spotOk && optOk) {
    return `Opt 15m High Broken · Wait Spot 15m Low < ₹${low15.toFixed(2)}`;
  }
  return `Waiting 15m Break · Spot < ₹${low15.toFixed(2)} & Opt > ₹${optHigh15.toFixed(2)}`;
}

export function BearishFuturesView({
  externalScanTick = 0,
  initialData = null,
  indexDivergence = null,
  onOpenDivergence,
  onDataLoaded,
  onLoadingChange,
  onInspectAtmPe,
  onOpenBacktest,
}: BearishFuturesViewProps) {
  const [universe, setUniverse] = useState<BearishFuturesUniverseId>('all_futures');
  const [customInput, setCustomInput] = useState<string>(
    'RELIANCE, SBIN, HDFCBANK, TATASTEEL, AXISBANK, ICICIBANK, INFY, COALINDIA'
  );
  const [minClose, setMinClose] = useState<number>(100);
  const [minVolume, setMinVolume] = useState<number>(500000);
  const [forceRefresh, setForceRefresh] = useState<boolean>(false);
  const [onlySectorConfirmed, setOnlySectorConfirmed] = useState<boolean>(false);
  const [onlyFirst1hAlerts, setOnlyFirst1hAlerts] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BearishFuturesResponse | null>(initialData);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const didMountRef = useRef(false);

  const runScan = async (override?: {
    universe?: BearishFuturesUniverseId;
    minClose?: number;
    minVolume?: number;
    force?: boolean;
  }) => {
    setLoading(true);
    onLoadingChange?.(true);
    setError(null);
    const targetUniverse = override?.universe ?? universe;
    const targetMinClose = override?.minClose ?? minClose;
    const targetMinVol = override?.minVolume ?? minVolume;
    const customList = customInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch('/api/bearish-futures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universe: targetUniverse,
          customSymbols: targetUniverse === 'custom' ? customList : [],
          minClose: targetMinClose,
          minVolume: targetMinVol,
          forceRefresh: override?.force ?? forceRefresh,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Bearish futures scan failed');
      }
      const typed = payload as BearishFuturesResponse;
      setData(typed);
      onDataLoaded?.(typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute Bearish Futures scanner');
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  useEffect(() => {
    if (initialData && !data) {
      setData(initialData);
    }
  }, [initialData, data]);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (externalScanTick > 0) {
      void runScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalScanTick]);

  const handleReset = () => {
    setUniverse('all_futures');
    setMinClose(100);
    setMinVolume(500000);
    setSearchQuery('');
    setOnlySectorConfirmed(false);
    setOnlyFirst1hAlerts(false);
    if (data) {
      void runScan({ universe: 'all_futures', minClose: 100, minVolume: 500000 });
    }
  };

  const confirmedCount = useMemo(
    () => (data?.results ?? []).filter((r) => r.sectorConfirmation?.confirmed).length,
    [data]
  );

  const first1hAlertCount = useMemo(
    () => data?.alertCount ?? (data?.results ?? []).filter((r) => isBfEntryReady(r)).length,
    [data]
  );

  const filteredResults = useMemo(() => {
    const list = data?.results ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((r) => {
      if (onlySectorConfirmed && !r.sectorConfirmation?.confirmed) return false;
      if (onlyFirst1hAlerts && !isBfEntryReady(r)) return false;
      if (!q) return true;
      return (
        r.displaySymbol.toLowerCase().includes(q) ||
        r.sector.toLowerCase().includes(q) ||
        (r.sectorConfirmation?.indexName ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, searchQuery, onlySectorConfirmed, onlyFirst1hAlerts]);

  const handleExportCsv = () => {
    if (!filteredResults.length) return;
    const headers = [
      'Symbol',
      'Sector Index',
      'Sector Confirmed',
      'Sector %',
      'Spot Close',
      '1D %',
      'Prev Daily Low',
      'Current Daily Low',
      'Broken At',
      '1st 15m (09:15) Low',
      '1st 15m (09:15) High SL',
      'Opt 1st 15m High',
      'Opt 15m High Broken',
      'Entry Trigger Alert',
      'Daily EMA 4',
      'Daily EMA 7',
      'Weekly EMA 4',
      'Weekly EMA 7',
      'Daily Volume',
      'ATM PE Contract',
      'Active Expiry',
      'DTE Days',
      'Rolled To Next Expiry',
      'Lot Size',
      'ATM PE Breakout Entry',
      'Entry Trigger Rule',
      'ATM PE LTP',
      'Opt Mapped 15m High SL',
      'SL Risk / Lot',
      'T1 Target (1:1)',
      'T3 Target (1:3)',
      'Active TSL',
    ];
    const rows = filteredResults.map((r) => [
      r.displaySymbol,
      r.sectorConfirmation?.indexName ?? r.sector,
      r.sectorConfirmation?.confirmed ? 'YES' : 'NO',
      r.sectorConfirmation?.changePct ?? '',
      r.lastPrice.toFixed(2),
      r.changePct.toFixed(2),
      r.prevDailyLow.toFixed(2),
      r.dailyLow.toFixed(2),
      r.spotLowBrokenAt,
      (r.first15mLow ?? r.first1hLow)?.toFixed(2) ?? '',
      (r.first15mHigh ?? r.spotStopLoss?.level)?.toFixed(2) ?? '',
      (r.optFirst15mHigh ?? r.optFirst1hHigh)?.toFixed(2) ?? '',
      r.optFirst15mHighBroken ? `YES (${r.optFirst15mHighBrokenAt ?? ''})` : 'NO',
      isBfEntryReady(r) ? formatBfTriggerBadge(r, data?.lastTradingDate, data?.marketStatus) : 'Scanner Only',
      r.dailyEma4.toFixed(2),
      r.dailyEma7.toFixed(2),
      r.weeklyEma4.toFixed(2),
      r.weeklyEma7.toFixed(2),
      r.volume,
      r.atmPe.contract,
      r.atmPe.expiryLabel ?? '',
      r.atmPe.dteDays ?? '',
      r.atmPe.rolledToNextExpiry ? 'YES' : 'NO',
      r.atmPe.lotSize,
      r.atmPe.entryPremium.toFixed(2),
      `"${r.atmPe.entryRule ?? ''}"`,
      r.atmPe.currentPremium.toFixed(2),
      r.atmPe.firstCandleLowSl.toFixed(2),
      r.atmPe.stopLossValuePerLot.toFixed(2),
      `${r.atmPe.target1Label} ${r.atmPe.target1Price.toFixed(2)}`,
      `${r.atmPe.target3Label} ${r.atmPe.target3Price.toFixed(2)}`,
      r.atmPe.activeTsl ? `${r.atmPe.activeTsl.label} ${r.atmPe.activeTsl.price.toFixed(2)}` : '',
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nse_bearish_futures_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[268px_1fr] gap-5 sm:gap-6 items-start">
      <aside className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Bearish Futures</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2 py-1.5 min-h-[38px] text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {mobileFiltersOpen ? 'Hide' : 'Filters'}
              {mobileFiltersOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} lg:block p-4 sm:p-5 space-y-5`}>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Scans NSE Futures for EMA(4) &lt; EMA(7) bearish alignment and triggers Entry &amp; Exit strictly when Spot breaks below the 1st 15-min Low AND ATM PE Option breaks above its 1st 15-min High (with &le; -1.50% move). SL is Spot 1st 15-min High with 1:3 Targets &amp; TSL.
          </p>

          <div>
            <label
              htmlFor="bf-universe-select"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Futures Segment
            </label>
            <select
              id="bf-universe-select"
              value={universe}
              onChange={(e) => {
                const nextU = e.target.value as BearishFuturesUniverseId;
                setUniverse(nextU);
                if (nextU !== 'custom') {
                  void runScan({ universe: nextU });
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all_futures">All NSE Futures Stocks</option>
              <option value="nifty50_fno">Nifty 50 Futures</option>
              <option value="bank_fin_fno">Banking &amp; Fin F&amp;O</option>
              <option value="custom">Custom Futures Watchlist</option>
            </select>
          </div>

          {universe === 'custom' && (
            <div>
              <label
                htmlFor="bf-custom-symbols"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Futures Symbols (comma separated)
              </label>
              <textarea
                id="bf-custom-symbols"
                rows={3}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="RELIANCE, SBIN, TATASTEEL"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bf-min-close"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Min Close (₹)
              </label>
              <input
                id="bf-min-close"
                type="number"
                min={1}
                step={10}
                value={minClose}
                onChange={(e) => setMinClose(Math.max(1, Number(e.target.value) || 100))}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="bf-min-vol"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Min Daily Vol
              </label>
              <input
                id="bf-min-vol"
                type="number"
                min={0}
                step={50000}
                value={minVolume}
                onChange={(e) => setMinVolume(Math.max(0, Number(e.target.value) || 500000))}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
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
              onClick={() => void runScan()}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {loading ? 'Scanning Futures...' : 'Scan Bearish Futures'}
            </button>

            {onOpenBacktest && (
              <button
                type="button"
                onClick={onOpenBacktest}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                1-Year Bearish Backtest
              </button>
            )}
          </div>
        </div>
      </aside>

      <section className="space-y-5 min-w-0">
        {indexDivergence && (
          <IndexDivergenceMiniCards
            data={indexDivergence}
            onOpenFullView={() => onOpenDivergence?.()}
          />
        )}

        {error && (
          <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded-lg px-4 py-3 text-sm shadow-sm">
            {error}
          </div>
        )}

        {data?.marketStatus === 'CLOSED' && (
          <div className="border border-amber-300 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
            <span className="font-semibold">
              NSE Market Closed · Showing Last Trading Day ({data.lastTradingDate})
            </span>
            <span className="font-mono text-amber-800 dark:text-amber-300">
              Session Close: {data.lastTradingBarTime} IST · Spot Low Breakdown &amp; 1st 15m Cross Active
            </span>
          </div>
        )}

        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Chartink Futures Filter Criteria (All 6 Required)
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
              Trigger: Spot 1st 15m (09:15–09:30) Low Break &rarr; 15m High SL &amp; 1:3 TSL in Entry &amp; Exit
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-4 text-xs">
            {CHARTINK_CONDITIONS.map((cond) => (
              <div
                key={cond.id}
                className="flex items-center justify-between gap-2 px-3 py-2 border border-slate-200 dark:border-slate-800 rounded bg-slate-50/60 dark:bg-slate-800/60"
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono text-slate-400 dark:text-slate-500 mr-1.5">{cond.id}.</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{cond.expr}</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{cond.note}</span>
              </div>
            ))}
          </div>
        </div>

        {!data && !loading && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Bearish Futures Scanner (Manual Run)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                  Click Scan Bearish Futures to list matching NSE Futures stocks. Only stocks where Spot breaks below the 1st 15-min Low AND ATM PE Option breaks above its 1st 15-min High (with &le; -1.50% move) move to Entry &amp; Exit with 1st 15m High SL and 1:3 TSL targets.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {onOpenBacktest && (
                  <button
                    type="button"
                    onClick={onOpenBacktest}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <History className="w-4 h-4" />
                    1Y Backtest
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runScan()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Scan Bearish Futures
                </button>
              </div>
            </div>
          </div>
        )}

        {loading && !data && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Scanning NSE Futures for Daily/Weekly EMA(4) &lt; EMA(7) and Spot Low breakdown...
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Weekly + Daily + 1H</span>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {Array.from({ length: 6 }).map((_, idx) => (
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
                  Bearish Futures Matched
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">
                  {data.matchedCount}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  <span className="font-semibold text-red-700 dark:text-red-400">{first1hAlertCount}</span> Ready Entries (Spot &amp; Opt 15m Cross) ·{' '}
                  {confirmedCount} in Top 3 Loser Sectors
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Futures Segment Scanned
                </div>
                <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                  {data.universeCount} Stocks
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {data.universeLabel} · Close &ge; ₹{data.minClose} · Vol &ge;{' '}
                  {formatVolume(data.minVolume)}
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Last Trading Bar
                </div>
                <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                  {data.lastTradingBarTime}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono">
                  Scanned in {(data.durationMs / 1000).toFixed(2)}s ·{' '}
                  {new Date(data.scannedAt).toLocaleTimeString()}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-[1fr_272px] gap-5 items-start">
              <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden min-w-0">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                    <div className="relative w-full sm:w-auto">
                      <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search symbol or sector"
                        className="pl-8 pr-3 py-2 min-h-[40px] text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 w-full sm:w-48"
                      />
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[38px]">
                      <input
                        type="checkbox"
                        checked={onlySectorConfirmed}
                        onChange={(e) => setOnlySectorConfirmed(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                      />
                      Top 3 Loser Sectors Only
                    </label>

                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 cursor-pointer min-h-[38px]">
                      <input
                        type="checkbox"
                        checked={onlyFirst1hAlerts}
                        onChange={(e) => setOnlyFirst1hAlerts(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-red-600 focus:ring-red-600"
                      />
                      Crossed 15m Only ({first1hAlertCount}/{data.matchedCount})
                    </label>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenBacktest && (
                      <button
                        type="button"
                        onClick={onOpenBacktest}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        1Y Backtest
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={filteredResults.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Refreshing Bearish Futures, Top 3 Loser Sectors, Active Expiry Rollover, and 1st 15-min Breakout Plan...
                  </div>
                ) : filteredResults.length === 0 ? (
                  <div className="p-8 text-center space-y-2.5">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      No NSE Futures stocks are ready to enter right now
                      {onlySectorConfirmed ? ' in the Top 3 Loser Sectors' : ''}.
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                      {onlyFirst1hAlerts && data.matchedCount > 0
                        ? `${data.matchedCount} futures stock${data.matchedCount > 1 ? 's' : ''} passed the 6 bearish filters, but none have broken both Spot 1st 15m Low AND ATM PE 1st 15m High with ≤ -1.50% move yet.`
                        : onlySectorConfirmed || onlyFirst1hAlerts
                        ? 'Try clearing the Sector or Ready-to-Enter filters to view all scanner matches.'
                        : 'Try lowering the Daily Volume floor or switching back to All NSE Futures Stocks.'}
                    </p>
                    {(onlySectorConfirmed || onlyFirst1hAlerts) && (
                      <button
                        type="button"
                        onClick={() => {
                          setOnlySectorConfirmed(false);
                          setOnlyFirst1hAlerts(false);
                        }}
                        className="px-4 py-2 min-h-[44px] text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Show All {data.matchedCount} Matched Futures
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                  {/* Mobile Scanner Cards */}
                  <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredResults.map((stock) => {
                      const sc = stock.sectorConfirmation;
                      const ready = isBfEntryReady(stock);
                      const cap = stock.atmPe.capitalPerLot > 0 ? stock.atmPe.capitalPerLot : stock.atmPe.entryPremium * stock.atmPe.lotSize;
                      const slPct = cap > 0 ? (stock.atmPe.stopLossValuePerLot / cap) * 100 : 0;
                      const t1Pct = cap > 0 ? (stock.atmPe.target1ProfitPerLot / cap) * 100 : 0;
                      const t3Pct = cap > 0 ? (stock.atmPe.target3ProfitPerLot / cap) * 100 : 0;
                      return (
                        <div
                          key={`m-${stock.symbol}`}
                          onClick={() => onInspectAtmPe(stock.symbol)}
                          className="p-4 space-y-2.5 cursor-pointer bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                  {stock.displaySymbol}
                                </span>
                                <CopySymbolButton text={stock.displaySymbol} stopPropagation />
                                <span
                                  className={`text-[11px] font-bold ${
                                    sc?.confirmed ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {sc?.confirmed
                                    ? `${sc.label}${
                                        sc.changePct !== null && sc.changePct !== undefined
                                          ? ` (${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%)`
                                          : ''
                                      }`
                                    : sc?.indexName ?? stock.sector}
                                </span>
                              </div>
                              <div
                                className={`text-[11px] font-mono tabular-nums mt-1 ${
                                  ready ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {formatBfTriggerBadge(stock, data.lastTradingDate, data.marketStatus)}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-mono tabular-nums font-bold shrink-0 ${getPercentHeatmapClasses(
                                stock.changePct
                              )}`}
                            >
                              {stock.changePct >= 0 ? '+' : ''}
                              {stock.changePct.toFixed(2)}%
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-slate-800/60 p-2 rounded border border-slate-200/80 dark:border-slate-700/80">
                            <div>
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">ATM PE</div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{stock.atmPe.contract}</div>
                            </div>
                            <div>
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Target % Cap</div>
                              <div className="font-semibold text-green-700 dark:text-emerald-400">
                                +{t1Pct.toFixed(1)}% &rarr; +{t3Pct.toFixed(1)}%
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">SL Risk %</div>
                              <div className="font-semibold text-red-700 dark:text-red-400">-{slPct.toFixed(1)}%</div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            <div>
                              Spot ₹{stock.lastPrice.toFixed(2)} · Prev Low ₹{stock.prevDailyLow.toFixed(2)}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInspectAtmPe(stock.symbol);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] text-xs font-sans font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300 cursor-pointer shrink-0"
                            >
                              Entry &amp; Exit
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Scanner Table (Strike, SL & Targets are on Entry & Exit page) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-3.5">Stock</th>
                          <th className="py-2.5 px-3.5 font-bold text-slate-800 dark:text-slate-200">Sector Check</th>
                          <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Spot (₹)</th>
                          <th className="py-2.5 px-3.5 text-right whitespace-nowrap">1D %</th>
                          <th className="py-2.5 px-3.5 text-right whitespace-nowrap">D &amp; W EMA 4/7</th>
                          <th className="py-2.5 px-3.5 whitespace-nowrap">1st 15m Cross Status</th>
                          <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Entry &amp; Exit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {filteredResults.map((stock) => {
                          const sc = stock.sectorConfirmation;
                          const ready = isBfEntryReady(stock);
                          return (
                            <tr
                              key={stock.symbol}
                              onClick={() => onInspectAtmPe(stock.symbol)}
                              className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                            >
                              <td className="py-2.5 px-3.5 align-middle">
                                <div className="flex items-center gap-1">
                                  <span className="font-bold text-slate-900 dark:text-slate-100">
                                    {stock.displaySymbol}
                                  </span>
                                  <CopySymbolButton text={stock.displaySymbol} stopPropagation />
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                  Vol {formatVolume(stock.volume)}
                                </div>
                              </td>

                              <td className="py-2.5 px-3.5 align-middle whitespace-nowrap">
                                {sc?.confirmed ? (
                                  <span className="inline-flex items-center gap-1 font-bold text-red-700 dark:text-red-400">
                                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                    {sc.label}
                                  </span>
                                ) : (
                                  <span className="font-bold text-slate-700 dark:text-slate-300">
                                    {sc?.indexName ?? stock.sector}
                                  </span>
                                )}
                                {sc?.changePct !== null && sc?.changePct !== undefined && (
                                  <div className="mt-0.5">
                                    <span
                                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-bold ${getPercentHeatmapClasses(
                                        sc.changePct
                                      )}`}
                                    >
                                      {sc.changePct >= 0 ? '+' : ''}
                                      {sc.changePct.toFixed(2)}%
                                    </span>
                                  </div>
                                )}
                              </td>

                              <td className="py-2.5 px-3.5 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  ₹{stock.lastPrice.toFixed(2)}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  &lt; ₹{stock.prevDailyLow.toFixed(2)} ({stock.spotLowBrokenAt})
                                </div>
                              </td>

                              <td className="py-2.5 px-3.5 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded font-semibold ${getPercentHeatmapClasses(
                                    stock.changePct
                                  )}`}
                                >
                                  {stock.changePct >= 0 ? '+' : ''}
                                  {stock.changePct.toFixed(2)}%
                                </span>
                              </td>

                              <td className="py-2.5 px-3.5 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="text-red-700 dark:text-red-400 font-semibold">
                                  D: {stock.dailyEma4.toFixed(1)} &lt; {stock.dailyEma7.toFixed(1)}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                                  W: {stock.weeklyEma4.toFixed(1)} &lt; {stock.weeklyEma7.toFixed(1)}
                                </div>
                              </td>

                              <td className="py-2.5 px-3.5 align-middle font-mono tabular-nums whitespace-nowrap">
                                {(() => {
                                  const low15 = Number(stock.first15mLow ?? stock.first1hLow ?? 0);
                                  const high15 = Number(stock.first15mHigh ?? stock.spotStopLoss?.level ?? 0);
                                  const optHigh15 = Number(stock.optFirst15mHigh ?? stock.optFirst1hHigh ?? 0);
                                  const spotOk = Boolean(stock.first15mLowBroken ?? stock.first1hLowBroken);
                                  const optOk = Boolean(stock.optFirst15mHighBroken ?? stock.optFirst1hHighBroken);
                                  const cTime =
                                    stock.entryTriggeredAt ??
                                    stock.first15mLowBrokenAt ??
                                    stock.optFirst15mHighBrokenAt ??
                                    stock.first1hLowBrokenAt;
                                  if (ready) {
                                    const isCur = isBearishCrossCurrent(
                                      cTime,
                                      stock.sessionDate ?? data.lastTradingDate,
                                      data.marketStatus,
                                      60
                                    );
                                    return (
                                      <div>
                                        <div className={`font-semibold ${isCur ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-400'}`}>
                                          {isCur ? 'Current Alert' : 'Earlier (>1h)'} · {cTime ?? 'Intraday'} IST
                                        </div>
                                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                                          Spot &lt; ₹{low15.toFixed(1)} · Opt &gt; ₹{optHigh15.toFixed(1)} · SL ₹{high15.toFixed(1)}
                                        </div>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div>
                                      <div className="font-medium text-slate-600 dark:text-slate-400">
                                        {spotOk && optOk
                                          ? 'Waiting ≤ -1.50% Move'
                                          : spotOk && !optOk
                                          ? 'Waiting Opt 15m High'
                                          : !spotOk && optOk
                                          ? 'Waiting Spot 15m Low'
                                          : 'Waiting 15m Break'}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {spotOk ? '✓' : '·'} Spot &lt;₹{low15.toFixed(1)} · {optOk ? '✓' : '·'} Opt &gt;₹{optHigh15.toFixed(1)}
                                      </div>
                                    </div>
                                  );
                                })()}
                              </td>

                              <td className="py-2.5 px-3.5 align-middle text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectAtmPe(stock.symbol);
                                  }}
                                  className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 whitespace-nowrap cursor-pointer"
                                >
                                  Entry &amp; Exit
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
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

              {data.sectorSummary && (
                <SectorPanel sectorSummary={data.sectorSummary} mode="bearish" />
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
