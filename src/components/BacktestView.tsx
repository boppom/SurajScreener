import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Play, SlidersHorizontal } from 'lucide-react';
import type {
  BacktestResponse,
  BacktestStrategy,
  BacktestTrade,
  ScanMode,
  UniverseId,
} from '../types/scanner';

interface BacktestViewProps {
  initialStrategy?: BacktestStrategy;
  strategySyncTick?: number;
}

function computeTradeCapitalMetrics(t: BacktestTrade, lotsPerTrade: number) {
  const tradePnl = (t.pnlValue ?? 0) * lotsPerTrade;
  const qtyTotal = (t.lotSize ?? 0) * lotsPerTrade;
  let notional = qtyTotal > 0 ? t.entryPrice * qtyTotal : 0;
  if (notional <= 0 && Math.abs(t.pnlPct) > 0.0001 && Math.abs(tradePnl) > 0) {
    notional = Math.abs(tradePnl / (t.pnlPct / 100));
  }
  const marginCapital = notional * 0.2;
  const marginRoiPct = marginCapital > 0 ? (tradePnl / marginCapital) * 100 : 0;

  const isBear = t.mode === 'bearish';
  const finalTarget = t.target3Price ?? t.targetPrice;
  const targetSpotPct =
    t.entryPrice > 0
      ? ((isBear ? t.entryPrice - finalTarget : finalTarget - t.entryPrice) / t.entryPrice) * 100
      : 0;
  const slSpotPct =
    t.stopLossPrice !== undefined && t.entryPrice > 0
      ? (Math.abs(t.entryPrice - t.stopLossPrice) / t.entryPrice) * 100
      : null;

  return {
    tradePnl,
    qtyTotal,
    notional,
    marginCapital,
    marginRoiPct,
    targetSpotPct,
    targetMarginPct: targetSpotPct * 5,
    slSpotPct,
    slMarginPct: slSpotPct !== null ? slSpotPct * 5 : null,
  };
}

export function BacktestView({
  initialStrategy = 'fno_scanner',
  strategySyncTick = 0,
}: BacktestViewProps) {
  const [strategy, setStrategy] = useState<BacktestStrategy>(initialStrategy);
  const [mode, setMode] = useState<ScanMode>(
    initialStrategy === 'bearish_futures' ? 'bearish' : 'bullish'
  );
  const [universe, setUniverse] = useState<UniverseId>('nifty50_fno');
  const [customInput, setCustomInput] = useState<string>(
    'RELIANCE, SBIN, HDFCBANK, TATASTEEL, AXISBANK, ICICIBANK'
  );
  const [requireVwapAngle, setRequireVwapAngle] = useState<boolean>(true);
  const [requireVwapTouch, setRequireVwapTouch] = useState<boolean>(true);
  const [minClose, setMinClose] = useState<number>(100);
  const [minVolume, setMinVolume] = useState<number>(500000);
  const [requireVwapSl, setRequireVwapSl] = useState<boolean>(true);
  const [requireMove150, setRequireMove150] = useState<boolean>(false);
  const [lotsPerTrade, setLotsPerTrade] = useState<number>(1);
  const [mobileConfigOpen, setMobileConfigOpen] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BacktestResponse | null>(null);

  const formatInrSigned = (val: number) => {
    const absStr = Math.abs(Math.round(val)).toLocaleString('en-IN');
    if (val > 0) return `+₹${absStr}`;
    if (val < 0) return `-₹${absStr}`;
    return '₹0';
  };

  const formatInrAbs = (val: number) => `₹${Math.abs(Math.round(val)).toLocaleString('en-IN')}`;

  useEffect(() => {
    if (strategySyncTick > 0) {
      setStrategy(initialStrategy);
      if (initialStrategy === 'bearish_futures') {
        setMode('bearish');
      }
      setData(null);
      setError(null);
    }
  }, [initialStrategy, strategySyncTick]);

  const runBacktest = async () => {
    setLoading(true);
    setError(null);
    const customSymbols = customInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy,
          mode: strategy === 'bearish_futures' ? 'bearish' : mode,
          universe,
          customSymbols: universe === 'custom' ? customSymbols : [],
          requireVwapAngle,
          requireVwapTouch,
          minClose,
          minVolume,
          requireVwapSl,
          requireMove150,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Backtest failed');
      }
      setData(payload as BacktestResponse);
      setMobileConfigOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute historical backtest');
    } finally {
      setLoading(false);
    }
  };

  const capitalAnalytics = useMemo(() => {
    if (!data) return null;
    const trades = data.trades ?? [];
    let marginCapSum = 0;
    let marginCapCount = 0;
    let grossProfitSpotPct = 0;
    let grossLossSpotPct = 0;

    const byYear: Record<
      string,
      { marginSum: number; marginCnt: number; profitSpot: number; lossSpot: number }
    > = {};
    const byMonth: Record<
      string,
      { marginSum: number; marginCnt: number; profitSpot: number; lossSpot: number }
    > = {};

    for (const t of trades) {
      const m = computeTradeCapitalMetrics(t, lotsPerTrade);
      const yr = t.date.slice(0, 4);
      const mo = t.date.slice(0, 7);
      if (!byYear[yr]) byYear[yr] = { marginSum: 0, marginCnt: 0, profitSpot: 0, lossSpot: 0 };
      if (!byMonth[mo]) byMonth[mo] = { marginSum: 0, marginCnt: 0, profitSpot: 0, lossSpot: 0 };

      if (m.marginCapital > 0) {
        marginCapSum += m.marginCapital;
        marginCapCount += 1;
        byYear[yr].marginSum += m.marginCapital;
        byYear[yr].marginCnt += 1;
        byMonth[mo].marginSum += m.marginCapital;
        byMonth[mo].marginCnt += 1;
      }

      if (t.pnlPct > 0) {
        grossProfitSpotPct += t.pnlPct;
        byYear[yr].profitSpot += t.pnlPct;
        byMonth[mo].profitSpot += t.pnlPct;
      } else {
        grossLossSpotPct += t.pnlPct;
        byYear[yr].lossSpot += t.pnlPct;
        byMonth[mo].lossSpot += t.pnlPct;
      }
    }

    const avgMarginCap = marginCapCount > 0 ? marginCapSum / marginCapCount : 0;
    const profitVal = (data.totalProfitValue ?? 0) * lotsPerTrade;
    const lossVal = (data.totalLossValue ?? 0) * lotsPerTrade;
    const netVal = (data.netPnlValue ?? (profitVal - lossVal) / lotsPerTrade) * lotsPerTrade;
    const avgWinVal = (data.avgWinValue ?? 0) * lotsPerTrade;
    const avgLossVal = (data.avgLossValue ?? 0) * lotsPerTrade;
    const maxDdVal = (data.maxDrawdownValue ?? 0) * lotsPerTrade;

    return {
      avgMarginCap,
      profitMarginPct: avgMarginCap > 0 ? (profitVal / avgMarginCap) * 100 : 0,
      lossMarginPct: avgMarginCap > 0 ? -(lossVal / avgMarginCap) * 100 : 0,
      netMarginPct: avgMarginCap > 0 ? (netVal / avgMarginCap) * 100 : 0,
      avgWinMarginPct: avgMarginCap > 0 ? (avgWinVal / avgMarginCap) * 100 : 0,
      avgLossMarginPct: avgMarginCap > 0 ? -(avgLossVal / avgMarginCap) * 100 : 0,
      maxDdMarginPct: avgMarginCap > 0 ? (maxDdVal / avgMarginCap) * 100 : 0,
      grossProfitSpotPct,
      grossLossSpotPct,
      byYear,
      byMonth,
    };
  }, [data, lotsPerTrade]);

  const exportCsv = () => {
    if (!data || data.trades.length === 0) return;
    const headers = [
      'Date',
      'Symbol',
      'Mode',
      'Entry Time',
      'Entry Price',
      'VWAP',
      'VWAP Angle (deg)',
      'Nearest Pivot',
      'Stop Loss',
      'Target Price (1:3)',
      'T1 (1:1)',
      'T2 (1:2)',
      'T3 (1:3)',
      '2.5R TSL',
      'Exit Time',
      'Exit Price',
      'Lot Size',
      'Lots',
      'Margin Capital 20% (INR)',
      'Spot Return %',
      'Margin ROI %',
      'Target Spot %',
      'SL Spot %',
      'P&L (INR)',
      'Exit Reason',
    ];
    const rows = data.trades.map((t) => {
      const m = computeTradeCapitalMetrics(t, lotsPerTrade);
      return [
        t.date,
        t.symbol,
        t.mode.toUpperCase(),
        t.entryTime,
        t.entryPrice.toFixed(2),
        t.vwapAtEntry.toFixed(2),
        t.vwapAngleDeg.toFixed(1),
        t.pivotRef,
        t.stopLossPrice !== undefined ? t.stopLossPrice.toFixed(2) : '',
        t.targetPrice.toFixed(2),
        t.target1Price !== undefined ? t.target1Price.toFixed(2) : '',
        t.target2Price !== undefined ? t.target2Price.toFixed(2) : '',
        t.target3Price !== undefined ? t.target3Price.toFixed(2) : '',
        t.tsl25Price !== undefined ? t.tsl25Price.toFixed(2) : '',
        t.exitTime,
        t.exitPrice.toFixed(2),
        String(t.lotSize ?? ''),
        String(lotsPerTrade),
        m.marginCapital.toFixed(2),
        t.pnlPct.toFixed(2),
        m.marginRoiPct.toFixed(2),
        m.targetSpotPct.toFixed(2),
        m.slSpotPct !== null ? m.slSpotPct.toFixed(2) : '',
        m.tradePnl.toFixed(2),
        t.exitReason,
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nse_1y_backtest_${data.mode}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-5 sm:gap-6 items-start">
        <aside className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {strategy === 'bearish_futures' ? '1-Year 15m Backtest' : '1-Year 1H Backtest'}
            </h2>
            <button
              type="button"
              onClick={() => setMobileConfigOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {mobileConfigOpen ? 'Hide' : 'Config'}
              {mobileConfigOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className={`${mobileConfigOpen ? 'block' : 'hidden'} lg:block p-4 sm:p-5 space-y-5`}>
          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Scanner Strategy</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => {
                  setStrategy('fno_scanner');
                  setData(null);
                }}
                className={`py-2 min-h-[38px] text-xs font-medium rounded transition-colors cursor-pointer ${
                  strategy === 'fno_scanner'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                F&amp;O 1H Scanner
              </button>
              <button
                type="button"
                onClick={() => {
                  setStrategy('bearish_futures');
                  setMode('bearish');
                  setData(null);
                }}
                className={`py-2 min-h-[38px] text-xs font-medium rounded transition-colors cursor-pointer ${
                  strategy === 'bearish_futures'
                    ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Bearish Futures
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {strategy === 'bearish_futures'
              ? 'Tests Daily/Weekly EMA(4) < EMA(7), prior Day Low & Close breakdown, and post-09:30 Spot 1st 15-min (09:15–09:30) Low break. Stop Loss is 1st 15-min High with 1:3 Targets & TSL (T1→Entry, T2→T1, T3→2.5R).'
              : 'Finds the first 09:15–14:15 1H signal passing all 14 Daily + 1H rules, enters on post-signal VWAP pullback with 45° slope, and exits on Fib Pivot targets or side-safe VWAP/Support SL.'}
          </p>

          {strategy === 'fno_scanner' && (
            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Strategy Direction</div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                <button
                  type="button"
                  onClick={() => setMode('bullish')}
                  className={`py-2 min-h-[38px] text-xs font-medium rounded transition-colors cursor-pointer ${
                    mode === 'bullish' ? 'bg-white dark:bg-slate-900 text-green-700 dark:text-emerald-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Bullish
                </button>
                <button
                  type="button"
                  onClick={() => setMode('bearish')}
                  className={`py-2 min-h-[38px] text-xs font-medium rounded transition-colors cursor-pointer ${
                    mode === 'bearish' ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Bearish
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="bt-universe"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Futures Basket
            </label>
            <select
              id="bt-universe"
              value={universe}
              onChange={(e) => setUniverse(e.target.value as UniverseId)}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="nifty50_fno">Nifty 50 &amp; Index Futures (Fastest)</option>
              <option value="bank_fin_fno">Banking &amp; Fin F&amp;O</option>
              <option value="custom">Custom Watchlist</option>
              <option value="all_nse_fno">Full NSE Futures (180+)</option>
            </select>
          </div>

          {universe === 'custom' && (
            <div>
              <label
                htmlFor="bt-custom"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                NSE Symbols
              </label>
              <textarea
                id="bt-custom"
                rows={3}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="bt-lots"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Position Size (NSE Lots)
              </label>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                1 Lot = NSE F&amp;O Qty
              </span>
            </div>
            <input
              id="bt-lots"
              type="number"
              min={1}
              max={100}
              step={1}
              value={lotsPerTrade}
              onChange={(e) => setLotsPerTrade(Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1))))}
              className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {strategy === 'bearish_futures' ? (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="bt-min-close"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Min Close (₹)
                  </label>
                  <input
                    id="bt-min-close"
                    type="number"
                    min={1}
                    step={10}
                    value={minClose}
                    onChange={(e) => setMinClose(Math.max(1, Number(e.target.value) || 100))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bt-min-vol"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Min Daily Vol
                  </label>
                  <input
                    id="bt-min-vol"
                    type="number"
                    min={0}
                    step={50000}
                    value={minVolume}
                    onChange={(e) => setMinVolume(Math.max(0, Number(e.target.value) || 500000))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 p-3 text-[11px] space-y-1 text-slate-700 dark:text-slate-300">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  15m Breakout SL &amp; 1:3 TSL Rules
                </div>
                <div>• Entry: Post-09:30 1st 15m Low break</div>
                <div>• SL: 1st 15m (09:15–09:30) Candle High</div>
                <div>• T1 (1:1) hit &rarr; Move SL to Entry</div>
                <div>• T2 (1:2) met &rarr; Move SL to Target 1</div>
                <div>• T3 (1:3) hit &rarr; Move SL to 2.5R</div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireMove150}
                  onChange={(e) => setRequireMove150(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-red-600 focus:ring-red-600"
                />
                Require Stock Move &le; -1.50% (Entry Filter)
              </label>

              <button
                type="button"
                onClick={() => void runBacktest()}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-medium bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {loading ? 'Running 1Y Backtest...' : 'Run 1-Year Bearish Backtest'}
              </button>
            </div>
          ) : (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireVwapAngle}
                  onChange={(e) => setRequireVwapAngle(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                Require 45° VWAP Angle ({mode === 'bullish' ? '>= +45°' : '<= -45°'})
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireVwapTouch}
                  onChange={(e) => setRequireVwapTouch(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                Require 1H Candle VWAP Touch
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireMove150}
                  onChange={(e) => setRequireMove150(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                Require Stock Move {mode === 'bullish' ? '≥ +1.50%' : '≤ -1.50%'}
              </label>

              <button
                type="button"
                onClick={() => void runBacktest()}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {loading ? 'Running 1Y Backtest...' : 'Run 1-Year Backtest'}
              </button>
            </div>
          )}
          </div>
        </aside>

        <section className="space-y-5 min-w-0">
          {error && (
            <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded-lg px-4 py-3 text-sm shadow-sm">
              {error}
            </div>
          )}

          {!data && !loading && (
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  {strategy === 'bearish_futures'
                    ? 'Bearish Futures 1-Year Strategy Backtester'
                    : 'F&O 1H Scanner 1-Year Strategy Backtester'}
                </h2>
                <button
                  type="button"
                  onClick={() => void runBacktest()}
                  className={`inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-medium text-white rounded-md cursor-pointer ${
                    strategy === 'bearish_futures'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {strategy === 'bearish_futures' ? 'Run 1-Year Bearish Backtest' : 'Run 1-Year Backtest'}
                </button>
              </div>
              <div className="p-6 space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
                {strategy === 'bearish_futures'
                  ? 'Simulates the last 1 year (365 calendar days) of 15-minute NSE bars for Bearish Futures: Daily & Weekly EMA(4) < EMA(7), Daily Low & Close below prior day, entry when Spot breaks below the 1st 15-min (09:15–09:30) Low, SL at 1st 15-min High, and 1:3 Target with TSL (T1→Entry, T2→T1, T3→2.5R).'
                  : 'Simulates the last 1 year (365 calendar days) of 1-hour NSE bars across your selected basket. On each session, it detects the first 09:15–14:15 candle passing all 14 screener conditions, waits for the subsequent 1H VWAP pullback with 45° slope, and logs Fib Pivot target or side-safe VWAP/Support SL exits.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Note: Results measure underlying Spot equity return percentages and NSE lot P&amp;L across ~250 NSE trading sessions.
              </p>
              </div>
            </div>
          )}

          {loading && (
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-8 text-sm text-slate-600 dark:text-slate-400">
              {strategy === 'bearish_futures'
                ? 'Evaluating 1 year (365 days) of 15-minute bars: EMA(4)<EMA(7), prior Day Low breaks, 1st 15m Low entries, 1st 15m High SL & 1:3 TSL exits...'
                : 'Evaluating 1 year (365 days) of 1-hour bars, 14 rules, VWAP slope angles, and Fibonacci Pivot exits...'}
            </div>
          )}

          {data && !loading && (
            <>
              {(() => {
                const profitVal = (data.totalProfitValue ?? 0) * lotsPerTrade;
                const lossVal = (data.totalLossValue ?? 0) * lotsPerTrade;
                const netVal = (data.netPnlValue ?? (profitVal - lossVal) / lotsPerTrade) * lotsPerTrade;
                const maxDdVal = (data.maxDrawdownValue ?? 0) * lotsPerTrade;
                const avgWinVal = (data.avgWinValue ?? 0) * lotsPerTrade;
                const avgLossVal = (data.avgLossValue ?? 0) * lotsPerTrade;
                const yearlyRows = data.yearlyBreakdown ?? [];
                const monthlyRows = data.monthlyBreakdown ?? [];
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Net Profit &amp; Loss ({lotsPerTrade} Lot{lotsPerTrade > 1 ? 's' : ''})
                        </div>
                        <div className="flex flex-wrap items-baseline gap-2 mt-1">
                          <span
                            className={`text-2xl font-bold font-mono tabular-nums ${
                              netVal >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {formatInrSigned(netVal)}
                          </span>
                          {capitalAnalytics && capitalAnalytics.avgMarginCap > 0 && (
                            <span
                              className={`text-sm font-bold font-mono tabular-nums ${
                                capitalAnalytics.netMarginPct >= 0
                                  ? 'text-green-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              ({capitalAnalytics.netMarginPct >= 0 ? '+' : ''}
                              {capitalAnalytics.netMarginPct.toFixed(1)}% Cap)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          {data.totalReturnPct >= 0 ? '+' : ''}
                          {data.totalReturnPct.toFixed(2)}% Spot · Avg 20% Cap ₹
                          {Math.round(capitalAnalytics?.avgMarginCap ?? 0).toLocaleString('en-IN')}
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Total Profit ({data.wins} Wins)
                        </div>
                        <div className="flex flex-wrap items-baseline gap-2 mt-1">
                          <span className="text-2xl font-bold font-mono tabular-nums text-green-700 dark:text-emerald-400">
                            +{formatInrAbs(profitVal)}
                          </span>
                          {capitalAnalytics && capitalAnalytics.avgMarginCap > 0 && (
                            <span className="text-sm font-bold font-mono tabular-nums text-green-700 dark:text-emerald-400">
                              (+{capitalAnalytics.profitMarginPct.toFixed(1)}% Cap)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          +{capitalAnalytics?.grossProfitSpotPct.toFixed(2) ?? '0.00'}% Spot · Avg Win +
                          {formatInrAbs(avgWinVal)} (+{capitalAnalytics?.avgWinMarginPct.toFixed(1) ?? '0.0'}% Cap)
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Total Loss ({data.losses} Losses)
                        </div>
                        <div className="flex flex-wrap items-baseline gap-2 mt-1">
                          <span className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                            -{formatInrAbs(lossVal)}
                          </span>
                          {capitalAnalytics && capitalAnalytics.avgMarginCap > 0 && (
                            <span className="text-sm font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                              ({capitalAnalytics.lossMarginPct.toFixed(1)}% Cap)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          {capitalAnalytics?.grossLossSpotPct.toFixed(2) ?? '0.00'}% Spot · Avg Loss -
                          {formatInrAbs(avgLossVal)} ({capitalAnalytics?.avgLossMarginPct.toFixed(1) ?? '0.0'}% Cap)
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                      <div className="p-4">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Total Trades (1Y)</div>
                        <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                          {data.totalTrades}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {data.wins} Wins · {data.losses} Losses
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
                        <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                          {data.winRatePct.toFixed(1)}%
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {data.strategy === 'bearish_futures' ? '15-Min 1:3 TSL NSE Futures' : '1-Hour NSE Futures Basis'}
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</div>
                        <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                          {data.profitFactor.toFixed(2)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          Gross Win / Gross Loss
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</div>
                        <div className="text-xl font-semibold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">
                          -{formatInrAbs(maxDdVal)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          -{data.maxDrawdownPct.toFixed(2)}% Spot · -{capitalAnalytics?.maxDdMarginPct.toFixed(1) ?? '0.0'}% Cap
                        </div>
                      </div>
                    </div>

                    {yearlyRows.length > 0 && (
                      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                            Yearly Profit &amp; Loss ({lotsPerTrade} Lot{lotsPerTrade > 1 ? 's' : ''})
                          </h3>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            1Y Total: {formatInrSigned(netVal)} (
                            {(capitalAnalytics?.netMarginPct ?? 0) >= 0 ? '+' : ''}
                            {(capitalAnalytics?.netMarginPct ?? 0).toFixed(1)}% Cap)
                          </span>
                        </div>

                        {/* Mobile Yearly Cards */}
                        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                          {yearlyRows.map((yr) => {
                            const yProfit = yr.profitValue * lotsPerTrade;
                            const yLoss = yr.lossValue * lotsPerTrade;
                            const yNet = yr.netPnlValue * lotsPerTrade;
                            const yStats = capitalAnalytics?.byYear[yr.label];
                            const yCap =
                              yStats && yStats.marginCnt > 0
                                ? yStats.marginSum / yStats.marginCnt
                                : capitalAnalytics?.avgMarginCap ?? 0;
                            const yProfitCapPct = yCap > 0 ? (yProfit / yCap) * 100 : 0;
                            const yLossCapPct = yCap > 0 ? -(yLoss / yCap) * 100 : 0;
                            const yNetCapPct = yCap > 0 ? (yNet / yCap) * 100 : 0;
                            return (
                              <div key={`m-yr-${yr.year ?? yr.label}`} className="p-3.5 space-y-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <span className="font-bold font-mono text-sm text-slate-900 dark:text-slate-100">
                                      {yr.label}
                                    </span>
                                    <span className="ml-2 font-mono text-slate-500 dark:text-slate-400">
                                      {yr.trades}T ({yr.wins}W/{yr.losses}L · {yr.winRatePct.toFixed(0)}%)
                                    </span>
                                  </div>
                                  <div
                                    className={`text-right font-mono tabular-nums font-bold ${
                                      yNet >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                    }`}
                                  >
                                    <div>{formatInrSigned(yNet)}</div>
                                    <div className="text-[11px]">
                                      {yNetCapPct >= 0 ? '+' : ''}
                                      {yNetCapPct.toFixed(1)}% Cap ({yr.returnPct >= 0 ? '+' : ''}
                                      {yr.returnPct.toFixed(2)}% Spot)
                                    </div>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800/60 p-2 rounded border border-slate-200/80 dark:border-slate-700/80">
                                  <div>
                                    <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Gross Profit</div>
                                    <div className="font-semibold text-green-700 dark:text-emerald-400">
                                      +{formatInrAbs(yProfit)} (+{yProfitCapPct.toFixed(1)}%)
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Gross Loss</div>
                                    <div className="font-semibold text-red-700 dark:text-red-400">
                                      -{formatInrAbs(yLoss)} ({yLossCapPct.toFixed(1)}%)
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3">Year</th>
                                <th className="py-2 px-3 text-right">Trades</th>
                                <th className="py-2 px-3 text-right">Wins / Losses</th>
                                <th className="py-2 px-3 text-right">Win %</th>
                                <th className="py-2 px-3 text-right">Spot %</th>
                                <th className="py-2 px-3 text-right">Gross Profit (₹ / %)</th>
                                <th className="py-2 px-3 text-right">Gross Loss (₹ / %)</th>
                                <th className="py-2 px-3 text-right">Net P&amp;L (₹ / % Cap)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                              {yearlyRows.map((yr) => {
                                const yProfit = yr.profitValue * lotsPerTrade;
                                const yLoss = yr.lossValue * lotsPerTrade;
                                const yNet = yr.netPnlValue * lotsPerTrade;
                                const yStats = capitalAnalytics?.byYear[yr.label];
                                const yCap =
                                  yStats && yStats.marginCnt > 0
                                    ? yStats.marginSum / yStats.marginCnt
                                    : capitalAnalytics?.avgMarginCap ?? 0;
                                const yProfitCapPct = yCap > 0 ? (yProfit / yCap) * 100 : 0;
                                const yLossCapPct = yCap > 0 ? -(yLoss / yCap) * 100 : 0;
                                const yNetCapPct = yCap > 0 ? (yNet / yCap) * 100 : 0;
                                return (
                                  <tr key={yr.year ?? yr.label} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                                    <td className="py-2 px-3 font-semibold font-mono text-slate-900 dark:text-slate-100">
                                      {yr.label}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {yr.trades}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                      {yr.wins}W / {yr.losses}L
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {yr.winRatePct.toFixed(1)}%
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right font-mono tabular-nums ${
                                        yr.returnPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      {yr.returnPct >= 0 ? '+' : ''}
                                      {yr.returnPct.toFixed(2)}%
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-green-700 dark:text-emerald-400">
                                      <div>+{formatInrAbs(yProfit)}</div>
                                      <div className="text-[10px]">+{yProfitCapPct.toFixed(1)}% Cap</div>
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                                      <div>-{formatInrAbs(yLoss)}</div>
                                      <div className="text-[10px]">{yLossCapPct.toFixed(1)}% Cap</div>
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                                        yNet >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      <div>{formatInrSigned(yNet)}</div>
                                      <div className="text-[10px] font-semibold">
                                        {yNetCapPct >= 0 ? '+' : ''}
                                        {yNetCapPct.toFixed(1)}% Cap
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-slate-50/90 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 font-semibold">
                                <td className="py-2 px-3 text-slate-900 dark:text-slate-100">1-Year Total</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                  {data.totalTrades}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                  {data.wins}W / {data.losses}L
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                  {data.winRatePct.toFixed(1)}%
                                </td>
                                <td
                                  className={`py-2 px-3 text-right font-mono tabular-nums ${
                                    data.totalReturnPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                  }`}
                                >
                                  {data.totalReturnPct >= 0 ? '+' : ''}
                                  {data.totalReturnPct.toFixed(2)}%
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-green-700 dark:text-emerald-400">
                                  <div>+{formatInrAbs(profitVal)}</div>
                                  <div className="text-[10px]">+{capitalAnalytics?.profitMarginPct.toFixed(1) ?? '0.0'}% Cap</div>
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                                  <div>-{formatInrAbs(lossVal)}</div>
                                  <div className="text-[10px]">{capitalAnalytics?.lossMarginPct.toFixed(1) ?? '0.0'}% Cap</div>
                                </td>
                                <td
                                  className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                                    netVal >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                  }`}
                                >
                                  <div>{formatInrSigned(netVal)}</div>
                                  <div className="text-[10px]">
                                    {(capitalAnalytics?.netMarginPct ?? 0) >= 0 ? '+' : ''}
                                    {(capitalAnalytics?.netMarginPct ?? 0).toFixed(1)}% Cap
                                  </div>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {monthlyRows.length > 0 && (
                      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                            Monthly-wise Profit &amp; Loss ({monthlyRows.length} Months)
                          </h3>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {monthlyRows.filter((m) => m.netPnlValue > 0).length} Green ·{' '}
                            {monthlyRows.filter((m) => m.netPnlValue < 0).length} Red Months
                          </span>
                        </div>

                        {/* Mobile Monthly Cards */}
                        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                          {monthlyRows.map((m) => {
                            const mProfit = m.profitValue * lotsPerTrade;
                            const mLoss = m.lossValue * lotsPerTrade;
                            const mNet = m.netPnlValue * lotsPerTrade;
                            const mStats = m.month ? capitalAnalytics?.byMonth[m.month] : undefined;
                            const mCap =
                              mStats && mStats.marginCnt > 0
                                ? mStats.marginSum / mStats.marginCnt
                                : capitalAnalytics?.avgMarginCap ?? 0;
                            const mProfitCapPct = mCap > 0 ? (mProfit / mCap) * 100 : 0;
                            const mLossCapPct = mCap > 0 ? -(mLoss / mCap) * 100 : 0;
                            const mNetCapPct = mCap > 0 ? (mNet / mCap) * 100 : 0;
                            return (
                              <div key={`m-mo-${m.month ?? m.label}`} className="p-3.5 space-y-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">{m.label}</div>
                                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {m.trades}T · {m.wins}W / {m.losses}L · {m.winRatePct.toFixed(0)}% Win
                                    </div>
                                  </div>
                                  <div
                                    className={`text-right font-mono tabular-nums font-bold ${
                                      mNet >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                    }`}
                                  >
                                    <div>{formatInrSigned(mNet)}</div>
                                    <div className="text-[11px]">
                                      {mNetCapPct >= 0 ? '+' : ''}
                                      {mNetCapPct.toFixed(1)}% Cap ({m.returnPct >= 0 ? '+' : ''}
                                      {m.returnPct.toFixed(2)}% Spot)
                                    </div>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800/60 p-2 rounded border border-slate-200/80 dark:border-slate-700/80">
                                  <div className="text-green-700 dark:text-emerald-400 font-semibold">
                                    Profit: +{formatInrAbs(mProfit)} (+{mProfitCapPct.toFixed(1)}%)
                                  </div>
                                  <div className="text-right text-red-700 dark:text-red-400 font-semibold">
                                    Loss: -{formatInrAbs(mLoss)} ({mLossCapPct.toFixed(1)}%)
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3">Month</th>
                                <th className="py-2 px-3 text-right">Trades</th>
                                <th className="py-2 px-3 text-right">W / L</th>
                                <th className="py-2 px-3 text-right">Win %</th>
                                <th className="py-2 px-3 text-right">Spot %</th>
                                <th className="py-2 px-3 text-right">Total Profit (₹ / %)</th>
                                <th className="py-2 px-3 text-right">Total Loss (₹ / %)</th>
                                <th className="py-2 px-3 text-right">Net P&amp;L (₹ / % Cap)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                              {monthlyRows.map((m) => {
                                const mProfit = m.profitValue * lotsPerTrade;
                                const mLoss = m.lossValue * lotsPerTrade;
                                const mNet = m.netPnlValue * lotsPerTrade;
                                const mStats = m.month ? capitalAnalytics?.byMonth[m.month] : undefined;
                                const mCap =
                                  mStats && mStats.marginCnt > 0
                                    ? mStats.marginSum / mStats.marginCnt
                                    : capitalAnalytics?.avgMarginCap ?? 0;
                                const mProfitCapPct = mCap > 0 ? (mProfit / mCap) * 100 : 0;
                                const mLossCapPct = mCap > 0 ? -(mLoss / mCap) * 100 : 0;
                                const mNetCapPct = mCap > 0 ? (mNet / mCap) * 100 : 0;
                                return (
                                  <tr key={m.month ?? m.label} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                      {m.label}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {m.trades}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                      {m.wins} / {m.losses}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {m.winRatePct.toFixed(1)}%
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right font-mono tabular-nums ${
                                        m.returnPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      {m.returnPct >= 0 ? '+' : ''}
                                      {m.returnPct.toFixed(2)}%
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-green-700 dark:text-emerald-400">
                                      <div>+{formatInrAbs(mProfit)}</div>
                                      <div className="text-[10px]">+{mProfitCapPct.toFixed(1)}% Cap</div>
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                                      <div>-{formatInrAbs(mLoss)}</div>
                                      <div className="text-[10px]">{mLossCapPct.toFixed(1)}% Cap</div>
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                                        mNet >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      <div>{formatInrSigned(mNet)}</div>
                                      <div className="text-[10px]">
                                        {mNetCapPct >= 0 ? '+' : ''}
                                        {mNetCapPct.toFixed(1)}% Cap
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    {data.windowNote} · Completed in {(data.durationMs / 1000).toFixed(2)}s
                  </div>
                  <button
                    type="button"
                    onClick={exportCsv}
                    disabled={data.trades.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>

                {data.trades.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No trades matched all conditions over the last 1 year. Try disabling VWAP touch or switching baskets.
                  </div>
                ) : (
                  <>
                  {/* Mobile Trade Cards */}
                  <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                    {data.trades.map((t, idx) => {
                      const m = computeTradeCapitalMetrics(t, lotsPerTrade);
                      return (
                        <div key={`m-bt-${t.date}-${t.symbol}-${idx}`} className="p-3.5 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{t.symbol}</div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {t.date} · {t.entryTime} &rarr; {t.exitTime}
                                {m.qtyTotal > 0 ? ` · Qty ${m.qtyTotal}` : ''}
                              </div>
                            </div>
                            <div
                              className={`text-right font-mono tabular-nums font-bold ${
                                m.tradePnl >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              <div>{formatInrSigned(m.tradePnl)}</div>
                              <div className="text-[11px]">
                                {m.marginRoiPct >= 0 ? '+' : ''}
                                {m.marginRoiPct.toFixed(1)}% Cap ({t.pnlPct >= 0 ? '+' : ''}
                                {t.pnlPct.toFixed(2)}% Spot)
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800/60 p-2 rounded border border-slate-200/80 dark:border-slate-700/80">
                            <div>
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Entry / Exit</div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                ₹{t.entryPrice.toFixed(1)} &rarr; ₹{t.exitPrice.toFixed(1)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Target %</div>
                              <div className="font-semibold text-green-700 dark:text-emerald-400">
                                +{m.targetMarginPct.toFixed(1)}% Cap
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                (+{m.targetSpotPct.toFixed(2)}% Spot)
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">SL Risk %</div>
                              <div className="font-semibold text-red-700 dark:text-red-400">
                                {m.slMarginPct !== null ? `-${m.slMarginPct.toFixed(1)}% Cap` : 'VWAP SL'}
                              </div>
                              {m.slSpotPct !== null && (
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  (-{m.slSpotPct.toFixed(2)}% Spot)
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">
                            {t.exitReason} · {t.pivotRef}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Stock</th>
                          <th className="py-2.5 px-3">Entry Time</th>
                          <th className="py-2.5 px-3 text-right">Entry (₹)</th>
                          <th className="py-2.5 px-3 text-right">VWAP (₹)</th>
                          <th className="py-2.5 px-3 text-right">Angle</th>
                          <th className="py-2.5 px-3">
                            {data.strategy === 'bearish_futures' ? '15m High SL & 1:3 Target %' : 'Pivot / Target %'}
                          </th>
                          <th className="py-2.5 px-3">Exit</th>
                          <th className="py-2.5 px-3 text-right">P&amp;L (₹ / Lot)</th>
                          <th className="py-2.5 px-3 text-right">Cap ROI % / Spot %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {data.trades.map((t, idx) => {
                          const m = computeTradeCapitalMetrics(t, lotsPerTrade);
                          return (
                            <tr key={`${t.date}-${t.symbol}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {t.date}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                                <div>{t.symbol}</div>
                                {m.qtyTotal > 0 && (
                                  <div className="text-[10px] font-mono font-normal text-slate-400 dark:text-slate-500">
                                    Qty {m.qtyTotal} · Cap ₹{Math.round(m.marginCapital).toLocaleString('en-IN')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {t.entryTime}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {t.entryPrice.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                                {t.vwapAtEntry.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                                {t.vwapAngleDeg >= 0 ? '+' : ''}
                                {t.vwapAngleDeg.toFixed(1)}°
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                <div>{t.pivotRef}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {data.strategy === 'bearish_futures' && t.stopLossPrice !== undefined ? (
                                    <>
                                      <span className="text-red-700 dark:text-red-400">
                                        SL ₹{t.stopLossPrice.toFixed(1)} (-{m.slMarginPct?.toFixed(1) ?? '0.0'}%)
                                      </span>
                                      {' · '}
                                      <span className="text-green-700 dark:text-emerald-400">
                                        1:3 ₹{(t.target3Price ?? t.targetPrice).toFixed(1)} (+{m.targetMarginPct.toFixed(1)}%)
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-green-700 dark:text-emerald-400">
                                      Tgt ₹{t.targetPrice.toFixed(1)} (+{m.targetMarginPct.toFixed(1)}% Cap / +{m.targetSpotPct.toFixed(2)}% Spot)
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                                <div>{t.exitReason}</div>
                                <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                                  {t.exitTime} @ ₹{t.exitPrice.toFixed(2)}
                                </div>
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  m.tradePnl >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {formatInrSigned(m.tradePnl)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  t.pnlPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                <div>
                                  {m.marginRoiPct >= 0 ? '+' : ''}
                                  {m.marginRoiPct.toFixed(1)}% Cap
                                </div>
                                <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                  {t.pnlPct >= 0 ? '+' : ''}
                                  {t.pnlPct.toFixed(2)}% Spot
                                </div>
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
            </>
          )}
        </section>
      </div>
    </div>
  );
}
