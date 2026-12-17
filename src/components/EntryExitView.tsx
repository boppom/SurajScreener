import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BearishFuturesMatch,
  BearishFuturesResponse,
  BearishFuturesSpotPlan,
  EntryAlertsBatchResponse,
  IndexDivergenceResponse,
  IntradaySetupResponse,
  JournalPrefill,
  OptionChartKey,
  ScanMode,
  ScanResponse,
  ScannedStock,
  SectorConfirmation,
  SectorSummary,
  StockEntryAlertCard,
  SwingScanResponse,
  SwingStockMatch,
} from '../types/scanner';
import {
  getNotificationPermissionState,
  hasAlertBeenReceived,
  isBearishCrossCurrent,
  isLiveNseSession,
  markAlertsReceived,
  playOptionVwapTouchChime,
  requestDesktopNotificationPermission,
  sendDesktopAlertNotification,
  unlockAudioContext,
} from '../utils/soundAlerts';
import type { AlertPopupItem } from './AlertNotificationPopup';
import { CopySymbolButton } from './CopySymbolButton';
import { IndexDivergenceMiniCards } from './IndexDivergenceMiniCards';
import { IntradayVwapChart } from './IntradayVwapChart';

type EntryStrategyTab = 'fno_scanner' | 'bearish_futures' | 'swing_screener';

const NSE_SLOT_ORDER = ['09:15', '10:15', '11:15', '12:15', '13:15', '14:15', '15:15'] as const;

function resolveActiveSignalSlot(scanData: ScanResponse | null): string {
  if (scanData?.candleSlot && scanData.candleSlot !== 'latest') {
    return scanData.candleSlot;
  }
  const barText =
    scanData?.results?.[0]?.lastBarTime ||
    scanData?.lastCandleTime ||
    scanData?.lastTradingBarTime ||
    '';
  const match = barText.match(/\b(\d{2}:\d{2})\b/);
  if (match && (NSE_SLOT_ORDER as readonly string[]).includes(match[1])) {
    return match[1];
  }
  return '09:15';
}

function getNextWaitSlotLabel(signalSlot: string): string | null {
  const idx = (NSE_SLOT_ORDER as readonly string[]).indexOf(signalSlot);
  if (idx >= 0 && idx + 1 < NSE_SLOT_ORDER.length) {
    return NSE_SLOT_ORDER[idx + 1];
  }
  return null;
}

function formatTop3SectorLabel(
  sc: SectorConfirmation | undefined,
  mode: ScanMode,
  fallbackSector?: string,
  verbose = false
): string {
  const indexName = sc?.indexName || fallbackSector || 'Sector';
  const targetGroup = mode === 'bullish' ? 'Top 3 Gainers' : 'Top 3 Losers';
  if (sc?.confirmed) {
    if (verbose) {
      return `${targetGroup}: YES (${sc.label})`;
    }
    return sc.label;
  }
  if (mode === 'bullish' && sc?.status === 'TOP_LOSER') {
    return verbose
      ? `Top 3 Gainers: NO (Top #${sc.rank ?? ''} Loser · ${indexName})`
      : `Not Top 3 Gainers (${indexName})`;
  }
  if (mode === 'bearish' && sc?.status === 'TOP_GAINER') {
    return verbose
      ? `Top 3 Losers: NO (Top #${sc.rank ?? ''} Gainer · ${indexName})`
      : `Not Top 3 Losers (${indexName})`;
  }
  return verbose
    ? `${targetGroup}: NO (${indexName})`
    : `Not ${targetGroup} (${indexName})`;
}

const ENTRY_MOVE_PCT_THRESHOLD = 1.5;

function passesEntryMove150(
  changePct: number | null | undefined,
  mode: ScanMode
): boolean {
  if (changePct === null || changePct === undefined || !Number.isFinite(changePct)) {
    return false;
  }
  return mode === 'bearish'
    ? changePct <= -ENTRY_MOVE_PCT_THRESHOLD
    : changePct >= ENTRY_MOVE_PCT_THRESHOLD;
}

interface EntryExitViewProps {
  scanData: ScanResponse | null;
  sharedFnoAlerts?: StockEntryAlertCard[];
  sharedFnoLoading?: boolean;
  onRefreshSharedFnoAlerts?: () => Promise<void> | void;
  bearishFuturesData?: BearishFuturesResponse | null;
  swingData?: SwingScanResponse | null;
  bearishFuturesLoading?: boolean;
  swingLoading?: boolean;
  onRunBearishFutures?: () => void;
  onRunSwingScan?: () => void;
  scanMode: ScanMode;
  selectedSymbol: string | null;
  preferredStrikeKey?: OptionChartKey | null;
  preferredMode?: ScanMode | null;
  preferredSignalSlot?: string | null;
  isMarketLive?: boolean;
  indexDivergence?: IndexDivergenceResponse | null;
  onOpenDivergence?: () => void;
  audioAlertsEnabled?: boolean;
  onToggleAudioAlerts?: () => void;
  onSelectSymbol: (symbol: string) => void;
  onBackToScanner: () => void;
  onLogToJournal: (prefill: JournalPrefill) => void;
  onTriggerAlertPopup?: (popup: Omit<AlertPopupItem, 'id'>) => void;
}

function formatInr(amount: number): string {
  return amount.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatVolCompact(vol: number): string {
  if (vol >= 10000000) return `${(vol / 10000000).toFixed(2)}Cr`;
  if (vol >= 100000) return `${(vol / 100000).toFixed(2)}L`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(1)}K`;
  return String(vol);
}

export function EntryExitView({
  scanData,
  sharedFnoAlerts,
  sharedFnoLoading = false,
  onRefreshSharedFnoAlerts,
  bearishFuturesData = null,
  swingData = null,
  bearishFuturesLoading = false,
  swingLoading = false,
  onRunBearishFutures,
  onRunSwingScan,
  scanMode,
  selectedSymbol,
  preferredStrikeKey = null,
  preferredMode = null,
  preferredSignalSlot = null,
  isMarketLive,
  indexDivergence = null,
  onOpenDivergence,
  audioAlertsEnabled = true,
  onToggleAudioAlerts,
  onSelectSymbol,
  onBackToScanner,
  onLogToJournal,
  onTriggerAlertPopup,
}: EntryExitViewProps) {
  const results = scanData?.results ?? [];
  const allHourCandidates = scanData?.allHourCandidates ?? [];
  const bfResults = bearishFuturesData?.results ?? [];
  const swingResults = swingData?.results ?? [];
  const activeSignalSlot = useMemo(() => resolveActiveSignalSlot(scanData), [scanData]);
  const nextWaitSlotLabel = useMemo(() => getNextWaitSlotLabel(activeSignalSlot), [activeSignalSlot]);

  const activeFromScan: ScannedStock | null = selectedSymbol
    ? (results.find(
        (r) => r.symbol === selectedSymbol || r.displaySymbol === selectedSymbol
      ) ?? null)
    : (results[0] ?? null);

  const activeFromBearishFutures: BearishFuturesMatch | null = selectedSymbol
    ? (bfResults.find(
        (r) => r.symbol === selectedSymbol || r.displaySymbol === selectedSymbol
      ) ?? null)
    : (!activeFromScan ? (bfResults[0] ?? null) : null);

  const [activeStrategy, setActiveStrategy] = useState<EntryStrategyTab>(() =>
    preferredStrikeKey === 'pe_atm' ? 'bearish_futures' : 'fno_scanner'
  );
  const [selectedSwingSymbol, setSelectedSwingSymbol] = useState<string | null>(null);

  const [manualInput, setManualInput] = useState<string>('');
  const [manualOverrideActive, setManualOverrideActive] = useState<boolean>(false);
  const [symbolToInspect, setSymbolToInspect] = useState<string>(
    selectedSymbol
      ? selectedSymbol.replace(/\.NS$/i, '').toUpperCase()
      : ''
  );
  const [localModeOverride, setLocalModeOverride] = useState<ScanMode | null>(null);
  const [localStrikeOverride, setLocalStrikeOverride] = useState<OptionChartKey | null>(null);
  const [localSignalSlotOverride, setLocalSignalSlotOverride] = useState<string | null>(null);
  const [activeCardSource, setActiveCardSource] = useState<'fno_scanner' | 'bearish_futures' | null>(null);

  const [intraday, setIntraday] = useState<IntradaySetupResponse | null>(null);
  const [fallbackSectorSummary, setFallbackSectorSummary] = useState<SectorSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showScannerRules, setShowScannerRules] = useState<boolean>(false);
  const [showBfRules, setShowBfRules] = useState<boolean>(false);
  const [livePolling, setLivePolling] = useState<boolean>(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const [batchAlerts, setBatchAlerts] = useState<StockEntryAlertCard[]>([]);
  const [batchLoading, setBatchLoading] = useState<boolean>(false);
  const intradayCacheRef = useRef<Map<string, { ts: number; data: IntradaySetupResponse }>>(new Map());
  const optionEntrySectionRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollToEntryRef = useRef<boolean>(Boolean(selectedSymbol));

  const effectiveMode: ScanMode =
    localModeOverride ??
    preferredMode ??
    (activeStrategy === 'bearish_futures' ? 'bearish' : null) ??
    activeFromScan?.mode ??
    (activeFromBearishFutures ? 'bearish' : null) ??
    scanData?.mode ??
    scanMode;
  const isBullish = effectiveMode === 'bullish';
  const effectiveMarketLive =
    (isMarketLive ?? true) &&
    isLiveNseSession(
      intraday?.marketStatus ?? scanData?.marketStatus ?? bearishFuturesData?.marketStatus
    );

  const [selectedStrikeKey, setSelectedStrikeKey] = useState<OptionChartKey>(
    localStrikeOverride ??
      preferredStrikeKey ??
      (activeStrategy === 'bearish_futures' ? 'pe_atm' : isBullish ? 'ce_next' : 'pe_next')
  );
  const [chartType, setChartType] = useState<'both' | 'option' | 'spot'>('both');
  const [brokerFirstLowOverride, setBrokerFirstLowOverride] = useState<string>('');
  const [lotSizeOverride, setLotSizeOverride] = useState<string>('');
  const [lotsCount, setLotsCount] = useState<number>(1);
  const [vwapTouchAlertLabel, setVwapTouchAlertLabel] = useState<string | null>(null);
  const [entryAlertDismissed, setEntryAlertDismissed] = useState<boolean>(false);
  const [entryAlertTriggeredAt, setEntryAlertTriggeredAt] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const lastVwapAlertKeyRef = useRef<string>('');

  useEffect(() => {
    if (preferredStrikeKey === 'pe_atm') {
      setActiveStrategy('bearish_futures');
    }
  }, [preferredStrikeKey]);

  useEffect(() => {
    setLocalModeOverride(null);
    setLocalStrikeOverride(null);
    setLocalSignalSlotOverride(null);
    setActiveCardSource(null);
    setManualOverrideActive(false);
    if (selectedSymbol) {
      shouldScrollToEntryRef.current = true;
      setSymbolToInspect(selectedSymbol.replace(/\.NS$/i, '').toUpperCase());
    } else {
      setSymbolToInspect('');
    }
  }, [selectedSymbol]);

  useEffect(() => {
    const resolvedStrike =
      localStrikeOverride ??
      preferredStrikeKey ??
      (activeStrategy === 'bearish_futures'
        ? 'pe_atm'
        : effectiveMode === 'bullish'
        ? 'ce_next'
        : 'pe_next');
    setSelectedStrikeKey(resolvedStrike);
    setBrokerFirstLowOverride('');
    setLotSizeOverride('');
    setLotsCount(1);
    setVwapTouchAlertLabel(null);
  }, [
    effectiveMode,
    symbolToInspect,
    preferredStrikeKey,
    localStrikeOverride,
    activeStrategy,
  ]);

  const activeSectorSummary: SectorSummary | null =
    intraday?.sectorSummary ??
    scanData?.sectorSummary ??
    bearishFuturesData?.sectorSummary ??
    fallbackSectorSummary;

  useEffect(() => {
    if (intraday?.sectorSummary || scanData?.sectorSummary || bearishFuturesData?.sectorSummary) {
      return;
    }
    let cancelled = false;
    fetch('/api/sectors')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!cancelled && payload?.sectorSummary) {
          setFallbackSectorSummary(payload.sectorSummary as SectorSummary);
        }
      })
      .catch(() => {
        // ignore transient sector fetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [intraday?.sectorSummary, scanData?.sectorSummary, bearishFuturesData?.sectorSummary]);

  const bfDerivedAlerts = useMemo<StockEntryAlertCard[]>(() => {
    return bfResults.map((r) => {
      const low15 = r.first15mLow ?? r.first1hLow;
      const high15 = r.first15mHigh ?? r.spotStopLoss?.level ?? null;
      const broken15 = Boolean(r.first15mLowBroken ?? r.first1hLowBroken);
      const broken15At = r.first15mLowBrokenAt ?? r.first1hLowBrokenAt ?? null;
      const optHigh15 = r.optFirst15mHigh ?? r.optFirst1hHigh ?? null;
      const optBroken15 = Boolean(r.optFirst15mHighBroken ?? r.optFirst1hHighBroken);
      const optBroken15At = r.optFirst15mHighBrokenAt ?? r.optFirst1hHighBrokenAt ?? null;
      const both15Broken = broken15 && optBroken15;
      const dualAt = both15Broken
        ? [broken15At, optBroken15At].filter(Boolean).sort().pop() ?? null
        : broken15At ?? optBroken15At ?? null;
      const bfTriggerSrc = both15Broken
        ? `Spot 15m Low < ₹${Number(low15 ?? 0).toFixed(2)} & Opt 15m High > ₹${Number(optHigh15 ?? 0).toFixed(2)}`
        : broken15
        ? `Spot 15m Low < ₹${Number(low15 ?? 0).toFixed(2)}`
        : null;
      const move150Ok = r.spotMove150Passed ?? passesEntryMove150(r.changePct, 'bearish');
      const bfReadyStrict = Boolean(both15Broken && move150Ok);
      return {
        symbol: r.symbol,
        displaySymbol: r.displaySymbol,
        sector: r.sector,
        sectorConfirmation: r.sectorConfirmation,
        mode: 'bearish',
        sourceScanner: 'bearish_futures',
        sourceLabel: 'Bearish Futures',
        spotLowBroken: r.spotLowBroken,
        prevDailyLow: r.prevDailyLow,
        spotLowBrokenAt: r.spotLowBrokenAt,
        first15mLow: low15,
        first15mHigh: high15,
        first15mLowBroken: broken15,
        first15mLowBrokenAt: broken15At,
        optFirst15mHigh: optHigh15,
        optFirst15mLow: r.optFirst15mLow ?? null,
        optFirst15mHighBroken: optBroken15,
        optFirst15mHighBrokenAt: optBroken15At,
        first1hLow: low15,
        first1hLowBroken: broken15,
        first1hLowBrokenAt: broken15At,
        optFirst1hHigh: optHigh15,
        optFirst1hHighBroken: optBroken15,
        optFirst1hHighBrokenAt: optBroken15At,
        spotPlan: r.spotPlan ?? null,
        entryReady: bfReadyStrict,
        entryTrigger:
          r.entryTrigger ??
          (both15Broken ? 'BOTH_15M' : broken15 ? 'SPOT_15M_LOW' : optBroken15 ? 'OPT_15M_HIGH' : null),
        triggerSource: bfTriggerSrc,
        vwapHitAt: r.entryTriggeredAt ?? dualAt,
        vwapLastHitAt: r.entryTriggeredAt ?? dualAt,
        spotVwapHitAt: null,
        sessionDate: r.sessionDate ?? bearishFuturesData?.lastTradingDate ?? '',
        spotClose: r.lastPrice,
        prevClose: r.prevClose,
        spotChangePct: r.changePct,
        changePct: r.changePct,
        spotMove150Passed: move150Ok,
        spotVwap: r.spotVwap ?? r.lastPrice,
        contract: r.atmPe.contract,
        strikeKey: 'pe_atm',
        lotSize: r.atmPe.lotSize,
        expiryDate: r.atmPe.expiryDate,
        expiryLabel: r.atmPe.expiryLabel,
        dteDays: r.atmPe.dteDays,
        rolledToNextExpiry: r.atmPe.rolledToNextExpiry,
        touchedVwap: bfReadyStrict,
        touchedOptionVwapOnly: Boolean(r.atmPe.touchedOptionVwap),
        touched1015Vwap: bfReadyStrict,
        touchedCurrentVwap: Boolean(r.atmPe.touchedOptionVwap),
        anglePassed: (r.vwapAngleDeg ?? 0) <= -45,
        vwapAngleDeg: r.vwapAngleDeg ?? 0,
        entryPremium: r.atmPe.entryPremium,
        entryRule: r.atmPe.entryRule,
        currentPremium: r.atmPe.currentPremium,
        supportPivot: undefined,
        firstCandleLow: r.atmPe.firstCandleLowSl,
        riskPerUnit: Math.max(
          0,
          Math.round((r.atmPe.entryPremium - r.atmPe.firstCandleLowSl) * 100) / 100
        ),
        capitalPerLot: r.atmPe.capitalPerLot,
        stopLossValuePerLot: r.atmPe.stopLossValuePerLot,
        target1Label: r.atmPe.target1Label,
        target1Price: r.atmPe.target1Price,
        target1ProfitPerLot: r.atmPe.target1ProfitPerLot,
        target3Label: r.atmPe.target3Label,
        target3Price: r.atmPe.target3Price,
        target3ProfitPerLot: r.atmPe.target3ProfitPerLot,
        activeTsl: r.atmPe.activeTsl,
        targets: r.atmPe.targets,
      };
    });
  }, [bfResults, bearishFuturesData?.lastTradingDate]);

  const normalizedInspectSym = symbolToInspect.replace(/\.NS$/i, '').toUpperCase();
  const matchedAllHourCandidate = useMemo(
    () =>
      allHourCandidates.find((c) => c.displaySymbol === normalizedInspectSym) ?? null,
    [allHourCandidates, normalizedInspectSym]
  );
  const inspectSignalSlot =
    localSignalSlotOverride ??
    preferredSignalSlot ??
    sharedFnoAlerts?.find((a) => a.displaySymbol === normalizedInspectSym)?.signalSlot ??
    matchedAllHourCandidate?.signalSlot ??
    activeSignalSlot;

  const fetchIntraday = useCallback(
    async (force: boolean, silent: boolean, isAutoPoll = false) => {
      if (!symbolToInspect || activeStrategy === 'swing_screener') return;
      const cacheKey = `${symbolToInspect.toUpperCase()}:${effectiveMode}:${inspectSignalSlot}`;
      if (!force && !isAutoPoll) {
        const cached = intradayCacheRef.current.get(cacheKey);
        if (cached && Date.now() - cached.ts < 12000) {
          setIntraday(cached.data);
          setError(null);
          setLoading(false);
          return;
        }
      }
      if (!silent) setLoading(true);
      setError(null);
      try {
        const query = [
          `mode=${effectiveMode}`,
          `signalSlot=${encodeURIComponent(inspectSignalSlot)}`,
          force ? 'force=true' : '',
          !force && isAutoPoll ? 'livePoll=true' : '',
        ]
          .filter(Boolean)
          .join('&');
        const res = await fetch(
          `/api/intraday/${encodeURIComponent(symbolToInspect)}?${query}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load 1-hour VWAP & Pivots');
        const typed = data as IntradaySetupResponse;
        intradayCacheRef.current.set(cacheKey, { ts: Date.now(), data: typed });
        setIntraday(typed);
        setLastUpdatedAt(new Date().toLocaleTimeString());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch 1-hour setup');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [symbolToInspect, effectiveMode, activeStrategy, inspectSignalSlot]
  );

  const mergedFnoCandidates = useMemo(() => {
    const map = new Map<
      string,
      {
        symbol: string;
        displaySymbol: string;
        mode: ScanMode;
        signalSlot: string;
        matchedSlots?: string[];
      }
    >();
    for (const r of results) {
      map.set(r.displaySymbol, {
        symbol: r.symbol,
        displaySymbol: r.displaySymbol,
        mode: r.mode,
        signalSlot: activeSignalSlot,
        matchedSlots: [activeSignalSlot],
      });
    }
    for (const c of allHourCandidates) {
      const existing = map.get(c.displaySymbol);
      map.set(c.displaySymbol, {
        symbol: c.symbol,
        displaySymbol: c.displaySymbol,
        mode: c.mode,
        signalSlot: c.signalSlot || existing?.signalSlot || activeSignalSlot,
        matchedSlots: c.matchedSlots?.length ? c.matchedSlots : existing?.matchedSlots,
      });
    }
    return Array.from(map.values());
  }, [results, allHourCandidates, activeSignalSlot]);

  const scanSymbolsKey = mergedFnoCandidates
    .map((r) => `${r.symbol}:${r.mode}:${r.signalSlot}`)
    .join(',');
  const bfSymbolsKey = bfResults
    .map(
      (r) =>
        `${r.symbol}:${r.spotLowBrokenAt}:${(r.first15mLowBroken ?? r.first1hLowBroken) ? 1 : 0}:${
          r.first15mLowBrokenAt ?? r.first1hLowBrokenAt ?? ''
        }:${(r.optFirst15mHighBroken ?? r.optFirst1hHighBroken) ? 1 : 0}:${
          r.optFirst15mHighBrokenAt ?? r.optFirst1hHighBrokenAt ?? ''
        }`
    )
    .join(',');

  const fetchBatchEntryAlerts = useCallback(
    async (force: boolean, silent: boolean, isAutoPoll = false) => {
      const fnoManagedByParent = sharedFnoAlerts !== undefined;
      const fnoItems = fnoManagedByParent
        ? []
        : mergedFnoCandidates.map((r) => ({
            symbol: r.displaySymbol,
            source: 'fno_scanner' as const,
            mode: r.mode,
            strikeKey: (r.mode === 'bullish' ? 'ce_next' : 'pe_next') as OptionChartKey,
            signalSlot: r.signalSlot,
            matchedSlots: r.matchedSlots,
          }));
      const includeBfInBatch =
        bfResults.length > 0 && (silent || force || activeStrategy === 'bearish_futures');
      const bfItems = includeBfInBatch
        ? bfResults.map((r) => ({
            symbol: r.displaySymbol,
            source: 'bearish_futures' as const,
            mode: 'bearish' as const,
            strikeKey: 'pe_atm' as OptionChartKey,
            spotLowBroken: r.spotLowBroken,
            prevDailyLow: r.prevDailyLow,
            spotLowBrokenAt: r.spotLowBrokenAt,
          }))
        : [];
      const items = [...fnoItems, ...bfItems];

      if (!items.length) {
        setBatchAlerts([]);
        return;
      }
      if (!silent) setBatchLoading(true);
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
        if (res.ok && Array.isArray(payload.alerts)) {
          setBatchAlerts(payload.alerts);
          const sessionDay = new Date().toISOString().slice(0, 10);
          const sessionAlertKey = (a: StockEntryAlertCard) =>
            `entry:${a.sessionDate || sessionDay}:${
              a.sourceScanner === 'bearish_futures'
                ? 'bearish_futures'
                : `fno_scanner:${a.signalSlot || activeSignalSlot}`
            }:${a.symbol}:${a.contract}`;
          const newlyTriggered = effectiveMarketLive
            ? payload.alerts.filter((a) => {
                const moveOk =
                  a.spotMove150Passed ??
                  passesEntryMove150(a.spotChangePct ?? a.changePct, a.mode);
                if (!a.touchedVwap || !moveOk || hasAlertBeenReceived(sessionAlertKey(a))) return false;
                if (a.sourceScanner === 'bearish_futures') {
                  const crossTime =
                    a.vwapHitAt ?? a.first15mLowBrokenAt ?? a.first1hLowBrokenAt;
                  return isBearishCrossCurrent(
                    crossTime,
                    a.sessionDate || sessionDay,
                    bearishFuturesData?.marketStatus,
                    60
                  );
                }
                return true;
              })
            : [];
          if (newlyTriggered.length > 0) {
            markAlertsReceived(newlyTriggered.map(sessionAlertKey));
            if (audioAlertsEnabled) {
              playOptionVwapTouchChime();
            }
            const formatCardReason = (a: StockEntryAlertCard) => {
              if (a.sourceScanner === 'bearish_futures') {
                const low15 = Number(a.first15mLow ?? a.first1hLow ?? 0);
                const optHigh15 = Number(a.optFirst15mHigh ?? a.optFirst1hHigh ?? 0);
                const high15 = Number(a.first15mHigh ?? a.spotPlan?.slSpot ?? 0);
                const cAt =
                  a.vwapHitAt ?? a.first15mLowBrokenAt ?? a.optFirst15mHighBrokenAt ?? a.first1hLowBrokenAt ?? 'Intraday';
                return `Spot 15m Low < ₹${low15.toFixed(2)} & Opt 15m High > ₹${optHigh15.toFixed(2)} (${cAt} IST) · SL ₹${high15.toFixed(2)}`;
              }
              const hitTime = a.vwapHitAt ?? 'Intraday';
              const srcName = a.triggerSource || 'Option VWAP';
              return `${hitTime} IST · ${srcName}`;
            };

            const bfMap = new Map(bfResults.map((b) => [b.symbol, b]));
            const sortedTriggered = [...newlyTriggered].sort((a, b) =>
              String(a.vwapHitAt || '99:99').localeCompare(String(b.vwapHitAt || '99:99'))
            );
            const byTime = new Map<string, StockEntryAlertCard[]>();
            for (const a of sortedTriggered) {
              const tKey =
                a.vwapHitAt ?? a.first15mLowBrokenAt ?? a.first1hLowBrokenAt ?? 'Intraday';
              const list = byTime.get(tKey) ?? [];
              list.push(a);
              byTime.set(tKey, list);
            }
            const orderedGroups = Array.from(byTime.entries()).sort(([tA], [tB]) =>
              tA.localeCompare(tB)
            );
            for (const [crossTime, groupCards] of orderedGroups.slice(-3)) {
              const firstCard = groupCards[0];
              const isBfGroup = firstCard.sourceScanner === 'bearish_futures';
              const popupRows = groupCards.slice(0, 3).map((a) => {
                const bfMeta = bfMap.get(a.symbol);
                const sc = isBfGroup ? bfMeta?.sectorConfirmation : a.sectorConfirmation;
                const secPct =
                  sc?.changePct !== null && sc?.changePct !== undefined
                    ? ` (${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%)`
                    : '';
                const sectorLabel = sc
                  ? `${sc.confirmed ? sc.label : sc.indexName}${secPct}`
                  : a.sector;
                return {
                  id: `${a.symbol}-${a.contract}`,
                  symbol: a.displaySymbol,
                  strikeLabel: `${a.displaySymbol} ${a.contract}${a.expiryLabel ? ` (${a.expiryLabel})` : ''}`,
                  copyText: `${a.displaySymbol} ${a.contract}`,
                  entryPrice: `In ₹${a.entryPremium.toFixed(1)}`,
                  slPrice: `SL ₹${a.firstCandleLow.toFixed(1)}`,
                  triggerText: formatCardReason(a),
                  sectorLabel,
                  onOpen: () => {
                    setActiveStrategy(isBfGroup ? 'bearish_futures' : 'fno_scanner');
                    pickAlertCard(a, true);
                  },
                };
              });
              const names = groupCards
                .map((a) => `${a.displaySymbol} ${a.contract} · ${formatCardReason(a)}`)
                .join('\n');

              onTriggerAlertPopup?.({
                title: isBfGroup
                  ? groupCards.length === 1
                    ? `${firstCard.displaySymbol} Bearish 15m Cross · ${crossTime} IST`
                    : `${groupCards.length} Stocks Crossed 15m Low at ${crossTime} IST`
                  : `${groupCards.length} Option Chart ${groupCards.length === 1 ? 'Entry' : 'Entries'} · ${crossTime} IST`,
                sourceLabel: isBfGroup
                  ? 'Bearish Futures · 1st 15m Low Cross'
                  : firstCard.sourceLabel ?? 'F&O Option Chart',
                detail: names,
                rows: popupRows,
                extraCount: Math.max(0, groupCards.length - 3),
                time: `${crossTime} IST`,
                tone: firstCard.mode === 'bearish' ? 'bearish' : 'bullish',
                actionLabel: `Open ${firstCard.displaySymbol}`,
                onAction: () => {
                  setActiveStrategy(isBfGroup ? 'bearish_futures' : 'fno_scanner');
                  pickAlertCard(firstCard, true);
                },
                onReplaySound: () => {
                  unlockAudioContext();
                  playOptionVwapTouchChime();
                },
              });
            }
            const latestGroup = orderedGroups[orderedGroups.length - 1];
            if (latestGroup) {
              const [latestTime, latestItems] = latestGroup;
              sendDesktopAlertNotification(
                `Entry Cross at ${latestTime} IST (${latestItems.length} Stock${latestItems.length > 1 ? 's' : ''})`,
                latestItems.map((a) => `${a.displaySymbol} ${a.contract} · ${formatCardReason(a)}`).join('\n'),
                `batch-entry-${scanData?.mode ?? scanMode}-${latestTime}`
              );
            }
          }
        }
      } catch {
        // ignore transient batch polling errors
      } finally {
        if (!silent) setBatchLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sharedFnoAlerts, scanSymbolsKey, bfSymbolsKey, activeSignalSlot, scanData?.mode, scanMode, audioAlertsEnabled, activeStrategy, effectiveMarketLive, onTriggerAlertPopup]
  );

  useEffect(() => {
    void fetchIntraday(false, false);
  }, [fetchIntraday]);

  useEffect(() => {
    void fetchBatchEntryAlerts(false, false);
  }, [fetchBatchEntryAlerts]);

  useEffect(() => {
    if (!livePolling || !effectiveMarketLive || activeStrategy === 'swing_screener') return;
    const timer = window.setInterval(() => {
      void fetchIntraday(false, true, true);
      void fetchBatchEntryAlerts(false, true, true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [livePolling, effectiveMarketLive, activeStrategy, fetchIntraday, fetchBatchEntryAlerts]);

  useEffect(() => {
    if (!shouldScrollToEntryRef.current || !intraday) return;
    const matchesRequested =
      intraday.displaySymbol.toUpperCase() === symbolToInspect.toUpperCase() ||
      intraday.symbol.replace(/\.NS$/i, '').toUpperCase() === symbolToInspect.toUpperCase();
    if (!matchesRequested && loading) return;
    shouldScrollToEntryRef.current = false;
    window.requestAnimationFrame(() => {
      optionEntrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [intraday, symbolToInspect, loading]);

  const activeOptChart = intraday?.optionCharts?.[selectedStrikeKey] ?? null;
  const overrideLowNum =
    brokerFirstLowOverride.trim() !== '' && Number.isFinite(Number(brokerFirstLowOverride))
      ? Number(brokerFirstLowOverride)
      : null;
  const activeOptionFirstLowSl = overrideLowNum ?? activeOptChart?.firstCandleLow ?? null;

  const defaultLotSize = activeOptChart?.lotSize ?? intraday?.entryPlan?.lotSize ?? 1;
  const parsedLotOverride =
    lotSizeOverride.trim() !== '' &&
    Number.isFinite(Number(lotSizeOverride)) &&
    Number(lotSizeOverride) >= 1
      ? Math.floor(Number(lotSizeOverride))
      : null;
  const effectiveLotSize = parsedLotOverride ?? defaultLotSize;
  const safeLots = Math.max(1, Math.floor(lotsCount) || 1);
  const totalQty = effectiveLotSize * safeLots;

  const activeInspectSymbol = (intraday?.displaySymbol ?? symbolToInspect).toUpperCase();
  const matchedInFno = results.find((r) => r.displaySymbol === activeInspectSymbol) ?? null;
  const matchedInBf = bfResults.find((r) => r.displaySymbol === activeInspectSymbol) ?? null;
  const bfBatchMatch =
    batchAlerts.find(
      (a) =>
        a.sourceScanner === 'bearish_futures' &&
        a.displaySymbol === activeInspectSymbol &&
        a.strikeKey === selectedStrikeKey
    ) ?? null;

  const isActiveBfContext =
    activeStrategy === 'bearish_futures' ||
    activeCardSource === 'bearish_futures' ||
    (Boolean(matchedInBf) &&
      (selectedStrikeKey === 'pe_atm' || !matchedInFno) &&
      activeCardSource !== 'fno_scanner');

  const bfAuthoritativePlan = isActiveBfContext
    ? bfBatchMatch
      ? {
          entryPremium: bfBatchMatch.entryPremium,
          entryRule: bfBatchMatch.entryRule,
          targets: bfBatchMatch.targets,
          activeTsl: bfBatchMatch.activeTsl ?? null,
          spotPlan: bfBatchMatch.spotPlan ?? null,
          first15mLow: bfBatchMatch.first15mLow ?? bfBatchMatch.first1hLow ?? null,
          first15mHigh: bfBatchMatch.first15mHigh ?? null,
          first15mLowBroken: Boolean(bfBatchMatch.first15mLowBroken ?? bfBatchMatch.first1hLowBroken),
          first15mLowBrokenAt: bfBatchMatch.first15mLowBrokenAt ?? bfBatchMatch.first1hLowBrokenAt ?? null,
          optFirst15mHigh: bfBatchMatch.optFirst15mHigh ?? bfBatchMatch.optFirst1hHigh ?? null,
          optFirst15mLow: bfBatchMatch.optFirst15mLow ?? null,
          optFirst15mHighBroken: Boolean(bfBatchMatch.optFirst15mHighBroken ?? bfBatchMatch.optFirst1hHighBroken),
          optFirst15mHighBrokenAt: bfBatchMatch.optFirst15mHighBrokenAt ?? bfBatchMatch.optFirst1hHighBrokenAt ?? null,
        }
      : matchedInBf && selectedStrikeKey === 'pe_atm'
      ? {
          entryPremium: matchedInBf.atmPe.entryPremium,
          entryRule: matchedInBf.atmPe.entryRule,
          targets: matchedInBf.atmPe.targets,
          activeTsl: matchedInBf.atmPe.activeTsl ?? null,
          spotPlan: matchedInBf.spotPlan ?? null,
          first15mLow: matchedInBf.first15mLow ?? matchedInBf.first1hLow ?? null,
          first15mHigh: matchedInBf.first15mHigh ?? matchedInBf.spotStopLoss?.level ?? null,
          first15mLowBroken: Boolean(matchedInBf.first15mLowBroken ?? matchedInBf.first1hLowBroken),
          first15mLowBrokenAt: matchedInBf.first15mLowBrokenAt ?? matchedInBf.first1hLowBrokenAt ?? null,
          optFirst15mHigh: matchedInBf.optFirst15mHigh ?? matchedInBf.optFirst1hHigh ?? null,
          optFirst15mLow: matchedInBf.optFirst15mLow ?? null,
          optFirst15mHighBroken: Boolean(matchedInBf.optFirst15mHighBroken ?? matchedInBf.optFirst1hHighBroken),
          optFirst15mHighBrokenAt: matchedInBf.optFirst15mHighBrokenAt ?? matchedInBf.optFirst1hHighBrokenAt ?? null,
        }
      : null
    : null;

  const bfSpot15mPlan: BearishFuturesSpotPlan | null = (() => {
    if (!isActiveBfContext) return null;
    if (bfAuthoritativePlan?.spotPlan) return bfAuthoritativePlan.spotPlan;
    const c15 = intraday?.first15mCandle ?? intraday?.bars15m?.[0] ?? intraday?.firstCandle ?? null;
    const entrySpot = Number(bfAuthoritativePlan?.first15mLow ?? c15?.low ?? intraday?.spotClose ?? 0);
    const slSpot = Number(bfAuthoritativePlan?.first15mHigh ?? c15?.high ?? entrySpot * 1.005);
    if (!entrySpot || !slSpot) return null;
    const riskPerUnit = Math.max(0.05, Math.round((slSpot - entrySpot) * 100) / 100);
    const t1Spot = Math.round((entrySpot - riskPerUnit) * 100) / 100;
    const t2Spot = Math.round((entrySpot - 2 * riskPerUnit) * 100) / 100;
    const t3Spot = Math.round((entrySpot - 3 * riskPerUnit) * 100) / 100;
    const tsl25Spot = Math.round((entrySpot - 2.5 * riskPerUnit) * 100) / 100;

    const bars15 = intraday?.bars15m && intraday.bars15m.length > 1 ? intraday.bars15m : intraday?.bars ?? [];
    const crossIdx = bars15.findIndex((b, i) => i > 0 && b.hhmm >= '09:30' && b.low < entrySpot);
    let stage = 0;
    let activeSl = slSpot;
    let stoppedOut = false;
    let t1Hit = false;
    let t2Hit = false;
    let t3Hit = false;
    if (crossIdx >= 0) {
      for (const sb of bars15.slice(crossIdx)) {
        if (sb.high >= activeSl) {
          stoppedOut = true;
          break;
        }
        if (!t1Hit && sb.low <= t1Spot) {
          t1Hit = true;
          stage = 1;
          activeSl = entrySpot;
        }
        if (!t2Hit && sb.low <= t2Spot) {
          t2Hit = true;
          stage = 2;
          activeSl = t1Spot;
        }
        if (!t3Hit && sb.low <= t3Spot) {
          t3Hit = true;
          stage = 3;
          activeSl = tsl25Spot;
        }
      }
    }
    const activeTsl =
      stage === 3
        ? {
            price: tsl25Spot,
            label: '2.5R TSL (After T3)',
            stage: 3,
            reason: `T3 (1:3 ₹${t3Spot.toFixed(2)}) reached — Spot SL moved to 2.5R (₹${tsl25Spot.toFixed(2)})`,
          }
        : stage === 2
        ? {
            price: t1Spot,
            label: 'Target 1 (After T2)',
            stage: 2,
            reason: `T2 (1:2 ₹${t2Spot.toFixed(2)}) met — Spot SL moved to Target 1 (₹${t1Spot.toFixed(2)})`,
          }
        : stage === 1
        ? {
            price: entrySpot,
            label: 'Entry (Breakeven)',
            stage: 1,
            reason: `T1 (1:1 ₹${t1Spot.toFixed(2)}) hit — Spot SL moved to Entry (₹${entrySpot.toFixed(2)})`,
          }
        : {
            price: slSpot,
            label: '1st 15m High (Initial SL)',
            stage: 0,
            reason: `Initial SL at 1st 15m High (₹${slSpot.toFixed(2)}); moves to Entry on T1 (₹${t1Spot.toFixed(2)})`,
          };
    return {
      entrySpot,
      slSpot,
      riskPerUnit,
      t1Spot,
      t2Spot,
      t3Spot,
      tsl25Spot,
      stoppedOut,
      targets: [
        { step: 1, label: 'T1 (1:1)', price: t1Spot, tslLabel: 'Entry (0R)', tslPrice: entrySpot, hit: t1Hit },
        { step: 2, label: 'T2 (1:2)', price: t2Spot, tslLabel: 'T1 (1:1)', tslPrice: t1Spot, hit: t2Hit },
        { step: 3, label: 'T3 (1:3)', price: t3Spot, tslLabel: '2.5R TSL', tslPrice: tsl25Spot, hit: t3Hit },
      ],
      activeTsl,
    };
  })();

  const bfFallbackBreakoutEntry =
    activeOptChart?.entryPremium ??
    activeOptChart?.firstCandleHigh ??
    activeOptChart?.bars?.[0]?.high ??
    0;

  const optionEntryPremium = isActiveBfContext
    ? bfAuthoritativePlan?.entryPremium ?? bfFallbackBreakoutEntry
    : activeOptChart?.vwapEntry ?? activeOptChart?.entryPremium ?? 0;

  const optionSlPremium = activeOptionFirstLowSl ?? activeOptChart?.firstCandleLow ?? 0;

  const rawChartTargets = activeOptChart?.targets ?? [];
  const optionTargets = (() => {
    if (isActiveBfContext && bfAuthoritativePlan?.targets?.length) {
      return bfAuthoritativePlan.targets;
    }
    if (!isActiveBfContext) return rawChartTargets;
    const riskUnit = Math.max(1, Math.round((optionEntryPremium - optionSlPremium) * 100) / 100);
    const t1Px = Math.round((optionEntryPremium + riskUnit) * 100) / 100;
    const t2Px = Math.round((optionEntryPremium + riskUnit * 2) * 100) / 100;
    const t3Px = Math.round((optionEntryPremium + riskUnit * 3) * 100) / 100;
    const tsl25Px = Math.round((optionEntryPremium + riskUnit * 2.5) * 100) / 100;
    const specs: Array<[string, number, string, number, boolean]> = [
      ['T1 (1:1)', t1Px, 'Entry (0R)', optionEntryPremium, Boolean(bfSpot15mPlan?.targets?.[0]?.hit)],
      ['T2 (1:2)', t2Px, 'T1 (1:1)', t1Px, Boolean(bfSpot15mPlan?.targets?.[1]?.hit)],
      ['T3 (1:3)', t3Px, '2.5R TSL', tsl25Px, Boolean(bfSpot15mPlan?.targets?.[2]?.hit)],
    ];
    return specs.map(([label, price, tslLabel, tslPrice, hit], idx) => ({
      step: idx + 1,
      label,
      price,
      distancePct:
        optionEntryPremium > 0
          ? Math.round(((price - optionEntryPremium) / optionEntryPremium) * 10000) / 100
          : 0,
      profitPerLot:
        Math.round(Math.max(0, price - optionEntryPremium) * effectiveLotSize * 100) / 100,
      tslLabel,
      tslPrice,
      hit,
    }));
  })();

  const optionTarget1 = optionTargets[0] ?? null;
  const optionTarget3 = optionTargets[2] ?? optionTargets[optionTargets.length - 1] ?? null;
  const activeOptionTsl = isActiveBfContext
    ? bfAuthoritativePlan?.activeTsl ?? activeOptChart?.activeTsl ?? null
    : activeOptChart?.activeTsl ?? null;

  const optionTargetPremium = optionTarget1?.price ?? activeOptChart?.target1Premium ?? 0;

  const capitalValue = Math.round(optionEntryPremium * totalQty * 100) / 100;
  const slRiskPerUnit = Math.max(0, optionEntryPremium - optionSlPremium);
  const stopLossValue = Math.round(slRiskPerUnit * totalQty * 100) / 100;
  const targetProfitValue =
    Math.round(Math.max(0, optionTargetPremium - optionEntryPremium) * totalQty * 100) / 100;
  const target3ProfitValue =
    Math.round(
      Math.max(0, (optionTarget3?.price ?? optionTargetPremium) - optionEntryPremium) *
        totalQty *
        100
    ) / 100;
  const riskReward = stopLossValue > 0 ? targetProfitValue / stopLossValue : null;
  const slRiskPct = capitalValue > 0 ? (stopLossValue / capitalValue) * 100 : 0;
  const t1ProfitPct = capitalValue > 0 ? (targetProfitValue / capitalValue) * 100 : 0;
  const t3ProfitPct = capitalValue > 0 ? (target3ProfitValue / capitalValue) * 100 : 0;
  const spotSlRiskPct =
    bfSpot15mPlan && bfSpot15mPlan.entrySpot > 0
      ? ((bfSpot15mPlan.slSpot - bfSpot15mPlan.entrySpot) / bfSpot15mPlan.entrySpot) * 100
      : 0;

  useEffect(() => {
    if (!intraday || !activeOptChart) return;
    const optHitTime = activeOptChart.vwapHitAt ?? null;
    const optHitSrc = activeOptChart.triggerSource ?? 'Option VWAP';
    // F&O Scanner entry triggers strictly on Option Chart VWAP / Fib Pivot (Spot is for Stop Loss check only)
    const fnoBestHit = optHitTime ? { time: optHitTime, source: optHitSrc } : null;

    const spotBars15 = intraday.bars15m && intraday.bars15m.length > 1 ? intraday.bars15m : intraday.bars ?? [];
    const spotFirst15mLow =
      bfAuthoritativePlan?.first15mLow ??
      intraday.first15mCandle?.low ??
      spotBars15[0]?.low ??
      matchedInBf?.first15mLow ??
      matchedInBf?.first1hLow ??
      null;
    const spot15mBreakBar =
      spotFirst15mLow !== null
        ? spotBars15.find((b, i) => i > 0 && b.hhmm >= '09:30' && b.low < spotFirst15mLow)
        : undefined;
    const spot15mBroken = Boolean(
      bfAuthoritativePlan?.first15mLowBroken ||
        matchedInBf?.first15mLowBroken ||
        matchedInBf?.first1hLowBroken ||
        spot15mBreakBar
    );
    const spot15mBrokenAt =
      bfAuthoritativePlan?.first15mLowBrokenAt ??
      matchedInBf?.first15mLowBrokenAt ??
      matchedInBf?.first1hLowBrokenAt ??
      spot15mBreakBar?.hhmm ??
      null;

    const optBars15 =
      activeOptChart.bars15m && activeOptChart.bars15m.length > 1
        ? activeOptChart.bars15m
        : [];
    const optFirst15mHigh =
      bfAuthoritativePlan?.optFirst15mHigh ??
      activeOptChart.first15mCandle?.high ??
      optBars15[0]?.high ??
      matchedInBf?.optFirst15mHigh ??
      matchedInBf?.optFirst1hHigh ??
      null;
    const opt15mBreakBar =
      optFirst15mHigh !== null
        ? optBars15.find((b, i) => i > 0 && b.hhmm >= '09:30' && b.high > optFirst15mHigh)
        : undefined;
    const opt15mBroken = Boolean(
      bfAuthoritativePlan?.optFirst15mHighBroken ||
        matchedInBf?.optFirst15mHighBroken ||
        matchedInBf?.optFirst1hHighBroken ||
        opt15mBreakBar
    );
    const opt15mBrokenAt =
      bfAuthoritativePlan?.optFirst15mHighBrokenAt ??
      matchedInBf?.optFirst15mHighBrokenAt ??
      matchedInBf?.optFirst1hHighBrokenAt ??
      opt15mBreakBar?.hhmm ??
      null;

    const spotChgVal =
      intraday.spotChangePct ??
      intraday.changePct ??
      matchedInBf?.changePct ??
      matchedInFno?.changePct ??
      null;
    const move150Met =
      intraday.spotMove150Passed ?? passesEntryMove150(spotChgVal, effectiveMode);

    const touchedNow = isActiveBfContext
      ? spot15mBroken && opt15mBroken && move150Met
      : Boolean(fnoBestHit) && move150Met;
    if (!touchedNow) {
      setVwapTouchAlertLabel(null);
      return;
    }

    const supInfo =
      !isActiveBfContext && activeOptChart.supportPivot
        ? ` · Fib Support ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
        : '';
    const entryVwap = activeOptChart.vwapEntry ?? activeOptChart.currentVwap;
    const bfEntryVal = optionEntryPremium > 0 ? optionEntryPremium : entryVwap;
    const activeExpiryBadge = activeOptChart.expiryLabel
      ? ` (${activeOptChart.expiryLabel})`
      : '';
    const spot15mHighVal =
      bfSpot15mPlan?.slSpot ??
      bfAuthoritativePlan?.first15mHigh ??
      intraday.first15mCandle?.high ??
      spotBars15[0]?.high ??
      0;
    const bfDualTime =
      [spot15mBrokenAt, opt15mBrokenAt].filter(Boolean).sort().pop() ?? 'Intraday';
    const bfTriggerText = `Spot 15m Low < ₹${(spotFirst15mLow ?? 0).toFixed(2)} (${spot15mBrokenAt ?? 'Intraday'}) & Opt 15m High > ₹${(optFirst15mHigh ?? 0).toFixed(2)} (${opt15mBrokenAt ?? 'Intraday'}) · SL ₹${spot15mHighVal.toFixed(2)}`;
    const sigSlotStr = intraday.signalSlot ?? activeSignalSlot;
    const label = isActiveBfContext
      ? `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} READY (${bfTriggerText}) · 1:3 TSL Plan`
      : `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} triggered ${fnoBestHit!.source} at ${fnoBestHit!.time} IST (post ${sigSlotStr} signal)${supInfo}`;
    setVwapTouchAlertLabel(label);

    const bfHitTime = bfDualTime;
    const isFreshAlertWindow =
      effectiveMarketLive &&
      (isActiveBfContext
        ? isBearishCrossCurrent(
            bfHitTime,
            intraday.sessionDate,
            intraday.marketStatus,
            60
          )
        : true);

    const sessionAlertKey = `entry:${intraday.sessionDate}:${
      isActiveBfContext ? 'bearish_futures' : `fno_scanner:${sigSlotStr}`
    }:${intraday.symbol}:${activeOptChart.contract}`;
    if (lastVwapAlertKeyRef.current !== sessionAlertKey) {
      lastVwapAlertKeyRef.current = sessionAlertKey;
      const alreadyReceived = hasAlertBeenReceived(sessionAlertKey);
      if (isFreshAlertWindow && !alreadyReceived) {
        markAlertsReceived([sessionAlertKey]);
        setEntryAlertDismissed(false);
        const hitTimeStr =
          isActiveBfContext && bfHitTime
            ? `${bfHitTime} IST`
            : fnoBestHit
            ? `${fnoBestHit.time} IST`
            : new Date().toLocaleTimeString();
        setEntryAlertTriggeredAt(hitTimeStr);
        if (audioAlertsEnabled) {
          playOptionVwapTouchChime();
        }
        const usedEntryPrice = isActiveBfContext ? bfEntryVal : entryVwap;
        const scRow = isActiveBfContext
          ? matchedInBf?.sectorConfirmation
          : intraday.sectorConfirmation;
        const scPct =
          scRow?.changePct !== null && scRow?.changePct !== undefined
            ? ` (${scRow.changePct >= 0 ? '+' : ''}${scRow.changePct.toFixed(2)}%)`
            : '';
        const popupSectorLabel = scRow
          ? `${scRow.confirmed ? scRow.label : scRow.indexName}${scPct}`
          : intraday.sector;
        onTriggerAlertPopup?.({
          title: isActiveBfContext
            ? `${intraday.displaySymbol} Bearish 15m Dual Entry Ready`
            : `${intraday.displaySymbol} ${fnoBestHit?.source ?? 'VWAP / Pivot'} Hit`,
          sourceLabel: isActiveBfContext
            ? 'Bearish Futures · Spot 15m Low + Opt 15m High'
            : `F&O ${sigSlotStr} Signal -> ${intraday.nextWaitSlot ?? 'Next'}+ Entry`,
          detail: `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} · Entry ₹${usedEntryPrice.toFixed(2)}`,
          rows: [
            {
              id: `${intraday.symbol}-${activeOptChart.contract}`,
              symbol: intraday.displaySymbol,
              strikeLabel: `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge}`,
              copyText: `${intraday.displaySymbol} ${activeOptChart.contract}`,
              entryPrice: `In ₹${usedEntryPrice.toFixed(2)}`,
              slPrice: `SL ₹${optionSlPremium.toFixed(2)}`,
              triggerText: isActiveBfContext
                ? `Spot 15m Low < ₹${(spotFirst15mLow ?? 0).toFixed(2)} & Opt 15m High > ₹${(optFirst15mHigh ?? 0).toFixed(2)} (${bfHitTime} IST)`
                : `${fnoBestHit!.time} IST · ${fnoBestHit!.source}`,
              sectorLabel: popupSectorLabel,
            },
          ],
          time: hitTimeStr,
          tone: isActiveBfContext || effectiveMode === 'bearish' ? 'bearish' : 'bullish',
          onReplaySound: () => {
            unlockAudioContext();
            playOptionVwapTouchChime();
          },
        });
        sendDesktopAlertNotification(
          isActiveBfContext
            ? `Bearish 15m Entry (${bfTriggerText}) · ${intraday.displaySymbol} ${activeOptChart.contract}`
            : `${fnoBestHit!.source} (${fnoBestHit!.time} IST) · ${intraday.displaySymbol} ${activeOptChart.contract}`,
          `Entry ₹${usedEntryPrice.toFixed(2)}${supInfo} · T1 ₹${optionTargetPremium.toFixed(2)}`,
          sessionAlertKey
        );
      } else {
        setEntryAlertDismissed(true);
      }
    }
  }, [intraday, activeOptChart, activeSignalSlot, audioAlertsEnabled, optionEntryPremium, optionSlPremium, optionTargetPremium, isActiveBfContext, bfAuthoritativePlan, bfSpot15mPlan, matchedInBf, matchedInFno, effectiveMode, effectiveMarketLive, onTriggerAlertPopup]);

  const angleReady = Boolean(
    intraday?.vwapAngle &&
      (intraday.vwapAngle.passedAt1015 ||
        (isBullish
          ? intraday.vwapAngle.currentDeg >= 45
          : intraday.vwapAngle.currentDeg <= -45))
  );

  const activeSourceLabel = (() => {
    if (activeStrategy === 'bearish_futures' || activeCardSource === 'bearish_futures') {
      return 'Bearish Futures (15m Breakout)';
    }
    if (activeStrategy === 'fno_scanner' || activeCardSource === 'fno_scanner') {
      return `F&O Scanner (${(scanData?.mode ?? scanMode) === 'bearish' ? 'Bearish 1H' : 'Bullish 1H'})`;
    }
    if (matchedInFno) return `F&O Scanner (${matchedInFno.mode === 'bearish' ? 'Bearish 1H' : 'Bullish 1H'})`;
    if (matchedInBf || preferredStrikeKey === 'pe_atm') return 'Bearish Futures (15m Breakout)';
    return 'Manual Lookup';
  })();

  const effectiveFnoAlerts = useMemo(() => {
    const localFno = batchAlerts.filter(
      (a) => (a.sourceScanner ?? 'fno_scanner') === 'fno_scanner'
    );
    if (sharedFnoAlerts !== undefined) {
      return sharedFnoAlerts.length > 0 ? sharedFnoAlerts : localFno;
    }
    return localFno;
  }, [sharedFnoAlerts, batchAlerts]);

  // Entry & Exit shows STRICTLY condition-satisfied F&O stocks across ALL 1H timeframes chronologically (+ >= +1.50% Bullish / <= -1.50% Bearish)
  const fnoTriggeredCards = useMemo<StockEntryAlertCard[]>(() => {
    const metaBySym = new Map(results.map((r) => [r.displaySymbol, r]));
    const candBySym = new Map(allHourCandidates.map((c) => [c.displaySymbol, c]));
    return effectiveFnoAlerts
      .map((card) => {
        const stockMeta = metaBySym.get(card.displaySymbol);
        const candMeta = candBySym.get(card.displaySymbol);
        const chgPct =
          card.spotChangePct ?? card.changePct ?? stockMeta?.changePct ?? candMeta?.changePct;
        const move150Ok =
          chgPct !== undefined && chgPct !== null
            ? passesEntryMove150(chgPct, card.mode)
            : Boolean(card.spotMove150Passed);
        return {
          ...card,
          changePct: chgPct,
          spotChangePct: chgPct,
          spotMove150Passed: move150Ok,
          signalSlot: card.signalSlot ?? candMeta?.signalSlot ?? activeSignalSlot,
          matchedSlots: card.matchedSlots ?? candMeta?.matchedSlots,
          sector: card.sector ?? stockMeta?.sector ?? candMeta?.sector,
          sectorConfirmation:
            card.sectorConfirmation ?? stockMeta?.sectorConfirmation ?? candMeta?.sectorConfirmation,
        };
      })
      .filter((card) => Boolean(card.touchedVwap && card.spotMove150Passed))
      .sort((a, b) => {
        const tA = a.vwapHitAt || '99:99';
        const tB = b.vwapHitAt || '99:99';
        if (tA !== tB) return tA.localeCompare(tB);
        const secDiff =
          Number(Boolean(b.sectorConfirmation?.confirmed)) -
          Number(Boolean(a.sectorConfirmation?.confirmed));
        if (secDiff !== 0) return secDiff;
        return a.displaySymbol.localeCompare(b.displaySymbol);
      });
  }, [effectiveFnoAlerts, results, allHourCandidates, activeSignalSlot]);

  const bfTriggeredCards = useMemo(() => {
    const bfMetaMap = new Map(bfResults.map((b) => [b.displaySymbol, b]));
    const refreshedBfMap = new Map(
      batchAlerts
        .filter((a) => a.sourceScanner === 'bearish_futures')
        .map((a) => [a.displaySymbol, a])
    );
    return bfDerivedAlerts
      .map((card) => {
        const refreshed = refreshedBfMap.get(card.displaySymbol) ?? card;
        const bfMeta = bfMetaMap.get(card.displaySymbol);
        const chgPct = refreshed.spotChangePct ?? refreshed.changePct ?? bfMeta?.changePct;
        const move150Ok =
          chgPct !== undefined && chgPct !== null
            ? passesEntryMove150(chgPct, 'bearish')
            : Boolean(refreshed.spotMove150Passed);
        return {
          ...refreshed,
          changePct: chgPct,
          spotChangePct: chgPct,
          spotMove150Passed: move150Ok,
          first15mLow: refreshed.first15mLow ?? bfMeta?.first15mLow ?? refreshed.first1hLow,
          first15mHigh: refreshed.first15mHigh ?? bfMeta?.first15mHigh ?? bfMeta?.spotStopLoss?.level,
          first15mLowBroken: Boolean(
            refreshed.first15mLowBroken ?? refreshed.first1hLowBroken ?? bfMeta?.first15mLowBroken
          ),
          first15mLowBrokenAt:
            refreshed.first15mLowBrokenAt ??
            refreshed.first1hLowBrokenAt ??
            bfMeta?.first15mLowBrokenAt ??
            null,
          optFirst15mHigh:
            refreshed.optFirst15mHigh ??
            bfMeta?.optFirst15mHigh ??
            refreshed.optFirst1hHigh ??
            bfMeta?.optFirst1hHigh ??
            null,
          optFirst15mLow: refreshed.optFirst15mLow ?? bfMeta?.optFirst15mLow ?? null,
          optFirst15mHighBroken: Boolean(
            refreshed.optFirst15mHighBroken ??
              refreshed.optFirst1hHighBroken ??
              bfMeta?.optFirst15mHighBroken ??
              bfMeta?.optFirst1hHighBroken
          ),
          optFirst15mHighBrokenAt:
            refreshed.optFirst15mHighBrokenAt ??
            refreshed.optFirst1hHighBrokenAt ??
            bfMeta?.optFirst15mHighBrokenAt ??
            bfMeta?.optFirst1hHighBrokenAt ??
            null,
          spotPlan: refreshed.spotPlan ?? bfMeta?.spotPlan ?? card.spotPlan ?? null,
        };
      })
      .filter((card) =>
        Boolean(
          (card.first15mLowBroken || card.first1hLowBroken) &&
            (card.optFirst15mHighBroken || card.optFirst1hHighBroken) &&
            card.spotMove150Passed
        )
      )
      .sort((a, b) => {
        const tA = a.vwapHitAt || a.first15mLowBrokenAt || a.optFirst15mHighBrokenAt || a.first1hLowBrokenAt || '99:99';
        const tB = b.vwapHitAt || b.first15mLowBrokenAt || b.optFirst15mHighBrokenAt || b.first1hLowBrokenAt || '99:99';
        if (tA !== tB) return tA.localeCompare(tB);
        return a.displaySymbol.localeCompare(b.displaySymbol);
      });
  }, [batchAlerts, bfDerivedAlerts, bfResults]);

  const readySwingStocks = useMemo<SwingStockMatch[]>(() => {
    return swingResults.filter(
      (item) =>
        item.swingPlan &&
        (item.swingPlan.status === 'ACTIVE' ||
          item.swingPlan.status === 'PENDING_NEXT_CANDLE') &&
        !item.swingPlan.slTouched
    );
  }, [swingResults]);

  const activeSwingStock = useMemo(() => {
    if (!readySwingStocks.length) return null;
    return (
      readySwingStocks.find((s) => s.symbol === selectedSwingSymbol) ?? readySwingStocks[0]
    );
  }, [readySwingStocks, selectedSwingSymbol]);

  const visibleOptionCards = useMemo(() => {
    if (activeStrategy === 'bearish_futures') return bfTriggeredCards;
    if (activeStrategy === 'fno_scanner') return fnoTriggeredCards;
    return [];
  }, [activeStrategy, bfTriggeredCards, fnoTriggeredCards]);

  const pickAlertCard = useCallback(
    (card: StockEntryAlertCard, scroll = false) => {
      shouldScrollToEntryRef.current = scroll;
      setManualOverrideActive(true);
      onSelectSymbol(card.symbol);
      setSymbolToInspect(card.displaySymbol);
      const isBfCard = card.sourceScanner === 'bearish_futures';
      setActiveCardSource(isBfCard ? 'bearish_futures' : 'fno_scanner');
      setLocalModeOverride(card.mode);
      setLocalStrikeOverride(card.strikeKey);
      const cardSignalSlot = card.signalSlot ?? null;
      setLocalSignalSlotOverride(cardSignalSlot);
      const cachedMatch = intradayCacheRef.current.get(
        `${card.displaySymbol.toUpperCase()}:${card.mode}:${cardSignalSlot ?? inspectSignalSlot}`
      );
      if (cachedMatch) {
        setIntraday(cachedMatch.data);
        if (scroll) {
          window.requestAnimationFrame(() => {
            optionEntrySectionRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          });
        }
      }
    },
    [onSelectSymbol, inspectSignalSlot]
  );

  // Auto-select the first condition-satisfied stock in the active strategy
  useEffect(() => {
    if (activeStrategy === 'swing_screener') return;
    if (selectedSymbol || manualOverrideActive) return;
    if (visibleOptionCards.length > 0) {
      const stillInList = visibleOptionCards.some(
        (c) => c.displaySymbol === symbolToInspect
      );
      if (!symbolToInspect || !stillInList) {
        const first = visibleOptionCards[0];
        const isBfFirst = first.sourceScanner === 'bearish_futures';
        setSymbolToInspect(first.displaySymbol);
        setActiveCardSource(isBfFirst ? 'bearish_futures' : 'fno_scanner');
        setLocalModeOverride(first.mode);
        setLocalStrikeOverride(first.strikeKey);
        setLocalSignalSlotOverride(first.signalSlot ?? null);
      }
    } else if (symbolToInspect) {
      setSymbolToInspect('');
      setLocalSignalSlotOverride(null);
      setIntraday(null);
    }
  }, [
    activeStrategy,
    visibleOptionCards,
    selectedSymbol,
    manualOverrideActive,
    symbolToInspect,
  ]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Strategy-Focused Header */}
      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToScanner}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Scanner
            </button>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight break-words">
              {activeStrategy === 'swing_screener'
                ? activeSwingStock?.displaySymbol ?? 'Cash Swing Ready'
                : intraday
                ? `${intraday.displaySymbol}${
                    (activeOptChart?.contract ?? intraday.entryPlan?.recommendedContract)
                      ? ` ${activeOptChart?.contract ?? intraday.entryPlan?.recommendedContract}`
                      : ''
                  }`
                : symbolToInspect || 'Select Strategy Stock'}
            </h2>
            {activeStrategy === 'swing_screener' && activeSwingStock?.sector && (
              <>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                  {activeSwingStock.sector}
                </span>
              </>
            )}
            {activeStrategy !== 'swing_screener' && (intraday?.sectorConfirmation || matchedInFno?.sectorConfirmation || matchedAllHourCandidate?.sectorConfirmation) && (() => {
              const hdrSc =
                intraday?.sectorConfirmation ??
                matchedInFno?.sectorConfirmation ??
                matchedAllHourCandidate?.sectorConfirmation;
              if (!hdrSc) return null;
              const pctText =
                hdrSc.changePct !== null && hdrSc.changePct !== undefined
                  ? ` ${hdrSc.changePct >= 0 ? '+' : ''}${hdrSc.changePct.toFixed(2)}%`
                  : '';
              const hdrMode: ScanMode =
                activeStrategy === 'bearish_futures' ? 'bearish' : intraday?.mode ?? matchedInFno?.mode ?? scanMode;
              return (
                <>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={`text-xs font-bold truncate ${
                      hdrSc.confirmed
                        ? isBullish
                          ? 'text-green-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {formatTop3SectorLabel(hdrSc, hdrMode, intraday?.sector ?? matchedInFno?.sector ?? matchedAllHourCandidate?.sector, true)}
                    {pctText && (
                      <span className="font-mono tabular-nums">{pctText}</span>
                    )}
                  </span>
                </>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeStrategy !== 'swing_screener' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void fetchIntraday(true, false);
                    void fetchBatchEntryAlerts(true, false);
                    void onRefreshSharedFnoAlerts?.();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>

                <button
                  type="button"
                  onClick={() => {
                    unlockAudioContext();
                    setLivePolling((prev) => !prev);
                  }}
                  className={`px-3 py-2 min-h-[40px] text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    livePolling
                      ? 'border-green-600 dark:border-emerald-700 bg-green-50 dark:bg-emerald-950/50 text-green-800 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {livePolling ? 'Auto 15s: ON' : 'Auto 15s: OFF'}
                </button>
              </>
            )}

            {onToggleAudioAlerts && (
              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  if (!audioAlertsEnabled) {
                    window.setTimeout(() => playOptionVwapTouchChime(), 40);
                    void requestDesktopNotificationPermission().then((perm) => setNotifPerm(perm));
                  }
                  onToggleAudioAlerts();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  audioAlertsEnabled
                    ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                {audioAlertsEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                {audioAlertsEnabled ? 'Sound' : 'Muted'}
              </button>
            )}

            {activeStrategy !== 'swing_screener' && intraday && (
              <button
                type="button"
                onClick={() =>
                  onLogToJournal({
                    symbol: intraday.displaySymbol,
                    bias: effectiveMode,
                    spotEntry: isActiveBfContext && bfSpot15mPlan
                      ? bfSpot15mPlan.entrySpot
                      : intraday.entryPlan?.entrySpotValue ?? intraday.spotClose,
                    vwapRef: isActiveBfContext && bfSpot15mPlan
                      ? bfSpot15mPlan.slSpot
                      : intraday.currentVwap,
                    pivotRef: isActiveBfContext && bfSpot15mPlan
                      ? `1st 15m High SL ₹${bfSpot15mPlan.slSpot.toFixed(2)}`
                      : `${intraday.nearestPivot.name} ₹${intraday.nearestPivot.price.toFixed(2)}`,
                    optionContract:
                      activeOptChart?.contract ?? intraday.entryPlan?.recommendedContract,
                    optionType: activeOptChart?.optionType ?? (isBullish ? 'CE' : 'PE'),
                    optionEntry: optionEntryPremium,
                    optionFirstLowSl: activeOptionFirstLowSl ?? undefined,
                    optionTarget: optionTargetPremium,
                    qty: totalQty,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookPlus className="w-3.5 h-3.5" />
                Log Trade
              </button>
            )}
          </div>
        </div>

        {/* One Strategy at a Time Switcher */}
        <div className="grid grid-cols-3 gap-1 sm:gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => {
              setActiveStrategy('fno_scanner');
              setManualOverrideActive(false);
              onSelectSymbol('');
              setActiveCardSource('fno_scanner');
              const fnoMode = scanData?.mode ?? scanMode;
              setLocalModeOverride(fnoMode);
              setLocalStrikeOverride(fnoMode === 'bullish' ? 'ce_next' : 'pe_next');
              setLocalSignalSlotOverride(null);
            }}
            className={`px-1.5 sm:px-2.5 py-2 sm:py-2.5 min-h-[44px] text-[11px] sm:text-xs font-semibold rounded-md transition-colors text-center leading-tight cursor-pointer ${
              activeStrategy === 'fno_scanner'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="block sm:inline">F&amp;O Scanner</span>{' '}
            <span className="font-mono text-[10px] sm:text-xs opacity-80">({fnoTriggeredCards.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStrategy('bearish_futures');
              setManualOverrideActive(false);
              onSelectSymbol('');
              setActiveCardSource('bearish_futures');
              setLocalModeOverride('bearish');
              setLocalStrikeOverride('pe_atm');
            }}
            className={`px-1.5 sm:px-2.5 py-2 sm:py-2.5 min-h-[44px] text-[11px] sm:text-xs font-semibold rounded-md transition-colors text-center leading-tight cursor-pointer ${
              activeStrategy === 'bearish_futures'
                ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="block sm:inline">Bearish Fut</span>{' '}
            <span className="font-mono text-[10px] sm:text-xs opacity-80">
              ({bearishFuturesData ? bfTriggeredCards.length : 'Manual'})
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStrategy('swing_screener');
            }}
            className={`px-1.5 sm:px-2.5 py-2 sm:py-2.5 min-h-[44px] text-[11px] sm:text-xs font-semibold rounded-md transition-colors text-center leading-tight cursor-pointer ${
              activeStrategy === 'swing_screener'
                ? 'bg-white dark:bg-slate-900 text-green-800 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="block sm:inline">Swing Cash</span>{' '}
            <span className="font-mono text-[10px] sm:text-xs opacity-80">
              ({swingData ? readySwingStocks.length : 'Manual'})
            </span>
          </button>
        </div>

        {/* Manual Symbol Lookup row */}
        {activeStrategy !== 'swing_screener' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualInput.trim()) {
                shouldScrollToEntryRef.current = true;
                setManualOverrideActive(true);
                setActiveCardSource(null);
                setLocalModeOverride(null);
                setLocalStrikeOverride(null);
                setLocalSignalSlotOverride(null);
                setSymbolToInspect(manualInput.trim().toUpperCase());
              }
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Quick lookup symbol (e.g. TATASTEEL)"
              className="flex-1 sm:flex-none sm:w-56 px-3 py-2 min-h-[40px] text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              className="px-4 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Load Symbol
            </button>
            {lastUpdatedAt && (
              <span className="hidden md:inline text-[11px] font-mono text-slate-500 dark:text-slate-400 ml-auto">
                Updated {lastUpdatedAt}
              </span>
            )}
          </form>
        )}
      </div>

      {/* NIFTY 50 vs BANK NIFTY SMALL CARD VIEW */}
      {indexDivergence && (
        <IndexDivergenceMiniCards
          data={indexDivergence}
          onOpenFullView={() => onOpenDivergence?.()}
        />
      )}

      {/* TOP 3 SECTOR GAINERS (ALWAYS PINNED AT TOP OF ENTRY & EXIT) */}
      {activeSectorSummary && activeSectorSummary.topGainers.length > 0 && (
        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                Top 3 Sector Gainers
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isBullish
                  ? 'Confirm bullish CE trades in these sectors'
                  : 'Strongest sectors today'}
              </span>
            </div>
            {!isBullish && activeSectorSummary.topLosers.length > 0 && (
              <span className="text-[11px] font-semibold text-red-700 dark:text-red-400 font-mono">
                Top 3 Losers:{' '}
                {activeSectorSummary.topLosers
                  .map(
                    (s) =>
                      `#${s.rank} ${s.name.replace(/^Nifty\s+/i, '')} (${
                        s.changePct >= 0 ? '+' : ''
                      }${s.changePct.toFixed(2)}%)`
                  )
                  .join(' · ')}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            {activeSectorSummary.topGainers.map((sec) => {
              const activeSecIdx = intraday?.sectorConfirmation?.indexName ?? '';
              const isMatchedSec =
                activeSecIdx &&
                activeSecIdx.toLowerCase() === sec.name.toLowerCase();
              return (
                <div
                  key={sec.symbol}
                  className={`px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    isMatchedSec ? 'bg-green-50/70 dark:bg-emerald-950/40' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      #{sec.rank} {sec.name}
                      {isMatchedSec && (
                        <span className="ml-1.5 text-[11px] text-green-700 dark:text-emerald-400 font-semibold">
                          (Active Stock)
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Index {sec.close.toFixed(1)}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-bold text-xs shrink-0 ${
                      sec.changePct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {sec.changePct >= 0 ? '+' : ''}
                    {sec.changePct.toFixed(2)}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STRATEGY 1: F&O SCANNER — CONDITION-SATISFIED STOCKS ACROSS ALL 1H TIMEFRAMES */}
      {activeStrategy === 'fno_scanner' && (
        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                F&amp;O Scanner Qualified Queue · All 1H Timeframes ({fnoTriggeredCards.length} Ready)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Shows strictly condition-satisfied stocks across all 1-hour timeframes (09:15–14:15) with ≥ +1.50% (Bullish) / ≤ -1.50% (Bearish) move · Waiting stocks stay in F&amp;O Scanner
              </p>
            </div>
            {notifPerm === 'default' && (
              <button
                type="button"
                onClick={() =>
                  void requestDesktopNotificationPermission().then((perm) => setNotifPerm(perm))
                }
                className="px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Enable Alerts
              </button>
            )}
          </div>

          <div className="p-4 space-y-3">
            {(batchLoading || sharedFnoLoading) && fnoTriggeredCards.length === 0 ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 bg-slate-50/40 dark:bg-slate-800/40">
                {(mergedFnoCandidates.length > 0 ? mergedFnoCandidates : results).slice(0, 4).map((r, i) => (
                  <div key={`${r.symbol}-${i}`} className="px-3.5 py-3 flex items-center justify-between gap-3">
                    <div className="h-3.5 w-32 bg-slate-200 dark:bg-slate-700 rounded" />
                    <div className="h-3.5 w-20 bg-slate-200 dark:bg-slate-700 rounded" />
                  </div>
                ))}
              </div>
            ) : visibleOptionCards.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  No F&amp;O Scanner stocks have satisfied the 45° Option VWAP and ±1.50% stock move conditions yet.
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                  {mergedFnoCandidates.length > 0
                    ? `${mergedFnoCandidates.length} scanner stocks across hourly timeframes are waiting in F&O Scanner and will appear here automatically once Option VWAP ≥ +45° & touch plus ≥ +1.50% (Bullish) / ≤ -1.50% (Bearish) move are met.`
                    : 'Run F&O Scanner to monitor hourly signals and push condition-satisfied entries here automatically.'}
                </p>
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200/80 dark:divide-slate-800 max-h-80 overflow-y-auto bg-white dark:bg-slate-900">
                {visibleOptionCards.map((card, idx) => {
                  const isSelected = card.displaySymbol === activeInspectSymbol;
                  const sc = card.sectorConfirmation;
                  const sectorColor = sc?.confirmed
                    ? card.mode === 'bullish'
                      ? 'text-green-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                    : 'text-slate-700 dark:text-slate-300';
                  const sectorPctStr =
                    sc?.changePct !== null && sc?.changePct !== undefined
                      ? ` ${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%`
                      : '';
                  const timestampText = `${card.vwapHitAt ?? 'Live'} IST`;
                  const optDeg = Math.max(
                    card.optionAngleDeg ?? 0,
                    card.optionBestAngleDeg ?? 0
                  ) || card.optionAngleDeg || card.vwapAngleDeg || 0;
                  const sourceText = `Sig ${card.signalSlot ?? activeSignalSlot} · ${
                    card.triggerSource ?? 'Opt VWAP'
                  } (${optDeg >= 0 ? '+' : ''}${optDeg.toFixed(1)}°)`;

                  return (
                    <div
                      key={`fno-row-${card.symbol}-${card.strikeKey}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => pickAlertCard(card, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          pickAlertCard(card, true);
                        }
                      }}
                      className={`px-3 sm:px-3.5 py-3 sm:py-2.5 min-h-[48px] flex flex-col sm:flex-row sm:flex-nowrap sm:items-center justify-between gap-1.5 sm:gap-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 sm:min-w-[260px] shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 w-5 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 font-mono tabular-nums break-words">
                            {card.displaySymbol} {card.contract}
                          </span>
                        </div>
                        <CopySymbolButton
                          text={`${card.displaySymbol} ${card.contract}`}
                          label="Copy"
                          stopPropagation
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 pl-7 sm:pl-0">
                        {card.changePct !== undefined && card.changePct !== null && (
                          <span
                            className={`text-xs font-mono tabular-nums font-bold whitespace-nowrap ${
                              card.changePct >= 0 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {card.changePct >= 0 ? '+' : ''}
                            {card.changePct.toFixed(2)}%
                          </span>
                        )}
                        <span className="text-xs font-mono tabular-nums font-bold whitespace-nowrap text-green-700 dark:text-emerald-400">
                          {timestampText}
                        </span>
                        <span className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 font-medium font-mono">
                          {sourceText}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 flex-1 min-w-0 pl-7 sm:pl-0">
                        <span className={`text-[11px] sm:text-xs font-bold truncate ${sectorColor}`}>
                          {formatTop3SectorLabel(sc, card.mode, card.sector, false)}
                          {sectorPctStr && (
                            <span className="font-mono tabular-nums">{sectorPctStr}</span>
                          )}
                        </span>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isSelected ? 'Viewing' : 'Open'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STRATEGY 2: BEARISH FUTURES — COMPACT CHRONOLOGICAL CROSS QUEUE (ONLY CROSSED STOCKS, 1 INSPECTED BELOW) */}
      {activeStrategy === 'bearish_futures' && (
        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Bearish Futures Qualified Queue · Spot &amp; Opt 15m Cross ({bfTriggeredCards.length} Ready)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Stocks qualify strictly when Spot breaks below the 1st 15-min Low AND ATM PE Option breaks above its 1st 15-min High AND stock is ≤ -1.50% down · SL = 1st 15m High · Targets 1:3 with TSL
              </p>
            </div>
            {onRunBearishFutures && (
              <button
                type="button"
                onClick={onRunBearishFutures}
                disabled={bearishFuturesLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {bearishFuturesLoading
                  ? 'Scanning Bearish Futures...'
                  : bearishFuturesData
                  ? 'Rescan Bearish Futures'
                  : 'Scan Bearish Futures'}
              </button>
            )}
          </div>

          <div className="p-4">
            {!bearishFuturesData && !bearishFuturesLoading ? (
              <div className="p-6 text-center space-y-2.5">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Bearish Futures runs manually when you need it
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Tap Scan Bearish Futures to monitor NSE Futures and qualify stocks once Spot breaks below its 1st 15m Low, ATM PE breaks above its 1st 15m High, and stock drops ≤ -1.50%.
                </p>
              </div>
            ) : bearishFuturesLoading && !bearishFuturesData ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Scanning NSE Futures and checking post-09:30 Spot 1st 15m Low &amp; ATM PE 1st 15m High break timestamps...
              </div>
            ) : visibleOptionCards.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  No Bearish Futures stocks have broken both Spot 1st 15m Low &amp; Option 1st 15m High with ≤ -1.50% move yet.
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {bfResults.length} stocks matched the Bearish Futures scanner and are waiting until Spot breaks below 1st 15m Low, ATM PE breaks above 1st 15m High, and stock falls ≤ -1.50%.
                </p>
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200/80 dark:divide-slate-800 max-h-80 overflow-y-auto bg-white dark:bg-slate-900">
                {visibleOptionCards.map((card, idx) => {
                  const isSelected = card.displaySymbol === activeInspectSymbol;
                  const bfMeta = bfResults.find((b) => b.symbol === card.symbol);
                  const sc = bfMeta?.sectorConfirmation ?? card.sectorConfirmation;
                  const sectorColor = sc?.confirmed ? 'text-red-700 dark:text-red-400' : 'text-slate-700 dark:text-slate-300';
                  const sectorPctStr =
                    sc?.changePct !== null && sc?.changePct !== undefined
                      ? ` ${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%`
                      : '';
                  const low15 = Number(card.first15mLow ?? bfMeta?.first15mLow ?? card.first1hLow ?? 0);
                  const high15 = Number(card.first15mHigh ?? bfMeta?.first15mHigh ?? bfMeta?.spotStopLoss?.level ?? 0);
                  const optHigh15 = Number(card.optFirst15mHigh ?? bfMeta?.optFirst15mHigh ?? card.optFirst1hHigh ?? 0);
                  const crossTime =
                    card.vwapHitAt ??
                    card.first15mLowBrokenAt ??
                    card.optFirst15mHighBrokenAt ??
                    card.first1hLowBrokenAt ??
                    'Intraday';
                  const crossTrigger = `Spot < ₹${low15.toFixed(1)} · Opt > ₹${optHigh15.toFixed(1)} · SL ₹${high15.toFixed(1)}`;

                  const isCurrentCross = isBearishCrossCurrent(
                    crossTime,
                    card.sessionDate || bearishFuturesData?.lastTradingDate,
                    bearishFuturesData?.marketStatus,
                    60
                  );

                  return (
                    <div
                      key={`bf-row-${card.symbol}-${card.strikeKey}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => pickAlertCard(card, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          pickAlertCard(card, true);
                        }
                      }}
                      className={`px-3 sm:px-3.5 py-3 sm:py-2.5 min-h-[48px] flex flex-col sm:flex-row sm:flex-nowrap sm:items-center justify-between gap-1.5 sm:gap-4 transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 sm:min-w-[260px] shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 w-5 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 font-mono tabular-nums break-words">
                            {card.displaySymbol} {card.contract}
                          </span>
                        </div>
                        <CopySymbolButton
                          text={`${card.displaySymbol} ${card.contract}`}
                          label="Copy"
                          stopPropagation
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 pl-7 sm:pl-0">
                        {(card.changePct ?? bfMeta?.changePct) !== undefined &&
                          (card.changePct ?? bfMeta?.changePct) !== null && (
                            <span className="text-xs font-mono tabular-nums font-bold whitespace-nowrap text-red-700 dark:text-red-400">
                              {(card.changePct ?? bfMeta!.changePct) >= 0 ? '+' : ''}
                              {(card.changePct ?? bfMeta!.changePct).toFixed(2)}%
                            </span>
                          )}
                        <span
                          className={`text-xs font-mono tabular-nums font-bold whitespace-nowrap ${
                            isCurrentCross ? 'text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {crossTime} IST {!isCurrentCross ? '(>1h · No Alert)' : '(Current)'}
                        </span>
                        <span className="text-[11px] sm:text-xs font-mono text-slate-700 dark:text-slate-300 font-medium">
                          {crossTrigger}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 flex-1 min-w-0 pl-7 sm:pl-0">
                        <span className={`text-[11px] sm:text-xs font-bold truncate ${sectorColor}`}>
                          {formatTop3SectorLabel(sc, 'bearish', bfMeta?.sector ?? card.sector, false)}
                          {sectorPctStr && (
                            <span className="font-mono tabular-nums">{sectorPctStr}</span>
                          )}
                        </span>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isSelected ? 'Viewing' : 'Open'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STRATEGY 3: SWING SCREENER — MANUAL RUN, READY CASH ENTRIES ONLY */}
      {activeStrategy === 'swing_screener' && (
        <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cash Swing Screener · Ready Entries (Manual)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Shows only ATH/52W Non-F&amp;O cash stocks ready to enter on the next 1H candle above Keltner(50, 5), with SL at KC Middle.
              </p>
            </div>
            {onRunSwingScan && (
              <button
                type="button"
                onClick={onRunSwingScan}
                disabled={swingLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {swingLoading
                  ? 'Scanning Cash Stocks...'
                  : swingData
                  ? 'Rescan Cash Swing'
                  : 'Scan Cash Stocks'}
              </button>
            )}
          </div>

          <div className="p-4 space-y-4">
            {!swingData && !swingLoading ? (
              <div className="p-6 text-center space-y-2.5">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Cash Swing Screener runs manually when you need it
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Tap Scan Cash Stocks to check Moneycontrol All-NSE 52W/ATH Cash stocks and show only ready Keltner(50, 5) swing entries.
                </p>
              </div>
            ) : swingLoading && !swingData ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Scanning Non-F&amp;O Cash stocks for 1H Keltner Channel (50, 5) entries...
              </div>
            ) : readySwingStocks.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  No Cash Swing stocks have an active 1H Keltner(50, 5) entry right now.
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {swingResults.length} stocks matched scanner filters without an active next-candle entry yet. Open the Swing Screener tab to inspect watchlist setups.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {readySwingStocks.map((s) => {
                    const isSelected = activeSwingStock?.symbol === s.symbol;
                    const plan = s.swingPlan;
                    return (
                      <button
                        key={`swing-ready-${s.symbol}`}
                        type="button"
                        onClick={() => setSelectedSwingSymbol(s.symbol)}
                        className={`text-left border rounded-lg p-3.5 transition-colors cursor-pointer space-y-2 ${
                          isSelected
                            ? 'border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/30 dark:bg-blue-950/30'
                            : 'border-green-300 dark:border-emerald-700/80 bg-green-50/35 dark:bg-emerald-950/30 hover:bg-green-50/70 dark:hover:bg-emerald-950/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-green-700 dark:text-emerald-400">{s.highTag}</span>
                          <span className="font-mono text-slate-600 dark:text-slate-400">
                            {plan.status === 'PENDING_NEXT_CANDLE' ? 'Next 1H Open' : plan.entryTime?.slice(5)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-slate-100">{s.displaySymbol}</span>
                          <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            LTP ₹{s.lastPrice.toFixed(2)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/80 text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Entry (Next 1H)</div>
                            <div className="font-semibold text-green-700 dark:text-emerald-400">
                              ₹{(plan.entryPrice ?? s.lastPrice).toFixed(2)}
                            </div>
                            {plan.pnlFromEntryPct !== null && (
                              <div
                                className={`text-[10px] font-semibold ${
                                  plan.pnlFromEntryPct >= 0
                                    ? 'text-green-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                Live {plan.pnlFromEntryPct >= 0 ? '+' : ''}
                                {plan.pnlFromEntryPct.toFixed(2)}%
                              </div>
                            )}
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">SL (KC Mid)</div>
                            <div className="font-semibold text-red-700 dark:text-red-400">
                              ₹{plan.stopLossPrice.toFixed(2)}
                            </div>
                            {plan.riskPct !== null && (
                              <div className="text-[10px] text-red-700 dark:text-red-400">
                                Risk -{plan.riskPct.toFixed(1)}%
                              </div>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeSwingStock && (
                  <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-800/70 text-xs">
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        1H Signal Bar (&gt; KC 50,5)
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-1">
                        {activeSwingStock.swingPlan.signalTime ?? '—'}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono">
                        Vol {activeSwingStock.hourly.volumeRatio.toFixed(1)}× peak
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Next 1H Entry Price
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-green-700 dark:text-emerald-400 mt-0.5">
                        ₹{(activeSwingStock.swingPlan.entryPrice ?? activeSwingStock.lastPrice).toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                        {activeSwingStock.swingPlan.entryTime ?? 'Next Candle Open'}
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Stop Loss (KC Middle EMA 50)
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 mt-0.5">
                        ₹{activeSwingStock.swingPlan.stopLossPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                        Buffer +{activeSwingStock.swingPlan.slBufferPct.toFixed(1)}%
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Risk / Live P&amp;L
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeSwingStock.swingPlan.pnlFromEntryPct !== null
                          ? `${activeSwingStock.swingPlan.pnlFromEntryPct >= 0 ? '+' : ''}${activeSwingStock.swingPlan.pnlFromEntryPct.toFixed(2)}%`
                          : '—'}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                        Risk {activeSwingStock.swingPlan.riskPct?.toFixed(1) ?? '—'}%
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Prev / Next switcher intentionally removed — pick any stock directly from the chronological queue above */}

      {activeStrategy !== 'swing_screener' && vwapTouchAlertLabel && !entryAlertDismissed && (
        <div
          className={`border rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm ${
            isActiveBfContext
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-950 dark:text-red-200'
              : 'border-green-300 dark:border-emerald-700/80 bg-green-50 dark:bg-emerald-950/40 text-green-950 dark:text-emerald-200'
          }`}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">
                {isActiveBfContext
                  ? `BEARISH FUTURES ENTRY READY`
                  : `OPTION VWAP ENTRY TRIGGERED`}
              </span>
              {intraday && activeOptChart && (
                <>
                  <span className="font-mono font-bold">
                    {intraday.displaySymbol} {activeOptChart.contract}
                  </span>
                  <CopySymbolButton
                    text={`${intraday.displaySymbol} ${activeOptChart.contract}`}
                    stopPropagation
                  />
                </>
              )}
              {entryAlertTriggeredAt && (
                <span className="font-mono text-[11px] opacity-80">
                  ({entryAlertTriggeredAt})
                </span>
              )}
            </div>
            <div className="text-[11px] font-medium opacity-90">{vwapTouchAlertLabel}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                unlockAudioContext();
                playOptionVwapTouchChime();
              }}
              className={`px-2.5 py-1 text-[11px] font-medium border bg-white dark:bg-slate-900 rounded cursor-pointer ${
                isActiveBfContext
                  ? 'border-red-300 dark:border-red-800 text-red-800 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/60'
                  : 'border-green-300 dark:border-emerald-700 text-green-800 dark:text-emerald-300 hover:bg-green-100/60 dark:hover:bg-emerald-950/60'
              }`}
            >
              Replay Sound
            </button>
            <button
              type="button"
              onClick={() => setEntryAlertDismissed(true)}
              className="px-2 py-1 text-[11px] font-medium opacity-80 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeStrategy !== 'swing_screener' && error && (
        <div className="border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 rounded-lg px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {activeStrategy !== 'swing_screener' && loading && !intraday && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading 1-hour Spot &amp; Strike Option charts, VWAP slope, and Fibonacci Targets for {symbolToInspect}...
        </div>
      )}

      {activeStrategy !== 'swing_screener' &&
        !loading &&
        !intraday &&
        !symbolToInspect &&
        results.length === 0 &&
        bfResults.length === 0 && (
          <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Waiting for Scanner Results
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
              Select a strategy tab above to view ready entries or load a stock symbol manually.
            </p>
          </div>
        )}

      {activeStrategy !== 'swing_screener' && intraday && (
        <>
          {loading && (
            <div className="border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200 rounded-lg px-4 py-2 text-xs font-medium">
              {isActiveBfContext
                ? `Loading Bearish 1st 15m Breakout Entry chart for ${symbolToInspect}...`
                : `Loading Option VWAP & Fib Entry chart for ${symbolToInspect}...`}
            </div>
          )}
          {intraday.marketStatus === 'CLOSED' && (
            <div className="border border-amber-300 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
              <span className="font-semibold">
                NSE Market Closed Today · Displaying Last Trading Day ({intraday.sessionDate})
              </span>
              <span className="font-mono text-amber-800 dark:text-amber-300">
                1H Option &amp; Spot · Last Bar: {intraday.lastTradingBarTime ?? `${intraday.sessionDate} 15:15`} IST
              </span>
            </div>
          )}

          {/* Full-width 4-metric KPI summary strip */}
          <div
            id="option-vwap-fib-entry"
            ref={optionEntrySectionRef}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 scroll-mt-40"
          >
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isActiveBfContext ? 'Bearish 15m Breakout Entry' : 'Option VWAP & Fib Entry'}
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                ₹{optionEntryPremium.toFixed(2)}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {isActiveBfContext
                  ? `Spot 15m Low < ₹${(bfSpot15mPlan?.entrySpot ?? intraday.first15mCandle?.low ?? intraday.firstCandle?.low ?? 0).toFixed(2)} · 15m High SL ₹${(bfSpot15mPlan?.slSpot ?? intraday.first15mCandle?.high ?? 0).toFixed(2)}`
                  : activeOptChart?.supportPivot
                  ? `Entry Spot ₹${intraday.entryPlan.entrySpotValue.toFixed(2)} · Fib ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
                  : `Entry Spot (VWAP) ₹${intraday.entryPlan.entrySpotValue.toFixed(2)}`}
              </div>
              <div className="text-[11px] font-mono tabular-nums mt-1">
                {isActiveBfContext ? (
                  (bfAuthoritativePlan?.first15mLowBroken || matchedInBf?.first15mLowBroken) &&
                  (bfAuthoritativePlan?.optFirst15mHighBroken || matchedInBf?.optFirst15mHighBroken) ? (
                    <span className="font-semibold text-red-700 dark:text-red-400">
                      Spot 15m Low ({bfAuthoritativePlan?.first15mLowBrokenAt ?? matchedInBf?.first15mLowBrokenAt ?? 'Intraday'}) &amp; Opt 15m High ({bfAuthoritativePlan?.optFirst15mHighBrokenAt ?? matchedInBf?.optFirst15mHighBrokenAt ?? 'Intraday'}) Crossed
                    </span>
                  ) : vwapTouchAlertLabel ? (
                    <span className="font-semibold text-red-700 dark:text-red-400">
                      Spot 15m Low &amp; Opt 15m High Entry Ready
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      Waiting Spot 15m Low &amp; Opt 15m High Break
                    </span>
                  )
                ) : (() => {
                  const sigS = intraday.signalSlot ?? inspectSignalSlot;
                  const waitS =
                    intraday.nextWaitSlot !== undefined
                      ? intraday.nextWaitSlot
                      : getNextWaitSlotLabel(sigS) ?? nextWaitSlotLabel;
                  const optT = activeOptChart?.vwapHitAt ?? null;
                  const optS = activeOptChart?.triggerSource ?? 'Option VWAP';
                  if (optT) {
                    return (
                      <div className="space-y-0.5">
                        <span className="font-semibold text-green-700 dark:text-emerald-400">
                          Signal {sigS} -&gt; {optT} IST ({optS})
                        </span>
                        {activeOptChart?.vwapHitTimes && activeOptChart.vwapHitTimes.length > 0 && (
                          <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                            Opt Hits: {activeOptChart.vwapHitTimes.join(', ')} IST
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <span className="text-slate-500 dark:text-slate-400">
                      {waitS
                        ? `Signal ${sigS} -> Waiting ${waitS}+ Option VWAP or Fib Pivot`
                        : `Signal ${sigS} (closing candle — no next intraday candle)`}
                    </span>
                  );
                })()}
              </div>
            </div>

            <div className="p-4 min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Selected Strike &amp; Sector
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-words">
                  {intraday.displaySymbol}{' '}
                  {activeOptChart?.contract ?? intraday.entryPlan.recommendedContract}
                </span>
                <CopySymbolButton
                  text={`${intraday.displaySymbol} ${
                    activeOptChart?.contract ?? intraday.entryPlan.recommendedContract
                  }`}
                  label="Copy"
                />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Lot {effectiveLotSize} × {safeLots} = {totalQty} qty ·{' '}
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  Capital Required ₹{formatInr(capitalValue)}
                </span>
              </div>
              <div
                className={`text-xs font-bold mt-1 ${
                  intraday.sectorConfirmation?.confirmed
                    ? isBullish
                      ? 'text-green-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {formatTop3SectorLabel(
                  intraday.sectorConfirmation,
                  effectiveMode,
                  intraday.sector,
                  true
                )}
                {intraday.sectorConfirmation?.changePct !== null &&
                intraday.sectorConfirmation?.changePct !== undefined
                  ? ` (${intraday.sectorConfirmation.changePct >= 0 ? '+' : ''}${intraday.sectorConfirmation.changePct.toFixed(2)}%)`
                  : ''}
              </div>
              {(activeOptChart?.expiryLabel || intraday.expiry?.expiryLabel) && (
                <div className="text-[11px] font-mono text-blue-700 dark:text-blue-400 font-semibold mt-0.5">
                  {activeOptChart?.expiryLabel ?? intraday.expiry?.expiryLabel} Expiry ·{' '}
                  {activeOptChart?.dteDays ?? intraday.expiry?.dteDays} DTE
                  {(activeOptChart?.rolledToNextExpiry ?? intraday.expiry?.rolledToNextExpiry)
                    ? ' (Next Expiry)'
                    : ''}
                  {activeOptChart?.priceSource ? ` · ${activeOptChart.priceSource}` : ''}
                  {activeOptChart?.impliedVolPct ? ` · IV ${activeOptChart.impliedVolPct}%` : ''}
                </div>
              )}
            </div>

            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Target Profit ({safeLots} Lot)
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums text-green-700 dark:text-emerald-400">
                  +₹{formatInr(targetProfitValue)}
                </span>
                <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-green-700 dark:text-emerald-400">
                  (+{t1ProfitPct.toFixed(1)}% Capital)
                </span>
              </div>
              <div className="text-xs text-green-700 dark:text-emerald-400 mt-0.5 font-mono tabular-nums font-medium">
                T1 ₹{optionTargetPremium.toFixed(2)} (+{t1ProfitPct.toFixed(1)}%) · T3 ₹{(optionTarget3?.price ?? optionTargetPremium).toFixed(2)} (+₹{formatInr(target3ProfitValue)} · +{t3ProfitPct.toFixed(1)}% Cap)
              </div>
              {!isActiveBfContext && intraday.entryPlan?.firstTarget && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                  Spot 1st Target: {intraday.entryPlan.firstTarget.label} ₹{intraday.entryPlan.firstTarget.price.toFixed(2)}
                  {intraday.entryPlan.firstTarget.distancePct !== undefined
                    ? ` (${intraday.entryPlan.firstTarget.distancePct >= 0 ? '+' : ''}${intraday.entryPlan.firstTarget.distancePct.toFixed(2)}%)`
                    : ''}
                </div>
              )}
            </div>

            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Max Stop Loss Risk ({safeLots} Lot)
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums text-red-700 dark:text-red-400">
                  -₹{formatInr(stopLossValue)}
                </span>
                <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                  (-{slRiskPct.toFixed(1)}% Capital Risk)
                </span>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                <span className="text-red-700 dark:text-red-400 font-medium">
                  {isActiveBfContext && bfSpot15mPlan
                    ? `15m High SL ₹${bfSpot15mPlan.slSpot.toFixed(2)} (+${spotSlRiskPct.toFixed(2)}% Spot) · Opt ₹${optionSlPremium.toFixed(2)}`
                    : `09:15 SL ₹${optionSlPremium.toFixed(2)} (-${slRiskPct.toFixed(1)}%)`}
                </span>
                {activeOptionTsl && optionEntryPremium > 0
                  ? ` · TSL ₹${activeOptionTsl.price.toFixed(2)} (${((activeOptionTsl.price - optionEntryPremium) / optionEntryPremium * 100) >= 0 ? '+' : ''}${(((activeOptionTsl.price - optionEntryPremium) / optionEntryPremium) * 100).toFixed(1)}%)`
                  : ''}
              </div>
            </div>
          </div>

          {intraday.optionsAvailable === false && (
            <div className="border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-950 dark:text-red-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs shadow-xs">
              <AlertTriangle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">
                  Options Not Available for {intraday.displaySymbol}
                </div>
                <p className="text-red-900/90 dark:text-red-300/90 leading-relaxed">
                  {intraday.displaySymbol} has no active NSE F&amp;O option chain (excluded/removed from NSE F&amp;O list). Only active NSE F&amp;O stocks can be traded with CE/PE strikes.
                </p>
              </div>
            </div>
          )}

          {/* ENTRY & EXIT CONDITIONS CHECKLIST (BEARISH FUTURES 15M VS F&O 45° OPTION VWAP) */}
          {activeOptChart && isActiveBfContext && (() => {
            const spotBars15 = intraday.bars15m && intraday.bars15m.length > 1 ? intraday.bars15m : intraday.bars ?? [];
            const c15 = intraday.first15mCandle ?? intraday.bars15m?.[0] ?? intraday.firstCandle;
            const entrySpot15 = bfSpot15mPlan?.entrySpot ?? c15?.low ?? 0;
            const slSpot15 = bfSpot15mPlan?.slSpot ?? c15?.high ?? 0;
            const breakBar15 =
              entrySpot15 > 0
                ? spotBars15.find((b, i) => i > 0 && b.hhmm >= '09:30' && b.low < entrySpot15)
                : undefined;
            const broken15 = Boolean(
              bfAuthoritativePlan?.first15mLowBroken ||
                matchedInBf?.first15mLowBroken ||
                matchedInBf?.first1hLowBroken ||
                breakBar15
            );
            const broken15At =
              bfAuthoritativePlan?.first15mLowBrokenAt ??
              matchedInBf?.first15mLowBrokenAt ??
              matchedInBf?.first1hLowBrokenAt ??
              breakBar15?.hhmm ??
              null;

            const optBars15 =
              activeOptChart.bars15m && activeOptChart.bars15m.length > 1
                ? activeOptChart.bars15m
                : [];
            const optHigh15 = Number(
              bfAuthoritativePlan?.optFirst15mHigh ??
                activeOptChart.first15mCandle?.high ??
                optBars15[0]?.high ??
                matchedInBf?.optFirst15mHigh ??
                matchedInBf?.optFirst1hHigh ??
                0
            );
            const optBreakBar15 =
              optHigh15 > 0
                ? optBars15.find((b, i) => i > 0 && b.hhmm >= '09:30' && b.high > optHigh15)
                : undefined;
            const optBroken15 = Boolean(
              bfAuthoritativePlan?.optFirst15mHighBroken ||
                matchedInBf?.optFirst15mHighBroken ||
                matchedInBf?.optFirst1hHighBroken ||
                optBreakBar15
            );
            const optBroken15At =
              bfAuthoritativePlan?.optFirst15mHighBrokenAt ??
              matchedInBf?.optFirst15mHighBrokenAt ??
              matchedInBf?.optFirst1hHighBrokenAt ??
              optBreakBar15?.hhmm ??
              null;

            const spotSlHeld15 = slSpot15 > 0 ? !bfSpot15mPlan?.stoppedOut && intraday.spotClose <= slSpot15 : true;
            const spotChgVal =
              intraday.spotChangePct ??
              intraday.changePct ??
              matchedInBf?.changePct ??
              null;
            const move150Met =
              intraday.spotMove150Passed ?? passesEntryMove150(spotChgVal, 'bearish');
            const sectorConfirmed = Boolean(intraday.sectorConfirmation?.confirmed);
            const buyReadyNow = Boolean(
              intraday.optionsAvailable !== false &&
                broken15 &&
                optBroken15 &&
                spotSlHeld15 &&
                move150Met
            );

            const waitReasons: string[] = [];
            if (intraday.optionsAvailable === false) {
              waitReasons.push(`${intraday.displaySymbol} is not in NSE F&O options`);
            } else {
              if (!broken15) {
                waitReasons.push(`Spot has not broken below 1st 15m Low (₹${entrySpot15.toFixed(2)}) post-09:30 yet`);
              }
              if (!optBroken15) {
                waitReasons.push(`ATM PE Option has not broken above 1st 15m High (₹${optHigh15.toFixed(2)}) post-09:30 yet`);
              }
              if (!move150Met) {
                const curChgText =
                  spotChgVal !== null ? `${spotChgVal >= 0 ? '+' : ''}${spotChgVal.toFixed(2)}%` : 'unavailable';
                waitReasons.push(`Stock 1D move is ${curChgText} (needs ≤ -1.50% for Entry & Exit)`);
              }
              if (!spotSlHeld15) {
                waitReasons.push(`Stop Loss breached above 1st 15m High (₹${slSpot15.toFixed(2)})`);
              }
            }

            return (
              <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                <div
                  className={`px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    buyReadyNow
                      ? 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-800/80'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {buyReadyNow ? (
                      <CheckCircle2 className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                    )}
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Bearish Futures 15m Dual Breakout Conditions · {intraday.displaySymbol} {activeOptChart.contract}
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-mono font-bold ${
                      buyReadyNow ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {buyReadyNow
                      ? 'SPOT + OPT 15M BROKEN · ENTRY READY'
                      : !move150Met
                      ? 'NEEDS ≤ -1.50% MOVE'
                      : !broken15 && !optBroken15
                      ? 'WAIT FOR SPOT & OPT 15M BREAK'
                      : !optBroken15
                      ? 'WAIT FOR OPT 15M HIGH BREAK'
                      : 'WAIT FOR SPOT 15M LOW BREAK'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 text-xs">
                  {/* 1. Spot 1st 15m Low Break */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        1. Spot 15m Low
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          broken15 ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {broken15 ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      ₹{intraday.spotClose.toFixed(1)}{' '}
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        &lt; ₹{entrySpot15.toFixed(1)}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {broken15
                        ? `Crossed ${broken15At ?? 'Intraday'} IST`
                        : '09:15 Spot Low intact'}
                    </div>
                  </div>

                  {/* 2. Option 1st 15m High Break */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        2. Opt 15m High
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          optBroken15 ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {optBroken15 ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      ₹{activeOptChart.currentPremium.toFixed(1)}{' '}
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        &gt; ₹{optHigh15.toFixed(1)}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {optBroken15
                        ? `Crossed ${optBroken15At ?? 'Intraday'} IST`
                        : '09:15 Opt High intact'}
                    </div>
                  </div>

                  {/* 3. 1st 15m Candle High SL */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        3. 1st 15m High SL
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          spotSlHeld15 ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {spotSlHeld15 ? 'HELD' : 'SL HIT'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                      Spot ₹{slSpot15.toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Opt SL ₹{optionSlPremium.toFixed(1)} · Risk ₹{(bfSpot15mPlan?.riskPerUnit ?? 0).toFixed(1)}
                    </div>
                  </div>

                  {/* 4. 1:3 Target & TSL Stage */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        4. 1:3 Targets &amp; TSL
                      </span>
                      <span className="font-mono font-bold text-[11px] text-purple-700 dark:text-purple-400">
                        STAGE {bfSpot15mPlan?.activeTsl?.stage ?? 0}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-green-700 dark:text-emerald-400">
                      T3 ₹{(bfSpot15mPlan?.t3Spot ?? 0).toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      T1 ₹{(bfSpot15mPlan?.t1Spot ?? 0).toFixed(1)} · T2 ₹{(bfSpot15mPlan?.t2Spot ?? 0).toFixed(1)}
                    </div>
                  </div>

                  {/* 5. Stock <= -1.50% Move */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        5. Move ≤ -1.50%
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          move150Met ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {move150Met ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div
                      className={`text-base font-mono tabular-nums font-bold ${
                        move150Met ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {spotChgVal !== null
                        ? `${spotChgVal >= 0 ? '+' : ''}${spotChgVal.toFixed(2)}%`
                        : '—'}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Req ≤ -1.50% (Bearish)
                    </div>
                  </div>

                  {/* 6. Top 3 Loser Sector */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        6. Top 3 Sector
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          sectorConfirmed ? 'text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sectorConfirmed ? 'YES' : 'NO'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {intraday.sectorConfirmation?.indexName || intraday.sector}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatTop3SectorLabel(
                        intraday.sectorConfirmation,
                        'bearish',
                        intraday.sector,
                        false
                      )}
                      {intraday.sectorConfirmation?.changePct !== null &&
                      intraday.sectorConfirmation?.changePct !== undefined
                        ? ` (${intraday.sectorConfirmation.changePct >= 0 ? '+' : ''}${intraday.sectorConfirmation.changePct.toFixed(2)}%)`
                        : ''}
                    </div>
                  </div>
                </div>

                {waitReasons.length > 0 && (
                  <div className="px-4 sm:px-5 py-2.5 bg-amber-50/70 dark:bg-amber-950/40 border-t border-amber-200/70 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-200 font-medium">
                    Action Note: {waitReasons.join(' · ')}
                  </div>
                )}
              </div>
            );
          })()}

          {/* OPTION CHART ENTRY CONDITIONS (VWAP 45° ANGLE + PRICE TOUCH CHECKLIST) */}
          {activeOptChart && !isActiveBfContext && (() => {
            const optAngleCur = activeOptChart.angleCurrentDeg ?? 0;
            const optAngle1015 = activeOptChart.angle1015Deg ?? 0;
            const optBestAngle = activeOptChart.bestPostAngleDeg ?? optAngleCur;
            const opt45Met = Boolean(
              activeOptChart.vwapAngle45Passed ??
                (optAngleCur >= 45 || optBestAngle >= 45)
            );
            const spotAngleCur = intraday.vwapAngle?.currentDeg ?? 0;
            const optVwapPrice = activeOptChart.currentVwap ?? 0;
            const optLtp = activeOptChart.currentPremium ?? 0;
            const optDistPct =
              activeOptChart.distanceFromVwapPct ??
              (optVwapPrice > 0
                ? Math.round(((optLtp - optVwapPrice) / optVwapPrice) * 10000) / 100
                : 0);
            const onVwapNow = Boolean(activeOptChart.onVwapNow ?? Math.abs(optDistPct) <= 2.5);
            const touchedVwapPost = Boolean(activeOptChart.vwapHitAt);
            const priceOn45Vwap = onVwapNow || touchedVwapPost;
            const optSlHeld = Boolean(
              activeOptChart.slIntact ?? optLtp >= optionSlPremium
            );
            const spotSlHeld = !intraday.spotStopLoss?.brokenOnLastClose;
            const slConditionMet = optSlHeld && spotSlHeld;
            const spotChgVal =
              intraday.spotChangePct ??
              intraday.changePct ??
              matchedInBf?.changePct ??
              matchedInFno?.changePct ??
              null;
            const move150Met =
              intraday.spotMove150Passed ?? passesEntryMove150(spotChgVal, effectiveMode);
            const sectorConfirmed = Boolean(intraday.sectorConfirmation?.confirmed);
            const buyReadyNow = Boolean(
              intraday.optionsAvailable !== false &&
                opt45Met &&
                priceOn45Vwap &&
                slConditionMet &&
                move150Met
            );

            const waitReasons: string[] = [];
            if (intraday.optionsAvailable === false) {
              waitReasons.push(`${intraday.displaySymbol} is not in NSE F&O options`);
            } else {
              if (!move150Met) {
                const reqDirText = isBullish ? '≥ +1.50%' : '≤ -1.50%';
                const curChgText =
                  spotChgVal !== null
                    ? `${spotChgVal >= 0 ? '+' : ''}${spotChgVal.toFixed(2)}%`
                    : 'unavailable';
                waitReasons.push(
                  `Stock 1D move is ${curChgText} (needs ${reqDirText} for Entry & Exit)`
                );
              }
              if (!opt45Met) {
                waitReasons.push(
                  `Option VWAP angle is ${optAngleCur >= 0 ? '+' : ''}${optAngleCur.toFixed(1)}° (needs ≥ +45° upward slope)`
                );
              }
              if (!priceOn45Vwap) {
                waitReasons.push(
                  `Option LTP ₹${optLtp.toFixed(2)} is ${optDistPct >= 0 ? '+' : ''}${optDistPct.toFixed(1)}% from VWAP ₹${optVwapPrice.toFixed(2)} (wait for pullback onto 45° VWAP)`
                );
              }
              if (!slConditionMet) {
                waitReasons.push('Stop Loss level breached on Option 09:15 Low or Spot 1H close');
              }
            }

            return (
              <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                <div
                  className={`px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    buyReadyNow
                      ? 'bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/80'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {buyReadyNow ? (
                      <CheckCircle2 className="w-4 h-4 text-green-700 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                    )}
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Option Chart Entry Conditions · {intraday.displaySymbol} {activeOptChart.contract}
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-mono font-bold ${
                      buyReadyNow ? 'text-green-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {buyReadyNow
                      ? 'BUY READY ON 45° OPTION VWAP'
                      : !move150Met
                      ? `NEEDS ${isBullish ? '≥ +1.50%' : '≤ -1.50%'} MOVE`
                      : 'WAIT FOR 45° VWAP CONDITION'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 text-xs">
                  {/* 1. Option VWAP 45-degree Slope */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        1. Opt VWAP 45° Angle
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          opt45Met ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {opt45Met ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div
                      className={`text-base font-mono tabular-nums font-bold ${
                        opt45Met ? 'text-green-700 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {optAngleCur >= 0 ? '+' : ''}
                      {optAngleCur.toFixed(1)}°{' '}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        (Peak {optBestAngle >= 0 ? '+' : ''}
                        {optBestAngle.toFixed(1)}°)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Req ≥ +45° · 10:15 {optAngle1015 >= 0 ? '+' : ''}
                      {optAngle1015.toFixed(1)}° · Spot {spotAngleCur >= 0 ? '+' : ''}
                      {spotAngleCur.toFixed(1)}°
                    </div>
                  </div>

                  {/* 2. Price on 45-deg Option VWAP / Fib */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        2. Price on Opt VWAP
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          priceOn45Vwap ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {onVwapNow ? 'ON VWAP' : touchedVwapPost ? 'HIT' : 'WAIT'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      ₹{optLtp.toFixed(2)}{' '}
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        vs VWAP ₹{optVwapPrice.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Gap {optDistPct >= 0 ? '+' : ''}
                      {optDistPct.toFixed(1)}%
                      {activeOptChart.vwapHitAt
                        ? ` · Opt Hit ${activeOptChart.vwapHitAt} IST`
                        : ' · No post-signal hit yet'}
                    </div>
                  </div>

                  {/* 3. Option 09:15 Low & Spot SL Held */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        3. 09:15 Low &amp; Spot SL
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          slConditionMet ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {slConditionMet ? 'HELD' : 'BROKEN'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      Opt SL ₹{optionSlPremium.toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Spot SL ₹{intraday.spotStopLoss.level.toFixed(2)} (
                      {spotSlHeld ? 'Intact' : 'Broken'})
                    </div>
                  </div>

                  {/* 4. Stock 1.50% Move Filter */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        4. Stock Move ±1.50%
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          move150Met ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {move150Met ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div
                      className={`text-base font-mono tabular-nums font-bold ${
                        move150Met
                          ? isBullish
                            ? 'text-green-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {spotChgVal !== null
                        ? `${spotChgVal >= 0 ? '+' : ''}${spotChgVal.toFixed(2)}%`
                        : '—'}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Req {isBullish ? '≥ +1.50% (Bullish)' : '≤ -1.50% (Bearish)'}
                    </div>
                  </div>

                  {/* 5. Top 3 Sector Gainer/Loser */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        5. Top 3 Sector
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          sectorConfirmed
                            ? isBullish
                              ? 'text-green-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sectorConfirmed ? 'YES' : 'NO'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {intraday.sectorConfirmation?.indexName || intraday.sector}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatTop3SectorLabel(
                        intraday.sectorConfirmation,
                        effectiveMode,
                        intraday.sector,
                        false
                      )}
                      {intraday.sectorConfirmation?.changePct !== null &&
                      intraday.sectorConfirmation?.changePct !== undefined
                        ? ` (${intraday.sectorConfirmation.changePct >= 0 ? '+' : ''}${intraday.sectorConfirmation.changePct.toFixed(2)}%)`
                        : ''}
                    </div>
                  </div>
                </div>

                {waitReasons.length > 0 && (
                  <div className="px-4 sm:px-5 py-2.5 bg-amber-50/70 dark:bg-amber-950/40 border-t border-amber-200/70 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-200 font-medium">
                    Action Note: {waitReasons.join(' · ')}
                  </div>
                )}
              </div>
            );
          })()}

          {/* CHARTS FIRST: STRIKE SELECTOR + 1H OPTION CHART + 1H SPOT CHART */}
          <div className="space-y-4">
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-2.5 sm:p-3.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-full lg:w-auto">
                {(
                  [
                    ['ce_next', `${intraday.displaySymbol} ${intraday.entryPlan.nextAtmCeStrike} CE (Next-ATM)`],
                    ['pe_next', `${intraday.displaySymbol} ${intraday.entryPlan.nextAtmPeStrike} PE (Next-ATM)`],
                    ['ce_atm', `${intraday.displaySymbol} ${intraday.entryPlan.atmStrike} CE (ATM)`],
                    ['pe_atm', `${intraday.displaySymbol} ${intraday.entryPlan.atmStrike} PE (ATM)`],
                  ] as Array<[OptionChartKey, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedStrikeKey(key)}
                    className={`px-2 sm:px-3 py-2 min-h-[44px] sm:min-h-[40px] text-[11px] sm:text-xs font-mono font-medium rounded transition-colors truncate sm:whitespace-nowrap cursor-pointer ${
                      selectedStrikeKey === key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs ring-1 ring-slate-300 dark:ring-slate-600 font-bold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <div className="col-span-2 sm:col-span-1 flex justify-end sm:justify-start">
                  <CopySymbolButton
                    text={`${intraday.displaySymbol} ${
                      activeOptChart?.contract ?? intraday.entryPlan.recommendedContract
                    }`}
                    label="Copy"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setChartType('both')}
                  className={`px-2 sm:px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'both'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Option + Spot
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('option')}
                  className={`px-2 sm:px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'option'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Option Chart
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('spot')}
                  className={`px-2 sm:px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'spot'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Spot Chart
                </button>
              </div>
            </div>

            <div
              className={`grid gap-5 items-start ${
                chartType === 'both' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {(chartType === 'both' || chartType === 'option') && activeOptChart && (() => {
                const useOpt15m =
                  isActiveBfContext &&
                  Boolean(activeOptChart.bars15m && activeOptChart.bars15m.length >= 2);
                const opt15mHighMarker =
                  bfAuthoritativePlan?.optFirst15mHigh ??
                  activeOptChart.first15mCandle?.high ??
                  activeOptChart.bars15m?.[0]?.high ??
                  matchedInBf?.optFirst15mHigh ??
                  null;
                return (
                  <IntradayVwapChart
                    title={`${intraday.displaySymbol} ${activeOptChart.contract}${activeOptChart.expiryLabel ? ` (${activeOptChart.expiryLabel})` : ''} · ${useOpt15m ? '15-Min' : '1H'} Option Chart (${intraday.sessionDate})`}
                    subtitle={
                      isActiveBfContext
                        ? 'Highlighted: 09:15 15m · Opt 15m High Break (Cyan) · BF Entry (Blue) · Targets 1:1 / 1:2 / 1:3 (Green) · TSL (Purple) · Mapped SL (Red)'
                        : 'Green VWAP = ≥+45° · Opt Entry/VWAP (Blue) · 3 Targets (Green) · TSL (Purple) · 09:15 Low SL (Red)'
                    }
                    bars={useOpt15m && activeOptChart.bars15m ? activeOptChart.bars15m : activeOptChart.bars}
                    optionMode
                    highlightHhmm={useOpt15m ? '09:15' : '10:15'}
                    highlightLabel={useOpt15m ? '09:15 15m' : '10:15 1H'}
                    timeframeLabel={useOpt15m ? '15-Min' : '1-Hour'}
                    markers={[
                      ...optionTargets.map((t) => ({
                        label: `T${t.step} (${t.label})`,
                        price: t.price,
                        color: '#16A34A',
                        dashed: true,
                      })),
                      ...(activeOptionTsl
                        ? [
                            {
                              label: `TSL (S${activeOptionTsl.stage})`,
                              price: activeOptionTsl.price,
                              color: '#7C3AED',
                              dashed: false,
                            },
                          ]
                        : []),
                      {
                        label: isActiveBfContext ? 'BF 15m Entry' : 'Opt Entry',
                        price: optionEntryPremium,
                        color: '#2563EB',
                        dashed: false,
                      },
                      ...(isActiveBfContext && opt15mHighMarker
                        ? [
                            {
                              label: 'Opt 15m High',
                              price: opt15mHighMarker,
                              color: '#0284C7',
                              dashed: true,
                            },
                          ]
                        : []),
                      ...(!isActiveBfContext &&
                      activeOptChart.supportPivot &&
                      activeOptChart.supportPivot.price !== activeOptChart.firstCandleLow
                        ? [
                            {
                              label: `Fib ${activeOptChart.supportPivot.label}`,
                              price: activeOptChart.supportPivot.price,
                              color: '#0284C7',
                              dashed: true,
                            },
                          ]
                        : []),
                      {
                        label: isActiveBfContext ? '15m High SL' : '09:15 SL',
                        price: activeOptionFirstLowSl ?? activeOptChart.firstCandleLow,
                        color: '#DC2626',
                        dashed: true,
                      },
                    ]}
                  />
                );
              })()}

              {(chartType === 'both' || chartType === 'spot') && (
                <IntradayVwapChart
                  title={
                    isActiveBfContext
                      ? `${intraday.displaySymbol} Spot · 15-Min Candle Chart (${intraday.sessionDate})`
                      : `${intraday.displaySymbol} Spot · 1-Hour Candle Chart (${intraday.sessionDate})`
                  }
                  subtitle={
                    isActiveBfContext
                      ? 'Highlighted: 09:15 15m · Red: 15m High SL · Blue: 15m Low Entry · Green: 1:1 / 1:2 / 1:3 · Purple: Active TSL'
                      : 'Green VWAP = 45° Slope Met · Dashed: Fibonacci Levels · Highlighted: 10:15 1H Candle'
                  }
                  bars={
                    isActiveBfContext && intraday.bars15m && intraday.bars15m.length >= 2
                      ? intraday.bars15m
                      : intraday.bars
                  }
                  pivots={isActiveBfContext ? undefined : intraday.pivots}
                  markers={
                    isActiveBfContext && bfSpot15mPlan
                      ? [
                          {
                            label: '15m High SL',
                            price: bfSpot15mPlan.slSpot,
                            color: '#DC2626',
                            dashed: false,
                          },
                          {
                            label: '15m Low Entry',
                            price: bfSpot15mPlan.entrySpot,
                            color: '#2563EB',
                            dashed: false,
                          },
                          ...bfSpot15mPlan.targets.map((t) => ({
                            label: t.label,
                            price: t.price,
                            color: '#16A34A',
                            dashed: true,
                          })),
                          ...(bfSpot15mPlan.activeTsl.stage > 0
                            ? [
                                {
                                  label: `TSL (S${bfSpot15mPlan.activeTsl.stage})`,
                                  price: bfSpot15mPlan.activeTsl.price,
                                  color: '#7C3AED',
                                  dashed: false,
                                },
                              ]
                            : []),
                        ]
                      : undefined
                  }
                  isBearishSpot={!isBullish}
                  highlightHhmm={isActiveBfContext ? '09:15' : '10:15'}
                  highlightLabel={isActiveBfContext ? '09:15 15m' : '10:15 1H'}
                  timeframeLabel={isActiveBfContext ? '15-Min' : '1-Hour'}
                />
              )}
            </div>
          </div>

          {/* OPTION ENTRY & EXIT PLAN + 3 TARGETS & TSL + STOP LOSS RULES (STRICTLY BELOW CHARTS) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Left column below charts: Option Entry & Exit Plan */}
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {isActiveBfContext ? 'Bearish 15m Breakout Plan' : 'Option Entry & Exit Plan'} (
                      {intraday.displaySymbol}{' '}
                      {activeOptChart?.contract ?? intraday.entryPlan.recommendedContract})
                    </h3>
                    <CopySymbolButton
                      text={`${intraday.displaySymbol} ${
                        activeOptChart?.contract ?? intraday.entryPlan.recommendedContract
                      }`}
                      label="Copy"
                    />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {isActiveBfContext
                      ? `Spot 1st 15m (09:15–09:30) Low breakout · 15m High SL & 1:3 TSL · ${activeOptChart?.expiryLabel ?? intraday.expiry?.expiryLabel ?? ''} (${activeOptChart?.dteDays ?? intraday.expiry?.dteDays ?? '—'} DTE)`
                      : 'Simplified risk, capital, and VWAP/Fib target plan per trade'}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                <div className="px-4 sm:px-5 py-3 bg-blue-50/40 dark:bg-blue-950/30 flex items-center justify-between gap-3">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {isActiveBfContext
                      ? 'Entry Price (Spot 1st 15m Low Break)'
                      : 'Entry Price (VWAP or Fib Below)'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400 text-right">
                    ₹{optionEntryPremium.toFixed(2)}
                    {isActiveBfContext && bfSpot15mPlan
                      ? ` (Spot < ₹${bfSpot15mPlan.entrySpot.toFixed(2)})`
                      : !isActiveBfContext && activeOptChart?.supportPivot
                      ? ` or ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
                      : ''}
                  </span>
                </div>

                <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 bg-slate-50/60 dark:bg-slate-800/40">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">
                    Strike Lot Size &amp; Lots
                  </span>
                  <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    <label htmlFor="lot-size-input" className="text-[11px] text-slate-500 dark:text-slate-400">
                      Lot
                    </label>
                    <input
                      id="lot-size-input"
                      type="number"
                      min={1}
                      step={1}
                      value={lotSizeOverride}
                      onChange={(e) => setLotSizeOverride(e.target.value)}
                      placeholder={String(defaultLotSize)}
                      className="w-20 px-2.5 py-2 min-h-[44px] sm:min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <span className="text-slate-400 dark:text-slate-500">×</span>
                    <label htmlFor="lots-count-input" className="text-[11px] text-slate-500 dark:text-slate-400">
                      Lots
                    </label>
                    <input
                      id="lots-count-input"
                      type="number"
                      min={1}
                      step={1}
                      value={lotsCount}
                      onChange={(e) => setLotsCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 px-2.5 py-2 min-h-[44px] sm:min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <span className="text-slate-700 dark:text-slate-300 font-semibold">= {totalQty} qty</span>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">Capital Required (Per Trade)</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-sm text-right">
                    ₹{formatInr(capitalValue)}{' '}
                    <span className="font-normal text-xs text-slate-600 dark:text-slate-400">
                      (₹{optionEntryPremium.toFixed(2)} × {totalQty})
                    </span>
                  </span>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-red-50/40 dark:bg-red-950/30 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-red-900 dark:text-red-300">
                      {isActiveBfContext && bfSpot15mPlan
                        ? `Max Loss Risk (15m High SL ₹${bfSpot15mPlan.slSpot.toFixed(2)} / Opt ₹${optionSlPremium.toFixed(2)})`
                        : `Max Loss Risk per Trade (SL ₹${optionSlPremium.toFixed(2)})`}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400 text-sm text-right">
                      -₹{formatInr(stopLossValue)}{' '}
                      <span className="text-xs">(-{slRiskPct.toFixed(1)}% Cap)</span>
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-red-800/90 dark:text-red-300/90">
                    {isActiveBfContext && bfSpot15mPlan
                      ? `Spot Risk = +${spotSlRiskPct.toFixed(2)}% (₹${bfSpot15mPlan.riskPerUnit.toFixed(2)}/sh) · Opt Risk -${slRiskPct.toFixed(1)}% (₹${slRiskPerUnit.toFixed(2)} × ${totalQty})`
                      : `Risk = (₹${optionEntryPremium.toFixed(2)} − ₹${optionSlPremium.toFixed(2)}) = ₹${slRiskPerUnit.toFixed(2)}/unit × ${totalQty} (-${slRiskPct.toFixed(1)}% Capital)`}
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-green-50/40 dark:bg-emerald-950/30 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-green-900 dark:text-emerald-300">
                      1st Target Profit ({optionTarget1?.label ?? 'T1'} · ₹{optionTargetPremium.toFixed(2)})
                    </span>
                    <span className="font-mono tabular-nums font-bold text-green-700 dark:text-emerald-400 text-sm text-right">
                      +₹{formatInr(targetProfitValue)}{' '}
                      <span className="text-xs">
                        (+{t1ProfitPct.toFixed(1)}% Cap{riskReward !== null ? ` · 1:${riskReward.toFixed(1)} R:R` : ''})
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-green-800/90 dark:text-emerald-300/90">
                    <span>
                      Final Target ({optionTarget3?.label ?? 'T3'} · ₹{(optionTarget3?.price ?? optionTargetPremium).toFixed(2)})
                    </span>
                    <span className="font-semibold">
                      +₹{formatInr(target3ProfitValue)} (+{t3ProfitPct.toFixed(1)}% Capital)
                    </span>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-600 dark:text-slate-400">
                    {isActiveBfContext ? 'Bearish 15m Checks:' : 'Spot & Option Checks:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    {isActiveBfContext ? (
                      <>
                        <span
                          className={
                            (bfAuthoritativePlan?.first15mLowBroken ?? matchedInBf?.first15mLowBroken ?? matchedInBf?.first1hLowBroken)
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {(bfAuthoritativePlan?.first15mLowBroken ?? matchedInBf?.first15mLowBroken ?? matchedInBf?.first1hLowBroken) ? '✓' : '·'} Spot 15m Low &lt;₹
                          {(bfSpot15mPlan?.entrySpot ?? intraday.first15mCandle?.low ?? 0).toFixed(1)}
                        </span>
                        <span
                          className={
                            (bfAuthoritativePlan?.optFirst15mHighBroken ?? matchedInBf?.optFirst15mHighBroken ?? matchedInBf?.optFirst1hHighBroken)
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {(bfAuthoritativePlan?.optFirst15mHighBroken ?? matchedInBf?.optFirst15mHighBroken ?? matchedInBf?.optFirst1hHighBroken) ? '✓' : '·'} Opt 15m High &gt;₹
                          {(bfAuthoritativePlan?.optFirst15mHigh ?? activeOptChart?.first15mCandle?.high ?? matchedInBf?.optFirst15mHigh ?? 0).toFixed(1)}
                        </span>
                        <span
                          className={
                            !bfSpot15mPlan?.stoppedOut
                              ? 'text-green-700 dark:text-emerald-400 font-semibold'
                              : 'text-red-700 dark:text-red-400 font-semibold'
                          }
                        >
                          {!bfSpot15mPlan?.stoppedOut ? '✓' : '✗'} 15m High SL ₹
                          {(bfSpot15mPlan?.slSpot ?? intraday.first15mCandle?.high ?? 0).toFixed(1)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className={activeOptChart?.vwapAngle45Passed ? 'text-green-700 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                          {activeOptChart?.vwapAngle45Passed ? '✓' : '✗'} Opt VWAP {(activeOptChart?.angleCurrentDeg ?? 0) >= 0 ? '+' : ''}{(activeOptChart?.angleCurrentDeg ?? 0).toFixed(1)}°
                        </span>
                        <span className={intraday.candle1015.touchedVwap ? 'text-green-700 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                          {intraday.candle1015.touchedVwap ? '✓' : '✗'} 10:15 VWAP
                        </span>
                        <span className={angleReady ? 'text-green-700 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                          {angleReady ? '✓' : '✗'} Spot {intraday.vwapAngle.currentDeg >= 0 ? '+' : ''}{intraday.vwapAngle.currentDeg.toFixed(1)}°
                        </span>
                      </>
                    )}
                    <span
                      className={
                        intraday.sectorConfirmation.confirmed
                          ? isBullish
                            ? 'text-green-700 dark:text-emerald-400 font-bold'
                            : 'text-red-700 dark:text-red-400 font-bold'
                          : 'text-slate-600 dark:text-slate-400 font-semibold'
                      }
                    >
                      {intraday.sectorConfirmation.confirmed ? '✓ ' : '✗ '}
                      {formatTop3SectorLabel(
                        intraday.sectorConfirmation,
                        effectiveMode,
                        intraday.sector,
                        true
                      )}
                      {intraday.sectorConfirmation.changePct !== null &&
                      intraday.sectorConfirmation.changePct !== undefined
                        ? ` (${intraday.sectorConfirmation.changePct >= 0 ? '+' : ''}${intraday.sectorConfirmation.changePct.toFixed(2)}%)`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right column below charts: 3 Targets & TSL + Stop Loss Rules */}
            <div className="space-y-5">
              {optionTargets.length > 0 && (
                <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        3 Targets &amp; Trailing Stop Loss (TSL)
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {isActiveBfContext
                          ? '1:3 Risk:Reward · T1→Entry · T2→T1 · T3→2.5R TSL'
                          : `Option Fib (${activeOptChart?.pivotsBasis ?? '09:15 1H Range'}) · TSL trails 1 Fib line below each target`}
                      </p>
                    </div>
                    {(isActiveBfContext ? bfSpot15mPlan?.activeTsl : activeOptionTsl) && (
                      <span className="font-mono tabular-nums text-xs font-semibold text-purple-800 dark:text-purple-300 shrink-0">
                        {isActiveBfContext && bfSpot15mPlan
                          ? `Spot TSL: ₹${bfSpot15mPlan.activeTsl.price.toFixed(2)}`
                          : activeOptionTsl
                          ? `Active TSL: ₹${activeOptionTsl.price.toFixed(2)}`
                          : ''}
                      </span>
                    )}
                  </div>

                  {(isActiveBfContext ? bfSpot15mPlan?.activeTsl : activeOptionTsl) && (
                    <div className="px-4 sm:px-5 py-2.5 bg-purple-50/70 dark:bg-purple-950/40 border-b border-purple-200/70 dark:border-purple-800/70 text-xs text-purple-950 dark:text-purple-200 font-medium">
                      {isActiveBfContext && bfSpot15mPlan
                        ? bfSpot15mPlan.activeTsl.reason
                        : activeOptionTsl?.reason}
                    </div>
                  )}

                  {/* Mobile Target Cards */}
                  <div className="sm:hidden divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
                    {optionTargets.map((tgt, idx) => {
                      const spotTgt = isActiveBfContext ? bfSpot15mPlan?.targets?.[idx] : undefined;
                      const isHit = Boolean(spotTgt?.hit ?? tgt.hit);
                      const scaledProfit =
                        Math.round(Math.max(0, tgt.price - optionEntryPremium) * totalQty * 100) /
                        100;
                      const targetCapitalPct =
                        optionEntryPremium > 0
                          ? ((tgt.price - optionEntryPremium) / optionEntryPremium) * 100
                          : tgt.distancePct ?? 0;
                      const tslCapitalPct =
                        optionEntryPremium > 0
                          ? ((tgt.tslPrice - optionEntryPremium) / optionEntryPremium) * 100
                          : 0;
                      const spotTgtPct =
                        spotTgt && bfSpot15mPlan && bfSpot15mPlan.entrySpot > 0
                          ? ((bfSpot15mPlan.entrySpot - spotTgt.price) / bfSpot15mPlan.entrySpot) * 100
                          : null;
                      return (
                        <div
                          key={`m-${tgt.step}`}
                          className={`p-3.5 space-y-2 ${isHit ? 'bg-green-50/50 dark:bg-emerald-950/30' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {isActiveBfContext ? tgt.label : `T${tgt.step} (${tgt.label})`}
                              {isHit && (
                                <span className="ml-2 text-[11px] font-bold text-green-700 dark:text-emerald-400">
                                  HIT
                                </span>
                              )}
                            </span>
                            <span className="font-mono tabular-nums font-bold text-green-700 dark:text-emerald-400">
                              +₹{formatInr(scaledProfit)} (+{targetCapitalPct.toFixed(1)}% Cap)
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px] bg-slate-50 dark:bg-slate-800/60 rounded p-2">
                            <div>
                              <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                Target Price &amp; %
                              </div>
                              <div className="font-semibold text-green-700 dark:text-emerald-400">
                                {isActiveBfContext && spotTgt
                                  ? `Spot ₹${spotTgt.price.toFixed(2)}${spotTgtPct !== null ? ` (-${spotTgtPct.toFixed(2)}%)` : ''}`
                                  : `₹${tgt.price.toFixed(2)} (+${targetCapitalPct.toFixed(1)}%)`}
                              </div>
                              {isActiveBfContext && spotTgt && (
                                <div className="text-slate-500 dark:text-slate-400">
                                  Opt ₹{tgt.price.toFixed(2)} (+{targetCapitalPct.toFixed(1)}%)
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                Trail SL ({spotTgt?.tslLabel ?? tgt.tslLabel})
                              </div>
                              <div className="font-semibold text-red-700 dark:text-red-400">
                                {isActiveBfContext && spotTgt
                                  ? `Spot ₹${spotTgt.tslPrice.toFixed(2)}`
                                  : `₹${tgt.tslPrice.toFixed(2)}`}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                Opt ₹{tgt.tslPrice.toFixed(2)} ({tslCapitalPct >= 0 ? '+' : ''}
                                {tslCapitalPct.toFixed(1)}% Cap)
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Targets & TSL Table */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3 sm:px-4">Target</th>
                          <th className="py-2 px-2.5 sm:px-3 text-right">
                            {isActiveBfContext ? 'Spot / Opt Target' : 'Target Price'}
                          </th>
                          <th className="py-2 px-2.5 sm:px-3 text-right">
                            Profit ({safeLots} Lot) / % Cap
                          </th>
                          <th className="py-2 px-3 sm:px-4 text-right">Trail SL (TSL)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                        {optionTargets.map((tgt, idx) => {
                          const spotTgt = isActiveBfContext ? bfSpot15mPlan?.targets?.[idx] : undefined;
                          const isHit = Boolean(spotTgt?.hit ?? tgt.hit);
                          const scaledProfit =
                            Math.round(Math.max(0, tgt.price - optionEntryPremium) * totalQty * 100) /
                            100;
                          const targetCapitalPct =
                            optionEntryPremium > 0
                              ? ((tgt.price - optionEntryPremium) / optionEntryPremium) * 100
                              : tgt.distancePct ?? 0;
                          const tslCapitalPct =
                            optionEntryPremium > 0
                              ? ((tgt.tslPrice - optionEntryPremium) / optionEntryPremium) * 100
                              : 0;
                          const spotTgtPct =
                            spotTgt && bfSpot15mPlan && bfSpot15mPlan.entrySpot > 0
                              ? ((bfSpot15mPlan.entrySpot - spotTgt.price) / bfSpot15mPlan.entrySpot) * 100
                              : null;
                          return (
                            <tr
                              key={tgt.step}
                              className={isHit ? 'bg-green-50/50 dark:bg-emerald-950/30' : ''}
                            >
                              <td className="py-2.5 px-3 sm:px-4 font-sans">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {isActiveBfContext ? tgt.label : `T${tgt.step} (${tgt.label})`}
                                </span>
                                {isHit && (
                                  <span className="ml-2 text-[11px] font-semibold text-green-700 dark:text-emerald-400">
                                    HIT
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 text-right font-semibold text-green-700 dark:text-emerald-400">
                                {isActiveBfContext && spotTgt ? (
                                  <div>
                                    <div>
                                      Spot ₹{spotTgt.price.toFixed(2)}{' '}
                                      {spotTgtPct !== null && (
                                        <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                          (-{spotTgtPct.toFixed(2)}%)
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                                      Opt ₹{tgt.price.toFixed(2)}
                                    </div>
                                  </div>
                                ) : (
                                  <>₹{tgt.price.toFixed(2)}</>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 text-right font-semibold text-green-700 dark:text-emerald-400">
                                <div>+₹{formatInr(scaledProfit)}</div>
                                <div className="text-[11px] font-bold">
                                  +{targetCapitalPct.toFixed(1)}% Cap
                                </div>
                              </td>
                              <td className="py-2.5 px-3 sm:px-4 text-right text-red-700 dark:text-red-400 font-semibold">
                                {isActiveBfContext && spotTgt ? (
                                  <div>
                                    <div>
                                      Spot ₹{spotTgt.tslPrice.toFixed(2)}{' '}
                                      <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400">
                                        ({spotTgt.tslLabel})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                                      Opt ₹{tgt.tslPrice.toFixed(2)} ({tslCapitalPct >= 0 ? '+' : ''}
                                      {tslCapitalPct.toFixed(1)}% Cap)
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <div>
                                      ₹{tgt.tslPrice.toFixed(2)}{' '}
                                      <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400">
                                        ({tgt.tslLabel})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                                      {tslCapitalPct >= 0 ? '+' : ''}
                                      {tslCapitalPct.toFixed(1)}% Cap
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Stop Loss Rules (Exit Immediately) with exact Loss Values & % */}
              <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Stop Loss Rules (Exit Immediately)
                  </h3>
                  <span className="font-mono tabular-nums text-xs font-bold text-red-700 dark:text-red-400">
                    Loss Risk: -₹{formatInr(stopLossValue)} (-{slRiskPct.toFixed(1)}% Capital)
                  </span>
                </div>

                {isActiveBfContext && bfSpot15mPlan ? (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                    <div className="p-4 sm:p-5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          1. 1st 15m Candle (09:15–09:30) High SL
                        </span>
                        <span className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                          Spot ₹{bfSpot15mPlan.slSpot.toFixed(2)} (+{spotSlRiskPct.toFixed(2)}%) · Opt ₹{optionSlPremium.toFixed(2)} (-{slRiskPct.toFixed(1)}%)
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        Exit Bearish Futures /{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {intraday.displaySymbol} {activeOptChart?.contract}
                        </span>{' '}
                        immediately if Spot moves above{' '}
                        <span className="font-mono font-semibold text-red-700 dark:text-red-400">
                          ₹{bfSpot15mPlan.slSpot.toFixed(2)}
                        </span>{' '}
                        (1st 15m candle High · Spot +{spotSlRiskPct.toFixed(2)}%, est. option loss -₹{formatInr(stopLossValue)} / -{slRiskPct.toFixed(1)}% of capital).
                      </p>
                    </div>

                    <div className="p-4 sm:p-5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          2. Trailing SL Rules (1:3 Risk:Reward)
                        </span>
                        <span className="font-mono tabular-nums font-bold text-purple-700 dark:text-purple-400">
                          Active: {bfSpot15mPlan.activeTsl.label}
                        </span>
                      </div>
                      <ul className="text-slate-600 dark:text-slate-400 space-y-1 leading-relaxed">
                        <li>
                          • <span className="font-semibold text-slate-800 dark:text-slate-200">T1 (1:1 ₹{bfSpot15mPlan.t1Spot.toFixed(2)}) hit</span> &rarr; Move SL to{' '}
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">Entry (₹{bfSpot15mPlan.entrySpot.toFixed(2)} · 0.0% Risk)</span>
                        </li>
                        <li>
                          • <span className="font-semibold text-slate-800 dark:text-slate-200">T2 (1:2 ₹{bfSpot15mPlan.t2Spot.toFixed(2)}) met</span> &rarr; Move SL to{' '}
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">Target 1 (₹{bfSpot15mPlan.t1Spot.toFixed(2)})</span>
                        </li>
                        <li>
                          • <span className="font-semibold text-slate-800 dark:text-slate-200">T3 (1:3 ₹{bfSpot15mPlan.t3Spot.toFixed(2)}) reached</span> &rarr; Move SL to{' '}
                          <span className="font-mono font-semibold text-purple-700 dark:text-purple-400">2.5R (₹{bfSpot15mPlan.tsl25Spot.toFixed(2)})</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          1. Option 1st Candle (09:15) Low SL
                        </span>
                        <span className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                          ₹{activeOptionFirstLowSl !== null ? activeOptionFirstLowSl.toFixed(2) : '—'} (-₹{formatInr(stopLossValue)} / -{slRiskPct.toFixed(1)}%)
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        Exit{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {intraday.displaySymbol} {activeOptChart?.contract}
                        </span>{' '}
                        immediately below{' '}
                        <span className="font-mono font-semibold text-red-700 dark:text-red-400">₹{optionSlPremium.toFixed(2)}</span>{' '}
                        (loss <span className="font-mono font-semibold text-red-700 dark:text-red-400">-₹{formatInr(stopLossValue)} · -{slRiskPct.toFixed(1)}% of ₹{formatInr(capitalValue)} capital</span>).
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <label htmlFor="broker-sl-input" className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          Broker 09:15 Low (₹):
                        </label>
                        <input
                          id="broker-sl-input"
                          type="number"
                          step="0.05"
                          value={brokerFirstLowOverride}
                          onChange={(e) => setBrokerFirstLowOverride(e.target.value)}
                          placeholder={
                            activeOptChart ? activeOptChart.firstCandleLow.toFixed(2) : 'Enter actual'
                          }
                          className="px-2.5 py-2 min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 w-28 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          2. Spot 1-Hour Close SL
                        </span>
                        <span className="font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                          Spot ₹{intraday.spotStopLoss.level.toFixed(2)}
                          {activeOptChart ? ` (Opt ~₹${activeOptChart.spotSlPremium.toFixed(2)})` : ''}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        {isBullish
                          ? `Exit if any 1-hour spot candle closes BELOW VWAP (₹${intraday.currentVwap.toFixed(2)}) or BELOW Pivot ${intraday.nearestPivot.name} (₹${intraday.nearestPivot.price.toFixed(2)}).`
                          : `Exit if any 1-hour spot candle closes ABOVE VWAP (₹${intraday.currentVwap.toFixed(2)}) or ABOVE Pivot ${intraday.nearestPivot.name} (₹${intraday.nearestPivot.price.toFixed(2)}).`}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {matchedInFno && scanData && (
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setShowScannerRules((prev) => !prev)}
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span>
                  F&amp;O Scanner · 14-Rule Daily &amp; 1-Hour Proof ({matchedInFno.passedRulesCount}/{matchedInFno.totalEnabledRules} Passed)
                </span>
                {showScannerRules ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                )}
              </button>

              {showScannerRules && (
                <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-4">Timeframe</th>
                        <th className="py-2 px-4">Rule</th>
                        <th className="py-2 px-4 text-right">Actual</th>
                        <th className="py-2 px-4 text-right">Target</th>
                        <th className="py-2 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {scanData.rulesMeta.map((meta) => {
                        const chk = matchedInFno.ruleResults[meta.id];
                        if (!chk) return null;
                        return (
                          <tr key={meta.id}>
                            <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{meta.timeframe}</td>
                            <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                              {meta.shortLabel}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                              {chk.actual.toFixed(2)}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {chk.op} {chk.target.toFixed(2)}
                            </td>
                            <td className="py-2 px-4 text-right font-medium">
                              <span className={chk.passed ? 'text-green-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                                {chk.passed ? 'PASS' : 'FAIL'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {matchedInBf && (
            <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setShowBfRules((prev) => !prev)}
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span>
                  Bearish Futures Scanner · 6-Rule Chartink + Spot Low Breakdown &amp; Sector Proof
                  {matchedInBf.sectorConfirmation?.confirmed
                    ? ` (${matchedInBf.sectorConfirmation.label})`
                    : ''}
                </span>
                {showBfRules ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                )}
              </button>

              {showBfRules && (
                <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-4">Timeframe</th>
                        <th className="py-2 px-4">Filter Condition</th>
                        <th className="py-2 px-4 text-right">Actual</th>
                        <th className="py-2 px-4 text-right">Threshold / Reference</th>
                        <th className="py-2 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Daily</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Daily Low &lt; 1 day ago Low (Spot Low Break at {matchedInBf.spotLowBrokenAt})
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          ₹{matchedInBf.dailyLow.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &lt; ₹{matchedInBf.prevDailyLow.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Daily</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Daily Close &lt; 1 day ago Close
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          ₹{matchedInBf.lastPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &lt; ₹{matchedInBf.prevClose.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Daily</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Daily EMA(close, 4) &lt; Daily EMA(close, 7)
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {matchedInBf.dailyEma4.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &lt; {matchedInBf.dailyEma7.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Weekly</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Weekly EMA(close, 4) &lt; Weekly EMA(close, 7)
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {matchedInBf.weeklyEma4.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &lt; {matchedInBf.weeklyEma7.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Daily</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Daily Close &ge; 100
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          ₹{matchedInBf.lastPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &ge; ₹100.00
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Daily</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          Daily Volume &ge; 500,000
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatVolCompact(matchedInBf.volume)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          &ge; 5.00L
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700 dark:text-emerald-400">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-400">Sector</td>
                        <td className="py-2 px-4 text-slate-900 dark:text-slate-100 font-medium">
                          {matchedInBf.sectorConfirmation?.label ?? matchedInBf.sector}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {matchedInBf.sectorConfirmation?.changePct !== null &&
                          matchedInBf.sectorConfirmation?.changePct !== undefined
                            ? `${matchedInBf.sectorConfirmation.changePct >= 0 ? '+' : ''}${matchedInBf.sectorConfirmation.changePct.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          Top 3 Loser Sector
                        </td>
                        <td className="py-2 px-4 text-right font-medium">
                          <span
                            className={
                              matchedInBf.sectorConfirmation?.confirmed
                                ? 'text-green-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {matchedInBf.sectorConfirmation?.confirmed ? 'CONFIRMED' : 'NEUTRAL'}
                          </span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
