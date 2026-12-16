import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { JournalEntry, JournalPrefill, ScanMode } from '../types/scanner';
import { CopySymbolButton } from './CopySymbolButton';

interface OptionJournalViewProps {
  prefill: JournalPrefill | null;
  onClearPrefill: () => void;
}

type JournalFilter = 'all' | 'open' | 'closed' | 'CE' | 'PE';

interface LiveOptionQuote {
  ltp: number;
  spotLtp: number | null;
  priceSource: string;
  expiryDate?: string | null;
}

const FIVE_MIN_SECONDS = 300;
const JOURNAL_BACKUP_KEY = 'nse_option_journal_backup_v1';

function readJournalBackup(): JournalEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(JOURNAL_BACKUP_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

function writeJournalBackup(entries: JournalEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(JOURNAL_BACKUP_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage errors
  }
}

const EXIT_REASON_OPTIONS = [
  'Target Hit (Fib Pivot)',
  'Spot Closed Below VWAP / Pivot',
  'Spot Closed Above VWAP / Pivot',
  'Option 1st Candle Low Hit',
  'End of Day Exit',
  'Manual Exit',
];

function formatCountdown(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export function OptionJournalView({ prefill, onClearPrefill }: OptionJournalViewProps) {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<JournalFilter>('all');

  const [livePrices, setLivePrices] = useState<Record<string, LiveOptionQuote>>({});
  const [refreshingPnl, setRefreshingPnl] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [nextRefreshSec, setNextRefreshSec] = useState<number>(FIVE_MIN_SECONDS);

  const [symbol, setSymbol] = useState<string>('');
  const [optionContract, setOptionContract] = useState<string>('');
  const [optionType, setOptionType] = useState<'CE' | 'PE'>('CE');
  const [bias, setBias] = useState<ScanMode>('bullish');
  const [tradeDate, setTradeDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [entryTime, setEntryTime] = useState<string>('10:15');
  const [spotEntry, setSpotEntry] = useState<string>('');
  const [vwapRef, setVwapRef] = useState<string>('');
  const [pivotRef, setPivotRef] = useState<string>('');
  const [optionEntry, setOptionEntry] = useState<string>('');
  const [optionFirstLowSl, setOptionFirstLowSl] = useState<string>('');
  const [optionTarget, setOptionTarget] = useState<string>('');
  const [optionExit, setOptionExit] = useState<string>('');
  const [qty, setQty] = useState<string>('250');
  const [exitReason, setExitReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingPrice, setClosingPrice] = useState<string>('');
  const [closingReason, setClosingReason] = useState<string>(EXIT_REASON_OPTIONS[0]);

  const entriesRef = useRef<JournalEntry[]>(entries);
  entriesRef.current = entries;

  const fetchLiveOpenPnl = useCallback(async (targetEntries?: JournalEntry[], forceRefresh = false) => {
    const source = targetEntries ?? entriesRef.current;
    const openTrades = source.filter((e) => e.status === 'OPEN');
    if (openTrades.length === 0) {
      setLivePrices({});
      setNextRefreshSec(FIVE_MIN_SECONDS);
      return;
    }
    setRefreshingPnl(true);
    try {
      const res = await fetch('/api/journal/live-prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forceRefresh,
          items: openTrades.map((t) => ({
            id: t.id,
            symbol: t.symbol,
            optionContract: t.optionContract,
            optionType: t.optionType,
            bias: t.bias,
          })),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.prices && typeof data.prices === 'object') {
          setLivePrices(data.prices as Record<string, LiveOptionQuote>);
        }
        setLastRefreshedAt(
          typeof data?.refreshedAt === 'string'
            ? data.refreshedAt
            : new Date().toLocaleTimeString()
        );
      }
    } catch {
      // ignore transient poll error
    } finally {
      setRefreshingPnl(false);
      setNextRefreshSec(FIVE_MIN_SECONDS);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/journal')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const serverList: JournalEntry[] = Array.isArray(data.entries) ? data.entries : [];
        let list = serverList;
        if (data?.ephemeral) {
          const backup = readJournalBackup();
          if (serverList.length === 0 && backup.length > 0) {
            list = backup;
          } else {
            const byId = new Map<string, JournalEntry>();
            for (const item of serverList) byId.set(item.id, item);
            for (const item of backup) {
              if (!byId.has(item.id)) byId.set(item.id, item);
            }
            list = Array.from(byId.values()).sort((a, b) =>
              String(b.createdAt).localeCompare(String(a.createdAt))
            );
            writeJournalBackup(list);
          }
        } else {
          writeJournalBackup(list);
        }
        setEntries(list);
        setLoading(false);
        if (list.some((e) => e.status === 'OPEN')) {
          void fetchLiveOpenPnl(list, false);
        }
      })
      .catch(() => {
        if (!active) return;
        const backup = readJournalBackup();
        setEntries(backup);
        setLoading(false);
        if (backup.some((e) => e.status === 'OPEN')) {
          void fetchLiveOpenPnl(backup, false);
        }
      });
    return () => {
      active = false;
    };
  }, [fetchLiveOpenPnl]);

  const hasOpenTrades = useMemo(
    () => entries.some((e) => e.status === 'OPEN'),
    [entries]
  );

  // Automatic 5-minute P&L refresh timer for open journal positions
  useEffect(() => {
    if (!hasOpenTrades) return;
    const timer = window.setInterval(() => {
      setNextRefreshSec((prev) => {
        if (prev <= 1) {
          void fetchLiveOpenPnl(undefined, true);
          return FIVE_MIN_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasOpenTrades, fetchLiveOpenPnl]);

  useEffect(() => {
    if (!prefill) return;
    setSymbol(prefill.symbol);
    setBias(prefill.bias);
    setOptionType(prefill.optionType ?? (prefill.bias === 'bullish' ? 'CE' : 'PE'));
    setSpotEntry(prefill.spotEntry.toFixed(2));
    setVwapRef(prefill.vwapRef.toFixed(2));
    setPivotRef(prefill.pivotRef);
    const roundedStrike = Math.round(prefill.spotEntry / 10) * 10;
    setOptionContract(
      prefill.optionContract ?? `${roundedStrike} ${prefill.bias === 'bullish' ? 'CE' : 'PE'}`
    );
    if (prefill.optionEntry !== undefined) {
      setOptionEntry(prefill.optionEntry.toFixed(2));
    }
    if (prefill.optionFirstLowSl !== undefined) {
      setOptionFirstLowSl(prefill.optionFirstLowSl.toFixed(2));
    }
    if (prefill.optionTarget !== undefined) {
      setOptionTarget(prefill.optionTarget.toFixed(2));
    }
    if (prefill.qty !== undefined && prefill.qty > 0) {
      setQty(String(prefill.qty));
    }
    onClearPrefill();
  }, [prefill, onClearPrefill]);

  const handleAddTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          optionContract,
          optionType,
          bias,
          tradeDate,
          entryTime,
          spotEntry: spotEntry || null,
          vwapRef: vwapRef || null,
          pivotRef,
          optionEntry: Number(optionEntry),
          optionFirstLowSl: optionFirstLowSl || null,
          optionTarget: optionTarget || null,
          optionExit: optionExit || null,
          qty: Number(qty) || 1,
          exitReason,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save trade');
      let nextEntries: JournalEntry[] = data.entries || [];
      if (data?.ephemeral && data?.entry) {
        const prevBackup = readJournalBackup().filter((t) => t.id !== data.entry.id);
        nextEntries = [data.entry as JournalEntry, ...prevBackup];
      }
      setEntries(nextEntries);
      writeJournalBackup(nextEntries);
      if (nextEntries.some((t) => t.status === 'OPEN')) {
        void fetchLiveOpenPnl(nextEntries, false);
      }
      setOptionEntry('');
      setOptionFirstLowSl('');
      setOptionTarget('');
      setOptionExit('');
      setExitReason('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseTrade = async (id: string) => {
    if (!closingPrice) return;
    const closedNum = Number(closingPrice);
    try {
      const res = await fetch(`/api/journal/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          optionExit: closedNum,
          status: 'CLOSED',
          exitReason: closingReason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const nextList: JournalEntry[] = data.ephemeral
          ? entries.map((item) =>
              item.id === id
                ? { ...item, optionExit: closedNum, status: 'CLOSED', exitReason: closingReason }
                : item
            )
          : data.entries || [];
        setEntries(nextList);
        writeJournalBackup(nextList);
        setClosingId(null);
        setClosingPrice('');
      } else if (res.status === 404 && data?.ephemeral) {
        const nextList = entries.map((item) =>
          item.id === id
            ? { ...item, optionExit: closedNum, status: 'CLOSED' as const, exitReason: closingReason }
            : item
        );
        setEntries(nextList);
        writeJournalBackup(nextList);
        setClosingId(null);
        setClosingPrice('');
      }
    } catch {
      // ignore transient error
    }
  };

  const handleDeleteTrade = async (id: string) => {
    try {
      const res = await fetch(`/api/journal/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        const nextList: JournalEntry[] = data.ephemeral
          ? entries.filter((item) => item.id !== id)
          : data.entries || [];
        setEntries(nextList);
        writeJournalBackup(nextList);
      }
    } catch {
      // ignore
    }
  };

  const metrics = useMemo(() => {
    const closed = entries.filter((e) => e.status === 'CLOSED' && e.optionExit !== null);
    const openTrades = entries.filter((e) => e.status === 'OPEN');
    let totalPnl = 0;
    let closedCapital = 0;
    let wins = 0;
    for (const t of closed) {
      const pnl = ((t.optionExit ?? t.optionEntry) - t.optionEntry) * t.qty;
      totalPnl += pnl;
      closedCapital += t.optionEntry * t.qty;
      if (pnl > 0) wins += 1;
    }
    let openPnl = 0;
    let openCapital = 0;
    let openPricedCount = 0;
    for (const t of openTrades) {
      const quote = livePrices[t.id];
      if (quote && Number.isFinite(quote.ltp)) {
        openPnl += (quote.ltp - t.optionEntry) * t.qty;
        openCapital += t.optionEntry * t.qty;
        openPricedCount += 1;
      }
    }
    const winRate = closed.length > 0 ? (wins / closed.length) * 100 : 0;
    const closedRoiPct = closedCapital > 0 ? (totalPnl / closedCapital) * 100 : null;
    const openRoiPct = openCapital > 0 ? (openPnl / openCapital) * 100 : null;
    return {
      total: entries.length,
      openCount: openTrades.length,
      closedCount: closed.length,
      winRate,
      totalPnl,
      closedCapital,
      closedRoiPct,
      openPnl: openPricedCount > 0 ? openPnl : null,
      openCapital,
      openRoiPct,
      openPricedCount,
    };
  }, [entries, livePrices]);

  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (filter === 'open') return e.status === 'OPEN';
      if (filter === 'closed') return e.status === 'CLOSED';
      if (filter === 'CE') return e.optionType === 'CE';
      if (filter === 'PE') return e.optionType === 'PE';
      return true;
    });
  }, [entries, filter]);

  const handleExportCsv = () => {
    if (!filteredEntries.length) return;
    const headers = [
      'Date',
      'Time',
      'Stock',
      'Option',
      'Type',
      'Bias',
      'Spot Entry',
      'VWAP Ref',
      'Pivot Ref',
      'Option Entry',
      '1st Candle Low SL',
      'SL Risk %',
      'Option Target',
      'Target %',
      'Option Exit',
      'Qty',
      'Capital (INR)',
      'P&L (INR)',
      'ROI %',
      'Status',
      'Exit Reason',
      'Notes',
    ];
    const rows = filteredEntries.map((e) => {
      const cap = e.optionEntry * e.qty;
      const pnlNum =
        e.status === 'CLOSED' && e.optionExit !== null
          ? (e.optionExit - e.optionEntry) * e.qty
          : null;
      const roiPct = pnlNum !== null && cap > 0 ? ((pnlNum / cap) * 100).toFixed(2) : '';
      const slPct =
        e.optionFirstLowSl !== null && e.optionEntry > 0
          ? (((e.optionFirstLowSl - e.optionEntry) / e.optionEntry) * 100).toFixed(2)
          : '';
      const tgtPct =
        e.optionTarget !== null && e.optionEntry > 0
          ? (((e.optionTarget - e.optionEntry) / e.optionEntry) * 100).toFixed(2)
          : '';
      return [
        e.tradeDate,
        e.entryTime,
        e.symbol,
        e.optionContract,
        e.optionType,
        e.bias,
        e.spotEntry ?? '',
        e.vwapRef ?? '',
        `"${e.pivotRef}"`,
        e.optionEntry,
        e.optionFirstLowSl ?? '',
        slPct,
        e.optionTarget ?? '',
        tgtPct,
        e.optionExit ?? '',
        e.qty,
        cap.toFixed(2),
        pnlNum !== null ? pnlNum.toFixed(2) : '',
        roiPct,
        e.status,
        `"${e.exitReason}"`,
        `"${e.notes.replace(/"/g, '""')}"`,
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `option_trading_journal_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Logged Trades</div>
          <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
            {metrics.total}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {metrics.openCount} Open · {metrics.closedCount} Closed
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Win Rate</div>
          <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
            {metrics.winRate.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Across closed option trades
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Realized Net P&amp;L</div>
          <div className="flex flex-wrap items-baseline gap-1.5 mt-1">
            <span
              className={`text-xl sm:text-2xl font-semibold font-mono tabular-nums ${
                metrics.totalPnl >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
              }`}
            >
              {metrics.totalPnl >= 0 ? '+' : ''}₹{metrics.totalPnl.toFixed(2)}
            </span>
            {metrics.closedRoiPct !== null && (
              <span
                className={`text-xs font-bold font-mono tabular-nums ${
                  metrics.closedRoiPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                ({metrics.closedRoiPct >= 0 ? '+' : ''}
                {metrics.closedRoiPct.toFixed(1)}%)
              </span>
            )}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {metrics.closedCount} closed
            {metrics.closedCapital > 0
              ? ` · ₹${Math.round(metrics.closedCapital).toLocaleString('en-IN')} Cap`
              : ''}
          </div>
        </div>
        <div className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Open Live P&amp;L
            </span>
            <span className="text-[10px] font-medium text-blue-700 dark:text-blue-400">
              5m auto
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5 mt-1">
            <span
              className={`text-xl sm:text-2xl font-semibold font-mono tabular-nums ${
                metrics.openPnl === null
                  ? 'text-slate-400 dark:text-slate-500'
                  : metrics.openPnl >= 0
                  ? 'text-green-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {metrics.openCount === 0
                ? '₹0.00'
                : metrics.openPnl === null
                ? refreshingPnl
                  ? 'Updating...'
                  : 'Pending'
                : `${metrics.openPnl >= 0 ? '+' : ''}₹${metrics.openPnl.toFixed(2)}`}
            </span>
            {metrics.openRoiPct !== null && (
              <span
                className={`text-xs font-bold font-mono tabular-nums ${
                  metrics.openRoiPct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                ({metrics.openRoiPct >= 0 ? '+' : ''}
                {metrics.openRoiPct.toFixed(1)}%)
              </span>
            )}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {metrics.openCount === 0
              ? 'No open positions'
              : `Next ${formatCountdown(nextRefreshSec)}${
                  lastRefreshedAt ? ` · ${lastRefreshedAt}` : ''
                }`}
          </div>
        </div>
      </div>

      <form
        onSubmit={handleAddTrade}
        className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Log Option Trade</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Record your 10:15 VWAP &amp; Fibonacci Pivot option entry, Option 1st Candle Low stop-loss, and final exit.
            </p>
          </div>
        </div>
        <div className="p-5 space-y-4">

        {error && (
          <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="j-symbol" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Stock Symbol
            </label>
            <input
              id="j-symbol"
              type="text"
              required
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="RELIANCE"
              className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-contract" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Option Strike
            </label>
            <input
              id="j-contract"
              type="text"
              required
              value={optionContract}
              onChange={(e) => setOptionContract(e.target.value)}
              placeholder="1380 CE"
              className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-type" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Option Type
            </label>
            <select
              id="j-type"
              value={optionType}
              onChange={(e) => {
                const t = e.target.value as 'CE' | 'PE';
                setOptionType(t);
                setBias(t === 'CE' ? 'bullish' : 'bearish');
              }}
              className="w-full px-2.5 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="CE">CE (Bullish)</option>
              <option value="PE">PE (Bearish)</option>
            </select>
          </div>

          <div>
            <label htmlFor="j-date" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Trade Date
            </label>
            <input
              id="j-date"
              type="date"
              value={tradeDate}
              onChange={(e) => setTradeDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-time" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Entry Time
            </label>
            <input
              id="j-time"
              type="text"
              value={entryTime}
              onChange={(e) => setEntryTime(e.target.value)}
              placeholder="10:15"
              className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-qty" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Qty / Lot
            </label>
            <input
              id="j-qty"
              type="number"
              min="1"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-opt-entry" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Option Entry (₹)
            </label>
            <input
              id="j-opt-entry"
              type="number"
              step="0.05"
              required
              value={optionEntry}
              onChange={(e) => setOptionEntry(e.target.value)}
              placeholder="28.50"
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-first-low" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              1st Candle Low SL (₹)
            </label>
            <input
              id="j-first-low"
              type="number"
              step="0.05"
              value={optionFirstLowSl}
              onChange={(e) => setOptionFirstLowSl(e.target.value)}
              placeholder="19.00"
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-opt-target" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Option Target (₹)
            </label>
            <input
              id="j-opt-target"
              type="number"
              step="0.05"
              value={optionTarget}
              onChange={(e) => setOptionTarget(e.target.value)}
              placeholder="48.00"
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-opt-exit" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Option Exit (₹ optional)
            </label>
            <input
              id="j-opt-exit"
              type="number"
              step="0.05"
              value={optionExit}
              onChange={(e) => setOptionExit(e.target.value)}
              placeholder="Leave blank if open"
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-spot" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Spot Price (₹)
            </label>
            <input
              id="j-spot"
              type="number"
              step="0.05"
              value={spotEntry}
              onChange={(e) => setSpotEntry(e.target.value)}
              placeholder="1377.50"
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-vwap" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              VWAP / Pivot Ref
            </label>
            <input
              id="j-vwap"
              type="text"
              value={pivotRef ? `${vwapRef ? `VWAP ${vwapRef} · ` : ''}${pivotRef}` : vwapRef}
              onChange={(e) => setPivotRef(e.target.value)}
              placeholder="VWAP + PP"
              className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="j-reason" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Exit Reason
            </label>
            <select
              id="j-reason"
              value={exitReason}
              onChange={(e) => setExitReason(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Open / Pending</option>
              {EXIT_REASON_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Trade note (e.g. 10:15 candle touched VWAP near Fib PP, entered CE)"
            className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[240px] px-3 py-2 min-h-[40px] text-sm sm:text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] w-full sm:w-auto text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Add Option Trade'}
          </button>
        </div>
        </div>
      </form>

      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
        <div className="px-3.5 sm:px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto max-w-full">
            {(
              [
                ['all', 'All Trades'],
                ['open', 'Open'],
                ['closed', 'Closed'],
                ['CE', 'CE (Bullish)'],
                ['PE', 'PE (Bearish)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              P&amp;L will refresh every 5 min
              {hasOpenTrades ? ` (${formatCountdown(nextRefreshSec)})` : ''}
            </span>
            {hasOpenTrades && (
              <button
                type="button"
                onClick={() => void fetchLiveOpenPnl(undefined, true)}
                disabled={refreshingPnl}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingPnl ? 'animate-spin' : ''}`} />
                {refreshingPnl ? 'Refreshing...' : 'Refresh P&L'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredEntries.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Journal CSV
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading option journal...</div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No option trades logged yet. Use the form above or click &ldquo;Log to Option Journal&rdquo; from the Entry &amp; Exit screen.
          </div>
        ) : (
          <>
          {/* Mobile Journal Cards */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {filteredEntries.map((item) => {
              const isClosed = item.status === 'CLOSED' && item.optionExit !== null;
              const quote = !isClosed ? livePrices[item.id] : undefined;
              const pnl = isClosed
                ? ((item.optionExit ?? item.optionEntry) - item.optionEntry) * item.qty
                : quote && Number.isFinite(quote.ltp)
                ? (quote.ltp - item.optionEntry) * item.qty
                : null;
              const capDeployed = item.optionEntry * item.qty;
              const pnlPct =
                pnl !== null && capDeployed > 0 ? (pnl / capDeployed) * 100 : null;
              const slPct =
                item.optionFirstLowSl !== null && item.optionEntry > 0
                  ? ((item.optionFirstLowSl - item.optionEntry) / item.optionEntry) * 100
                  : null;
              const tgtPct =
                item.optionTarget !== null && item.optionEntry > 0
                  ? ((item.optionTarget - item.optionEntry) / item.optionEntry) * 100
                  : null;
              const contractLabel = item.optionContract.toUpperCase().startsWith(item.symbol.toUpperCase())
                ? item.optionContract
                : `${item.symbol} ${item.optionContract}`;

              return (
                <div key={`m-${item.id}`} className="p-4 space-y-2.5 text-xs bg-white dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm font-mono text-slate-900 dark:text-slate-100">
                          {contractLabel}
                        </span>
                        <CopySymbolButton text={contractLabel} />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                        {item.tradeDate} · {item.entryTime} · Qty {item.qty} · Cap ₹{Math.round(capDeployed).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div
                      className={`text-right font-mono tabular-nums font-bold shrink-0 ${
                        pnl === null
                          ? 'text-slate-400 dark:text-slate-500'
                          : pnl >= 0
                          ? 'text-green-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {pnl === null ? (
                        <span className="text-xs font-normal">{refreshingPnl ? 'Updating...' : 'Pending 5m'}</span>
                      ) : (
                        <>
                          <div>
                            {pnl >= 0 ? '+' : ''}₹{pnl.toFixed(2)}
                          </div>
                          {pnlPct !== null && (
                            <div className="text-[11px]">
                              {pnlPct >= 0 ? '+' : ''}
                              {pnlPct.toFixed(1)}% Cap
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded border border-slate-200/80 dark:border-slate-700/80">
                    <div>
                      <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Entry / LTP</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        ₹{item.optionEntry.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-blue-700 dark:text-blue-400">
                        {isClosed
                          ? `Exit ₹${item.optionExit?.toFixed(2)}`
                          : quote
                          ? `LTP ₹${quote.ltp.toFixed(2)}`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Target %</div>
                      <div className="font-semibold text-green-700 dark:text-emerald-400">
                        {item.optionTarget !== null ? `₹${item.optionTarget.toFixed(2)}` : '—'}
                      </div>
                      {tgtPct !== null && (
                        <div className="text-[10px] text-green-700 dark:text-emerald-400">
                          +{tgtPct.toFixed(1)}% Cap
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">SL Risk %</div>
                      <div className="font-semibold text-red-700 dark:text-red-400">
                        {item.optionFirstLowSl !== null ? `₹${item.optionFirstLowSl.toFixed(2)}` : '—'}
                      </div>
                      {slPct !== null && (
                        <div className="text-[10px] text-red-700 dark:text-red-400">
                          {slPct.toFixed(1)}% Cap
                        </div>
                      )}
                    </div>
                  </div>

                  {closingId === item.id ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="number"
                        step="0.05"
                        value={closingPrice}
                        onChange={(e) => setClosingPrice(e.target.value)}
                        placeholder="Exit ₹"
                        className="w-24 px-2.5 py-2 min-h-[40px] text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={closingReason}
                        onChange={(e) => setClosingReason(e.target.value)}
                        className="flex-1 min-w-[140px] px-2 py-2 min-h-[40px] text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        {EXIT_REASON_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleCloseTrade(item.id)}
                        className="px-3 py-2 min-h-[40px] text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white rounded cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setClosingId(null)}
                        className="px-3 py-2 min-h-[40px] text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span
                        className={`text-[11px] font-medium ${
                          item.status === 'OPEN' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {item.status}
                        {item.exitReason ? ` · ${item.exitReason}` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {item.status === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() => {
                              setClosingId(item.id);
                              setClosingPrice(quote ? quote.ltp.toFixed(2) : '');
                            }}
                            className="px-3 py-2 min-h-[44px] text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                          >
                            Close Trade
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteTrade(item.id)}
                          className="p-2.5 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                          title="Delete entry"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3">Date / Time</th>
                  <th className="py-2.5 px-3">Stock &amp; Contract</th>
                  <th className="py-2.5 px-3">VWAP / Pivot Ref</th>
                  <th className="py-2.5 px-3 text-right">Entry (₹)</th>
                  <th className="py-2.5 px-3 text-right">SL / Risk %</th>
                  <th className="py-2.5 px-3 text-right">Target / %</th>
                  <th className="py-2.5 px-3 text-right">Exit / Live LTP (₹)</th>
                  <th className="py-2.5 px-3 text-right">Qty / Cap</th>
                  <th className="py-2.5 px-3 text-right">P&amp;L (₹ / % Cap)</th>
                  <th className="py-2.5 px-3">Status / Exit Reason</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredEntries.map((item) => {
                  const isClosed = item.status === 'CLOSED' && item.optionExit !== null;
                  const quote = !isClosed ? livePrices[item.id] : undefined;
                  const pnl = isClosed
                    ? ((item.optionExit ?? item.optionEntry) - item.optionEntry) * item.qty
                    : quote && Number.isFinite(quote.ltp)
                    ? (quote.ltp - item.optionEntry) * item.qty
                    : null;
                  const capDeployed = item.optionEntry * item.qty;
                  const pnlPct =
                    pnl !== null && capDeployed > 0 ? (pnl / capDeployed) * 100 : null;
                  const slPct =
                    item.optionFirstLowSl !== null && item.optionEntry > 0
                      ? ((item.optionFirstLowSl - item.optionEntry) / item.optionEntry) * 100
                      : null;
                  const tgtPct =
                    item.optionTarget !== null && item.optionEntry > 0
                      ? ((item.optionTarget - item.optionEntry) / item.optionEntry) * 100
                      : null;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        <div>{item.tradeDate}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">{item.entryTime} IST</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">
                            {item.optionContract.toUpperCase().startsWith(item.symbol.toUpperCase())
                              ? item.optionContract
                              : `${item.symbol} ${item.optionContract}`}
                          </span>
                          <CopySymbolButton
                            text={
                              item.optionContract.toUpperCase().startsWith(item.symbol.toUpperCase())
                                ? item.optionContract
                                : `${item.symbol} ${item.optionContract}`
                            }
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.optionType === 'CE' ? 'Bullish CE' : 'Bearish PE'}
                          {item.notes ? ` · ${item.notes}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        <div>{item.spotEntry ? `Spot ₹${item.spotEntry.toFixed(1)}` : '-'}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {item.vwapRef ? `VWAP ₹${item.vwapRef.toFixed(1)}` : ''}{' '}
                          {item.pivotRef ? `· ${item.pivotRef}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {item.optionEntry.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                        <div>{item.optionFirstLowSl !== null ? item.optionFirstLowSl.toFixed(2) : '-'}</div>
                        {slPct !== null && (
                          <div className="text-[10px]">{slPct.toFixed(1)}%</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-green-700 dark:text-emerald-400">
                        <div>{item.optionTarget !== null ? item.optionTarget.toFixed(2) : '-'}</div>
                        {tgtPct !== null && (
                          <div className="text-[10px]">+{tgtPct.toFixed(1)}%</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {isClosed ? (
                          <span>{item.optionExit?.toFixed(2)}</span>
                        ) : quote ? (
                          <div>
                            <div className="font-semibold text-blue-700 dark:text-blue-400">
                              ₹{quote.ltp.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {quote.priceSource}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">
                            {refreshingPnl ? '...' : '-'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <div>{item.qty}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">
                          ₹{Math.round(capDeployed).toLocaleString('en-IN')}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          pnl === null
                            ? 'text-slate-400 dark:text-slate-500'
                            : pnl >= 0
                            ? 'text-green-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {pnl === null ? (
                          <span className="text-xs font-normal">
                            {refreshingPnl ? 'Updating...' : 'Pending 5m'}
                          </span>
                        ) : (
                          <div>
                            <div>
                              {pnl >= 0 ? '+' : ''}₹{pnl.toFixed(2)}
                            </div>
                            <div className="text-[10px] font-medium">
                              {isClosed ? 'Realized' : 'Live'}
                              {pnlPct !== null
                                ? ` (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}% Cap)`
                                : ''}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div
                          className={`font-medium ${
                            item.status === 'OPEN' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {item.status}
                        </div>
                        {item.exitReason && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.exitReason}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {closingId === item.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.05"
                              value={closingPrice}
                              onChange={(e) => setClosingPrice(e.target.value)}
                              placeholder="Exit ₹"
                              className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                            />
                            <select
                              value={closingReason}
                              onChange={(e) => setClosingReason(e.target.value)}
                              className="px-1.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 max-w-[130px]"
                            >
                              {EXIT_REASON_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => void handleCloseTrade(item.id)}
                              className="px-2 py-1 text-[11px] font-medium bg-slate-900 dark:bg-blue-600 text-white rounded hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setClosingId(null)}
                              className="px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {item.status === 'OPEN' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setClosingId(item.id);
                                  setClosingPrice(quote ? quote.ltp.toFixed(2) : '');
                                }}
                                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                              >
                                Close Trade
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteTrade(item.id)}
                              className="text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                              title="Delete entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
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
    </div>
  );
}
