import { useState } from 'react';
import type { FibonacciPivots, IntradayBar } from '../types/scanner';

interface ChartLevelMarker {
  label: string;
  price: number;
  color: string;
  dashed?: boolean;
}

interface IntradayVwapChartProps {
  title: string;
  subtitle: string;
  bars: IntradayBar[];
  pivots?: FibonacciPivots;
  markers?: ChartLevelMarker[];
  optionMode?: boolean;
  isBearishSpot?: boolean;
  highlightHhmm?: string;
  highlightLabel?: string;
  timeframeLabel?: string;
}

export function IntradayVwapChart({
  title,
  subtitle,
  bars,
  pivots,
  markers,
  optionMode = false,
  isBearishSpot = false,
  highlightHhmm = '10:15',
  highlightLabel = '10:15 1H',
  timeframeLabel = '1-Hour',
}: IntradayVwapChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!bars || bars.length < 2) {
    return (
      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-6 text-sm text-slate-600 dark:text-slate-400">
        {timeframeLabel} session candles unavailable for {title}.
      </div>
    );
  }

  const width = 780;
  const height = 340;
  const padLeft = 62;
  const padRight = 92;
  const padTop = 30;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const barPrices = bars.flatMap((b) => [b.high, b.low, b.vwap]);
  const barMin = Math.min(...barPrices);
  const barMax = Math.max(...barPrices);
  const margin = (barMax - barMin || 1) * 0.25;

  const activeMarkers: ChartLevelMarker[] = markers
    ? markers
    : pivots
    ? [
        { label: 'R2', price: pivots.r2, color: '#94A3B8', dashed: true },
        { label: 'R1', price: pivots.r1, color: '#64748B', dashed: true },
        { label: 'PP', price: pivots.pp, color: '#D97706', dashed: true },
        { label: 'S1', price: pivots.s1, color: '#64748B', dashed: true },
        { label: 'S2', price: pivots.s2, color: '#94A3B8', dashed: true },
      ].filter((p) => p.price >= barMin - margin * 2.5 && p.price <= barMax + margin * 2.5)
    : [];

  const allVals = [...barPrices, ...activeMarkers.map((p) => p.price)];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const span = rawMax - rawMin || 1;
  const yMin = rawMin - span * 0.08;
  const yMax = rawMax + span * 0.08;

  const xForIndex = (i: number) =>
    padLeft + ((i + 0.5) / Math.max(1, bars.length)) * plotW;

  const yForPrice = (p: number) =>
    padTop + ((yMax - p) / (yMax - yMin)) * plotH;

  const meets45 = (deg: number) =>
    optionMode || !isBearishSpot ? deg >= 45 : deg <= -45;

  const isDense = bars.length > 12;
  const candleW = Math.max(isDense ? 7 : 18, Math.min(38, plotW / bars.length - (isDense ? 4 : 14)));
  const priceTicks = [yMax, (yMax + yMin) / 2, yMin];

  const idxHighlight = bars.findIndex((b) => b.hhmm === highlightHhmm);
  const activeBar = hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : bars[bars.length - 1];
  const barHighlight = idxHighlight >= 0 ? bars[idxHighlight] : bars[bars.length - 1];
  const activeAngle = activeBar.vwapAngleDeg ?? 0;
  const activeAngleOk = meets45(activeAngle);
  const barHighlightOk = meets45(barHighlight.vwapAngleDeg ?? 0);

  return (
    <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80">
        <div className="min-w-0">
          <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{title}</h3>
          <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11px] sm:text-xs font-mono tabular-nums">
          <span className="text-slate-900 dark:text-slate-100">
            C: <span className="font-semibold">₹{activeBar.close.toFixed(2)}</span>
          </span>
          <span className="text-blue-700 dark:text-blue-400 font-semibold">
            VWAP: ₹{activeBar.vwap.toFixed(2)}
          </span>
          <span
            className={`font-semibold ${
              activeAngleOk ? 'text-green-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {activeBar.hhmm} Angle: {activeAngle >= 0 ? '+' : ''}
            {activeAngle.toFixed(1)}° {activeAngleOk ? '(≥45° MET)' : '(Needs 45°)'}
          </span>
          {activeBar.hhmm !== barHighlight.hhmm && (
            <span
              className={`font-semibold ${
                barHighlightOk ? 'text-green-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {highlightHhmm}: {barHighlight.vwapAngleDeg >= 0 ? '+' : ''}
              {barHighlight.vwapAngleDeg.toFixed(1)}°
            </span>
          )}
        </div>
      </div>

      <div className="px-2.5 sm:px-5 pb-3.5 sm:pb-4">
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 py-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
          <span>
            {hoverIdx !== null ? `Candle ${activeBar.hhmm}` : `Latest ${activeBar.hhmm}`}
            {' · '}O ₹{activeBar.open.toFixed(2)}
            {' · '}H ₹{activeBar.high.toFixed(2)}
            {' · '}L ₹{activeBar.low.toFixed(2)}
            {' · '}C ₹{activeBar.close.toFixed(2)}
          </span>
          <span className="text-slate-400 dark:text-slate-500 font-sans text-[10px] sm:text-[11px]">
            Tap candle · Green VWAP = {isBearishSpot && !optionMode ? '≤ -45°' : '≥ +45°'}
          </span>
        </div>

        <div className="w-full overflow-x-auto -mx-0.5 px-0.5">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full min-w-[440px] sm:min-w-0 h-auto block select-none"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {priceTicks.map((tick, idx) => {
              const y = yForPrice(tick);
              return (
                <g key={idx}>
                  <line x1={padLeft} x2={width - padRight} y1={y} y2={y} className="stroke-slate-100 dark:stroke-slate-800" />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {tick.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {idxHighlight >= 0 && (
              <g>
                <rect
                  x={xForIndex(idxHighlight) - Math.max(candleW * 0.85, 8)}
                  y={padTop}
                  width={Math.max(candleW * 1.7, 16)}
                  height={plotH}
                  className="fill-blue-100/50 dark:fill-blue-900/30"
                />
                <text
                  x={xForIndex(idxHighlight)}
                  y={padTop - 10}
                  textAnchor="middle"
                  className="fill-blue-700 dark:fill-blue-400 text-[10px] font-mono font-semibold"
                >
                  {highlightLabel}
                </text>
              </g>
            )}

            {activeMarkers.map((p) => {
              const y = yForPrice(p.price);
              return (
                <g key={`${p.label}-${p.price}`}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke={p.color}
                    strokeWidth="1.4"
                    strokeDasharray={p.dashed === false ? undefined : '4 3'}
                  />
                  <text
                    x={width - padRight + 6}
                    y={y + 3}
                    className="text-[10px] font-mono tabular-nums font-semibold"
                    fill={p.color}
                  >
                    {p.label} {p.price.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {bars.map((b, i) => {
              const cx = xForIndex(i);
              const yHigh = yForPrice(b.high);
              const yLow = yForPrice(b.low);
              const yOpen = yForPrice(b.open);
              const yClose = yForPrice(b.close);
              const isUp = b.close >= b.open;
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(2.5, Math.abs(yClose - yOpen));
              const color = isUp ? '#16A34A' : '#DC2626';
              const colW = plotW / bars.length;
              const showXLabel =
                !isDense ||
                b.hhmm === highlightHhmm ||
                b.hhmm.endsWith(':15') ||
                i === bars.length - 1;

              return (
                <g
                  key={b.ts}
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => setHoverIdx((prev) => (prev === i ? null : i))}
                  className="cursor-pointer"
                >
                  <rect
                    x={cx - colW / 2}
                    y={padTop}
                    width={colW}
                    height={plotH}
                    className={hoverIdx === i ? 'fill-slate-900/5 dark:fill-white/5' : 'fill-transparent'}
                  />
                  <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.7" />
                  <rect
                    x={cx - candleW / 2}
                    y={bodyTop}
                    width={candleW}
                    height={bodyH}
                    rx="1.5"
                    fill={color}
                    opacity="0.9"
                  />
                  {showXLabel && (
                    <text
                      x={cx}
                      y={height - 10}
                      textAnchor="middle"
                      className={`text-[10px] font-mono ${
                        b.hhmm === highlightHhmm ? 'fill-blue-700 dark:fill-blue-400 font-semibold' : 'fill-slate-500 dark:fill-slate-400'
                      }`}
                    >
                      {b.hhmm}
                    </text>
                  )}
                </g>
              );
            })}

            {/* VWAP segments: bright emerald when >=45 deg angle met, blue otherwise */}
            {bars.map((b, i) => {
              if (i === 0) return null;
              const prev = bars[i - 1];
              const slope45 = meets45(b.vwapAngleDeg ?? 0);
              return (
                <line
                  key={`vwap-seg-${b.ts}`}
                  x1={xForIndex(i - 1)}
                  y1={yForPrice(prev.vwap)}
                  x2={xForIndex(i)}
                  y2={yForPrice(b.vwap)}
                  stroke={slope45 ? '#22C55E' : '#3B82F6'}
                  strokeWidth={slope45 ? '3.2' : '2.3'}
                  strokeLinecap="round"
                />
              );
            })}

            {/* 45° VWAP Node Highlights */}
            {bars.map((b, i) => {
              if (i === 0 || !meets45(b.vwapAngleDeg ?? 0)) return null;
              const cx = xForIndex(i);
              const cy = yForPrice(b.vwap);
              return (
                <g key={`vwap-node-${b.ts}`}>
                  <circle cx={cx} cy={cy} r="4" fill="#22C55E" className="stroke-white dark:stroke-slate-900" strokeWidth="1.5" />
                  <text
                    x={cx}
                    y={Math.max(padTop + 10, cy - 8)}
                    textAnchor="middle"
                    className="fill-green-700 dark:fill-emerald-400 text-[9px] font-mono font-bold"
                  >
                    {b.vwapAngleDeg >= 0 ? '+' : ''}
                    {b.vwapAngleDeg.toFixed(0)}°
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
