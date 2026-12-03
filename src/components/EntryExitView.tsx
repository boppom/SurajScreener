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
  EntryAlertsBatchResponse,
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
  markAlertsReceived,
  playOptionVwapTouchChime,
  requestDesktopNotificationPermission,
  sendDesktopAlertNotification,
  unlockAudioContext,
} from '../utils/soundAlerts';
import type { AlertPopupItem } from './AlertNotificationPopup';
import { CopySymbolButton } from './CopySymbolButton';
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

function normalizeHourSlot(hhmm?: string | null): string {
  if (!hhmm || !hhmm.includes(':')) return '10:15';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '10:15';
  const totalMins = h * 60 + m;
  if (totalMins < 10 * 60 + 15) return '09:15';
  const idx = Math.min(6, Math.max(0, Math.floor((totalMins - (9 * 60 + 15)) / 60)));
  return NSE_SLOT_ORDER[idx];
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
  audioAlertsEnabled = true,
  onToggleAudioAlerts,
  onSelectSymbol,
  onBackToScanner,
  onLogToJournal,
  onTriggerAlertPopup,
}: EntryExitViewProps) {
  const results = scanData?.results ?? [];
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
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>('all');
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
      const bfTriggerSrc =
        r.first1hLowBroken && r.optFirst1hHighBroken
          ? 'Spot 1H Low & Opt 1H High'
          : r.first1hLowBroken
          ? `Spot 1H Low < ₹${(r.first1hLow ?? 0).toFixed(2)}`
          : r.optFirst1hHighBroken
          ? `Opt 1H High > ₹${(r.optFirst1hHigh ?? 0).toFixed(2)}`
          : null;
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
        first1hLow: r.first1hLow,
        first1hLowBroken: Boolean(r.first1hLowBroken),
        first1hLowBrokenAt: r.first1hLowBrokenAt ?? null,
        optFirst1hHigh: r.optFirst1hHigh ?? null,
        optFirst1hHighBroken: Boolean(r.optFirst1hHighBroken),
        optFirst1hHighBrokenAt: r.optFirst1hHighBrokenAt ?? null,
        entryReady: Boolean(r.first1hLowBroken || r.optFirst1hHighBroken || r.entryReady),
        entryTrigger:
          r.entryTrigger ??
          (r.first1hLowBroken && r.optFirst1hHighBroken
            ? 'BOTH'
            : r.first1hLowBroken
            ? 'SPOT_1H_LOW'
            : r.optFirst1hHighBroken
            ? 'OPT_1H_HIGH'
            : null),
        triggerSource: bfTriggerSrc,
        vwapHitAt: r.entryTriggeredAt ?? r.first1hLowBrokenAt ?? r.optFirst1hHighBrokenAt ?? null,
        vwapLastHitAt: r.entryTriggeredAt ?? r.first1hLowBrokenAt ?? r.optFirst1hHighBrokenAt ?? null,
        spotVwapHitAt: null,
        sessionDate: r.sessionDate ?? bearishFuturesData?.lastTradingDate ?? '',
        spotClose: r.lastPrice,
        spotVwap: r.spotVwap ?? r.lastPrice,
        contract: r.atmPe.contract,
        strikeKey: 'pe_atm',
        lotSize: r.atmPe.lotSize,
        expiryDate: r.atmPe.expiryDate,
        expiryLabel: r.atmPe.expiryLabel,
        dteDays: r.atmPe.dteDays,
        rolledToNextExpiry: r.atmPe.rolledToNextExpiry,
        touchedVwap: Boolean(r.first1hLowBroken || r.optFirst1hHighBroken || r.entryReady),
        touchedOptionVwapOnly: Boolean(r.atmPe.touchedOptionVwap),
        touched1015Vwap: Boolean(r.first1hLowBroken || r.optFirst1hHighBroken || r.entryReady),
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

  const fetchIntraday = useCallback(
    async (force: boolean, silent: boolean, isAutoPoll = false) => {
      if (!symbolToInspect || activeStrategy === 'swing_screener') return;
      const cacheKey = `${symbolToInspect.toUpperCase()}:${effectiveMode}:${activeSignalSlot}`;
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
          `signalSlot=${encodeURIComponent(activeSignalSlot)}`,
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
    [symbolToInspect, effectiveMode, activeStrategy, activeSignalSlot]
  );

  const scanSymbolsKey = results.map((r) => `${r.symbol}:${r.mode}`).join(',');
  const bfSymbolsKey = bfResults
    .map(
      (r) =>
        `${r.symbol}:${r.spotLowBrokenAt}:${r.first1hLowBroken ? 1 : 0}:${
          r.optFirst1hHighBroken ? 1 : 0
        }`
    )
    .join(',');

  const fetchBatchEntryAlerts = useCallback(
    async (force: boolean, silent: boolean, isAutoPoll = false) => {
      const fnoManagedByParent = sharedFnoAlerts !== undefined;
      const fnoItems = fnoManagedByParent
        ? []
        : results.map((r) => ({
            symbol: r.displaySymbol,
            source: 'fno_scanner' as const,
            mode: r.mode,
            strikeKey: (r.mode === 'bullish' ? 'ce_next' : 'pe_next') as OptionChartKey,
            signalSlot: activeSignalSlot,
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
                : `fno_scanner:${activeSignalSlot}`
            }:${a.symbol}:${a.contract}`;
          const newlyTriggered = payload.alerts.filter((a) => {
            if (!a.touchedVwap || hasAlertBeenReceived(sessionAlertKey(a))) return false;
            if (a.sourceScanner === 'bearish_futures') {
              const crossTime =
                a.vwapHitAt ?? a.first1hLowBrokenAt ?? a.optFirst1hHighBrokenAt;
              return isBearishCrossCurrent(
                crossTime,
                a.sessionDate || sessionDay,
                bearishFuturesData?.marketStatus,
                60
              );
            }
            return true;
          });
          if (newlyTriggered.length > 0) {
            markAlertsReceived(newlyTriggered.map(sessionAlertKey));
            if (audioAlertsEnabled) {
              playOptionVwapTouchChime();
            }
            const formatCardReason = (a: StockEntryAlertCard) => {
              if (a.sourceScanner === 'bearish_futures') {
                if (a.first1hLowBroken && a.optFirst1hHighBroken) {
                  return `Spot 1H Low (${a.first1hLowBrokenAt ?? '—'}) & Opt 1H High (${a.optFirst1hHighBrokenAt ?? '—'})`;
                }
                if (a.first1hLowBroken) {
                  return `Spot 1H Low < ₹${(a.first1hLow ?? 0).toFixed(2)} crossed ${a.first1hLowBrokenAt ?? 'Intraday'} IST`;
                }
                if (a.optFirst1hHighBroken) {
                  return `Opt 1H High > ₹${(a.optFirst1hHigh ?? 0).toFixed(2)} crossed ${a.optFirst1hHighBrokenAt ?? 'Intraday'} IST`;
                }
                return 'Bearish Entry Ready';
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
                a.vwapHitAt ?? a.first1hLowBrokenAt ?? a.optFirst1hHighBrokenAt ?? 'Intraday';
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
                    ? `${firstCard.displaySymbol} Bearish Cross · ${crossTime} IST`
                    : `${groupCards.length} Stocks Crossed at ${crossTime} IST`
                  : `${groupCards.length} Option Chart ${groupCards.length === 1 ? 'Entry' : 'Entries'} · ${crossTime} IST`,
                sourceLabel: isBfGroup
                  ? 'Bearish Futures · 1st 1H Low/High Cross'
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
    [sharedFnoAlerts, scanSymbolsKey, bfSymbolsKey, activeSignalSlot, scanData?.mode, scanMode, audioAlertsEnabled, activeStrategy, onTriggerAlertPopup]
  );

  useEffect(() => {
    void fetchIntraday(false, false);
  }, [fetchIntraday]);

  useEffect(() => {
    void fetchBatchEntryAlerts(false, false);
  }, [fetchBatchEntryAlerts]);

  useEffect(() => {
    if (!livePolling || activeStrategy === 'swing_screener') return;
    const timer = window.setInterval(() => {
      void fetchIntraday(false, true, true);
      void fetchBatchEntryAlerts(false, true, true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [livePolling, activeStrategy, fetchIntraday, fetchBatchEntryAlerts]);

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
        }
      : matchedInBf && selectedStrikeKey === 'pe_atm'
      ? {
          entryPremium: matchedInBf.atmPe.entryPremium,
          entryRule: matchedInBf.atmPe.entryRule,
          targets: matchedInBf.atmPe.targets,
          activeTsl: matchedInBf.atmPe.activeTsl ?? null,
        }
      : null
    : null;

  const bfFallbackBreakoutEntry =
    activeOptChart?.firstCandleHigh ??
    activeOptChart?.bars?.[0]?.high ??
    activeOptChart?.entryPremium ??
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
    const above = rawChartTargets.filter((t) => t.price > optionEntryPremium * 1.01);
    if (above.length >= 3) return above.slice(0, 3);
    const riskUnit = Math.max(1, Math.round((optionEntryPremium - optionSlPremium) * 100) / 100);
    const specs: Array<[string, number]> = [
      ['T1 (1:1)', Math.round((optionEntryPremium + riskUnit) * 100) / 100],
      ['T2 (1.5R)', Math.round((optionEntryPremium + riskUnit * 1.5) * 100) / 100],
      ['T3 (2R)', Math.round((optionEntryPremium + riskUnit * 2) * 100) / 100],
    ];
    return specs.map(([label, price], idx) => ({
      step: idx + 1,
      label,
      price,
      distancePct:
        optionEntryPremium > 0
          ? Math.round(((price - optionEntryPremium) / optionEntryPremium) * 10000) / 100
          : 0,
      profitPerLot:
        Math.round(Math.max(0, price - optionEntryPremium) * effectiveLotSize * 100) / 100,
      tslLabel: idx === 0 ? '1H Breakout Entry' : specs[idx - 1][0],
      tslPrice: idx === 0 ? optionEntryPremium : specs[idx - 1][1],
      hit: (activeOptChart?.currentPremium ?? 0) >= price,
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

  useEffect(() => {
    if (!intraday || !activeOptChart) return;
    const optBars = activeOptChart.bars;
    const optHitTime = activeOptChart.vwapHitAt ?? null;
    const optHitSrc = activeOptChart.triggerSource ?? 'Option VWAP';
    // F&O Scanner entry triggers strictly on Option Chart VWAP / Fib Pivot (Spot is for Stop Loss check only)
    const fnoBestHit = optHitTime ? { time: optHitTime, source: optHitSrc } : null;

    const spotBars = intraday.bars ?? [];
    const spotFirst1hLow = spotBars[0]?.low ?? matchedInBf?.first1hLow ?? null;
    const spotBreakBar =
      spotFirst1hLow !== null ? spotBars.slice(1).find((b) => b.low < spotFirst1hLow) : undefined;
    const spot1hBroken = Boolean(matchedInBf?.first1hLowBroken || spotBreakBar);
    const spot1hBrokenAt = matchedInBf?.first1hLowBrokenAt ?? spotBreakBar?.hhmm ?? null;

    const optFirst1hHigh = optBars[0]?.high ?? matchedInBf?.optFirst1hHigh ?? null;
    const optBreakBar =
      optFirst1hHigh !== null ? optBars.slice(1).find((b) => b.high > optFirst1hHigh) : undefined;
    const opt1hBroken = Boolean(matchedInBf?.optFirst1hHighBroken || optBreakBar);
    const opt1hBrokenAt = matchedInBf?.optFirst1hHighBrokenAt ?? optBreakBar?.hhmm ?? null;

    const touchedNow = isActiveBfContext
      ? spot1hBroken || opt1hBroken
      : Boolean(fnoBestHit);
    if (!touchedNow) {
      setVwapTouchAlertLabel(null);
      return;
    }

    const supInfo =
      !isActiveBfContext && activeOptChart.supportPivot
        ? ` · Fib Support ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
        : '';
    const entryVwap = activeOptChart.vwapEntry ?? activeOptChart.currentVwap;
    const bfEntryVal = optionEntryPremium > 0 ? optionEntryPremium : (optFirst1hHigh ?? entryVwap);
    const activeExpiryBadge = activeOptChart.expiryLabel
      ? ` (${activeOptChart.expiryLabel})`
      : '';
    const bfTriggerParts: string[] = [];
    if (spot1hBroken) {
      bfTriggerParts.push(
        `Spot 1st 1H Low ₹${(spotFirst1hLow ?? 0).toFixed(2)} broken at ${spot1hBrokenAt ?? 'Intraday'} IST`
      );
    }
    if (opt1hBroken) {
      bfTriggerParts.push(
        `Option 1st 1H High ₹${(optFirst1hHigh ?? 0).toFixed(2)} broken at ${opt1hBrokenAt ?? 'Intraday'} IST`
      );
    }
    const sigSlotStr = intraday.signalSlot ?? activeSignalSlot;
    const label = isActiveBfContext
      ? `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} READY (${bfTriggerParts.join(' & ')}) · 1H Breakout Entry ₹${bfEntryVal.toFixed(2)}`
      : `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} triggered ${fnoBestHit!.source} at ${fnoBestHit!.time} IST (post ${sigSlotStr} signal)${supInfo}`;
    setVwapTouchAlertLabel(label);

    const bfHitTime =
      spot1hBrokenAt && opt1hBrokenAt
        ? spot1hBrokenAt < opt1hBrokenAt
          ? spot1hBrokenAt
          : opt1hBrokenAt
        : spot1hBrokenAt ?? opt1hBrokenAt;
    const isFreshAlertWindow = isActiveBfContext
      ? isBearishCrossCurrent(
          bfHitTime,
          intraday.sessionDate,
          intraday.marketStatus,
          60
        )
      : true;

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
            ? `${intraday.displaySymbol} Bearish Entry Ready`
            : `${intraday.displaySymbol} ${fnoBestHit?.source ?? 'VWAP / Pivot'} Hit`,
          sourceLabel: isActiveBfContext
            ? 'Bearish Futures · ATM PE'
            : `F&O ${sigSlotStr} Signal -> ${intraday.nextWaitSlot ?? 'Next'}+ Entry`,
          detail: `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge} · Entry ₹${usedEntryPrice.toFixed(2)}`,
          rows: [
            {
              id: `${intraday.symbol}-${activeOptChart.contract}`,
              symbol: intraday.displaySymbol,
              strikeLabel: `${intraday.displaySymbol} ${activeOptChart.contract}${activeExpiryBadge}`,
              copyText: `${intraday.displaySymbol} ${activeOptChart.contract}`,
              entryPrice: `In ₹${usedEntryPrice.toFixed(2)}`,
              slPrice: `SL ₹${activeOptChart.firstCandleLow.toFixed(2)}`,
              triggerText: isActiveBfContext
                ? spot1hBroken && opt1hBroken
                  ? 'Spot 1H Low & Option 1H High Broken'
                  : spot1hBroken
                  ? `Spot 1H Low Broken (${spot1hBrokenAt ?? 'Intraday'} IST)`
                  : `Option 1H High Broken (${opt1hBrokenAt ?? 'Intraday'} IST)`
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
            ? `Bearish Entry (${bfTriggerParts.join(' & ')}) · ${intraday.displaySymbol} ${activeOptChart.contract}`
            : `${fnoBestHit!.source} (${fnoBestHit!.time} IST) · ${intraday.displaySymbol} ${activeOptChart.contract}`,
          `Entry ₹${usedEntryPrice.toFixed(2)}${supInfo} · T1 ₹${optionTargetPremium.toFixed(2)}`,
          sessionAlertKey
        );
      } else {
        setEntryAlertDismissed(true);
      }
    }
  }, [intraday, activeOptChart, activeSignalSlot, audioAlertsEnabled, optionEntryPremium, optionTargetPremium, isActiveBfContext, matchedInBf, effectiveMode, onTriggerAlertPopup]);

  const angleReady = Boolean(
    intraday?.vwapAngle &&
      (intraday.vwapAngle.passedAt1015 ||
        (isBullish
          ? intraday.vwapAngle.currentDeg >= 45
          : intraday.vwapAngle.currentDeg <= -45))
  );

  const activeSourceLabel = (() => {
    if (activeStrategy === 'bearish_futures' || activeCardSource === 'bearish_futures') {
      return 'Bearish Futures (ATM PE)';
    }
    if (activeStrategy === 'fno_scanner' || activeCardSource === 'fno_scanner') {
      return `F&O Scanner (${(scanData?.mode ?? scanMode) === 'bearish' ? 'Bearish 1H' : 'Bullish 1H'})`;
    }
    if (matchedInFno) return `F&O Scanner (${matchedInFno.mode === 'bearish' ? 'Bearish 1H' : 'Bullish 1H'})`;
    if (matchedInBf || preferredStrikeKey === 'pe_atm') return 'Bearish Futures (ATM PE)';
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

  const fnoAllCards = useMemo<StockEntryAlertCard[]>(() => {
    const alertMap = new Map(effectiveFnoAlerts.map((a) => [a.displaySymbol, a]));
    const cards: StockEntryAlertCard[] = [];
    const seen = new Set<string>();

    for (const stock of results) {
      seen.add(stock.displaySymbol);
      const alertCard = alertMap.get(stock.displaySymbol);
      if (alertCard) {
        cards.push({
          ...alertCard,
          sector: alertCard.sector ?? stock.sector,
          sectorConfirmation: alertCard.sectorConfirmation ?? stock.sectorConfirmation,
        });
        continue;
      }
      const strikeKey: OptionChartKey = stock.mode === 'bullish' ? 'ce_next' : 'pe_next';
      const strikeVal =
        stock.mode === 'bullish'
          ? stock.entryPlan?.nextAtmCeStrike
          : stock.entryPlan?.nextAtmPeStrike;
      const contract =
        stock.entryPlan?.recommendedContract ??
        (strikeVal ? `${strikeVal} ${stock.mode === 'bullish' ? 'CE' : 'PE'}` : 'ATM');
      const lotSize = stock.entryPlan?.lotSize ?? 1;
      cards.push({
        symbol: stock.symbol,
        displaySymbol: stock.displaySymbol,
        sector: stock.sector,
        sectorConfirmation: stock.sectorConfirmation,
        mode: stock.mode,
        sourceScanner: 'fno_scanner',
        sourceLabel: 'F&O Scanner',
        vwapHitAt: null,
        vwapLastHitAt: null,
        vwapHitTimes: [],
        spotVwapHitAt: null,
        spotVwapHitTimes: [],
        sessionDate: scanData?.lastTradingDate ?? '',
        spotClose: stock.lastPrice,
        spotVwap: stock.entryPlan?.vwapEntry ?? stock.lastPrice,
        contract,
        strikeKey,
        lotSize,
        touchedVwap: false,
        touched1015Vwap: false,
        touchedCurrentVwap: false,
        anglePassed: false,
        vwapAngleDeg: 0,
        entryPremium: 0,
        currentPremium: 0,
        firstCandleLow: 0,
        riskPerUnit: 0,
        capitalPerLot: 0,
        stopLossValuePerLot: 0,
        target1Label: stock.entryPlan?.firstTarget?.label ?? 'R1',
        target1Price: 0,
        target1ProfitPerLot: 0,
        target3Label: 'R3',
        target3Price: 0,
        target3ProfitPerLot: 0,
        targets: [],
      });
    }

    for (const card of effectiveFnoAlerts) {
      if (!seen.has(card.displaySymbol)) {
        cards.push(card);
      }
    }

    return cards.sort((a, b) => {
      const hitDiff = Number(Boolean(b.touchedVwap)) - Number(Boolean(a.touchedVwap));
      if (hitDiff !== 0) return hitDiff;
      if (a.touchedVwap && b.touchedVwap) {
        const tA = a.vwapHitAt || '99:99';
        const tB = b.vwapHitAt || '99:99';
        if (tA !== tB) return tA.localeCompare(tB);
      }
      const secDiff =
        Number(Boolean(b.sectorConfirmation?.confirmed)) -
        Number(Boolean(a.sectorConfirmation?.confirmed));
      if (secDiff !== 0) return secDiff;
      return a.displaySymbol.localeCompare(b.displaySymbol);
    });
  }, [effectiveFnoAlerts, results, scanData?.lastTradingDate]);

  const fnoTriggeredCards = useMemo(
    () => fnoAllCards.filter((a) => Boolean(a.touchedVwap)),
    [fnoAllCards]
  );

  const fnoWaitingCards = useMemo(
    () => fnoAllCards.filter((a) => !a.touchedVwap),
    [fnoAllCards]
  );

  const fnoWaitingCount = fnoWaitingCards.length;

  const fnoSlotGroups = useMemo(() => {
    const map = new Map<string, StockEntryAlertCard[]>();
    for (const card of fnoTriggeredCards) {
      const slot = normalizeHourSlot(card.vwapHitAt);
      const list = map.get(slot) ?? [];
      list.push(card);
      map.set(slot, list);
    }
    return NSE_SLOT_ORDER.filter((slot) => map.has(slot)).map((slot) => ({
      slot,
      cards: map.get(slot) ?? [],
    }));
  }, [fnoTriggeredCards]);

  const resolvedFnoTimeSlot = useMemo(() => {
    if (selectedTimeSlot === 'waiting' && fnoWaitingCards.length > 0) return 'waiting';
    if (selectedTimeSlot === 'all' || selectedTimeSlot === 'latest_auto') return 'all';
    if (fnoSlotGroups.some((g) => g.slot === selectedTimeSlot)) return selectedTimeSlot;
    return 'all';
  }, [fnoSlotGroups, fnoWaitingCards.length, selectedTimeSlot]);

  const bfTriggeredCards = useMemo(() => {
    const refreshedBfMap = new Map(
      batchAlerts
        .filter((a) => a.sourceScanner === 'bearish_futures')
        .map((a) => [a.displaySymbol, a])
    );
    return bfDerivedAlerts
      .map((card) => refreshedBfMap.get(card.displaySymbol) ?? card)
      .filter((card) =>
        Boolean(
          card.first1hLowBroken ||
            card.optFirst1hHighBroken ||
            card.entryReady ||
            card.touchedVwap
        )
      )
      .sort((a, b) => {
        const tA = a.vwapHitAt || a.first1hLowBrokenAt || a.optFirst1hHighBrokenAt || '99:99';
        const tB = b.vwapHitAt || b.first1hLowBrokenAt || b.optFirst1hHighBrokenAt || '99:99';
        if (tA !== tB) return tA.localeCompare(tB);
        return a.displaySymbol.localeCompare(b.displaySymbol);
      });
  }, [batchAlerts, bfDerivedAlerts]);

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
    if (activeStrategy === 'fno_scanner') {
      if (resolvedFnoTimeSlot === 'waiting') return fnoWaitingCards;
      if (resolvedFnoTimeSlot === 'all') return fnoAllCards;
      return fnoTriggeredCards.filter(
        (c) => normalizeHourSlot(c.vwapHitAt) === resolvedFnoTimeSlot
      );
    }
    return [];
  }, [activeStrategy, bfTriggeredCards, fnoAllCards, fnoTriggeredCards, fnoWaitingCards, resolvedFnoTimeSlot]);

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
      const cachedMatch = intradayCacheRef.current.get(
        `${card.displaySymbol.toUpperCase()}:${card.mode}:${activeSignalSlot}`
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
    [onSelectSymbol, activeSignalSlot]
  );

  // Auto-select the first ready stock in the active strategy & slot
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
      }
    } else if (symbolToInspect) {
      setSymbolToInspect('');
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
      <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToScanner}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Scanner
            </button>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
              {activeStrategy === 'swing_screener'
                ? activeSwingStock?.displaySymbol ?? 'Cash Swing Ready'
                : intraday?.displaySymbol ?? (symbolToInspect || 'Select Strategy Stock')}
            </h2>
            {activeStrategy === 'swing_screener' && activeSwingStock?.sector && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-xs font-bold text-slate-700 truncate">
                  {activeSwingStock.sector}
                </span>
              </>
            )}
            {activeStrategy !== 'swing_screener' && (intraday?.sectorConfirmation || matchedInFno?.sectorConfirmation) && (() => {
              const hdrSc = intraday?.sectorConfirmation ?? matchedInFno?.sectorConfirmation;
              if (!hdrSc) return null;
              const pctText =
                hdrSc.changePct !== null && hdrSc.changePct !== undefined
                  ? ` ${hdrSc.changePct >= 0 ? '+' : ''}${hdrSc.changePct.toFixed(2)}%`
                  : '';
              const hdrMode: ScanMode =
                activeStrategy === 'bearish_futures' ? 'bearish' : intraday?.mode ?? matchedInFno?.mode ?? scanMode;
              return (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span
                    className={`text-xs font-bold truncate ${
                      hdrSc.confirmed
                        ? isBullish
                          ? 'text-green-700'
                          : 'text-red-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {formatTop3SectorLabel(hdrSc, hdrMode, intraday?.sector ?? matchedInFno?.sector, true)}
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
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
                      ? 'border-green-600 bg-green-50 text-green-800'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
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
                    ? 'border-blue-200 bg-blue-50 text-blue-800'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-50'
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
                    spotEntry: intraday.entryPlan?.entrySpotValue ?? intraday.spotClose,
                    vwapRef: intraday.currentVwap,
                    pivotRef: `${intraday.nearestPivot.name} ₹${intraday.nearestPivot.price.toFixed(2)}`,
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
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setActiveStrategy('fno_scanner');
              setManualOverrideActive(false);
              setActiveCardSource('fno_scanner');
              const fnoMode = scanData?.mode ?? scanMode;
              setLocalModeOverride(fnoMode);
              setLocalStrikeOverride(fnoMode === 'bullish' ? 'ce_next' : 'pe_next');
            }}
            className={`px-2.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-md transition-colors text-center cursor-pointer ${
              activeStrategy === 'fno_scanner'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            F&amp;O Scanner ({fnoAllCards.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStrategy('bearish_futures');
              setManualOverrideActive(false);
              setActiveCardSource('bearish_futures');
              setLocalModeOverride('bearish');
              setLocalStrikeOverride('pe_atm');
            }}
            className={`px-2.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-md transition-colors text-center cursor-pointer ${
              activeStrategy === 'bearish_futures'
                ? 'bg-white text-red-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bearish Futures ({bearishFuturesData ? bfTriggeredCards.length : 'Manual'})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStrategy('swing_screener');
            }}
            className={`px-2.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-md transition-colors text-center cursor-pointer ${
              activeStrategy === 'swing_screener'
                ? 'bg-white text-green-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Swing Cash ({swingData ? readySwingStocks.length : 'Manual'})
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
              className="flex-1 sm:flex-none sm:w-56 px-3 py-2 min-h-[40px] text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              className="px-4 py-2 min-h-[40px] text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Load Symbol
            </button>
            {lastUpdatedAt && (
              <span className="hidden md:inline text-[11px] font-mono text-slate-500 ml-auto">
                Updated {lastUpdatedAt}
              </span>
            )}
          </form>
        )}
      </div>

      {/* TOP 3 SECTOR GAINERS (ALWAYS PINNED AT TOP OF ENTRY & EXIT) */}
      {activeSectorSummary && activeSectorSummary.topGainers.length > 0 && (
        <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                Top 3 Sector Gainers
              </h3>
              <span className="text-[11px] text-slate-500">
                {isBullish
                  ? 'Confirm bullish CE trades in these sectors'
                  : 'Strongest sectors today'}
              </span>
            </div>
            {!isBullish && activeSectorSummary.topLosers.length > 0 && (
              <span className="text-[11px] font-semibold text-red-700 font-mono">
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
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            {activeSectorSummary.topGainers.map((sec) => {
              const activeSecIdx = intraday?.sectorConfirmation?.indexName ?? '';
              const isMatchedSec =
                activeSecIdx &&
                activeSecIdx.toLowerCase() === sec.name.toLowerCase();
              return (
                <div
                  key={sec.symbol}
                  className={`px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    isMatchedSec ? 'bg-green-50/70' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      #{sec.rank} {sec.name}
                      {isMatchedSec && (
                        <span className="ml-1.5 text-[11px] text-green-700 font-semibold">
                          (Active Stock)
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      Index {sec.close.toFixed(1)}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-bold text-xs shrink-0 ${
                      sec.changePct >= 0 ? 'text-green-700' : 'text-red-700'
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

      {/* STRATEGY 1: F&O SCANNER — COMPACT CHRONOLOGICAL TIMESTAMP QUEUE (1 STOCK INSPECTED BELOW) */}
      {activeStrategy === 'fno_scanner' && (
        <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                F&amp;O Scanner Trigger Queue · {activeSignalSlot} Signal{' '}
                {nextWaitSlotLabel ? `-> ${nextWaitSlotLabel}+ VWAP / Pivot Watch` : '(Closing Candle)'}{' '}
                ({fnoAllCards.length} Stocks)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {fnoTriggeredCards.length} of {fnoAllCards.length} triggered post-{activeSignalSlot} VWAP or Fib Pivot
                {fnoWaitingCount > 0 && nextWaitSlotLabel
                  ? ` · ${fnoWaitingCount} waiting for ${nextWaitSlotLabel}+`
                  : ''}
                {' · '}Sorted by trigger timestamp; full Entry &amp; Exit shown below for 1 stock at a time
              </p>
            </div>
            {notifPerm === 'default' && (
              <button
                type="button"
                onClick={() =>
                  void requestDesktopNotificationPermission().then((perm) => setNotifPerm(perm))
                }
                className="px-3 py-2 min-h-[40px] text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 cursor-pointer"
              >
                Enable Alerts
              </button>
            )}
          </div>

          <div className="p-4 space-y-3">
            {/* All Stocks + Time-Wise Slot Filter Buttons */}
            {(fnoSlotGroups.length > 0 || fnoAllCards.length > 0) && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTimeSlot('all');
                    setManualOverrideActive(false);
                  }}
                  className={`px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    resolvedFnoTimeSlot === 'all'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  All {activeSignalSlot} ({fnoAllCards.length})
                </button>
                {fnoSlotGroups.map((group) => {
                  const isActive = resolvedFnoTimeSlot === group.slot;
                  return (
                    <button
                      key={group.slot}
                      type="button"
                      onClick={() => {
                        setSelectedTimeSlot(group.slot);
                        setManualOverrideActive(false);
                      }}
                      className={`px-3.5 py-2 min-h-[40px] text-xs font-mono tabular-nums font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {group.slot} IST ({group.cards.length})
                    </button>
                  );
                })}
                {fnoWaitingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTimeSlot('waiting');
                      setManualOverrideActive(false);
                    }}
                    className={`px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      resolvedFnoTimeSlot === 'waiting'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Waiting ({fnoWaitingCount})
                  </button>
                )}
              </div>
            )}

            {activeSignalSlot === '15:15' && fnoTriggeredCards.length === 0 && (
              <div className="px-3.5 py-2 border border-amber-200 bg-amber-50/80 text-amber-900 rounded-md text-xs">
                15:15 is the closing candle — select 09:15–14:15 in F&amp;O Scanner to inspect post-signal VWAP or Pivot entries.
              </div>
            )}

            {(batchLoading || sharedFnoLoading) && fnoAllCards.length === 0 ? (
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200 bg-slate-50/40">
                {results.slice(0, 4).map((r, i) => (
                  <div key={`${r.symbol}-${i}`} className="px-3.5 py-3 flex items-center justify-between gap-3">
                    <div className="h-3.5 w-32 bg-slate-200 rounded" />
                    <div className="h-3.5 w-20 bg-slate-200 rounded" />
                  </div>
                ))}
              </div>
            ) : visibleOptionCards.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">
                  No F&amp;O Scanner stocks matched yet.
                </div>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  Run F&amp;O Scanner to load matched stocks and watch sequential post-signal VWAP or Fib Pivot entries.
                </p>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200/80 max-h-80 overflow-y-auto bg-white">
                {visibleOptionCards.map((card, idx) => {
                  const isSelected = card.displaySymbol === activeInspectSymbol;
                  const sc = card.sectorConfirmation;
                  const sectorColor = sc?.confirmed
                    ? card.mode === 'bullish'
                      ? 'text-green-700'
                      : 'text-red-700'
                    : 'text-slate-700';
                  const sectorPctStr =
                    sc?.changePct !== null && sc?.changePct !== undefined
                      ? ` ${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%`
                      : '';
                  const isWaiting = !card.touchedVwap;
                  const timestampText = isWaiting
                    ? batchLoading || sharedFnoLoading
                      ? `Checking ${nextWaitSlotLabel ?? 'Next'}+`
                      : nextWaitSlotLabel
                      ? `Waiting ${nextWaitSlotLabel}+`
                      : 'No Next Candle'
                    : `${card.vwapHitAt ?? nextWaitSlotLabel ?? 'Live'} IST`;
                  const sourceText = isWaiting ? '—' : (card.triggerSource ?? 'VWAP / Pivot');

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
                      className={`px-3.5 py-2.5 min-h-[44px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 sm:w-56 shrink-0">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                          {card.displaySymbol} {card.contract}
                        </span>
                        <CopySymbolButton
                          text={`${card.displaySymbol} ${card.contract}`}
                          label="Copy"
                          stopPropagation
                        />
                      </div>

                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`text-xs font-mono tabular-nums font-bold whitespace-nowrap ${
                            isWaiting ? 'text-slate-500' : 'text-green-700'
                          }`}
                        >
                          {timestampText}
                        </span>
                        <span className="text-xs text-slate-700 font-medium whitespace-nowrap">
                          {sourceText}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 flex-1 min-w-0">
                        <span className={`text-xs font-bold truncate ${sectorColor}`}>
                          {formatTop3SectorLabel(sc, card.mode, card.sector, false)}
                          {sectorPctStr && (
                            <span className="font-mono tabular-nums">{sectorPctStr}</span>
                          )}
                        </span>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isSelected ? 'text-blue-700' : 'text-slate-400'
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
        <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Bearish Futures Qualified Queue · 1st 1H Cross ({bfTriggeredCards.length} Ready)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Stocks qualify after Spot 1st 1H Low or Option 1st 1H High crosses (10:15+) · Alerts fire only for current crosses (within 1 hour); older morning crosses do not re-alert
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
                <div className="text-sm font-semibold text-slate-900">
                  Bearish Futures runs manually when you need it
                </div>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Tap Scan Bearish Futures to monitor NSE Futures and qualify stocks once they cross the 1st 1H candle Low or Option 1st 1H High.
                </p>
              </div>
            ) : bearishFuturesLoading && !bearishFuturesData ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Scanning NSE Futures and checking exact 5-minute 1st 1H Low / Option 1H High cross timestamps...
              </div>
            ) : visibleOptionCards.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">
                  No Bearish Futures stocks have crossed Spot 1st 1H Low or Option 1st 1H High yet.
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {bfResults.length} stocks matched the Bearish Futures scanner and are being watched for a 1st 1H Low/High cross.
                </p>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200/80 max-h-80 overflow-y-auto bg-white">
                {visibleOptionCards.map((card, idx) => {
                  const isSelected = card.displaySymbol === activeInspectSymbol;
                  const bfMeta = bfResults.find((b) => b.symbol === card.symbol);
                  const sc = bfMeta?.sectorConfirmation ?? card.sectorConfirmation;
                  const sectorColor = sc?.confirmed ? 'text-red-700' : 'text-slate-700';
                  const sectorPctStr =
                    sc?.changePct !== null && sc?.changePct !== undefined
                      ? ` ${sc.changePct >= 0 ? '+' : ''}${sc.changePct.toFixed(2)}%`
                      : '';
                  const crossTime =
                    card.vwapHitAt ??
                    card.first1hLowBrokenAt ??
                    card.optFirst1hHighBrokenAt ??
                    'Intraday';
                  const crossTrigger =
                    card.triggerSource ??
                    (card.first1hLowBroken && card.optFirst1hHighBroken
                      ? 'Spot 1H Low & Opt 1H High'
                      : card.first1hLowBroken
                      ? `Spot 1H Low < ₹${(card.first1hLow ?? 0).toFixed(2)}`
                      : `Opt 1H High > ₹${(card.optFirst1hHigh ?? 0).toFixed(2)}`);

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
                      className={`px-3.5 py-2.5 min-h-[44px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4 transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 sm:w-56 shrink-0">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                          {card.displaySymbol} {card.contract}
                        </span>
                        <CopySymbolButton
                          text={`${card.displaySymbol} ${card.contract}`}
                          label="Copy"
                          stopPropagation
                        />
                      </div>

                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`text-xs font-mono tabular-nums font-bold whitespace-nowrap ${
                            isCurrentCross ? 'text-red-700' : 'text-slate-500'
                          }`}
                        >
                          {crossTime} IST {!isCurrentCross ? '(>1h · No Alert)' : '(Current)'}
                        </span>
                        <span className="text-xs text-slate-700 font-medium whitespace-nowrap">
                          {crossTrigger}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 flex-1 min-w-0">
                        <span className={`text-xs font-bold truncate ${sectorColor}`}>
                          {formatTop3SectorLabel(sc, 'bearish', bfMeta?.sector ?? card.sector, false)}
                          {sectorPctStr && (
                            <span className="font-mono tabular-nums">{sectorPctStr}</span>
                          )}
                        </span>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isSelected ? 'text-blue-700' : 'text-slate-400'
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
        <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Cash Swing Screener · Ready Entries (Manual)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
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
                <div className="text-sm font-semibold text-slate-900">
                  Cash Swing Screener runs manually when you need it
                </div>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Tap Scan Cash Stocks to check Moneycontrol All-NSE 52W/ATH Cash stocks and show only ready Keltner(50, 5) swing entries.
                </p>
              </div>
            ) : swingLoading && !swingData ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Scanning Non-F&amp;O Cash stocks for 1H Keltner Channel (50, 5) entries...
              </div>
            ) : readySwingStocks.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">
                  No Cash Swing stocks have an active 1H Keltner(50, 5) entry right now.
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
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
                            ? 'border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/30'
                            : 'border-green-300 bg-green-50/35 hover:bg-green-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-green-700">{s.highTag}</span>
                          <span className="font-mono text-slate-600">
                            {plan.status === 'PENDING_NEXT_CANDLE' ? 'Next 1H Open' : plan.entryTime?.slice(5)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900">{s.displaySymbol}</span>
                          <span className="font-mono text-xs font-semibold text-slate-800">
                            LTP ₹{s.lastPrice.toFixed(2)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/80 text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-[10px] font-sans text-slate-500">Entry (Next 1H)</div>
                            <div className="font-semibold text-green-700">
                              ₹{(plan.entryPrice ?? s.lastPrice).toFixed(2)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] font-sans text-slate-500">SL (KC Mid)</div>
                            <div className="font-semibold text-red-700">
                              ₹{plan.stopLossPrice.toFixed(2)}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeSwingStock && (
                  <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50/70 text-xs">
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        1H Signal Bar (&gt; KC 50,5)
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900 mt-1">
                        {activeSwingStock.swingPlan.signalTime ?? '—'}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5 font-mono">
                        Vol {activeSwingStock.hourly.volumeRatio.toFixed(1)}× peak
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Next 1H Entry Price
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-green-700 mt-0.5">
                        ₹{(activeSwingStock.swingPlan.entryPrice ?? activeSwingStock.lastPrice).toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
                        {activeSwingStock.swingPlan.entryTime ?? 'Next Candle Open'}
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Stop Loss (KC Middle EMA 50)
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-red-700 mt-0.5">
                        ₹{activeSwingStock.swingPlan.stopLossPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
                        Buffer +{activeSwingStock.swingPlan.slBufferPct.toFixed(1)}%
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Risk / Live P&amp;L
                      </div>
                      <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {activeSwingStock.swingPlan.pnlFromEntryPct !== null
                          ? `${activeSwingStock.swingPlan.pnlFromEntryPct >= 0 ? '+' : ''}${activeSwingStock.swingPlan.pnlFromEntryPct.toFixed(2)}%`
                          : '—'}
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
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
              ? 'border-red-300 bg-red-50 text-red-950'
              : 'border-green-300 bg-green-50 text-green-950'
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
              className={`px-2.5 py-1 text-[11px] font-medium border bg-white rounded cursor-pointer ${
                isActiveBfContext
                  ? 'border-red-300 text-red-800 hover:bg-red-100/60'
                  : 'border-green-300 text-green-800 hover:bg-green-100/60'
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
        <div className="border border-red-200 bg-red-50 text-red-800 rounded-lg px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {activeStrategy !== 'swing_screener' && loading && !intraday && (
        <div className="border border-slate-200 bg-white rounded-lg p-8 text-sm text-slate-500">
          Loading 1-hour Spot &amp; Strike Option charts, VWAP slope, and Fibonacci Targets for {symbolToInspect}...
        </div>
      )}

      {activeStrategy !== 'swing_screener' &&
        !loading &&
        !intraday &&
        !symbolToInspect &&
        results.length === 0 &&
        bfResults.length === 0 && (
          <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-slate-900">
              Waiting for Scanner Results
            </div>
            <p className="text-xs text-slate-600 max-w-lg mx-auto">
              Select a strategy tab above to view ready entries or load a stock symbol manually.
            </p>
          </div>
        )}

      {activeStrategy !== 'swing_screener' && intraday && (
        <>
          {loading && (
            <div className="border border-blue-200 bg-blue-50/80 text-blue-900 rounded-lg px-4 py-2 text-xs font-medium">
              {isActiveBfContext
                ? `Loading Bearish 1st 1H Breakout Entry chart for ${symbolToInspect}...`
                : `Loading Option VWAP & Fib Entry chart for ${symbolToInspect}...`}
            </div>
          )}
          {intraday.marketStatus === 'CLOSED' && (
            <div className="border border-amber-300 bg-amber-50/90 text-amber-950 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
              <span className="font-semibold">
                NSE Market Closed Today · Displaying Last Trading Day ({intraday.sessionDate})
              </span>
              <span className="font-mono text-amber-800">
                1H Option &amp; Spot · Last Bar: {intraday.lastTradingBarTime ?? `${intraday.sessionDate} 15:15`} IST
              </span>
            </div>
          )}

          {/* Full-width 4-metric KPI summary strip */}
          <div
            id="option-vwap-fib-entry"
            ref={optionEntrySectionRef}
            className="grid grid-cols-2 lg:grid-cols-4 border border-slate-300/90 bg-white rounded-lg shadow-sm divide-y lg:divide-y-0 lg:divide-x divide-slate-200 scroll-mt-40"
          >
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {isActiveBfContext ? 'Bearish 1H Breakout Entry' : 'Option VWAP & Fib Entry'}
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
                ₹{optionEntryPremium.toFixed(2)}
              </div>
              <div className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                {isActiveBfContext
                  ? bfAuthoritativePlan?.entryRule ??
                    `Spot 1H Low < ₹${(intraday.firstCandle?.low ?? 0).toFixed(2)} OR Opt 1H High > ₹${(activeOptChart?.firstCandleHigh ?? activeOptChart?.bars?.[0]?.high ?? 0).toFixed(2)}`
                  : activeOptChart?.supportPivot
                  ? `Entry Spot ₹${intraday.entryPlan.entrySpotValue.toFixed(2)} · Fib ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
                  : `Entry Spot (VWAP) ₹${intraday.entryPlan.entrySpotValue.toFixed(2)}`}
              </div>
              <div className="text-[11px] font-mono tabular-nums mt-1">
                {isActiveBfContext ? (
                  matchedInBf?.first1hLowBroken && matchedInBf?.optFirst1hHighBroken ? (
                    <span className="font-semibold text-red-700">
                      Spot 1H Low ({matchedInBf.first1hLowBrokenAt ?? '—'}) &amp; Opt 1H High ({matchedInBf.optFirst1hHighBrokenAt ?? '—'}) Crossed
                    </span>
                  ) : matchedInBf?.first1hLowBroken ? (
                    <span className="font-semibold text-red-700">
                      Spot 1st 1H Low Crossed at {matchedInBf.first1hLowBrokenAt ?? '—'} IST
                    </span>
                  ) : matchedInBf?.optFirst1hHighBroken ? (
                    <span className="font-semibold text-red-700">
                      Option 1st 1H High Crossed at {matchedInBf.optFirst1hHighBrokenAt ?? '—'} IST
                    </span>
                  ) : vwapTouchAlertLabel ? (
                    <span className="font-semibold text-red-700">
                      Spot 1H Low / Option 1H High Entry Ready
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      Spot 1H Low &amp; Option 1H High Held (Scanner Only)
                    </span>
                  )
                ) : (() => {
                  const sigS = intraday.signalSlot ?? activeSignalSlot;
                  const waitS = intraday.nextWaitSlot !== undefined ? intraday.nextWaitSlot : nextWaitSlotLabel;
                  const optT = activeOptChart?.vwapHitAt ?? null;
                  const optS = activeOptChart?.triggerSource ?? 'Option VWAP';
                  if (optT) {
                    return (
                      <div className="space-y-0.5">
                        <span className="font-semibold text-green-700">
                          Signal {sigS} -&gt; {optT} IST ({optS})
                        </span>
                        {activeOptChart?.vwapHitTimes && activeOptChart.vwapHitTimes.length > 0 && (
                          <div className="text-[11px] font-bold text-slate-900">
                            Opt Hits: {activeOptChart.vwapHitTimes.join(', ')} IST
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <span className="text-slate-500">
                      {waitS
                        ? `Signal ${sigS} -> Waiting ${waitS}+ Option VWAP or Fib Pivot`
                        : `Signal ${sigS} (closing candle — no next intraday candle)`}
                    </span>
                  );
                })()}
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Selected Strike &amp; Sector
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-slate-900">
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
              <div className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                Lot {effectiveLotSize} × {safeLots} = {totalQty} qty ·{' '}
                <span className="font-bold text-slate-900">
                  Capital Required ₹{formatInr(capitalValue)}
                </span>
              </div>
              <div
                className={`text-xs font-bold mt-1 ${
                  intraday.sectorConfirmation?.confirmed
                    ? isBullish
                      ? 'text-green-700'
                      : 'text-red-700'
                    : 'text-slate-600'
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
                <div className="text-[11px] font-mono text-blue-700 font-semibold mt-0.5">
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
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Target Profit ({safeLots} Lot)
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-green-700 mt-1">
                +₹{formatInr(targetProfitValue)}
              </div>
              <div className="text-xs text-green-700 mt-0.5 font-mono tabular-nums font-medium">
                T1 ₹{optionTargetPremium.toFixed(2)} · T3 ₹{(optionTarget3?.price ?? optionTargetPremium).toFixed(2)} (+₹{formatInr(target3ProfitValue)})
              </div>
              {!isActiveBfContext && intraday.entryPlan?.firstTarget && (
                <div className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
                  Spot 1st Target: {intraday.entryPlan.firstTarget.label} ₹{intraday.entryPlan.firstTarget.price.toFixed(2)}
                </div>
              )}
            </div>

            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Max Stop Loss Risk ({safeLots} Lot)
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-red-700 mt-1">
                -₹{formatInr(stopLossValue)}
              </div>
              <div className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                <span className="text-red-700 font-medium">09:15 SL ₹{optionSlPremium.toFixed(2)}</span>
                {activeOptionTsl ? ` · TSL ₹${activeOptionTsl.price.toFixed(2)}` : ''}
              </div>
            </div>
          </div>

          {intraday.optionsAvailable === false && (
            <div className="border border-red-300 bg-red-50 text-red-950 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs shadow-xs">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">
                  Options Not Available for {intraday.displaySymbol}
                </div>
                <p className="text-red-900/90 leading-relaxed">
                  {intraday.displaySymbol} has no active NSE F&amp;O option chain (excluded/removed from NSE F&amp;O list). Only active NSE F&amp;O stocks can be traded with CE/PE strikes.
                </p>
              </div>
            </div>
          )}

          {/* OPTION CHART ENTRY CONDITIONS (VWAP 45° ANGLE + PRICE TOUCH CHECKLIST) */}
          {activeOptChart && (() => {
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
            const sectorConfirmed = Boolean(intraday.sectorConfirmation?.confirmed);
            const buyReadyNow = Boolean(
              intraday.optionsAvailable !== false &&
                opt45Met &&
                priceOn45Vwap &&
                slConditionMet
            );

            const waitReasons: string[] = [];
            if (intraday.optionsAvailable === false) {
              waitReasons.push(`${intraday.displaySymbol} is not in NSE F&O options`);
            } else {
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
              <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
                <div
                  className={`px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    buyReadyNow
                      ? 'bg-green-50 border-green-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {buyReadyNow ? (
                      <CheckCircle2 className="w-4 h-4 text-green-700 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    )}
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                      Option Chart Entry Conditions · {intraday.displaySymbol} {activeOptChart.contract}
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-mono font-bold ${
                      buyReadyNow ? 'text-green-800' : 'text-amber-800'
                    }`}
                  >
                    {buyReadyNow
                      ? 'BUY READY ON 45° OPTION VWAP'
                      : 'WAIT FOR 45° VWAP CONDITION'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
                  {/* 1. Option VWAP 45-degree Slope */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        1. Opt VWAP 45° Angle
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          opt45Met ? 'text-green-700' : 'text-amber-700'
                        }`}
                      >
                        {opt45Met ? 'MET' : 'WAIT'}
                      </span>
                    </div>
                    <div
                      className={`text-base font-mono tabular-nums font-bold ${
                        opt45Met ? 'text-green-700' : 'text-slate-900'
                      }`}
                    >
                      {optAngleCur >= 0 ? '+' : ''}
                      {optAngleCur.toFixed(1)}°{' '}
                      <span className="text-xs font-normal text-slate-500">
                        (Peak {optBestAngle >= 0 ? '+' : ''}
                        {optBestAngle.toFixed(1)}°)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
                      Req ≥ +45° · 10:15 {optAngle1015 >= 0 ? '+' : ''}
                      {optAngle1015.toFixed(1)}° · Spot {spotAngleCur >= 0 ? '+' : ''}
                      {spotAngleCur.toFixed(1)}°
                    </div>
                  </div>

                  {/* 2. Price on 45-deg Option VWAP / Fib */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        2. Price on Opt VWAP
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          priceOn45Vwap ? 'text-green-700' : 'text-amber-700'
                        }`}
                      >
                        {onVwapNow ? 'ON VWAP' : touchedVwapPost ? 'HIT' : 'WAIT'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900">
                      ₹{optLtp.toFixed(2)}{' '}
                      <span className="text-xs font-semibold text-blue-700">
                        vs VWAP ₹{optVwapPrice.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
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
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        3. 09:15 Low &amp; Spot SL
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          slConditionMet ? 'text-green-700' : 'text-red-700'
                        }`}
                      >
                        {slConditionMet ? 'HELD' : 'BROKEN'}
                      </span>
                    </div>
                    <div className="text-base font-mono tabular-nums font-bold text-slate-900">
                      Opt SL ₹{optionSlPremium.toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
                      Spot SL ₹{intraday.spotStopLoss.level.toFixed(2)} (
                      {spotSlHeld ? 'Intact' : 'Broken'})
                    </div>
                  </div>

                  {/* 4. Top 3 Sector Gainer/Loser */}
                  <div className="p-3.5 sm:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        4. Top 3 Sector
                      </span>
                      <span
                        className={`font-mono font-bold text-[11px] ${
                          sectorConfirmed
                            ? isBullish
                              ? 'text-green-700'
                              : 'text-red-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {sectorConfirmed ? 'YES' : 'NO'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {intraday.sectorConfirmation?.indexName || intraday.sector}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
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
                  <div className="px-4 sm:px-5 py-2.5 bg-amber-50/70 border-t border-amber-200/70 text-xs text-amber-950 font-medium">
                    Action Note: {waitReasons.join(' · ')}
                  </div>
                )}
              </div>
            );
          })()}

          {/* CHARTS FIRST: STRIKE SELECTOR + 1H OPTION CHART + 1H SPOT CHART */}
          <div className="space-y-4">
            <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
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
                    className={`px-3 py-2 min-h-[40px] text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedStrikeKey === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <CopySymbolButton
                  text={`${intraday.displaySymbol} ${
                    activeOptChart?.contract ?? intraday.entryPlan.recommendedContract
                  }`}
                  label="Copy"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
                <button
                  type="button"
                  onClick={() => setChartType('both')}
                  className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartType === 'both'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Option + Spot
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('option')}
                  className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartType === 'option'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Option Chart
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('spot')}
                  className={`px-3 py-2 min-h-[40px] text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartType === 'spot'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
              {(chartType === 'both' || chartType === 'option') && activeOptChart && (
                <IntradayVwapChart
                  title={`${intraday.displaySymbol} ${activeOptChart.contract}${activeOptChart.expiryLabel ? ` (${activeOptChart.expiryLabel})` : ''} · 1H Option Chart (${intraday.sessionDate})`}
                  subtitle={
                    isActiveBfContext
                      ? 'Green VWAP = ≥+45° · Targets (Green) · BF Entry (Blue) · TSL (Purple) · 09:15 Low SL (Red)'
                      : 'Green VWAP = ≥+45° · Opt Entry/VWAP (Blue) · 3 Targets (Green) · TSL (Purple) · 09:15 Low SL (Red)'
                  }
                  bars={activeOptChart.bars}
                  optionMode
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
                      label: isActiveBfContext ? 'BF 1H Entry' : 'Opt Entry',
                      price: optionEntryPremium,
                      color: '#2563EB',
                      dashed: false,
                    },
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
                      label: '09:15 SL',
                      price: activeOptionFirstLowSl ?? activeOptChart.firstCandleLow,
                      color: '#DC2626',
                      dashed: true,
                    },
                  ]}
                />
              )}

              {(chartType === 'both' || chartType === 'spot') && (
                <IntradayVwapChart
                  title={`${intraday.displaySymbol} Spot · 1-Hour Candle Chart (${intraday.sessionDate})`}
                  subtitle="Green VWAP = 45° Slope Met · Dashed: Fibonacci Levels · Highlighted: 10:15 1H Candle"
                  bars={intraday.bars}
                  pivots={intraday.pivots}
                  isBearishSpot={!isBullish}
                />
              )}
            </div>
          </div>

          {/* OPTION ENTRY & EXIT PLAN + 3 TARGETS & TSL + STOP LOSS RULES (STRICTLY BELOW CHARTS) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Left column below charts: Option Entry & Exit Plan */}
            <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {isActiveBfContext ? 'Bearish 1H Breakout Plan' : 'Option Entry & Exit Plan'} (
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
                  <p className="text-xs text-slate-600 mt-0.5">
                    {isActiveBfContext
                      ? `Spot 1st 1H Low / Option 1st 1H High breakout entry · ${activeOptChart?.expiryLabel ?? intraday.expiry?.expiryLabel ?? ''} (${activeOptChart?.dteDays ?? intraday.expiry?.dteDays ?? '—'} DTE)`
                      : 'Simplified risk, capital, and VWAP/Fib target plan per trade'}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-200/70 text-xs">
                <div className="px-4 sm:px-5 py-3 bg-blue-50/40 flex items-center justify-between gap-3">
                  <span className="font-semibold text-slate-800">
                    {isActiveBfContext
                      ? 'Entry Price (Spot 1H Low / Opt 1H High)'
                      : 'Entry Price (VWAP or Fib Below)'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-blue-700 text-right">
                    ₹{optionEntryPremium.toFixed(2)}
                    {!isActiveBfContext && activeOptChart?.supportPivot
                      ? ` or ${activeOptChart.supportPivot.label} ₹${activeOptChart.supportPivot.price.toFixed(2)}`
                      : ''}
                  </span>
                </div>

                <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                  <span className="text-slate-700 font-medium">
                    Strike Lot Size &amp; Lots
                  </span>
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <label htmlFor="lot-size-input" className="text-[11px] text-slate-500">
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
                      className="w-20 px-2.5 py-2 min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <span className="text-slate-400">×</span>
                    <label htmlFor="lots-count-input" className="text-[11px] text-slate-500">
                      Lots
                    </label>
                    <input
                      id="lots-count-input"
                      type="number"
                      min={1}
                      step={1}
                      value={lotsCount}
                      onChange={(e) => setLotsCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 px-2.5 py-2 min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <span className="text-slate-700 font-semibold">= {totalQty} qty</span>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-slate-50/80 flex items-center justify-between gap-3">
                  <span className="font-bold text-slate-900">Capital Required (Per Trade)</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                    ₹{formatInr(capitalValue)}{' '}
                    <span className="font-normal text-xs text-slate-600">
                      (₹{optionEntryPremium.toFixed(2)} × {totalQty})
                    </span>
                  </span>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-red-50/40 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-red-900">
                      Max Loss Risk per Trade (SL ₹{optionSlPremium.toFixed(2)})
                    </span>
                    <span className="font-mono tabular-nums font-bold text-red-700 text-sm">
                      -₹{formatInr(stopLossValue)}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-red-800/90">
                    Risk = (Entry ₹{optionEntryPremium.toFixed(2)} − 09:15 Low ₹{optionSlPremium.toFixed(2)}) = ₹{slRiskPerUnit.toFixed(2)}/unit × {totalQty} qty
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-green-50/40 flex items-center justify-between gap-3">
                  <span className="font-semibold text-green-900">
                    1st Target Profit ({optionTarget1?.label ?? 'R1'} · ₹{optionTargetPremium.toFixed(2)})
                  </span>
                  <span className="font-mono tabular-nums font-bold text-green-700 text-sm">
                    +₹{formatInr(targetProfitValue)}
                    {riskReward !== null ? ` (1:${riskReward.toFixed(1)} R:R)` : ''}
                  </span>
                </div>

                <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-600">
                    {isActiveBfContext ? 'Bearish 1H Checks:' : 'Spot & Option Checks:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    {isActiveBfContext ? (
                      <>
                        <span
                          className={
                            matchedInBf?.first1hLowBroken
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {matchedInBf?.first1hLowBroken ? '✓' : '·'} Spot 1H Low &lt;₹
                          {(intraday.firstCandle?.low ?? 0).toFixed(1)}
                        </span>
                        <span
                          className={
                            matchedInBf?.optFirst1hHighBroken
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {matchedInBf?.optFirst1hHighBroken ? '✓' : '·'} Opt 1H High &gt;₹
                          {(activeOptChart?.firstCandleHigh ?? activeOptChart?.bars?.[0]?.high ?? 0).toFixed(1)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className={activeOptChart?.vwapAngle45Passed ? 'text-green-700 font-semibold' : 'text-slate-500'}>
                          {activeOptChart?.vwapAngle45Passed ? '✓' : '✗'} Opt VWAP {(activeOptChart?.angleCurrentDeg ?? 0) >= 0 ? '+' : ''}{(activeOptChart?.angleCurrentDeg ?? 0).toFixed(1)}°
                        </span>
                        <span className={intraday.candle1015.touchedVwap ? 'text-green-700 font-semibold' : 'text-slate-500'}>
                          {intraday.candle1015.touchedVwap ? '✓' : '✗'} 10:15 VWAP
                        </span>
                        <span className={angleReady ? 'text-green-700 font-semibold' : 'text-slate-500'}>
                          {angleReady ? '✓' : '✗'} Spot {intraday.vwapAngle.currentDeg >= 0 ? '+' : ''}{intraday.vwapAngle.currentDeg.toFixed(1)}°
                        </span>
                      </>
                    )}
                    <span
                      className={
                        intraday.sectorConfirmation.confirmed
                          ? isBullish
                            ? 'text-green-700 font-bold'
                            : 'text-red-700 font-bold'
                          : 'text-slate-600 font-semibold'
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
                <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        3 Targets &amp; Trailing Stop Loss (TSL)
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {isActiveBfContext
                          ? 'Stepped above 1H Breakout Entry · TSL trails previous level as each target hits'
                          : `Option Fib (${activeOptChart?.pivotsBasis ?? '09:15 1H Range'}) · TSL trails 1 Fib line below each target`}
                      </p>
                    </div>
                    {activeOptionTsl && (
                      <span className="font-mono tabular-nums text-xs font-semibold text-purple-800 shrink-0">
                        Active TSL: ₹{activeOptionTsl.price.toFixed(2)}
                      </span>
                    )}
                  </div>

                  {activeOptionTsl && (
                    <div className="px-4 sm:px-5 py-2.5 bg-purple-50/70 border-b border-purple-200/70 text-xs text-purple-950 font-medium">
                      {activeOptionTsl.reason}
                    </div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                          <th className="py-2 px-3 sm:px-4">Target</th>
                          <th className="py-2 px-2.5 sm:px-3 text-right">Profit Price</th>
                          <th className="py-2 px-2.5 sm:px-3 text-right">Profit ({safeLots} Lot)</th>
                          <th className="py-2 px-3 sm:px-4 text-right">Trail SL (TSL)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 font-mono tabular-nums">
                        {optionTargets.map((tgt) => {
                          const scaledProfit =
                            Math.round(Math.max(0, tgt.price - optionEntryPremium) * totalQty * 100) /
                            100;
                          return (
                            <tr
                              key={tgt.step}
                              className={tgt.hit ? 'bg-green-50/50' : ''}
                            >
                              <td className="py-2.5 px-3 sm:px-4 font-sans">
                                <span className="font-semibold text-slate-900">
                                  T{tgt.step} ({tgt.label})
                                </span>
                                {tgt.hit && (
                                  <span className="ml-2 text-[11px] font-semibold text-green-700">
                                    HIT
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 text-right font-semibold text-green-700">
                                ₹{tgt.price.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 sm:px-3 text-right font-semibold text-green-700">
                                +₹{formatInr(scaledProfit)}
                              </td>
                              <td className="py-2.5 px-3 sm:px-4 text-right text-red-700 font-semibold">
                                ₹{tgt.tslPrice.toFixed(2)}{' '}
                                <span className="text-[11px] font-sans font-normal text-slate-500">
                                  ({tgt.tslLabel})
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Stop Loss Rules (Exit Immediately) with exact Loss Values */}
              <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Stop Loss Rules (Exit Immediately)
                  </h3>
                  <span className="font-mono tabular-nums text-xs font-bold text-red-700">
                    Loss Risk: -₹{formatInr(stopLossValue)}
                  </span>
                </div>

                <div className="divide-y divide-slate-200/70 text-xs">
                  <div className="p-4 sm:p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        1. Option 1st Candle (09:15) Low SL
                      </span>
                      <span className="font-mono tabular-nums font-bold text-red-700">
                        ₹{activeOptionFirstLowSl !== null ? activeOptionFirstLowSl.toFixed(2) : '—'} (-₹{formatInr(stopLossValue)})
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">
                      Exit{' '}
                      <span className="font-semibold text-slate-900">
                        {intraday.displaySymbol} {activeOptChart?.contract}
                      </span>{' '}
                      immediately below{' '}
                      <span className="font-mono font-semibold text-red-700">₹{optionSlPremium.toFixed(2)}</span>{' '}
                      (loss <span className="font-mono font-semibold text-red-700">-₹{formatInr(stopLossValue)}</span> for {totalQty} qty).
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <label htmlFor="broker-sl-input" className="text-[11px] text-slate-500 whitespace-nowrap">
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
                        className="px-2.5 py-2 min-h-[40px] text-sm sm:text-xs font-mono border border-slate-300 rounded bg-white w-28 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        2. Spot 1-Hour Close SL
                      </span>
                      <span className="font-mono tabular-nums font-bold text-red-700">
                        Spot ₹{intraday.spotStopLoss.level.toFixed(2)}
                        {activeOptChart ? ` (Opt ~₹${activeOptChart.spotSlPremium.toFixed(2)})` : ''}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">
                      {isBullish
                        ? `Exit if any 1-hour spot candle closes BELOW VWAP (₹${intraday.currentVwap.toFixed(2)}) or BELOW Pivot ${intraday.nearestPivot.name} (₹${intraday.nearestPivot.price.toFixed(2)}).`
                        : `Exit if any 1-hour spot candle closes ABOVE VWAP (₹${intraday.currentVwap.toFixed(2)}) or ABOVE Pivot ${intraday.nearestPivot.name} (₹${intraday.nearestPivot.price.toFixed(2)}).`}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {matchedInFno && scanData && (
            <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setShowScannerRules((prev) => !prev)}
                className="w-full px-5 py-3.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-800 hover:bg-slate-100/80 cursor-pointer"
              >
                <span>
                  F&amp;O Scanner · 14-Rule Daily &amp; 1-Hour Proof ({matchedInFno.passedRulesCount}/{matchedInFno.totalEnabledRules} Passed)
                </span>
                {showScannerRules ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showScannerRules && (
                <div className="border-t border-slate-200 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                        <th className="py-2 px-4">Timeframe</th>
                        <th className="py-2 px-4">Rule</th>
                        <th className="py-2 px-4 text-right">Actual</th>
                        <th className="py-2 px-4 text-right">Target</th>
                        <th className="py-2 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {scanData.rulesMeta.map((meta) => {
                        const chk = matchedInFno.ruleResults[meta.id];
                        if (!chk) return null;
                        return (
                          <tr key={meta.id}>
                            <td className="py-2 px-4 text-slate-600">{meta.timeframe}</td>
                            <td className="py-2 px-4 text-slate-900 font-medium">
                              {meta.shortLabel}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums">
                              {chk.actual.toFixed(2)}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                              {chk.op} {chk.target.toFixed(2)}
                            </td>
                            <td className="py-2 px-4 text-right font-medium">
                              <span className={chk.passed ? 'text-green-700' : 'text-red-700'}>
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
            <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setShowBfRules((prev) => !prev)}
                className="w-full px-5 py-3.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-800 hover:bg-slate-100/80 cursor-pointer"
              >
                <span>
                  Bearish Futures Scanner · 6-Rule Chartink + Spot Low Breakdown &amp; Sector Proof
                  {matchedInBf.sectorConfirmation?.confirmed
                    ? ` (${matchedInBf.sectorConfirmation.label})`
                    : ''}
                </span>
                {showBfRules ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showBfRules && (
                <div className="border-t border-slate-200 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                        <th className="py-2 px-4">Timeframe</th>
                        <th className="py-2 px-4">Filter Condition</th>
                        <th className="py-2 px-4 text-right">Actual</th>
                        <th className="py-2 px-4 text-right">Threshold / Reference</th>
                        <th className="py-2 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Daily</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Daily Low &lt; 1 day ago Low (Spot Low Break at {matchedInBf.spotLowBrokenAt})
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          ₹{matchedInBf.dailyLow.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &lt; ₹{matchedInBf.prevDailyLow.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Daily</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Daily Close &lt; 1 day ago Close
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          ₹{matchedInBf.lastPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &lt; ₹{matchedInBf.prevClose.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Daily</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Daily EMA(close, 4) &lt; Daily EMA(close, 7)
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          {matchedInBf.dailyEma4.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &lt; {matchedInBf.dailyEma7.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Weekly</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Weekly EMA(close, 4) &lt; Weekly EMA(close, 7)
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          {matchedInBf.weeklyEma4.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &lt; {matchedInBf.weeklyEma7.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Daily</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Daily Close &ge; 100
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          ₹{matchedInBf.lastPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &ge; ₹100.00
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Daily</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          Daily Volume &ge; 500,000
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          {formatVolCompact(matchedInBf.volume)}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          &ge; 5.00L
                        </td>
                        <td className="py-2 px-4 text-right font-medium text-green-700">PASS</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Sector</td>
                        <td className="py-2 px-4 text-slate-900 font-medium">
                          {matchedInBf.sectorConfirmation?.label ?? matchedInBf.sector}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums">
                          {matchedInBf.sectorConfirmation?.changePct !== null &&
                          matchedInBf.sectorConfirmation?.changePct !== undefined
                            ? `${matchedInBf.sectorConfirmation.changePct >= 0 ? '+' : ''}${matchedInBf.sectorConfirmation.changePct.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          Top 3 Loser Sector
                        </td>
                        <td className="py-2 px-4 text-right font-medium">
                          <span
                            className={
                              matchedInBf.sectorConfirmation?.confirmed
                                ? 'text-green-700'
                                : 'text-slate-500'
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
