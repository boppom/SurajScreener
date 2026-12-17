export type ScanMode = 'bullish' | 'bearish';
export type UniverseId = 'all_nse_fno' | 'nifty50_fno' | 'bank_fin_fno' | 'custom';
export type CandleSlot = 'latest' | '09:15' | '10:15' | '11:15' | '12:15' | '13:15' | '14:15' | '15:15';

export interface OhlcvBar {
  ts: number;
  date?: string;
  hhmm?: string;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  sma: number | null;
  rsi: number | null;
}

export interface FibonacciPivots {
  pp: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

export interface SectorRankItem {
  symbol: string;
  name: string;
  close: number;
  changePct: number;
  rank: number;
}

export interface SectorSummary {
  topGainers: SectorRankItem[];
  topLosers: SectorRankItem[];
  allSectors: Array<Omit<SectorRankItem, 'rank'>>;
}

export interface SectorConfirmation {
  indexName: string;
  changePct: number | null;
  confirmed: boolean;
  status: 'TOP_GAINER' | 'TOP_LOSER' | 'NEUTRAL';
  rank: number | null;
  label: string;
}

export interface TimeframeSnapshot {
  close: number;
  sma: number;
  rsi: number;
  refExtreme: number;
  bars: OhlcvBar[];
}

export interface RuleCheckResult {
  passed: boolean;
  actual: number;
  target: number;
  op: '>' | '<';
}

export interface ScannedStock {
  symbol: string;
  displaySymbol: string;
  sector: string;
  mode: ScanMode;
  lastPrice: number;
  prevClose: number;
  changePct: number;
  volume: number;
  lastBarTime: string;
  pivots: FibonacciPivots;
  entryPlan?: EntryOptionPlan;
  daily: TimeframeSnapshot;
  hourly: TimeframeSnapshot;
  ruleResults: Record<string, RuleCheckResult>;
  passedRulesCount: number;
  totalEnabledRules: number;
  allPassed: boolean;
  sectorConfirmation: SectorConfirmation;
}

export interface RuleMeta {
  id: string;
  timeframe: 'Daily' | '1 Hour';
  expression: string;
  shortLabel: string;
}

export interface FnoAllHourCandidate {
  symbol: string;
  displaySymbol: string;
  sector: string;
  sectorConfirmation?: SectorConfirmation;
  mode: ScanMode;
  changePct?: number;
  signalSlot: Exclude<CandleSlot, 'latest'> | string;
  matchedSlots: string[];
}

export interface ScanResponse {
  scannedAt: string;
  mode: ScanMode;
  candleSlot: CandleSlot;
  lastCandleTime: string;
  marketStatus?: 'LIVE' | 'CLOSED';
  lastTradingDate?: string;
  lastTradingBarTime?: string;
  universeId: string;
  universeLabel: string;
  matchedCount: number;
  durationMs: number;
  enabledRules: Record<string, boolean>;
  rulesMeta: RuleMeta[];
  sectorSummary: SectorSummary;
  results: ScannedStock[];
  allHourCandidates?: FnoAllHourCandidate[];
}

export interface IntradayBar {
  ts: number;
  date: string;
  hhmm: string;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap: number;
  vwapAngleDeg: number;
}

export interface OptionTarget {
  label: string;
  price: number;
  distancePct?: number;
}

export interface EntryOptionPlan {
  entrySpotValue: number;
  vwapEntry: number;
  pivotEntryName: string;
  pivotEntryPrice: number;
  pivotDistancePct: number;
  vwapPivotNear?: boolean;
  supportRoleLabel?: string;
  entryZoneLow?: number;
  entryZoneHigh?: number;
  strikeStep: number;
  lotSize: number;
  atmStrike: number;
  nextAtmCeStrike: number;
  nextAtmPeStrike: number;
  itmCeStrike: number;
  itmPeStrike: number;
  recommendedContract: string;
  firstTarget: OptionTarget;
  targets: OptionTarget[];
}

export type OptionChartKey = 'ce_next' | 'pe_next' | 'ce_atm' | 'pe_atm';

export interface OptionFibTarget {
  step: number;
  label: string;
  price: number;
  distancePct: number;
  profitPerLot: number;
  tslLabel: string;
  tslPrice: number;
  hit: boolean;
}

export interface OptionActiveTsl {
  price: number;
  label: string;
  stage: number;
  reason: string;
}

export interface OptionContractChart {
  key: OptionChartKey;
  contract: string;
  strike: number;
  optionType: 'CE' | 'PE';
  strikeLabel: string;
  lotSize: number;
  expiryDate?: string;
  expiryLabel?: string;
  expiryMonth?: string;
  dteDays?: number;
  rolledToNextExpiry?: boolean;
  priceSource?: string;
  impliedVolPct?: number;
  deltaApprox: number;
  firstCandleLow: number;
  firstCandleHigh?: number;
  entryPremium: number;
  vwapEntry?: number;
  currentPremium: number;
  currentVwap: number;
  target1Premium: number;
  spotSlPremium: number;
  capitalPerLot: number;
  stopLossValuePerLot: number;
  targetProfitPerLot: number;
  pivots?: FibonacciPivots;
  pivotsBasis?: string;
  supportPivot?: {
    label: string;
    price: number;
    distancePct: number;
  };
  entryZoneLow?: number;
  entryZoneHigh?: number;
  targets?: OptionFibTarget[];
  activeTsl?: OptionActiveTsl;
  touched1015Vwap: boolean;
  touchedCurrentVwap: boolean;
  signalSlot?: string;
  nextWaitSlot?: string | null;
  vwapHitAt?: string | null;
  vwapLastHitAt?: string | null;
  vwapHitTimes?: string[];
  triggerSource?: string | null;
  angle1015Deg: number;
  angleCurrentDeg: number;
  bestPostAngleDeg?: number;
  vwapAngle45Passed?: boolean;
  distanceFromVwapPct?: number;
  onVwapNow?: boolean;
  priceAboveVwap?: boolean;
  slIntact?: boolean;
  optionBuyReady?: boolean;
  bars: IntradayBar[];
  bars15m?: IntradayBar[];
  first15mCandle?: {
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  } | null;
}

export interface IntradaySetupResponse {
  symbol: string;
  displaySymbol: string;
  sector: string;
  optionsAvailable?: boolean;
  mode: ScanMode;
  signalSlot?: string;
  nextWaitSlot?: string | null;
  timeframe: '1H';
  sessionDate: string;
  marketStatus?: 'LIVE' | 'CLOSED';
  lastTradingDate?: string;
  lastTradingBarTime?: string;
  spotClose: number;
  prevClose?: number;
  spotChangePct?: number;
  changePct?: number;
  spotMove150Passed?: boolean;
  currentVwap: number;
  hvPct?: number;
  expiry?: {
    expiryDate: string;
    expiryLabel: string;
    expiryMonth: string;
    dteDays: number;
    rolledToNextExpiry: boolean;
    cycle: string;
  };
  entryPlan: EntryOptionPlan;
  optionCharts?: Record<OptionChartKey, OptionContractChart>;
  firstCandle: {
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  };
  first15mCandle?: {
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  } | null;
  bars15m?: IntradayBar[];
  candle1015: {
    found: boolean;
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    vwap: number;
    touchedVwap: boolean;
    anyPost1015TouchedVwap: boolean;
    vwapHitAt?: string | null;
    vwapHitTimes?: string[];
    triggerSource?: string | null;
  };
  vwapAngle: {
    at1015Deg: number;
    currentDeg: number;
    bestPost1015Deg: number;
    requiredDeg: number;
    passedAt1015: boolean;
  };
  pivots: FibonacciPivots;
  nearestPivot: {
    name: string;
    price: number;
    distancePct: number;
    isNear: boolean;
  };
  spotStopLoss: {
    level: number;
    brokenOnLastClose: boolean;
    ruleText: string;
  };
  targets: OptionTarget[];
  bars: IntradayBar[];
  sectorSummary: SectorSummary;
  sectorConfirmation: SectorConfirmation;
}

export interface BacktestTrade {
  date: string;
  symbol: string;
  mode: ScanMode;
  entryTime: string;
  entryPrice: number;
  vwapAtEntry: number;
  vwapAngleDeg: number;
  pivotRef: string;
  targetPrice: number;
  stopLossPrice?: number;
  target1Price?: number;
  target2Price?: number;
  target3Price?: number;
  tsl25Price?: number;
  exitTime: string;
  exitPrice: number;
  lotSize?: number;
  pnlPoints?: number;
  pnlPct: number;
  pnlValue?: number;
  exitReason: string;
}

export type BacktestStrategy = 'fno_scanner' | 'bearish_futures';

export interface BacktestPeriodSummary {
  month?: string;
  year?: string;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  returnPct: number;
  profitValue: number;
  lossValue: number;
  netPnlValue: number;
}

export interface BacktestResponse {
  strategy?: BacktestStrategy;
  mode: ScanMode;
  universeLabel: string;
  windowNote: string;
  requireVwapAngle: boolean;
  requireVwapTouch: boolean;
  requireVwapSl?: boolean;
  requireMove150?: boolean;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  totalReturnPct: number;
  avgWinPct: number;
  avgLossPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  totalProfitValue?: number;
  totalLossValue?: number;
  netPnlValue?: number;
  avgWinValue?: number;
  avgLossValue?: number;
  maxDrawdownValue?: number;
  monthlyBreakdown?: BacktestPeriodSummary[];
  yearlyBreakdown?: BacktestPeriodSummary[];
  durationMs: number;
  trades: BacktestTrade[];
}

export interface JournalEntry {
  id: string;
  createdAt: string;
  tradeDate: string;
  entryTime: string;
  symbol: string;
  optionContract: string;
  optionType: 'CE' | 'PE';
  bias: ScanMode;
  spotEntry: number | null;
  vwapRef: number | null;
  pivotRef: string;
  optionEntry: number;
  optionFirstLowSl: number | null;
  optionTarget: number | null;
  optionExit: number | null;
  qty: number;
  status: 'OPEN' | 'CLOSED';
  exitReason: string;
  notes: string;
}

export interface JournalPrefill {
  symbol: string;
  bias: ScanMode;
  spotEntry: number;
  vwapRef: number;
  pivotRef: string;
  optionContract?: string;
  optionType?: 'CE' | 'PE';
  optionEntry?: number;
  optionFirstLowSl?: number;
  optionTarget?: number;
  qty?: number;
}

export interface PythonSourceFile {
  name: string;
  path: string;
  content: string;
}

export type SourceScannerId = 'fno_scanner' | 'bearish_futures' | 'both';

export interface StockEntryAlertCard {
  symbol: string;
  displaySymbol: string;
  sector?: string;
  sectorConfirmation?: SectorConfirmation;
  optionsAvailable?: boolean;
  mode: ScanMode;
  sourceScanner?: SourceScannerId;
  sourceLabel?: string;
  spotLowBroken?: boolean;
  prevDailyLow?: number | null;
  spotLowBrokenAt?: string | null;
  first15mLow?: number | null;
  first15mHigh?: number | null;
  first15mLowBroken?: boolean;
  first15mLowBrokenAt?: string | null;
  optFirst15mHigh?: number | null;
  optFirst15mLow?: number | null;
  optFirst15mHighBroken?: boolean;
  optFirst15mHighBrokenAt?: string | null;
  first1hLow?: number | null;
  first1hLowBroken?: boolean;
  first1hLowBrokenAt?: string | null;
  optFirst1hHigh?: number | null;
  optFirst1hHighBroken?: boolean;
  optFirst1hHighBrokenAt?: string | null;
  entryReady?: boolean;
  entryTrigger?: 'BOTH_15M' | 'SPOT_15M_LOW' | 'OPT_15M_HIGH' | 'BOTH' | 'SPOT_1H_LOW' | 'OPT_1H_HIGH' | null;
  spotPlan?: BearishFuturesSpotPlan | null;
  signalSlot?: string;
  matchedSlots?: string[];
  nextWaitSlot?: string | null;
  triggerSource?: string | null;
  spotTriggerSource?: string | null;
  vwapHitAt?: string | null;
  vwapLastHitAt?: string | null;
  vwapHitTimes?: string[];
  spotVwapHitAt?: string | null;
  spotVwapHitTimes?: string[];
  sessionDate: string;
  spotClose: number;
  prevClose?: number;
  spotChangePct?: number;
  changePct?: number;
  spotMove150Passed?: boolean;
  spotVwap: number;
  contract: string;
  strikeKey: OptionChartKey;
  lotSize: number;
  expiryDate?: string;
  expiryLabel?: string;
  dteDays?: number;
  rolledToNextExpiry?: boolean;
  touchedVwap: boolean;
  touchedOptionVwapOnly?: boolean;
  touched1015Vwap: boolean;
  touchedCurrentVwap: boolean;
  anglePassed: boolean;
  vwapAngleDeg: number;
  optionAnglePassed?: boolean;
  optionAngleDeg?: number;
  optionAngle1015Deg?: number;
  optionBestAngleDeg?: number;
  distanceFromVwapPct?: number;
  onVwapNow?: boolean;
  optionBuyReady?: boolean;
  entryPremium: number;
  entryRule?: string;
  currentPremium: number;
  priceSource?: string;
  impliedVolPct?: number;
  supportPivot?: {
    label: string;
    price: number;
    distancePct: number;
  };
  firstCandleLow: number;
  riskPerUnit: number;
  capitalPerLot: number;
  stopLossValuePerLot: number;
  target1Label: string;
  target1Price: number;
  target1ProfitPerLot: number;
  target3Label: string;
  target3Price: number;
  target3ProfitPerLot: number;
  activeTsl?: OptionActiveTsl;
  targets: OptionFibTarget[];
}

export interface EntryAlertsBatchResponse {
  mode: ScanMode;
  evaluatedCount: number;
  triggeredCount: number;
  durationMs: number;
  alerts: StockEntryAlertCard[];
}

export type SwingUniverseId = 'mc_nse_52w' | 'all_cash' | 'focus_cash' | 'custom';
export type SwingHighScope = 'ath_or_52w' | 'ath_only';

export interface SwingKcBar {
  ts: number;
  date: string;
  hhmm: string;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  kcUpper: number | null;
  kcMiddle: number | null;
  kcLower: number | null;
}

export interface SwingEntryPlan {
  status: 'ACTIVE' | 'PENDING_NEXT_CANDLE' | 'WATCHING' | string;
  signalTime: string | null;
  signalClose: number | null;
  signalVolume: number | null;
  entryTime: string | null;
  entryPrice: number | null;
  stopLossPrice: number;
  slTouched: boolean;
  slBufferPct: number;
  riskPerShare: number | null;
  riskPct: number | null;
  pnlFromEntryPct: number | null;
}

export interface SwingStockMatch {
  symbol: string;
  displaySymbol: string;
  sector: string;
  sourceTag?: string;
  lastPrice: number;
  changePct: number;
  lastBarTime: string;
  highTag: 'All-Time High' | '52-Week High' | string;
  checksPassed: number;
  allPassed: boolean;
  swingPlan: SwingEntryPlan;
  weekly: {
    passed: boolean;
    pricePassed: boolean;
    volumePassed: boolean;
    close: number;
    high: number;
    athHigh: number;
    w52High: number;
    volume: number;
    priorHighestVolume: number;
    beatBarsCount: number;
    lookbackBars: number;
    volumeRatio: number;
  };
  daily: {
    passed: boolean;
    pricePassed: boolean;
    volumePassed: boolean;
    close: number;
    high: number;
    breakoutLevel: number;
    volume: number;
    priorHighestVolume: number;
    beatBarsCount: number;
    lookbackBars: number;
    volumeRatio: number;
  };
  hourly: {
    passed: boolean;
    noTouchAboveKc: boolean;
    volumePassed: boolean;
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    priorHighestVolume: number;
    beatBarsCount: number;
    lookbackBars: number;
    volumeRatio: number;
    kcUpper: number;
    kcMiddle: number;
    kcLower: number;
    aboveKcGapPct: number;
    bars: SwingKcBar[];
  };
}

export interface SwingScanResponse {
  scannedAt: string;
  universeId: SwingUniverseId;
  universeLabel: string;
  universeCount: number;
  excludedFnoCount: number;
  highScope: SwingHighScope;
  volLookback: number;
  includeNear: boolean;
  keltner: {
    length: number;
    multiplier: number;
  };
  marketStatus: 'LIVE' | 'CLOSED';
  lastTradingDate: string;
  lastTradingBarTime: string;
  matchedCount: number;
  strictCount: number;
  durationMs: number;
  results: SwingStockMatch[];
}

export type BearishFuturesUniverseId = 'all_futures' | 'nifty50_fno' | 'bank_fin_fno' | 'custom';

export interface BearishFuturesAtmPePlan {
  contract: string;
  strike: number;
  lotSize: number;
  expiryDate?: string;
  expiryLabel?: string;
  dteDays?: number;
  rolledToNextExpiry?: boolean;
  priceSource?: string;
  impliedVolPct?: number;
  entryPremium: number;
  entryRule?: string;
  currentPremium: number;
  firstCandleLowSl: number;
  capitalPerLot: number;
  stopLossValuePerLot: number;
  supportPivot?: {
    label: string;
    price: number;
    distancePct: number;
  };
  touchedOptionVwap?: boolean;
  target1Label: string;
  target1Price: number;
  target1ProfitPerLot: number;
  target3Label: string;
  target3Price: number;
  target3ProfitPerLot: number;
  activeTsl?: OptionActiveTsl;
  targets: OptionFibTarget[];
  pivotsBasis?: string;
}

export interface BearishFuturesSpotTarget {
  step: number;
  label: string;
  price: number;
  tslLabel: string;
  tslPrice: number;
  hit: boolean;
}

export interface BearishFuturesSpotPlan {
  entrySpot: number;
  slSpot: number;
  riskPerUnit: number;
  t1Spot: number;
  t2Spot: number;
  t3Spot: number;
  tsl25Spot: number;
  stoppedOut: boolean;
  targets: BearishFuturesSpotTarget[];
  activeTsl: OptionActiveTsl;
}

export interface BearishFuturesMatch {
  symbol: string;
  displaySymbol: string;
  sector: string;
  sectorConfirmation: SectorConfirmation;
  sessionDate?: string;
  lastPrice: number;
  prevClose: number;
  changePct: number;
  spotMove150Passed?: boolean;
  dailyLow: number;
  prevDailyLow: number;
  spotLowBroken: boolean;
  spotLowBrokenAt: string;
  first15mLow?: number | null;
  first15mHigh?: number | null;
  first15mLowBroken?: boolean;
  first15mLowBrokenAt?: string | null;
  optFirst15mHigh?: number | null;
  optFirst15mLow?: number | null;
  optFirst15mHighBroken?: boolean;
  optFirst15mHighBrokenAt?: string | null;
  first1hLow: number;
  first1hLowBroken: boolean;
  first1hLowBrokenAt: string | null;
  optFirst1hHigh?: number | null;
  optFirst1hHighBroken?: boolean;
  optFirst1hHighBrokenAt?: string | null;
  entryReady?: boolean;
  entryTrigger?: 'BOTH_15M' | 'SPOT_15M_LOW' | 'OPT_15M_HIGH' | 'BOTH' | 'SPOT_1H_LOW' | 'OPT_1H_HIGH' | null;
  entryTriggeredAt?: string | null;
  spotCloseBelowPrevLow: boolean;
  spotVwap?: number;
  vwapAngleDeg?: number;
  volume: number;
  dailyEma4: number;
  dailyEma7: number;
  weeklyEma4: number;
  weeklyEma7: number;
  lastBarTime: string;
  spotPlan?: BearishFuturesSpotPlan | null;
  spotStopLoss: {
    level: number;
    brokenOnLastClose: boolean;
    ruleText: string;
  };
  atmPe: BearishFuturesAtmPePlan;
}

export interface BearishFuturesResponse {
  scannedAt: string;
  universeId: BearishFuturesUniverseId;
  universeLabel: string;
  universeCount: number;
  minClose: number;
  minVolume: number;
  marketStatus: 'LIVE' | 'CLOSED';
  lastTradingDate: string;
  lastTradingBarTime: string;
  matchedCount: number;
  alertCount?: number;
  durationMs: number;
  sectorSummary: SectorSummary;
  results: BearishFuturesMatch[];
}

export type IndexColor = 'GREEN' | 'RED' | 'FLAT';

export type IndexDivergenceDirection =
  | 'NIFTY_GREEN_BN_RED'
  | 'NIFTY_RED_BN_GREEN'
  | 'BOTH_GREEN'
  | 'BOTH_RED'
  | 'FLAT';

export interface IndexSpotSnapshot {
  symbol: string;
  name: string;
  spotPrice: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  changePts: number;
  changePct: number;
  color: IndexColor;
  lastTickTime: string;
}

export interface IndexTickPoint {
  time: string;
  hhmm: string;
  niftyPrice: number;
  niftyOpen: number;
  niftyHigh: number;
  niftyLow: number;
  niftyChangePts: number;
  niftyChangePct: number;
  niftyColor: IndexColor;
  bankNiftyPrice: number;
  bankNiftyOpen: number;
  bankNiftyHigh: number;
  bankNiftyLow: number;
  bankNiftyChangePts: number;
  bankNiftyChangePct: number;
  bankNiftyColor: IndexColor;
  isDivergence: boolean;
  divergenceDirection: IndexDivergenceDirection;
  divergenceLabel: string;
  spreadPct: number;
}

export interface IndexDivergenceWindow {
  startTime: string;
  endTime: string;
  direction: IndexDivergenceDirection;
  label: string;
  tickCount: number;
  peakSpreadPct: number;
  peakSpreadTime: string;
  startNifty: number;
  endNifty: number;
  startNiftyPct: number;
  endNiftyPct: number;
  startBankNifty: number;
  endBankNifty: number;
  startBankNiftyPct: number;
  endBankNiftyPct: number;
}

export interface IndexDivergenceResponse {
  sessionDate: string;
  fetchedAt: string;
  fetchedIso: string;
  monitoringUntil: string;
  durationMs: number;
  marketStatus: 'LIVE' | 'CLOSED';
  lastTradingDate: string;
  lastTradingBarTime: string;
  todayIstDate: string;
  nifty: IndexSpotSnapshot;
  bankNifty: IndexSpotSnapshot;
  currentDivergence: {
    isDivergence: boolean;
    direction: IndexDivergenceDirection;
    label: string;
    spreadPct: number;
    asOfTime: string;
    activeWindowStart: string | null;
  };
  summary: {
    totalTicks: number;
    divergenceTicks: number;
    divergencePctOfSession: number;
    niftyGreenBnRedTicks: number;
    niftyRedBnGreenTicks: number;
    hasDivergenceToday: boolean;
    peakSpreadPct: number;
    peakSpreadTime: string;
    firstTickTime: string;
    lastTickTime: string;
  };
  divergenceWindows: IndexDivergenceWindow[];
  ticks: IndexTickPoint[];
}
