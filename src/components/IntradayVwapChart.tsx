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
}

export function IntradayVwapChart({
  title,
  subtitle,
  bars,
  pivots,
  markers,
}: IntradayVwapChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!bars || bars.length < 2) {
    return (
      <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm p-6 text-sm text-slate-600">
        1-Hour session candles unavailable for {title}.
      </div>
    );
  }

  const width = 780;
  const height = 330;
  const padLeft = 62;
  const padRight = 84;
  const padTop = 28;
  const padBottom = 32;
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
  const yMin = rawMin - span * 0.07;
  const yMax = rawMax + span * 0.07;

  const xForIndex = (i: number) =>
    padLeft + ((i + 0.5) / Math.max(1, bars.length)) * plotW;

  const yForPrice = (p: number) =>
    padTop + ((yMax - p) / (yMax - yMin)) * plotH;

  const vwapPath = bars
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xForIndex(i).toFixed(1)} ${yForPrice(b.vwap).toFixed(1)}`)
    .join(' ');

  const candleW = Math.max(16, Math.min(38, plotW / bars.length - 14));
  const priceTicks = [yMax, (yMax + yMin) / 2, yMin];

  const idx1015 = bars.findIndex((b) => b.hhmm === '10:15');
  const activeBar = hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : bars[bars.length - 1];
  const bar1015 = idx1015 >= 0 ? bars[idx1015] : bars[bars.length - 1];

  return (
    <div className="border border-slate-300/90 bg-white rounded-lg shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
          <span className="text-slate-900">
            C: <span className="font-semibold">₹{activeBar.close.toFixed(2)}</span>
          </span>
          <span className="text-blue-700 font-semibold">
            VWAP: ₹{activeBar.vwap.toFixed(2)}
          </span>
          <span
            className={`font-semibold ${
              Math.abs(bar1015.vwapAngleDeg ?? 0) >= 45 ? 'text-green-700' : 'text-slate-600'
            }`}
          >
            10:15 Angle: {bar1015.vwapAngleDeg >= 0 ? '+' : ''}
            {bar1015.vwapAngleDeg.toFixed(1)}°
          </span>
        </div>
      </div>

      <div className="px-5 pb-4">

      <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-[11px] font-mono tabular-nums text-slate-500">
        <span>
          {hoverIdx !== null ? `Candle ${activeBar.hhmm}` : `Latest ${activeBar.hhmm}`}
          {' · '}O ₹{activeBar.open.toFixed(2)}
          {' · '}H ₹{activeBar.high.toFixed(2)}
          {' · '}L ₹{activeBar.low.toFixed(2)}
          {' · '}C ₹{activeBar.close.toFixed(2)}
        </span>
        <span className="text-slate-400">Hover candle to inspect OHLC</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label={title}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {priceTicks.map((tick, idx) => {
          const y = yForPrice(tick);
          return (
            <g key={idx}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#F1F5F9" />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          );
        })}

        {idx1015 >= 0 && (
          <g>
            <rect
              x={xForIndex(idx1015) - candleW * 0.85}
              y={padTop}
              width={candleW * 1.7}
              height={plotH}
              fill="#DBEAFE"
              opacity="0.45"
            />
            <text
              x={xForIndex(idx1015)}
              y={padTop - 8}
              textAnchor="middle"
              className="fill-blue-700 text-[10px] font-mono font-semibold"
            >
              10:15 1H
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

          return (
            <g
              key={b.ts}
              onMouseEnter={() => setHoverIdx(i)}
              className="cursor-crosshair"
            >
              {hoverIdx === i && (
                <rect
                  x={cx - colW / 2}
                  y={padTop}
                  width={colW}
                  height={plotH}
                  fill="#0F172A"
                  opacity="0.04"
                />
              )}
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
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                className={`text-[10px] font-mono ${
                  b.hhmm === '10:15' ? 'fill-blue-700 font-semibold' : 'fill-slate-500'
                }`}
              >
                {b.hhmm}
              </text>
            </g>
          );
        })}

        <path d={vwapPath} fill="none" stroke="#2563EB" strokeWidth="2.3" />
      </svg>
      </div>
    </div>
  );
}
