import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Crosshair,
  Download,
  History,
  LayoutGrid,
  Moon,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AlertNotificationPopup, type AlertPopupItem } from './components/AlertNotificationPopup';
import { BacktestView } from './components/BacktestView';
import { BearishFuturesView } from './components/BearishFuturesView';
import { CopySymbolButton } from './components/CopySymbolButton';
import { EntryExitView } from './components/EntryExitView';
import { IndexDivergenceMiniCards } from './components/IndexDivergenceMiniCards';
import { IndexDivergenceView } from './components/IndexDivergenceView';
import { OptionJournalView } from './components/OptionJournalView';
import { PythonExportView } from './components/PythonExportView';
import { SectorPanel } from './components/SectorPanel';
import { SwingScreenerView } from './components/SwingScreenerView';
import { getPercentHeatmapClasses } from './utils/heatmap';
import {
  bindAudioUnlockListeners,
  getNotificationPermissionState,
  hasAlertBeenReceived,
  isBearishCrossCurrent,
  isLiveNseSession,
  markAlertsReceived,
  playOptionVwapTouchChime,
  playScanMatchChime,
  requestDesktopNotificationPermission,
  sendDesktopAlertNotification,
  unlockAudioContext,
} from './utils/soundAlerts';
import type {
  BacktestStrategy,
  BearishFuturesResponse,
  CandleSlot,
  EntryAlertsBatchResponse,
  IndexDivergenceResponse,
  JournalPrefill,
  OptionChartKey,
  RuleMeta,
  ScanMode,
  ScanResponse,
  ScannedStock,
  StockEntryAlertCard,
  SwingScanResponse,
  UniverseId,
} from './types/scanner';

type ActiveTab = 'scanner' | 'entry_exit' | 'divergence' | 'swing' | 'bearish_futures' | 'backtest' | 'journal' | 'rules' | 'python';
type SortKey = 'sectorConf' | 'symbol' | 'changePct' | 'dailyRsi' | 'hourlyRsi' | 'lastPrice';

const NSE_HOURLY_SLOTS: CandleSlot[] = [
  '09:15',
  '10:15',
  '11:15',
  '12:15',
  '13:15',
  '14:15',
  '15:15',
];

function resolveScanSignalSlot(
  scanData: ScanResponse | null,
  fallbackSlot: CandleSlot
): Exclude<CandleSlot, 'latest'> {
  if (scanData?.candleSlot && scanData.candleSlot !== 'latest') {
    return scanData.candleSlot;
  }
  const barText =
    scanData?.results?.[0]?.lastBarTime ||
    scanData?.lastCandleTime ||
    scanData?.lastTradingBarTime ||
    '';
  const match = barText.match(/\b(\d{2}:\d{2})\b/);
  if (match && (NSE_HOURLY_SLOTS as string[]).includes(match[1])) {
    return match[1] as Exclude<CandleSlot, 'latest'>;
  }
  return fallbackSlot !== 'latest' ? fallbackSlot : '15:15';
}

function getIstMarketContext() {
  const now = new Date();
  const istDate = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const day = istDate.getDay(); // 0=Sun, 6=Sat
  const hh = istDate.getHours();
  const mm = istDate.getMinutes();
  const mins = hh * 60 + mm;
  const hhmmText = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} IST`;

  const isWeekday = day >= 1 && day <= 5;
  const isLiveMarket = isWeekday && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;

  let currentSlot: CandleSlot = '15:15';
  let availableSlots: CandleSlot[] = NSE_HOURLY_SLOTS;

  if (isLiveMarket) {
    const idx = Math.min(6, Math.max(0, Math.floor((mins - (9 * 60 + 15)) / 60)));
    currentSlot = NSE_HOURLY_SLOTS[idx];
    availableSlots = NSE_HOURLY_SLOTS.slice(0, idx + 1);
  } else if (isWeekday && mins < 9 * 60 + 15) {
    currentSlot = '15:15';
    availableSlots = NSE_HOURLY_SLOTS;
  }

  return {
    hhmmText,
    isLiveMarket,
    currentSlot,
    availableSlots,
  };
}

const DEFAULT_ENABLED_RULES: Record<string, boolean> = {
  daily_sma: true,
  daily_bar_1: true,
  daily_bar_2: true,
  daily_bar_3: true,
  daily_bar_4: true,
  daily_bar_5: true,
  hourly_sma: true,
  hourly_bar_1: true,
  hourly_bar_2: true,
  hourly_bar_3: true,
  hourly_bar_4: true,
  hourly_bar_5: true,
  daily_rsi: true,
  hourly_rsi: true,
};

type ScannerStrategySlotId = 'all' | 'sma' | 'bars_5' | 'rsi' | 'custom';

const STRATEGY_SLOT_DEFS: Array<{
  id: Exclude<ScannerStrategySlotId, 'custom'>;
  label: string;
  bearishLabel?: string;
  shortDesc: string;
  bearishDesc?: string;
  ruleIds: string[];
}> = [
  {
    id: 'all',
    label: 'All 14 Rules',
    shortDesc: 'Full Daily + 1H SMA(20), 5-Bar breakout & RSI(14) confirmation',
    bearishDesc: 'Full Daily + 1H SMA(20), 5-Bar breakdown & RSI(14) confirmation',
    ruleIds: Object.keys(DEFAULT_ENABLED_RULES),
  },
  {
    id: 'sma',
    label: 'SMA Strategy',
    shortDesc: 'Daily & 1-Hour Close > SMA(20)',
    bearishDesc: 'Daily & 1-Hour Close < SMA(20)',
    ruleIds: ['daily_sma', 'hourly_sma'],
  },
  {
    id: 'bars_5',
    label: '5-Bar Breakout',
    bearishLabel: '5-Bar Breakdown',
    shortDesc: 'Daily & 1-Hour Close > last 5 candle highs',
    bearishDesc: 'Daily & 1-Hour Close < last 5 candle lows',
    ruleIds: [
      'daily_bar_1',
      'daily_bar_2',
      'daily_bar_3',
      'daily_bar_4',
      'daily_bar_5',
      'hourly_bar_1',
      'hourly_bar_2',
      'hourly_bar_3',
      'hourly_bar_4',
      'hourly_bar_5',
    ],
  },
  {
    id: 'rsi',
    label: 'RSI Strategy',
    shortDesc: 'Daily RSI(14) > 60 & 1-Hour RSI(14) > 60',
    bearishDesc: 'Daily RSI(14) < 40 & 1-Hour RSI(14) < 40',
    ruleIds: ['daily_rsi', 'hourly_rsi'],
  },
];

function buildSlotRules(slotId: Exclude<ScannerStrategySlotId, 'custom'>): Record<string, boolean> {
  const def = STRATEGY_SLOT_DEFS.find((s) => s.id === slotId) ?? STRATEGY_SLOT_DEFS[0];
  const ruleSet = new Set(def.ruleIds);
  const next: Record<string, boolean> = {};
  for (const key of Object.keys(DEFAULT_ENABLED_RULES)) {
    next[key] = ruleSet.has(key);
  }
  return next;
}

function detectStrategySlot(rules: Record<string, boolean>): ScannerStrategySlotId {
  const activeKeys = Object.keys(DEFAULT_ENABLED_RULES).filter((k) => Boolean(rules[k]));
  for (const def of STRATEGY_SLOT_DEFS) {
    if (
      activeKeys.length === def.ruleIds.length &&
      def.ruleIds.every((id) => Boolean(rules[id]))
    ) {
      return def.id;
    }
  }
  return 'custom';
}

function buildLocalRulesMeta(mode: ScanMode): RuleMeta[] {
  if (mode === 'bearish') {
    return [
      { id: 'daily_sma', timeframe: 'Daily', expression: 'Daily Close Less than Daily Sma( Daily Close , 20 )', shortLabel: 'D Close < SMA(20)' },
      { id: 'daily_bar_1', timeframe: 'Daily', expression: 'Daily Close Less than 1 day ago Low', shortLabel: 'D Close < Low[-1]' },
      { id: 'daily_bar_2', timeframe: 'Daily', expression: 'Daily Close Less than 2 days ago Low', shortLabel: 'D Close < Low[-2]' },
      { id: 'daily_bar_3', timeframe: 'Daily', expression: 'Daily Close Less than 3 days ago Low', shortLabel: 'D Close < Low[-3]' },
      { id: 'daily_bar_4', timeframe: 'Daily', expression: 'Daily Close Less than 4 days ago Low', shortLabel: 'D Close < Low[-4]' },
      { id: 'daily_bar_5', timeframe: 'Daily', expression: 'Daily Close Less than 5 days ago Low', shortLabel: 'D Close < Low[-5]' },
      { id: 'hourly_sma', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [0] 1 hour Sma( [0] 1 hour Close , 20 )', shortLabel: '1H Close < SMA(20)' },
      { id: 'hourly_bar_1', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [-1] 1 hour Low', shortLabel: '1H Close < Low[-1]' },
      { id: 'hourly_bar_2', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [-2] 1 hour Low', shortLabel: '1H Close < Low[-2]' },
      { id: 'hourly_bar_3', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [-3] 1 hour Low', shortLabel: '1H Close < Low[-3]' },
      { id: 'hourly_bar_4', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [-4] 1 hour Low', shortLabel: '1H Close < Low[-4]' },
      { id: 'hourly_bar_5', timeframe: '1 Hour', expression: '[0] 1 hour Close Less than [-5] 1 hour Low', shortLabel: '1H Close < Low[-5]' },
      { id: 'daily_rsi', timeframe: 'Daily', expression: 'Daily Rsi(14) Less than Number 40', shortLabel: 'Daily RSI(14) < 40' },
      { id: 'hourly_rsi', timeframe: '1 Hour', expression: '[0] 1 hour Rsi(14) Less than Number 40', shortLabel: '1H RSI(14) < 40' },
    ];
  }

  return [
    { id: 'daily_sma', timeframe: 'Daily', expression: 'Daily Close Greater than Daily Sma( Daily Close , 20 )', shortLabel: 'D Close > SMA(20)' },
    { id: 'daily_bar_1', timeframe: 'Daily', expression: 'Daily Close Greater than 1 day ago High', shortLabel: 'D Close > High[-1]' },
    { id: 'daily_bar_2', timeframe: 'Daily', expression: 'Daily Close Greater than 2 days ago High', shortLabel: 'D Close > High[-2]' },
    { id: 'daily_bar_3', timeframe: 'Daily', expression: 'Daily Close Greater than 3 days ago High', shortLabel: 'D Close > High[-3]' },
    { id: 'daily_bar_4', timeframe: 'Daily', expression: 'Daily Close Greater than 4 days ago High', shortLabel: 'D Close > High[-4]' },
    { id: 'daily_bar_5', timeframe: 'Daily', expression: 'Daily Close Greater than 5 days ago High', shortLabel: 'D Close > High[-5]' },
    { id: 'hourly_sma', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [0] 1 hour Sma( [0] 1 hour Close , 20 )', shortLabel: '1H Close > SMA(20)' },
    { id: 'hourly_bar_1', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [-1] 1 hour High', shortLabel: '1H Close > High[-1]' },
    { id: 'hourly_bar_2', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [-2] 1 hour High', shortLabel: '1H Close > High[-2]' },
    { id: 'hourly_bar_3', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [-3] 1 hour High', shortLabel: '1H Close > High[-3]' },
    { id: 'hourly_bar_4', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [-4] 1 hour High', shortLabel: '1H Close > High[-4]' },
    { id: 'hourly_bar_5', timeframe: '1 Hour', expression: '[0] 1 hour Close Greater than [-5] 1 hour High', shortLabel: '1H Close > High[-5]' },
    { id: 'daily_rsi', timeframe: 'Daily', expression: 'Daily Rsi(14) Greater than Number 60', shortLabel: 'Daily RSI(14) > 60' },
    { id: 'hourly_rsi', timeframe: '1 Hour', expression: '[0] 1 hour Rsi(14) Greater than Number 60', shortLabel: '1H RSI(14) > 60' },
  ];
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      return window.localStorage.getItem('suraj_screener_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [istContext, setIstContext] = useState(() => getIstMarketContext());
  const [activeTab, setActiveTab] = useState<ActiveTab>('scanner');
  const [scanMode, setScanMode] = useState<ScanMode>('bullish');
  const [candleSlot, setCandleSlot] = useState<CandleSlot>(() => getIstMarketContext().currentSlot);
  const [universe, setUniverse] = useState<UniverseId>('all_nse_fno');
  const [customInput, setCustomInput] = useState<string>(
    'AMBUJACEM, APOLLOHOSP, AXISBANK, BANKNIFTY, HDFCBANK, ICICIBANK, MARUTI, NIFTY'
  );
  const [enabledRules, setEnabledRules] = useState<Record<string, boolean>>(DEFAULT_ENABLED_RULES);
  const [autoScanHourly, setAutoScanHourly] = useState<boolean>(true);
  const [forceRefresh, setForceRefresh] = useState<boolean>(false);

  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [swingLoading, setSwingLoading] = useState<boolean>(false);
  const [swingScanTick, setSwingScanTick] = useState<number>(0);
  const [swingData, setSwingData] = useState<SwingScanResponse | null>(null);
  const [bearishFuturesLoading, setBearishFuturesLoading] = useState<boolean>(false);
  const [bearishFuturesScanTick, setBearishFuturesScanTick] = useState<number>(0);
  const [bearishFuturesData, setBearishFuturesData] = useState<BearishFuturesResponse | null>(null);
  const [indexDivergenceData, setIndexDivergenceData] = useState<IndexDivergenceResponse | null>(null);
  const [indexDivergenceLoading, setIndexDivergenceLoading] = useState<boolean>(false);
  const [indexDivergenceError, setIndexDivergenceError] = useState<string | null>(null);
  const [backtestStrategy, setBacktestStrategy] = useState<BacktestStrategy>('fno_scanner');
  const [backtestSyncTick, setBacktestSyncTick] = useState<number>(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanData, setScanData] = useState<ScanResponse | null>(null);
  const [backendMarketStatus, setBackendMarketStatus] = useState<'LIVE' | 'CLOSED' | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlySectorConfirmed, setOnlySectorConfirmed] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<SortKey>('sectorConf');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [mobileScannerFiltersOpen, setMobileScannerFiltersOpen] = useState<boolean>(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);

  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [preferredStrikeKey, setPreferredStrikeKey] = useState<OptionChartKey | null>(null);
  const [preferredInspectMode, setPreferredInspectMode] = useState<ScanMode | null>(null);
  const [preferredSignalSlot, setPreferredSignalSlot] = useState<string | null>(null);
  const [journalPrefill, setJournalPrefill] = useState<JournalPrefill | null>(null);
  const [fnoBatchAlerts, setFnoBatchAlerts] = useState<StockEntryAlertCard[]>([]);
  const [fnoBatchLoading, setFnoBatchLoading] = useState<boolean>(false);
  const [audioAlertsEnabled, setAudioAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem('nse_scanner_audio_alerts') !== 'false';
    } catch {
      return true;
    }
  });
  const [newMatchesBanner, setNewMatchesBanner] = useState<string | null>(null);
  const [alertPopups, setAlertPopups] = useState<AlertPopupItem[]>([]);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );

  const resolvedBackendMarketStatus =
    scanData?.marketStatus ??
    bearishFuturesData?.marketStatus ??
    swingData?.marketStatus ??
    indexDivergenceData?.marketStatus ??
    backendMarketStatus;
  const isMarketLive = isLiveNseSession(resolvedBackendMarketStatus);
  const isMarketClosed = !isMarketLive;

  const audioEnabledRef = useRef<boolean>(audioAlertsEnabled);
  audioEnabledRef.current = audioAlertsEnabled;
  const popupTimersRef = useRef<Map<string, number>>(new Map());

  const dismissAlertPopup = useCallback((id: string) => {
    const existingTimer = popupTimersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      popupTimersRef.current.delete(id);
    }
    setAlertPopups((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const pushAlertPopup = useCallback(
    (item: Omit<AlertPopupItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setAlertPopups((prev) => [{ ...item, id }, ...prev].slice(0, 3));
      const timer = window.setTimeout(() => {
        dismissAlertPopup(id);
      }, 14000);
      popupTimersRef.current.set(id, timer);
    },
    [dismissAlertPopup]
  );

  useEffect(() => {
    return () => {
      popupTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      popupTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('nse_scanner_audio_alerts', String(audioAlertsEnabled));
      } catch {
        // Ignore storage restrictions in embedded iframes
      }
    }
  }, [audioAlertsEnabled]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('suraj_screener_theme', theme);
      } catch {
        // Ignore storage restrictions in embedded iframes
      }
    }
  }, [theme]);

  useEffect(() => {
    return bindAudioUnlockListeners();
  }, []);

  const rulesMeta = useMemo(() => buildLocalRulesMeta(scanMode), [scanMode]);
  const enabledCount = useMemo(
    () => Object.values(enabledRules).filter(Boolean).length,
    [enabledRules]
  );
  const activeStrategySlot = useMemo(() => detectStrategySlot(enabledRules), [enabledRules]);
  const activeStrategySlotDef = useMemo(
    () => STRATEGY_SLOT_DEFS.find((s) => s.id === activeStrategySlot) ?? null,
    [activeStrategySlot]
  );
  const activeStrategySlotLabel = activeStrategySlotDef
    ? scanMode === 'bearish' && activeStrategySlotDef.bearishLabel
      ? activeStrategySlotDef.bearishLabel
      : activeStrategySlotDef.label
    : `Custom (${enabledCount}/14)`;

  const executeScan = async (override?: {
    mode?: ScanMode;
    candleSlot?: CandleSlot;
    universe?: UniverseId;
    force?: boolean;
    autoSyncClosedSlot?: boolean;
    enabledRules?: Record<string, boolean>;
  }) => {
    unlockAudioContext();
    setIsScanning(true);
    setScanError(null);
    const liveCtx = getIstMarketContext();
    const targetMode = override?.mode ?? scanMode;
    const requestedSlot = override?.candleSlot ?? candleSlot;
    const marketCurrentlyClosed =
      scanData?.marketStatus === 'CLOSED' || !liveCtx.isLiveMarket;
    const apiSlot: CandleSlot = override?.autoSyncClosedSlot
      ? 'latest'
      : !marketCurrentlyClosed && requestedSlot === liveCtx.currentSlot
      ? 'latest'
      : requestedSlot;
    const targetUniverse = override?.universe ?? universe;
    const targetRules = override?.enabledRules ?? enabledRules;
    const customList = customInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: targetMode,
          candleSlot: apiSlot,
          universe: targetUniverse,
          customSymbols: targetUniverse === 'custom' ? customList : [],
          forceRefresh: override?.force ?? forceRefresh,
          enabledRules: targetRules,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Scanner request failed');
      }

      const scanRes = payload as ScanResponse;
      setScanData(scanRes);
      if (scanRes.marketStatus) {
        setBackendMarketStatus(scanRes.marketStatus);
      }

      if (override?.autoSyncClosedSlot && scanRes.marketStatus === 'CLOSED') {
        setCandleSlot('15:15');
      }

      const sessionDay = scanRes.lastTradingDate || new Date().toISOString().slice(0, 10);
      const slotIdForAlert = detectStrategySlot(targetRules);
      const slotDefForAlert = STRATEGY_SLOT_DEFS.find((s) => s.id === slotIdForAlert);
      const slotNameForAlert = slotDefForAlert
        ? targetMode === 'bearish' && slotDefForAlert.bearishLabel
          ? slotDefForAlert.bearishLabel
          : slotDefForAlert.label
        : 'Custom Filter';

      const scanAlertKey = (symbol: string) =>
        `scan:${sessionDay}:${targetMode}:${symbol}`;
      const unseenMatches = scanRes.results.filter(
        (r) => !hasAlertBeenReceived(scanAlertKey(r.symbol))
      );

      const canFireScanAlert = isLiveNseSession(scanRes.marketStatus);
      if (canFireScanAlert && unseenMatches.length > 0) {
        markAlertsReceived(unseenMatches.map((r) => scanAlertKey(r.symbol)));
        const newSymbols = unseenMatches.map((r) => r.displaySymbol);
        const preview = `${newSymbols.slice(0, 5).join(', ')}${newSymbols.length > 5 ? '…' : ''}`;
        setNewMatchesBanner(`${newSymbols.length} new match${newSymbols.length > 1 ? 'es' : ''}: ${preview}`);

        const alertTitle = `${unseenMatches.length} New ${
          targetMode === 'bullish' ? 'Bullish' : 'Bearish'
        } Signal${unseenMatches.length > 1 ? 's' : ''}`;
        const alertDetail = `${scanRes.lastCandleTime} 1H · ${newSymbols.slice(0, 6).join(', ')}${
          newSymbols.length > 6 ? ` +${newSymbols.length - 6} more` : ''
        }`;

        pushAlertPopup({
          title: alertTitle,
          sourceLabel: `F&O · ${slotNameForAlert}`,
          detail: alertDetail,
          time: new Date().toLocaleTimeString(),
          tone: targetMode === 'bearish' ? 'bearish' : 'bullish',
          actionLabel: `Inspect ${unseenMatches[0].displaySymbol}`,
          onAction: () => openStockInspector(unseenMatches[0]),
          onReplaySound: () => {
            unlockAudioContext();
            playScanMatchChime();
          },
        });

        if (audioEnabledRef.current) {
          playScanMatchChime();
        }
        sendDesktopAlertNotification(
          `${alertTitle} (${slotNameForAlert})`,
          alertDetail,
          `nse-scan-${targetMode}-${slotIdForAlert}`
        );
      } else {
        setNewMatchesBanner(null);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to execute Python scanner');
    } finally {
      setIsScanning(false);
    }
  };

  const notifyBearishFuturesReadyOnce = useCallback(
    (bfPayload: BearishFuturesResponse) => {
      if (!isLiveNseSession(bfPayload.marketStatus)) return;
      const sessionDay = bfPayload.lastTradingDate || new Date().toISOString().slice(0, 10);
      const ready = bfPayload.results
        .filter((r) =>
          Boolean(
            (r.first15mLowBroken ?? r.first1hLowBroken) &&
              Boolean(r.optFirst15mHighBroken) &&
              r.changePct <= -1.5 &&
              r.spotMove150Passed !== false
          )
        )
        .filter((r) => {
          const crossTime =
            r.entryTriggeredAt ||
            [r.first15mLowBrokenAt, r.optFirst15mHighBrokenAt].filter(Boolean).sort().pop() ||
            r.first1hLowBrokenAt;
          return isBearishCrossCurrent(
            crossTime,
            r.sessionDate || sessionDay,
            bfPayload.marketStatus,
            60
          );
        })
        .sort((a, b) => {
          const tA = a.entryTriggeredAt || a.first15mLowBrokenAt || a.first1hLowBrokenAt || '99:99';
          const tB = b.entryTriggeredAt || b.first15mLowBrokenAt || b.first1hLowBrokenAt || '99:99';
          if (tA !== tB) return tA.localeCompare(tB);
          return a.displaySymbol.localeCompare(b.displaySymbol);
        });
      const bfAlertKey = (r: BearishFuturesResponse['results'][number]) =>
        `entry:${sessionDay}:bearish_futures:${r.symbol}:${r.atmPe.contract}`;
      const unseen = ready.filter((r) => !hasAlertBeenReceived(bfAlertKey(r)));
      if (unseen.length === 0) return;
      markAlertsReceived(unseen.map(bfAlertKey));

      const formatReason = (r: BearishFuturesResponse['results'][number]) => {
        const low15 = Number(r.first15mLow ?? r.first1hLow ?? 0);
        const optHigh15 = Number(r.optFirst15mHigh ?? r.optFirst1hHigh ?? 0);
        const high15 = Number(r.first15mHigh ?? r.spotStopLoss?.level ?? 0);
        const crossAt =
          r.entryTriggeredAt ?? r.first15mLowBrokenAt ?? r.optFirst15mHighBrokenAt ?? 'Intraday';
        return `Spot 15m Low < ₹${low15.toFixed(2)} & Opt 15m High > ₹${optHigh15.toFixed(2)} (${crossAt} IST) · 15m High SL ₹${high15.toFixed(2)}`;
      };

      // Group alerts by exact cross timestamp so alerts follow each time cross chronologically, not lumped together
      const groupsByTime = new Map<string, BearishFuturesResponse['results'][number][]>();
      for (const r of unseen) {
        const crossTime =
          r.entryTriggeredAt || r.first15mLowBrokenAt || r.optFirst15mHighBrokenAt || r.first1hLowBrokenAt || 'Intraday';
        const list = groupsByTime.get(crossTime) ?? [];
        list.push(r);
        groupsByTime.set(crossTime, list);
      }

      const orderedGroups = Array.from(groupsByTime.entries()).sort(([tA], [tB]) =>
        tA.localeCompare(tB)
      );
      // Show up to the 3 most recent distinct cross timestamps cleanly (live ticks naturally arrive 1-by-1)
      const groupsToShow = orderedGroups.slice(-3);

      for (const [crossTime, itemsAtTime] of groupsToShow) {
        const first = itemsAtTime[0];
        const rows = itemsAtTime.slice(0, 3).map((r) => ({
          id: r.symbol,
          symbol: r.displaySymbol,
          strikeLabel: `${r.displaySymbol} ${r.atmPe.contract}${r.atmPe.expiryLabel ? ` (${r.atmPe.expiryLabel})` : ''}`,
          copyText: `${r.displaySymbol} ${r.atmPe.contract}`,
          entryPrice: `In ₹${r.atmPe.entryPremium.toFixed(1)}`,
          slPrice: `SL ₹${r.atmPe.firstCandleLowSl.toFixed(1)}`,
          triggerText: formatReason(r),
          sectorLabel: r.sectorConfirmation?.confirmed
            ? r.sectorConfirmation.label
            : r.sectorConfirmation?.indexName ?? r.sector,
          onOpen: () => openBearishAtmPeInspector(r.symbol),
        }));

        const summary = itemsAtTime
          .slice(0, 3)
          .map(
            (r) =>
              `${r.displaySymbol} ${r.atmPe.contract}${r.atmPe.expiryLabel ? ` (${r.atmPe.expiryLabel})` : ''} · ${formatReason(r)}`
          )
          .join('\n');

        pushAlertPopup({
          title:
            itemsAtTime.length === 1
              ? `${first.displaySymbol} Bearish 15m Dual Cross · ${crossTime} IST`
              : `${itemsAtTime.length} Stocks Met Spot + Opt 15m Break at ${crossTime} IST`,
          sourceLabel: 'Bearish Futures · Spot 15m Low + Opt 15m High',
          detail: summary,
          rows,
          extraCount: Math.max(0, itemsAtTime.length - 3),
          time: `${crossTime} IST`,
          tone: 'bearish',
          actionLabel: `Open ${first.displaySymbol}`,
          onAction: () => openBearishAtmPeInspector(first.symbol),
          onReplaySound: () => {
            unlockAudioContext();
            playOptionVwapTouchChime();
          },
        });
      }

      if (audioEnabledRef.current) {
        playOptionVwapTouchChime();
      }
      const latestGroup = groupsToShow[groupsToShow.length - 1];
      if (latestGroup) {
        const [latestTime, latestItems] = latestGroup;
        sendDesktopAlertNotification(
          `Bearish 15m Cross at ${latestTime} IST (${latestItems.length} Stock${latestItems.length > 1 ? 's' : ''})`,
          latestItems.map((r) => `${r.displaySymbol} ${r.atmPe.contract}`).join(', '),
          `bf-cross-${sessionDay}-${latestTime}`
        );
      }
    },
    [pushAlertPopup]
  );

  const runManualBearishFuturesScan = async () => {
    setBearishFuturesLoading(true);
    try {
      const res = await fetch('/api/bearish-futures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universe: 'all_futures',
          minClose: 100,
          minVolume: 500000,
          forceRefresh: false,
        }),
      });
      const payload = await res.json();
      if (res.ok && Array.isArray(payload.results)) {
        const typed = payload as BearishFuturesResponse;
        setBearishFuturesData(typed);
        notifyBearishFuturesReadyOnce(typed);
      }
    } finally {
      setBearishFuturesLoading(false);
    }
  };

  const runManualSwingScan = async () => {
    setSwingLoading(true);
    try {
      const res = await fetch('/api/swing-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universe: 'mc_nse_52w',
          customSymbols: [],
          highScope: 'ath_or_52w',
          volLookback: 20,
          includeNear: false,
          forceRefresh: false,
        }),
      });
      const payload = await res.json();
      if (res.ok && Array.isArray(payload.results)) {
        setSwingData(payload as SwingScanResponse);
      }
    } finally {
      setSwingLoading(false);
    }
  };

  const activeSignalSlot = useMemo(
    () => resolveScanSignalSlot(scanData, candleSlot),
    [scanData, candleSlot]
  );

  const allFnoCandidates = useMemo(() => {
    const map = new Map<
      string,
      {
        symbol: string;
        displaySymbol: string;
        mode: ScanMode;
        changePct?: number;
        signalSlot: string;
        matchedSlots: string[];
        sector: string;
        sectorConfirmation?: ScannedStock['sectorConfirmation'];
      }
    >();

    for (const r of scanData?.results ?? []) {
      map.set(r.displaySymbol, {
        symbol: r.symbol,
        displaySymbol: r.displaySymbol,
        mode: r.mode,
        changePct: r.changePct,
        signalSlot: activeSignalSlot,
        matchedSlots: [activeSignalSlot],
        sector: r.sector,
        sectorConfirmation: r.sectorConfirmation,
      });
    }

    for (const c of scanData?.allHourCandidates ?? []) {
      const existing = map.get(c.displaySymbol);
      map.set(c.displaySymbol, {
        symbol: c.symbol,
        displaySymbol: c.displaySymbol,
        mode: c.mode,
        changePct: c.changePct ?? existing?.changePct,
        signalSlot: c.signalSlot || existing?.signalSlot || activeSignalSlot,
        matchedSlots: c.matchedSlots?.length ? c.matchedSlots : existing?.matchedSlots ?? [activeSignalSlot],
        sector: c.sector || existing?.sector || 'F&O',
        sectorConfirmation: c.sectorConfirmation ?? existing?.sectorConfirmation,
      });
    }

    return Array.from(map.values());
  }, [scanData?.results, scanData?.allHourCandidates, activeSignalSlot]);

  const fnoAlertBySymbol = useMemo(
    () => new Map(fnoBatchAlerts.map((a) => [a.displaySymbol, a])),
    [fnoBatchAlerts]
  );

  const openStockInspector = useCallback(
    (stock: ScannedStock) => {
      const candidateSlot =
        fnoAlertBySymbol.get(stock.displaySymbol)?.signalSlot ??
        allFnoCandidates.find((c) => c.displaySymbol === stock.displaySymbol)?.signalSlot ??
        activeSignalSlot;
      setPreferredStrikeKey(null);
      setPreferredInspectMode(null);
      setPreferredSignalSlot(candidateSlot);
      setSelectedSymbol(stock.symbol);
      setActiveTab('entry_exit');
    },
    [fnoAlertBySymbol, allFnoCandidates, activeSignalSlot]
  );

  const openFnoAlertInspector = useCallback(
    (symbol: string, strikeKey: OptionChartKey, mode: ScanMode, signalSlot?: string) => {
      setPreferredStrikeKey(strikeKey);
      setPreferredInspectMode(mode);
      setPreferredSignalSlot(signalSlot ?? null);
      setSelectedSymbol(symbol);
      setActiveTab('entry_exit');
    },
    []
  );

  const fnoScanSymbolsKey = allFnoCandidates
    .map((r) => `${r.symbol}:${r.mode}:${r.signalSlot}`)
    .join(',');

  const refreshFnoEntryAlerts = useCallback(
    async (force: boolean, silent: boolean, isAutoPoll = false) => {
      if (!allFnoCandidates.length) {
        setFnoBatchAlerts([]);
        return;
      }
      const items = allFnoCandidates.map((r) => ({
        symbol: r.displaySymbol,
        source: 'fno_scanner' as const,
        mode: r.mode,
        strikeKey: (r.mode === 'bullish' ? 'ce_next' : 'pe_next') as OptionChartKey,
        signalSlot: r.signalSlot,
        matchedSlots: r.matchedSlots,
      }));
      if (!silent) setFnoBatchLoading(true);
      try {
        const res = await fetch('/api/entry-alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items,
            mode: scanData?.mode ?? scanMode,
            signalSlot: activeSignalSlot,
            forceRefresh: force,
            livePoll: isAutoPoll,
          }),
        });
        const payload = (await res.json()) as EntryAlertsBatchResponse;
        if (!res.ok || !Array.isArray(payload.alerts)) return;

        const scanBySym = new Map(allFnoCandidates.map((r) => [r.displaySymbol, r]));
        const enrichedAlerts = payload.alerts
          .map((a) => {
            const meta = scanBySym.get(a.displaySymbol);
            const chgPct = a.spotChangePct ?? a.changePct ?? meta?.changePct;
            const moveOk =
              chgPct !== undefined && chgPct !== null
                ? a.mode === 'bearish'
                  ? chgPct <= -1.5
                  : chgPct >= 1.5
                : Boolean(a.spotMove150Passed);
            return {
              ...a,
              changePct: chgPct,
              spotChangePct: chgPct,
              spotMove150Passed: moveOk,
              touchedVwap: Boolean(a.touchedVwap && moveOk),
              entryReady: Boolean((a.entryReady ?? a.touchedVwap) && moveOk),
              signalSlot: a.signalSlot ?? meta?.signalSlot ?? activeSignalSlot,
              matchedSlots: a.matchedSlots ?? meta?.matchedSlots,
              sector: a.sector ?? meta?.sector,
              sectorConfirmation: a.sectorConfirmation ?? meta?.sectorConfirmation,
            };
          })
          .sort((a, b) => {
            const hitDiff = Number(Boolean(b.touchedVwap)) - Number(Boolean(a.touchedVwap));
            if (hitDiff !== 0) return hitDiff;
            const timeDiff = String(a.vwapHitAt || '99:99').localeCompare(String(b.vwapHitAt || '99:99'));
            if (timeDiff !== 0) return timeDiff;
            return a.displaySymbol.localeCompare(b.displaySymbol);
          });
        setFnoBatchAlerts(enrichedAlerts);

        const sessionDay =
          scanData?.lastTradingDate || new Date().toISOString().slice(0, 10);
        const sessionAlertKey = (a: StockEntryAlertCard) =>
          `entry:${a.sessionDate || sessionDay}:fno_scanner:${a.signalSlot || activeSignalSlot}:${a.symbol}:${a.contract}`;
        const canFireEntryAlerts = isLiveNseSession(resolvedBackendMarketStatus);
        const newlyTriggered = canFireEntryAlerts
          ? enrichedAlerts.filter(
              (a) => a.touchedVwap && a.spotMove150Passed !== false && !hasAlertBeenReceived(sessionAlertKey(a))
            )
          : [];
        if (newlyTriggered.length > 0) {
          markAlertsReceived(newlyTriggered.map(sessionAlertKey));
          if (audioEnabledRef.current) {
            playOptionVwapTouchChime();
          }
          const firstAlert = newlyTriggered[0];
          const detectedClock = new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          });
          const isLiveSession = scanData?.marketStatus === 'LIVE';
          const formatHitText = (a: StockEntryAlertCard) => {
            const hitTime = a.vwapHitAt || 'Intraday';
            const srcName = a.triggerSource || 'VWAP / Pivot';
            const sigTag = a.signalSlot ? ` · Sig ${a.signalSlot}` : '';
            const base = `${hitTime} IST${sigTag} · ${srcName}`;
            return isLiveSession ? `${base} (Alert ${detectedClock})` : base;
          };

          const popupRows = newlyTriggered.map((a) => {
            const sc = a.sectorConfirmation;
            const secPct =
              sc?.changePct !== null && sc?.changePct !== undefined
                ? ` (${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%)`
                : '';
            const sectorLabel = sc?.confirmed
              ? `${sc.label}${secPct}`
              : `${sc?.indexName ?? a.sector ?? 'Sector'}${secPct}`;
            return {
              id: `${a.symbol}-${a.contract}`,
              symbol: a.displaySymbol,
              strikeLabel: `${a.displaySymbol} ${a.contract}${a.expiryLabel ? ` (${a.expiryLabel})` : ''}`,
              copyText: `${a.displaySymbol} ${a.contract}`,
              entryPrice: `In ₹${a.entryPremium.toFixed(1)}`,
              slPrice: `SL ₹${a.firstCandleLow.toFixed(1)}`,
              triggerText: formatHitText(a),
              sectorLabel,
              onOpen: () =>
                openFnoAlertInspector(a.symbol, a.strikeKey, a.mode, a.signalSlot),
            };
          });

          const names = newlyTriggered
            .map((a) => `${a.displaySymbol} ${a.contract} · ${formatHitText(a)}`)
            .join('\n');

          const distinctSlots = Array.from(
            new Set(newlyTriggered.map((a) => a.signalSlot || activeSignalSlot))
          ).sort();

          pushAlertPopup({
            title: `${newlyTriggered.length} Ready Option Chart ${
              newlyTriggered.length === 1 ? 'Entry' : 'Entries'
            }`,
            sourceLabel: `F&O ${distinctSlots.join(', ')} Signal -> Option 45° VWAP Entry`,
            detail: names,
            rows: popupRows,
            time: new Date().toLocaleTimeString(),
            tone: firstAlert.mode === 'bearish' ? 'bearish' : 'bullish',
            actionLabel: `Open ${firstAlert.displaySymbol}`,
            onAction: () =>
              openFnoAlertInspector(
                firstAlert.symbol,
                firstAlert.strikeKey,
                firstAlert.mode,
                firstAlert.signalSlot
              ),
            onReplaySound: () => {
              unlockAudioContext();
              playOptionVwapTouchChime();
            },
          });
          sendDesktopAlertNotification(
            `Option VWAP / Pivot Entry (${newlyTriggered.length} Stock${newlyTriggered.length > 1 ? 's' : ''})`,
            names,
            `fno-vwap-${scanData?.mode ?? scanMode}-${distinctSlots.join('-')}`
          );
        }
      } catch {
        // ignore transient polling errors
      } finally {
        if (!silent) setFnoBatchLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fnoScanSymbolsKey, activeSignalSlot, scanData?.mode, resolvedBackendMarketStatus, scanData?.lastTradingDate, scanMode, openFnoAlertInspector, pushAlertPopup]
  );

  useEffect(() => {
    void refreshFnoEntryAlerts(false, false);
  }, [refreshFnoEntryAlerts]);

  useEffect(() => {
    if (allFnoCandidates.length === 0 || !isMarketLive) return;
    const timer = window.setInterval(() => {
      void refreshFnoEntryAlerts(false, true, true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [allFnoCandidates.length, isMarketLive, refreshFnoEntryAlerts]);

  useEffect(() => {
    const bfLen = bearishFuturesData?.results?.length ?? 0;
    if (bfLen === 0 || !isMarketLive) return;
    const timer = window.setInterval(async () => {
      try {
        const items = bearishFuturesData!.results.map((r) => ({
          symbol: r.displaySymbol,
          source: 'bearish_futures' as const,
          mode: 'bearish' as const,
          strikeKey: 'pe_atm' as OptionChartKey,
          spotLowBroken: r.spotLowBroken,
          prevDailyLow: r.prevDailyLow,
          spotLowBrokenAt: r.spotLowBrokenAt,
        }));
        const res = await fetch('/api/entry-alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items,
            mode: 'bearish',
            forceRefresh: false,
            livePoll: true,
          }),
        });
        const payload = (await res.json()) as EntryAlertsBatchResponse;
        if (!res.ok || !Array.isArray(payload.alerts)) return;
        const alertBySym = new Map(payload.alerts.map((a) => [a.displaySymbol, a]));
        setBearishFuturesData((prev) => {
          if (!prev) return prev;
          const updatedResults = prev.results.map((r) => {
            const a = alertBySym.get(r.displaySymbol);
            if (!a) return r;
            const nextChgPct = a.spotChangePct ?? a.changePct ?? r.changePct;
            const moveOk = a.spotMove150Passed ?? nextChgPct <= -1.5;
            const broken15 = Boolean(a.first15mLowBroken ?? a.first1hLowBroken);
            const broken15At = a.first15mLowBrokenAt ?? a.first1hLowBrokenAt ?? r.first15mLowBrokenAt ?? r.first1hLowBrokenAt;
            const optHigh15 = a.optFirst15mHigh ?? r.optFirst15mHigh ?? a.optFirst1hHigh ?? r.optFirst1hHigh ?? null;
            const optBroken15 = Boolean(a.optFirst15mHighBroken ?? a.optFirst1hHighBroken);
            const optBroken15At =
              a.optFirst15mHighBrokenAt ??
              a.optFirst1hHighBrokenAt ??
              r.optFirst15mHighBrokenAt ??
              r.optFirst1hHighBrokenAt ??
              null;
            const entryReady = Boolean(broken15 && optBroken15 && moveOk);
            const high15 = a.first15mHigh ?? r.first15mHigh ?? r.spotStopLoss?.level;
            return {
              ...r,
              lastPrice: a.spotClose ?? r.lastPrice,
              changePct: nextChgPct,
              spotMove150Passed: moveOk,
              first15mLow: a.first15mLow ?? r.first15mLow ?? r.first1hLow,
              first15mHigh: high15,
              first15mLowBroken: broken15,
              first15mLowBrokenAt: broken15At,
              optFirst15mHigh: optHigh15,
              optFirst15mLow: a.optFirst15mLow ?? r.optFirst15mLow ?? null,
              optFirst15mHighBroken: optBroken15,
              optFirst15mHighBrokenAt: optBroken15At,
              first1hLowBroken: broken15,
              first1hLowBrokenAt: broken15At,
              optFirst1hHigh: optHigh15,
              optFirst1hHighBroken: optBroken15,
              optFirst1hHighBrokenAt: optBroken15At,
              spotPlan: a.spotPlan ?? r.spotPlan,
              entryReady,
              entryTrigger: a.entryTrigger ?? (entryReady ? 'BOTH_15M' : r.entryTrigger),
              entryTriggeredAt: a.vwapHitAt ?? (entryReady ? ([broken15At, optBroken15At].filter(Boolean).sort().pop() || null) : null) ?? r.entryTriggeredAt,
            };
          });
          const updated = {
            ...prev,
            results: updatedResults,
            alertCount: updatedResults.filter((x) => x.entryReady).length,
          };
          notifyBearishFuturesReadyOnce(updated);
          return updated;
        });
      } catch {
        // ignore transient polling errors
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [bearishFuturesData, isMarketLive, notifyBearishFuturesReadyOnce]);

  const fetchIndexDivergence = useCallback(
    async (force = false, livePoll = false) => {
      if (!livePoll) setIndexDivergenceLoading(true);
      try {
        const params = new URLSearchParams();
        if (force) params.set('force', 'true');
        if (livePoll) params.set('livePoll', 'true');
        const qs = params.toString();
        const res = await fetch(`/api/index-divergence${qs ? `?${qs}` : ''}`);
        const payload = (await res.json()) as IndexDivergenceResponse & { error?: string };
        if (!res.ok) {
          throw new Error(payload.error || 'Failed to load Nifty vs Bank Nifty ticks');
        }
        setIndexDivergenceData(payload);
        setIndexDivergenceError(null);
        if (payload.marketStatus) {
          setBackendMarketStatus(payload.marketStatus);
        }

        const curDiv = payload.currentDivergence;
        if (isLiveNseSession(payload.marketStatus) && curDiv?.isDivergence) {
          const epStart = curDiv.activeWindowStart || curDiv.asOfTime || 'live';
          const divAlertKey = `index-div:${payload.sessionDate}:${curDiv.direction}:${epStart}`;
          if (!hasAlertBeenReceived(divAlertKey)) {
            markAlertsReceived([divAlertKey]);
            if (audioEnabledRef.current) {
              playOptionVwapTouchChime();
            }
            const niftyStr = `Nifty 50 ${payload.nifty.spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${payload.nifty.changePct >= 0 ? '+' : ''}${payload.nifty.changePct.toFixed(2)}%)`;
            const bnStr = `Bank Nifty ${payload.bankNifty.spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${payload.bankNifty.changePct >= 0 ? '+' : ''}${payload.bankNifty.changePct.toFixed(2)}%)`;
            pushAlertPopup({
              title: `Index Divergence: ${curDiv.label}`,
              sourceLabel: `Nifty vs Bank Nifty · Since ${epStart} IST`,
              detail: `${niftyStr} vs ${bnStr} · Spread ${curDiv.spreadPct.toFixed(2)}% (monitored till 15:30 IST).`,
              time: `${curDiv.asOfTime} IST`,
              tone: curDiv.direction === 'NIFTY_RED_BN_GREEN' ? 'bearish' : 'bullish',
              actionLabel: 'Open Card View',
              onAction: () => setActiveTab('divergence'),
              onReplaySound: () => {
                unlockAudioContext();
                playOptionVwapTouchChime();
              },
            });
            sendDesktopAlertNotification(
              `Nifty vs Bank Nifty Divergence (${curDiv.asOfTime} IST)`,
              `${curDiv.label} · ${niftyStr} | ${bnStr}`,
              divAlertKey
            );
          }
        }
      } catch (err) {
        if (!livePoll) {
          setIndexDivergenceError(
            err instanceof Error ? err.message : 'Unable to fetch Nifty vs Bank Nifty ticks'
          );
        }
      } finally {
        if (!livePoll) setIndexDivergenceLoading(false);
      }
    },
    [pushAlertPopup]
  );

  useEffect(() => {
    void fetch('/api/sectors')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { marketStatus?: 'LIVE' | 'CLOSED' } | null) => {
        if (d?.marketStatus) {
          setBackendMarketStatus(d.marketStatus);
        }
      })
      .catch(() => {});
    void fetchIndexDivergence(false, false);
    void executeScan({ candleSlot: istContext.currentSlot, autoSyncClosedSlot: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isMarketLive) return;
    const timer = window.setInterval(() => {
      void fetchIndexDivergence(false, true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [isMarketLive, fetchIndexDivergence]);

  useEffect(() => {
    const clock = window.setInterval(() => {
      const next = getIstMarketContext();
      setIstContext((prev) => {
        if (resolvedBackendMarketStatus !== 'CLOSED' && prev.currentSlot !== next.currentSlot) {
          setCandleSlot(next.currentSlot);
        }
        return next;
      });
    }, 30 * 1000);
    return () => window.clearInterval(clock);
  }, [resolvedBackendMarketStatus]);

  useEffect(() => {
    if (!autoScanHourly || !isMarketLive) return;
    const timer = window.setInterval(() => {
      const now = new Date();
      const utcMins = now.getUTCHours() * 60 + now.getUTCMinutes();
      const istMins = (utcMins + 330) % 1440;
      const istMinuteInHour = istMins % 60;
      if (istMins >= 9 * 60 + 15 && istMins <= 15 * 60 + 30 && istMinuteInHour === 16) {
        const next = getIstMarketContext();
        setIstContext(next);
        setCandleSlot(next.currentSlot);
        void executeScan({ candleSlot: next.currentSlot, force: true });
      }
    }, 60 * 1000);

    return () => window.clearInterval(timer);
  }, [autoScanHourly, scanMode, universe, enabledRules, isMarketLive]);

  const handleSelectStrategySlot = (slotId: Exclude<ScannerStrategySlotId, 'custom'>) => {
    const nextRules = buildSlotRules(slotId);
    setEnabledRules(nextRules);
    void executeScan({ enabledRules: nextRules });
  };

  const handleResetDefaults = () => {
    const next = getIstMarketContext();
    setIstContext(next);
    setEnabledRules(DEFAULT_ENABLED_RULES);
    setUniverse('all_nse_fno');
    setCandleSlot(next.currentSlot);
    setOnlySectorConfirmed(false);
    void executeScan({
      candleSlot: next.currentSlot,
      universe: 'all_nse_fno',
      enabledRules: DEFAULT_ENABLED_RULES,
    });
  };

  const toggleRule = (id: string) => {
    setEnabledRules((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      if (key === 'symbol') setSortAsc(true);
      else if (key === 'dailyRsi' || key === 'hourlyRsi') {
        setSortAsc(scanMode === 'bearish');
      } else {
        setSortAsc(false);
      }
    }
  };

  const filteredResults = useMemo(() => {
    const list = scanData?.results ?? [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = list.filter((stock) => {
      if (onlySectorConfirmed && !stock.sectorConfirmation?.confirmed) return false;
      if (q) {
        return (
          stock.displaySymbol.toLowerCase().includes(q) ||
          stock.sector.toLowerCase().includes(q) ||
          stock.sectorConfirmation?.indexName.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'symbol':
          cmp = a.displaySymbol.localeCompare(b.displaySymbol);
          break;
        case 'lastPrice':
          cmp = a.lastPrice - b.lastPrice;
          break;
        case 'changePct':
          cmp = a.changePct - b.changePct;
          break;
        case 'dailyRsi':
          cmp = a.daily.rsi - b.daily.rsi;
          break;
        case 'hourlyRsi':
          cmp = a.hourly.rsi - b.hourly.rsi;
          break;
        case 'sectorConf':
        default:
          cmp =
            Number(Boolean(a.sectorConfirmation?.confirmed)) -
            Number(Boolean(b.sectorConfirmation?.confirmed));
          if (cmp === 0) {
            cmp =
              scanMode === 'bullish'
                ? a.hourly.rsi - b.hourly.rsi
                : b.hourly.rsi - a.hourly.rsi;
          }
          break;
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [scanData, searchQuery, onlySectorConfirmed, sortKey, sortAsc, scanMode]);

  const handleExportCsv = () => {
    if (!filteredResults.length) return;
    const headers = [
      'Symbol',
      'Sector Index',
      'Sector Confirmed',
      'Sector %',
      'Mode',
      '1H Candle',
      'Close',
      '1D Change %',
      'Daily SMA(20)',
      'Daily RSI(14)',
      '1H Close',
      '1H SMA(20)',
      '1H RSI(14)',
      'Fib PP',
      'Entry Spot (VWAP)',
      'Next ATM CE',
      'Next ATM PE',
      '1st Target (Pivot)',
    ];
    const rows = filteredResults.map((r) => [
      r.displaySymbol,
      r.sectorConfirmation?.indexName ?? r.sector,
      r.sectorConfirmation?.confirmed ? 'YES' : 'NO',
      r.sectorConfirmation?.changePct ?? '',
      r.mode.toUpperCase(),
      r.lastBarTime,
      r.lastPrice.toFixed(2),
      r.changePct.toFixed(2),
      r.daily.sma.toFixed(2),
      r.daily.rsi.toFixed(2),
      r.hourly.close.toFixed(2),
      r.hourly.sma.toFixed(2),
      r.hourly.rsi.toFixed(2),
      r.pivots.pp.toFixed(2),
      r.entryPlan ? r.entryPlan.entrySpotValue.toFixed(2) : '',
      r.entryPlan ? `${r.displaySymbol} ${r.entryPlan.nextAtmCeStrike} CE` : '',
      r.entryPlan ? `${r.displaySymbol} ${r.entryPlan.nextAtmPeStrike} PE` : '',
      r.entryPlan ? `${r.entryPlan.firstTarget.label} ${r.entryPlan.firstTarget.price.toFixed(2)}` : '',
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nse_${scanMode}_matched_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openBearishAtmPeInspector = (symbol: string) => {
    setPreferredStrikeKey('pe_atm');
    setPreferredInspectMode('bearish');
    setPreferredSignalSlot(null);
    setSelectedSymbol(symbol);
    setActiveTab('entry_exit');
  };

  const confirmedCount = useMemo(
    () => (scanData?.results ?? []).filter((r) => r.sectorConfirmation?.confirmed).length,
    [scanData]
  );

  const fnoSatisfiedCount = useMemo(
    () => fnoBatchAlerts.filter((a) => Boolean(a.touchedVwap)).length,
    [fnoBatchAlerts]
  );
  const fnoWaitingCount = Math.max(0, allFnoCandidates.length - fnoSatisfiedCount);

  const bearishReadyCount = useMemo(
    () =>
      bearishFuturesData?.alertCount ??
      (bearishFuturesData?.results ?? []).filter(
        (r) =>
          Boolean(r.first15mLowBroken ?? r.first1hLowBroken) &&
          Boolean(r.optFirst15mHighBroken ?? r.optFirst1hHighBroken) &&
          (r.spotMove150Passed ?? r.changePct <= -1.5)
      ).length,
    [bearishFuturesData]
  );
  const totalEntryReadyCount = fnoSatisfiedCount + bearishReadyCount;

  const switchTab = useCallback((tabId: ActiveTab) => {
    if (tabId !== 'entry_exit') {
      setPreferredStrikeKey(null);
      setPreferredInspectMode(null);
      setPreferredSignalSlot(null);
    }
    setActiveTab(tabId);
    setMobileMoreOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const mobilePageTitle = useMemo(() => {
    switch (activeTab) {
      case 'scanner':
        return 'F&O Scanner';
      case 'entry_exit':
        return 'Entry & Exit';
      case 'divergence':
        return 'Nifty vs Bank Nifty';
      case 'bearish_futures':
        return 'Bearish Futures';
      case 'swing':
        return 'Cash Swing';
      case 'backtest':
        return '1Y Backtest';
      case 'journal':
        return 'Option Journal';
      case 'rules':
        return '14 Rules Matrix';
      case 'python':
        return 'Python Engine';
      default:
        return 'NSE Scanner';
    }
  }, [activeTab]);

  const effectiveAvailableSlots = isMarketClosed ? NSE_HOURLY_SLOTS : istContext.availableSlots;
  const effectiveCurrentSlot: CandleSlot = isMarketClosed ? '15:15' : istContext.currentSlot;

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800 sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-[52px] md:h-16 flex items-center justify-between gap-2 sm:gap-5">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              switchTab(
                activeTab === 'swing'
                  ? 'swing'
                  : activeTab === 'bearish_futures'
                  ? 'bearish_futures'
                  : 'scanner'
              );
            }}
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate min-w-0"
          >
            <span className="md:hidden">{mobilePageTitle}</span>
            <span className="hidden md:inline">
              {activeTab === 'swing'
                ? 'NSE Cash Swing'
                : activeTab === 'bearish_futures'
                ? 'NSE Bearish Futures'
                : 'NSE Futures Scanner'}
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium">
            {(
              [
                ['scanner', 'F&O Scanner'],
                ['entry_exit', 'Entry & Exit'],
                ['divergence', 'Nifty vs BN'],
                ['swing', 'Swing Screener'],
                ['bearish_futures', 'Bearish Futures'],
                ['backtest', 'Backtest'],
                ['journal', 'Journal'],
                ['rules', 'Rules'],
                ['python', 'Python'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => switchTab(tabId)}
                className={`py-1 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                  activeTab === tabId
                    ? 'border-slate-900 dark:border-blue-400 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span>{label}</span>
                {tabId === 'divergence' && indexDivergenceData?.currentDivergence?.isDivergence && (
                  <span
                    title={indexDivergenceData.currentDivergence.label}
                    className={`w-2 h-2 rounded-full ${
                      indexDivergenceData.currentDivergence.direction === 'NIFTY_GREEN_BN_RED'
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                    }`}
                  />
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div
              title={
                isMarketLive
                  ? `NSE Live Trading Session · ${istContext.hhmmText}`
                  : `NSE Market Closed · Alerts Paused (${istContext.hhmmText})`
              }
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-h-[36px] md:min-h-[34px] rounded-xl md:rounded-md border text-[10px] sm:text-[11px] font-semibold tracking-wide whitespace-nowrap ${
                isMarketLive
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span className="relative flex h-2 w-2 shrink-0">
                {isMarketLive && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isMarketLive ? 'bg-emerald-600' : 'bg-red-500'
                  }`}
                />
              </span>
              <span className="sm:hidden">{isMarketLive ? 'LIVE' : 'CLOSED'}</span>
              <span className="hidden sm:inline">{isMarketLive ? 'MARKET LIVE' : 'MARKET CLOSED'}</span>
            </div>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
              className="inline-flex items-center justify-center gap-1.5 min-w-[40px] md:min-w-0 px-2 md:px-2.5 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl md:rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-600" />
              )}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            {activeTab === 'swing' ? (
              <button
                type="button"
                onClick={() => setSwingScanTick((t) => t + 1)}
                disabled={swingLoading}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-medium bg-blue-600 text-white rounded-xl md:rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span className="sm:hidden">{swingLoading ? '...' : 'Scan'}</span>
                <span className="hidden sm:inline">{swingLoading ? 'Scanning...' : 'Scan Cash'}</span>
              </button>
            ) : activeTab === 'bearish_futures' ? (
              <button
                type="button"
                onClick={() => setBearishFuturesScanTick((t) => t + 1)}
                disabled={bearishFuturesLoading}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-medium bg-blue-600 text-white rounded-xl md:rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span className="sm:hidden">{bearishFuturesLoading ? '...' : 'Scan'}</span>
                <span className="hidden sm:inline">{bearishFuturesLoading ? 'Scanning...' : 'Scan Bearish'}</span>
              </button>
            ) : activeTab === 'divergence' ? (
              <button
                type="button"
                onClick={() => void fetchIndexDivergence(true, false)}
                disabled={indexDivergenceLoading}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-medium bg-blue-600 text-white rounded-xl md:rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
              >
                <Activity className="w-3.5 h-3.5" />
                <span className="sm:hidden">{indexDivergenceLoading ? '...' : 'Ticks'}</span>
                <span className="hidden sm:inline">{indexDivergenceLoading ? 'Updating...' : 'Refresh Ticks'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  switchTab('scanner');
                  void executeScan();
                }}
                disabled={isScanning || enabledCount === 0}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-medium bg-blue-600 text-white rounded-xl md:rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span className="sm:hidden">{isScanning ? '...' : 'Scan'}</span>
                <span className="hidden sm:inline">{isScanning ? 'Scanning...' : 'Run Scanner'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 pt-3.5 pb-24 md:py-6">
        {activeTab === 'scanner' && (
          <div className="grid grid-cols-1 lg:grid-cols-[268px_1fr] gap-4 sm:gap-6 items-start">
            <aside className="border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-2xl md:rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 lg:hidden shrink-0" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    1-Hour Screener
                  </h2>
                  <span className="lg:hidden text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    ({scanMode === 'bullish' ? 'Bull' : 'Bear'} · {candleSlot})
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="inline-flex items-center gap-1 min-h-[36px] px-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileScannerFiltersOpen((v) => !v)}
                    className="lg:hidden inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {mobileScannerFiltersOpen ? 'Hide' : 'Filters'}
                    {mobileScannerFiltersOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
              <div className={`${mobileScannerFiltersOpen ? 'block' : 'hidden'} lg:block p-4 sm:p-5 space-y-4 sm:space-y-5`}>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Scans every 1-hour candle and checks Top 3 Gainer &amp; Loser sectors.
              </p>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Scan Direction</div>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setScanMode('bullish');
                      void executeScan({ mode: 'bullish' });
                    }}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      scanMode === 'bullish'
                        ? 'bg-white dark:bg-slate-900 text-green-700 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Bullish
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScanMode('bearish');
                      void executeScan({ mode: 'bearish' });
                    }}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      scanMode === 'bearish'
                        ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Bearish
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    1-Hour Time Slot
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {istContext.hhmmText}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {effectiveAvailableSlots.map((slot) => {
                    const isActive = candleSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => {
                          setCandleSlot(slot);
                          void executeScan({
                            candleSlot:
                              !isMarketClosed && slot === effectiveCurrentSlot ? 'latest' : slot,
                          });
                        }}
                        className={`py-2 min-h-[38px] text-xs font-mono font-semibold rounded border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-slate-900 dark:bg-blue-600 border-slate-900 dark:border-blue-600 text-white'
                            : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="universe-select"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Futures Segment
                </label>
                <select
                  id="universe-select"
                  value={universe}
                  onChange={(e) => {
                    const nextU = e.target.value as UniverseId;
                    setUniverse(nextU);
                    if (nextU !== 'custom') {
                      void executeScan({ universe: nextU });
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all_nse_fno">NSE Futures + Indices (220+)</option>
                  <option value="nifty50_fno">Nifty 50 &amp; Index Futures</option>
                  <option value="bank_fin_fno">Banking &amp; Fin F&amp;O</option>
                  <option value="custom">Custom Watchlist</option>
                </select>
              </div>

              {universe === 'custom' && (
                <div>
                  <label
                    htmlFor="custom-symbols"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    NSE Symbols (comma separated)
                  </label>
                  <textarea
                    id="custom-symbols"
                    rows={3}
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder="AMBUJACEM, AXISBANK, HDFCBANK"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoScanHourly}
                    onChange={(e) => setAutoScanHourly(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                  />
                  Auto-scan on every 1-hour candle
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

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioContext();
                      setAudioAlertsEnabled((prev) => {
                        const next = !prev;
                        if (next) {
                          window.setTimeout(() => playScanMatchChime(), 40);
                          void requestDesktopNotificationPermission().then((perm) =>
                            setNotifPerm(perm)
                          );
                        }
                        return next;
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors cursor-pointer ${
                      audioAlertsEnabled
                        ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {audioAlertsEnabled ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                    {audioAlertsEnabled ? 'Audio Alerts: ON' : 'Audio Alerts: OFF'}
                  </button>

                  {audioAlertsEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudioContext();
                        playScanMatchChime();
                      }}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline-offset-2 hover:underline cursor-pointer"
                    >
                      Test
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void executeScan()}
                  disabled={isScanning || enabledCount === 0}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {isScanning
                    ? 'Scanning 1H Candles...'
                    : `Scan ${scanMode === 'bullish' ? 'Bullish' : 'Bearish'} Stocks`}
                </button>
              </div>
              </div>
            </aside>

            <section className="space-y-5 min-w-0">
              <IndexDivergenceMiniCards
                data={indexDivergenceData}
                loading={indexDivergenceLoading}
                onOpenFullView={() => switchTab('divergence')}
              />

              {/* Strategy Slot Sub-Navigation Bar */}
              <div className="border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-2xl md:rounded-lg shadow-sm p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
                    {STRATEGY_SLOT_DEFS.map((slot) => {
                      const isActive = activeStrategySlot === slot.id;
                      const slotLabel =
                        scanMode === 'bearish' && slot.bearishLabel ? slot.bearishLabel : slot.label;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => handleSelectStrategySlot(slot.id)}
                          disabled={isScanning}
                          className={`px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                            isActive
                              ? scanMode === 'bearish'
                                ? 'bg-red-700 border-red-700 text-white'
                                : 'bg-slate-900 dark:bg-blue-600 border-slate-900 dark:border-blue-600 text-white'
                              : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {slotLabel}
                        </button>
                      );
                    })}
                    {activeStrategySlot === 'custom' && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('rules')}
                        className="px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-md border bg-blue-600 border-blue-600 text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Custom ({enabledCount}/14)
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    {notifPerm === 'default' && (
                      <button
                        type="button"
                        onClick={() =>
                          void requestDesktopNotificationPermission().then((perm) =>
                            setNotifPerm(perm)
                          )
                        }
                        className="px-2.5 py-1.5 min-h-[34px] text-[11px] font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        Enable Browser Popup
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('rules')}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 whitespace-nowrap cursor-pointer"
                    >
                      Edit Rules ({enabledCount}/14)
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{activeStrategySlotLabel}</span>
                    {' · '}
                    {activeStrategySlotDef
                      ? scanMode === 'bearish' && activeStrategySlotDef.bearishDesc
                        ? activeStrategySlotDef.bearishDesc
                        : activeStrategySlotDef.shortDesc
                      : `${enabledCount} custom rules active`}
                  </span>
                  {scanData && !isScanning && (
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                      {filteredResults.length} / {scanData.matchedCount} shown
                    </span>
                  )}
                </div>
              </div>

              {scanError && (
                <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded-lg px-4 py-3 text-sm shadow-sm">
                  {scanError}
                </div>
              )}

              {!scanData && !isScanning && (
                <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-6 space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                    <div>
                      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {scanMode === 'bullish'
                          ? 'NSE Futures Bullish 1-Hour Screener'
                          : 'NSE Futures Bearish 1-Hour Screener'}
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                        Shows strictly matching stocks alongside the Top 3 Gainer &amp; Top 3 Loser sectors for confirmation. Click any stock to inspect 1-Hour VWAP &amp; Fibonacci Pivot entry/exit.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void executeScan()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Run {scanMode === 'bullish' ? 'Bullish' : 'Bearish'} Scanner
                    </button>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                      {activeStrategySlotLabel} Conditions ({enabledCount}/14 Active)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {rulesMeta
                        .filter((r) => Boolean(enabledRules[r.id]))
                        .map((rule, idx) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-md bg-slate-50/70 dark:bg-slate-800/60 text-xs"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-mono text-slate-400 dark:text-slate-500 mr-2">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <span className="text-slate-800 dark:text-slate-200 font-medium">{rule.expression}</span>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 font-mono shrink-0">
                              {rule.timeframe}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              {isScanning && (
                <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                  <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Scanning {activeStrategySlotLabel} ({scanMode === 'bullish' ? 'Bullish' : 'Bearish'}) and NSE Sectoral Indices...
                    </div>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Daily + 1-Hour</span>
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div key={idx} className="px-5 py-3 flex items-center gap-4">
                        <div className="h-4 w-24 bg-slate-200/70 dark:bg-slate-800 rounded" />
                        <div className="h-4 w-20 bg-slate-100 dark:bg-slate-800/70 rounded" />
                        <div className="h-4 flex-1 bg-slate-100 dark:bg-slate-800/70 rounded" />
                        <div className="h-4 w-16 bg-slate-200/70 dark:bg-slate-800 rounded" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {scanData && !isScanning && (
                <>
                  {scanData.marketStatus === 'CLOSED' && (
                    <div className="border border-amber-300 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
                      <span className="font-semibold">
                        NSE Market Closed Today · Showing Last Trading Day ({scanData.lastTradingDate ?? scanData.lastCandleTime.slice(0, 10)})
                      </span>
                      <span className="font-mono text-amber-800 dark:text-amber-300">
                        Selected 1H Candle: {scanData.lastCandleTime} IST · Session Close: {scanData.lastTradingBarTime ?? scanData.lastCandleTime}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-2xl md:rounded-lg shadow-sm divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Matched Stocks</div>
                      <div
                        className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                          scanData.mode === 'bullish' ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {scanData.matchedCount}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {fnoBatchAlerts.length > 0 ? (
                          <span>
                            <span className="font-semibold text-green-700 dark:text-emerald-400">{fnoSatisfiedCount} Ready</span> in Entry &amp; Exit ·{' '}
                            <span className="font-semibold text-amber-700 dark:text-amber-400">{fnoWaitingCount} Waiting</span> in Scanner ({allFnoCandidates.length} across 1H slots)
                          </span>
                        ) : newMatchesBanner ? (
                          newMatchesBanner
                        ) : (
                          `${confirmedCount} in Top 3 ${scanData.mode === 'bullish' ? 'Gainer' : 'Loser'} Sectors`
                        )}
                      </div>
                    </div>

                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {scanData.marketStatus === 'CLOSED' ? 'Last Trading Session' : '1-Hour Candle'}
                      </div>
                      <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                        {scanData.lastCandleTime}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {scanData.mode === 'bullish' ? 'Bullish Breakout' : 'Bearish Breakdown'}
                      </div>
                    </div>

                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Scan Completed</div>
                      <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5">
                        {(scanData.durationMs / 1000).toFixed(2)}s
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono">
                        {new Date(scanData.scannedAt).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-[1fr_272px] gap-5 items-start">
                    <div className="border border-slate-200/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-2xl md:rounded-lg shadow-sm overflow-hidden min-w-0">
                      <div className="px-3.5 sm:px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                          <div className="relative flex-1 sm:flex-none">
                            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Search matched symbol"
                              className="pl-8 pr-3 py-2 min-h-[40px] text-sm sm:text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 w-full sm:w-48"
                            />
                          </div>

                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px]">
                            <input
                              type="checkbox"
                              checked={onlySectorConfirmed}
                              onChange={(e) => setOnlySectorConfirmed(e.target.checked)}
                              className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                            />
                            Top 3 {scanData.mode === 'bullish' ? 'Gainer' : 'Loser'} Sectors Only
                          </label>

                          <span className="hidden lg:inline text-[11px] text-slate-500 dark:text-slate-400">
                            Click any row for Entry Spot, Next-ATM CE/PE &amp; Targets in Entry &amp; Exit
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={handleExportCsv}
                          disabled={filteredResults.length === 0}
                          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export CSV
                        </button>
                      </div>

                      {filteredResults.length === 0 ? (
                        <div className="p-8 text-center">
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                            No stocks matched the {activeStrategySlotLabel} ({scanData.mode}) rules
                            {onlySectorConfirmed ? ' in the Top 3 sectors' : ''}.
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
                            Try selecting another strategy slot, a 1-hour candle slot (such as 09:15), or unchecking the Top 3 Sector filter.
                          </p>
                          <div className="flex items-center justify-center gap-3">
                            {onlySectorConfirmed && (
                              <button
                                type="button"
                                onClick={() => setOnlySectorConfirmed(false)}
                                className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Show All Matched
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setCandleSlot('09:15');
                                void executeScan({ candleSlot: '09:15' });
                              }}
                              className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Check 09:15 1H Candle
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                        {/* Mobile F&O Scanner Cards */}
                        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                          {filteredResults.map((stock) => {
                            const sc = stock.sectorConfirmation;
                            const alertInfo = fnoAlertBySymbol.get(stock.displaySymbol);
                            const isEntered = Boolean(alertInfo?.touchedVwap);
                            const waitOptAngle = alertInfo?.optionAngleDeg ?? alertInfo?.vwapAngleDeg ?? 0;
                            return (
                              <div
                                key={`m-${stock.symbol}`}
                                onClick={() => openStockInspector(stock)}
                                className="p-3.5 space-y-2 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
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
                                          sc?.confirmed
                                            ? stock.mode === 'bullish'
                                              ? 'text-green-700 dark:text-emerald-400'
                                              : 'text-red-700 dark:text-red-400'
                                            : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                      >
                                        {sc?.confirmed ? sc.label : sc?.indexName ?? stock.sector}
                                      </span>
                                    </div>
                                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
                                      ₹{stock.lastPrice.toFixed(2)} · D RSI {stock.daily.rsi.toFixed(1)} · 1H RSI {stock.hourly.rsi.toFixed(1)}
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
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span
                                    className={`font-mono font-semibold truncate ${
                                      isEntered ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    {isEntered
                                      ? `Entered ${alertInfo?.vwapHitAt ?? 'Live'} IST (${alertInfo?.triggerSource ?? 'Opt VWAP'})`
                                      : fnoBatchLoading && !alertInfo
                                      ? 'Checking Opt 45° VWAP...'
                                      : alertInfo?.touchedOptionVwapOnly && alertInfo?.spotMove150Passed === false
                                      ? `Waiting ${stock.mode === 'bearish' ? '≤ -1.50%' : '≥ +1.50%'} (Now ${stock.changePct >= 0 ? '+' : ''}${stock.changePct.toFixed(2)}%)`
                                      : `Waiting ${alertInfo?.nextWaitSlot ?? 'Next'}+ (Opt ${waitOptAngle >= 0 ? '+' : ''}${waitOptAngle.toFixed(0)}°)`}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                                    {isEntered ? 'Entry & Exit' : 'Inspect'}
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <th className="py-2.5 px-3.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('symbol')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    Stock
                                    <ArrowDownUp className="w-3 h-3" />
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('sectorConf')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    Sector Check
                                    <ArrowDownUp className="w-3 h-3" />
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('lastPrice')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    Close (₹)
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('changePct')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    1D %
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('dailyRsi')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    D RSI
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleSort('hourlyRsi')}
                                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    1H RSI
                                  </button>
                                </th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Rules</th>
                                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Option Entry Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                              {filteredResults.map((stock) => {
                                const sc = stock.sectorConfirmation;
                                const alertInfo = fnoAlertBySymbol.get(stock.displaySymbol);
                                const isEntered = Boolean(alertInfo?.touchedVwap);
                                const waitOptAngle = alertInfo?.optionAngleDeg ?? alertInfo?.vwapAngleDeg ?? 0;
                                return (
                                  <tr
                                    key={stock.symbol}
                                    onClick={() => openStockInspector(stock)}
                                    className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                                  >
                                    <td className="py-2.5 px-3.5 align-middle">
                                      <div className="flex items-center gap-1">
                                        <span className="font-bold text-slate-900 dark:text-slate-100">
                                          {stock.displaySymbol}
                                        </span>
                                        <CopySymbolButton
                                          text={stock.displaySymbol}
                                          stopPropagation
                                        />
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {stock.sector}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3.5 align-middle whitespace-nowrap">
                                      {sc?.confirmed ? (
                                        <span
                                          className={`inline-flex items-center gap-1 font-bold ${
                                            stock.mode === 'bullish'
                                              ? 'text-green-700 dark:text-emerald-400'
                                              : 'text-red-700 dark:text-red-400'
                                          }`}
                                        >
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
                                    <td className="py-2.5 px-3.5 align-middle text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                      {stock.lastPrice.toFixed(2)}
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
                                    <td
                                      className={`py-2.5 px-3.5 align-middle text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                        stock.mode === 'bullish' ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      {stock.daily.rsi.toFixed(1)}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3.5 align-middle text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                        stock.mode === 'bullish' ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                                      }`}
                                    >
                                      {stock.hourly.rsi.toFixed(1)}
                                    </td>
                                    <td className="py-2.5 px-3.5 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {stock.passedRulesCount}/{stock.totalEnabledRules}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3.5 align-middle text-right whitespace-nowrap">
                                      <div className="inline-flex flex-col items-end">
                                        <span
                                          className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                                            isEntered ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                                          }`}
                                        >
                                          {isEntered
                                            ? `Entered ${alertInfo?.vwapHitAt ?? 'Live'} IST`
                                            : fnoBatchLoading && !alertInfo
                                            ? 'Checking...'
                                            : alertInfo?.touchedOptionVwapOnly && alertInfo?.spotMove150Passed === false
                                            ? `Waiting ${stock.mode === 'bearish' ? '≤ -1.50%' : '≥ +1.50%'}`
                                            : `Waiting ${alertInfo?.nextWaitSlot ?? 'Next'}+`}
                                          <ChevronRight className="w-3.5 h-3.5" />
                                        </span>
                                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                          {isEntered
                                            ? `${alertInfo?.contract ?? ''} · ${alertInfo?.triggerSource ?? 'Opt VWAP'}`
                                            : alertInfo?.touchedOptionVwapOnly && alertInfo?.spotMove150Passed === false
                                            ? `Opt Hit · Stock ${stock.changePct >= 0 ? '+' : ''}${stock.changePct.toFixed(2)}%`
                                            : alertInfo
                                            ? `Opt ${waitOptAngle >= 0 ? '+' : ''}${waitOptAngle.toFixed(1)}° (Req ≥45°)`
                                            : stock.entryPlan?.recommendedContract ?? ''}
                                        </span>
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

                    <SectorPanel sectorSummary={scanData.sectorSummary} mode={scanData.mode} />
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === 'entry_exit' && (
          <EntryExitView
            scanData={scanData}
            sharedFnoAlerts={fnoBatchAlerts}
            sharedFnoLoading={fnoBatchLoading}
            onRefreshSharedFnoAlerts={() => refreshFnoEntryAlerts(true, false)}
            bearishFuturesData={bearishFuturesData}
            swingData={swingData}
            bearishFuturesLoading={bearishFuturesLoading}
            swingLoading={swingLoading}
            onRunBearishFutures={() => void runManualBearishFuturesScan()}
            onRunSwingScan={() => void runManualSwingScan()}
            scanMode={scanMode}
            selectedSymbol={selectedSymbol}
            preferredStrikeKey={preferredStrikeKey}
            preferredMode={preferredInspectMode}
            preferredSignalSlot={preferredSignalSlot}
            isMarketLive={isMarketLive}
            indexDivergence={indexDivergenceData}
            onOpenDivergence={() => switchTab('divergence')}
            audioAlertsEnabled={audioAlertsEnabled}
            onToggleAudioAlerts={() => {
              unlockAudioContext();
              setAudioAlertsEnabled((prev) => !prev);
            }}
            onSelectSymbol={setSelectedSymbol}
            onBackToScanner={() =>
              setActiveTab(preferredStrikeKey === 'pe_atm' ? 'bearish_futures' : 'scanner')
            }
            onLogToJournal={(prefill) => {
              setJournalPrefill(prefill);
              setActiveTab('journal');
            }}
            onTriggerAlertPopup={pushAlertPopup}
          />
        )}

        {activeTab === 'divergence' && (
          <IndexDivergenceView
            data={indexDivergenceData}
            loading={indexDivergenceLoading}
            error={indexDivergenceError}
            isMarketLive={isMarketLive}
            audioAlertsEnabled={audioAlertsEnabled}
            onToggleAudioAlerts={() => {
              unlockAudioContext();
              setAudioAlertsEnabled((prev) => !prev);
            }}
            onRefresh={(force) => void fetchIndexDivergence(Boolean(force), false)}
          />
        )}

        {activeTab === 'swing' && (
          <SwingScreenerView
            externalScanTick={swingScanTick}
            initialData={swingData}
            onDataLoaded={setSwingData}
            onLoadingChange={setSwingLoading}
          />
        )}

        {activeTab === 'bearish_futures' && (
          <BearishFuturesView
            externalScanTick={bearishFuturesScanTick}
            initialData={bearishFuturesData}
            indexDivergence={indexDivergenceData}
            onOpenDivergence={() => switchTab('divergence')}
            onDataLoaded={(bfPayload) => {
              setBearishFuturesData(bfPayload);
              notifyBearishFuturesReadyOnce(bfPayload);
            }}
            onLoadingChange={setBearishFuturesLoading}
            onInspectAtmPe={openBearishAtmPeInspector}
            onOpenBacktest={() => {
              setBacktestStrategy('bearish_futures');
              setBacktestSyncTick((t) => t + 1);
              setActiveTab('backtest');
            }}
          />
        )}

        {activeTab === 'backtest' && (
          <BacktestView
            initialStrategy={backtestStrategy}
            strategySyncTick={backtestSyncTick}
          />
        )}

        {activeTab === 'journal' && (
          <OptionJournalView
            prefill={journalPrefill}
            onClearPrefill={() => setJournalPrefill(null)}
          />
        )}

        {activeTab === 'rules' && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
            <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {scanMode === 'bullish' ? 'Bullish' : 'Bearish'} Strategy Filter Matrix (14 Conditions)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Toggle individual Chartink conditions on or off, then run the 1-hour Python scanner.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md">
                  <button
                    type="button"
                    onClick={() => setScanMode('bullish')}
                    className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded cursor-pointer ${
                      scanMode === 'bullish' ? 'bg-white dark:bg-slate-900 text-green-700 dark:text-emerald-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Bullish
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('bearish')}
                    className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded cursor-pointer ${
                      scanMode === 'bearish' ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Bearish
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Reset All 14
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('scanner');
                    void executeScan();
                  }}
                  disabled={isScanning || enabledCount === 0}
                  className="px-4 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                >
                  Apply &amp; Run Scanner
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {rulesMeta.map((rule, idx) => {
                const enabled = Boolean(enabledRules[rule.id]);
                return (
                  <label
                    key={rule.id}
                    className="px-4 sm:px-6 py-3.5 min-h-[48px] flex items-center justify-between gap-3 sm:gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleRule(rule.id)}
                        className="mt-0.5 sm:mt-0 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600 shrink-0"
                      />
                      <span className="text-xs font-mono text-slate-400 dark:text-slate-500 w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                          {rule.expression}
                        </div>
                        <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                          {rule.timeframe} · {rule.shortLabel}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-medium shrink-0 ${
                        enabled ? 'text-green-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {enabled ? 'Active' : 'Disabled'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'python' && <PythonExportView />}
      </main>

      <AlertNotificationPopup popups={alertPopups} onDismiss={dismissAlertPopup} />

      {/* Mobile More Workspaces Bottom Sheet */}
      {mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label="Workspaces and controls"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-2xl px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-4 animate-sheet-up"
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />

            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Workspaces &amp; Controls
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isMarketLive ? 'NSE Live Session' : 'NSE Market Closed'} · {istContext.hhmmText} IST
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close menu"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: 'divergence' as const,
                    label: 'Nifty vs BN',
                    sub: indexDivergenceData?.currentDivergence?.isDivergence
                      ? 'Divergence Active'
                      : '1m Spot Ticks',
                    Icon: Activity,
                    tone: indexDivergenceData?.currentDivergence?.isDivergence
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400',
                  },
                  {
                    id: 'backtest' as const,
                    label: '1Y Backtest',
                    sub: 'F&O & Bearish ROI',
                    Icon: History,
                    tone: 'text-blue-600 dark:text-blue-400',
                  },
                  {
                    id: 'swing' as const,
                    label: 'Cash Swing',
                    sub: 'ATH / 52W Keltner',
                    Icon: TrendingUp,
                    tone: 'text-emerald-600 dark:text-emerald-400',
                  },
                  {
                    id: 'rules' as const,
                    label: '14 Rules',
                    sub: `${enabledCount}/14 Active`,
                    Icon: SlidersHorizontal,
                    tone: 'text-amber-600 dark:text-amber-400',
                  },
                  {
                    id: 'python' as const,
                    label: 'Python Engine',
                    sub: 'Source & Endpoints',
                    Icon: Code2,
                    tone: 'text-slate-700 dark:text-slate-300',
                  },
                ] as const
              ).map(({ id, label, sub, Icon, tone }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => switchTab(id)}
                    className={`${id === 'divergence' ? 'col-span-2 ' : ''}min-h-[72px] p-3.5 rounded-2xl border text-left transition-all active:scale-[0.98] flex flex-col justify-between cursor-pointer ${
                      selected
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon className={`w-5 h-5 ${tone}`} />
                      {selected && (
                        <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="mt-2">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                        {label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {sub}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 min-h-[52px] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioContext();
                    setAudioAlertsEnabled((prev) => !prev);
                  }}
                  className="flex-1 flex items-center gap-3 text-left min-h-[44px] cursor-pointer"
                >
                  {audioAlertsEnabled ? (
                    <Volume2 className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                  ) : (
                    <VolumeX className="w-5 h-5 text-slate-400 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Audio Alerts
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {audioAlertsEnabled ? 'Sound chimes active during live NSE hours' : 'Muted'}
                    </div>
                  </div>
                </button>
                <span
                  className={`text-xs font-semibold font-mono ${
                    audioAlertsEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {audioAlertsEnabled ? 'ON' : 'OFF'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="w-full px-4 py-2.5 min-h-[52px] flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/80 transition-colors"
              >
                <div className="flex items-center gap-3">
                  {theme === 'dark' ? (
                    <Sun className="w-5 h-5 text-amber-400 shrink-0" />
                  ) : (
                    <Moon className="w-5 h-5 text-slate-600 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Appearance Theme
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {theme === 'dark' ? 'Dark Mode enabled' : 'Light Mode enabled'}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Switch to {theme === 'dark' ? 'Light' : 'Dark'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Mobile Bottom Menu Panel */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-lg border-t border-slate-200/90 dark:border-slate-800 shadow-[0_-8px_24px_-6px_rgba(15,23,42,0.1)] dark:shadow-[0_-8px_24px_-6px_rgba(0,0,0,0.45)] pb-safe"
      >
        <div className="grid grid-cols-5 h-[60px] items-center px-1">
          <button
            type="button"
            onClick={() => switchTab('scanner')}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-transform duration-150 active:scale-95 cursor-pointer ${
              activeTab === 'scanner' && !mobileMoreOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {activeTab === 'scanner' && !mobileMoreOpen && (
              <span className="absolute top-0.5 w-6 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400" />
            )}
            <Activity className="w-5 h-5 stroke-[2.1]" />
            <span className="text-[10px] font-semibold tracking-tight leading-none mt-1 whitespace-nowrap">
              Scanner
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('bearish_futures')}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-transform duration-150 active:scale-95 cursor-pointer ${
              activeTab === 'bearish_futures' && !mobileMoreOpen
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {activeTab === 'bearish_futures' && !mobileMoreOpen && (
              <span className="absolute top-0.5 w-6 h-[2.5px] rounded-full bg-red-600 dark:bg-red-400" />
            )}
            <div className="relative">
              <TrendingDown className="w-5 h-5 stroke-[2.1]" />
              {bearishReadyCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-mono font-bold flex items-center justify-center leading-none">
                  {bearishReadyCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold tracking-tight leading-none mt-1 whitespace-nowrap">
              Bearish
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('entry_exit')}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-transform duration-150 active:scale-95 cursor-pointer ${
              activeTab === 'entry_exit' && !mobileMoreOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {activeTab === 'entry_exit' && !mobileMoreOpen && (
              <span className="absolute top-0.5 w-6 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400" />
            )}
            <div className="relative">
              <Crosshair className="w-5 h-5 stroke-[2.1]" />
              {totalEntryReadyCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-mono font-bold flex items-center justify-center leading-none">
                  {totalEntryReadyCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold tracking-tight leading-none mt-1 whitespace-nowrap">
              Entry
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('journal')}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-transform duration-150 active:scale-95 cursor-pointer ${
              activeTab === 'journal' && !mobileMoreOpen
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {activeTab === 'journal' && !mobileMoreOpen && (
              <span className="absolute top-0.5 w-6 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400" />
            )}
            <BookOpen className="w-5 h-5 stroke-[2.1]" />
            <span className="text-[10px] font-semibold tracking-tight leading-none mt-1 whitespace-nowrap">
              Journal
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMoreOpen((prev) => !prev)}
            aria-expanded={mobileMoreOpen}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-transform duration-150 active:scale-95 cursor-pointer ${
              mobileMoreOpen || ['divergence', 'backtest', 'swing', 'rules', 'python'].includes(activeTab)
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {(mobileMoreOpen || ['divergence', 'backtest', 'swing', 'rules', 'python'].includes(activeTab)) && (
              <span className="absolute top-0.5 w-6 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400" />
            )}
            <div className="relative">
              <LayoutGrid className="w-5 h-5 stroke-[2.1]" />
              {indexDivergenceData?.currentDivergence?.isDivergence && (
                <span className="absolute -top-1 -right-1.5 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-slate-900" />
              )}
            </div>
            <span className="text-[10px] font-semibold tracking-tight leading-none mt-1 whitespace-nowrap">
              Menu
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
