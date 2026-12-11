import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import {
  SequenceAnalysis,
  STATE_ORDER,
  STATE_THEMES,
  formatNumber,
} from '../lib/analysis';

interface SequenceChartProps {
  analysis: SequenceAnalysis;
  highlightedRounds: number[] | null;
}

type ChartMode = 'bar' | 'line';
type ScaleMode = 'linear' | 'log';

const CHART_HEIGHT = 320;
const PADDING = { top: 24, right: 64, bottom: 38, left: 52 };

export const SequenceChart: React.FC<SequenceChartProps> = ({
  analysis,
  highlightedRounds,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('bar');
  const [scaleMode, setScaleMode] = useState<ScaleMode>('linear');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(960);

  const { values, states, thresholds, total } = analysis;

  const hasNegative = useMemo(() => values.some((v) => v < 0), [values]);
  const effectiveScale: ScaleMode = hasNegative ? 'linear' : scaleMode;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextWidth = Math.max(320, Math.floor(el.getBoundingClientRect().width));
      setContainerWidth(nextWidth);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const innerWidth = Math.max(100, containerWidth - PADDING.left - PADDING.right);
  const innerHeight = CHART_HEIGHT - PADDING.top - PADDING.bottom;

  const { yMin, yMax, mapY, yTicks } = useMemo(() => {
    if (values.length === 0) {
      return {
        yMin: 0,
        yMax: 5,
        mapY: () => PADDING.top + innerHeight,
        yTicks: [0, 1, 2, 3, 4, 5],
      };
    }

    const rawMin = Math.min(0, ...values);
    const rawMax = Math.max(...values, thresholds.highMin * 1.15);

    if (effectiveScale === 'log') {
      const transform = (v: number) => Math.log10(1 + Math.max(0, v));
      const tMax = transform(rawMax) * 1.08;
      const mapFn = (v: number) => {
        const ratio = tMax > 0 ? transform(v) / tMax : 0;
        return PADDING.top + innerHeight - ratio * innerHeight;
      };

      const candidateTicks = [0, 0.5, 1, 1.5, 2, 3, 5, 10, 20, 50, 100, 250, 500, 1000];
      const filtered = candidateTicks.filter((t) => t <= rawMax * 1.05);
      // Reduce tick density if too many
      const ticks =
        filtered.length > 6
          ? filtered.filter((_, idx) => idx === 0 || idx === filtered.length - 1 || idx % 2 === 0)
          : filtered;

      return { yMin: 0, yMax: rawMax, mapY: mapFn, yTicks: ticks };
    }

    const paddedMax = rawMax * 1.08;
    const paddedMin = rawMin < 0 ? rawMin * 1.08 : 0;
    const span = paddedMax - paddedMin || 1;

    const mapFn = (v: number) => {
      const ratio = (v - paddedMin) / span;
      return PADDING.top + innerHeight - ratio * innerHeight;
    };

    const tickCount = 5;
    const step = span / tickCount;
    const ticks = Array.from({ length: tickCount + 1 }, (_, i) => paddedMin + step * i);

    return { yMin: paddedMin, yMax: paddedMax, mapY: mapFn, yTicks: ticks };
  }, [values, thresholds.highMin, effectiveScale, innerHeight]);

  const xStep = total > 0 ? innerWidth / total : innerWidth;
  const getXCenter = (index: number) => PADDING.left + index * xStep + xStep / 2;
  const barWidth = Math.max(2, Math.min(26, xStep * 0.72));
  const baselineY = mapY(yMin < 0 ? 0 : yMin);

  const linePath = useMemo(() => {
    if (values.length === 0) return '';
    return values
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${getXCenter(i).toFixed(2)} ${mapY(v).toFixed(2)}`)
      .join(' ');
  }, [values, xStep, mapY]);

  const xTicks = useMemo(() => {
    if (total === 0) return [];
    const maxLabels = Math.max(4, Math.floor(innerWidth / 76));
    if (total <= maxLabels) {
      return Array.from({ length: total }, (_, i) => i);
    }
    const stride = Math.ceil(total / maxLabels);
    const ticks: number[] = [];
    for (let i = 0; i < total; i += stride) {
      ticks.push(i);
    }
    if (ticks[ticks.length - 1] !== total - 1) {
      ticks.push(total - 1);
    }
    return ticks;
  }, [total, innerWidth]);

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (total === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - PADDING.left;
    if (x < 0 || x > innerWidth) {
      setHoveredIndex(null);
      return;
    }
    const idx = Math.min(total - 1, Math.max(0, Math.floor(x / xStep)));
    setHoveredIndex(idx);
  };

  const highlightSet = useMemo(
    () => (highlightedRounds ? new Set(highlightedRounds) : null),
    [highlightedRounds]
  );

  const lowLineY = mapY(thresholds.lowMax);
  const highLineY = mapY(thresholds.highMin);
  const showLowLine =
    thresholds.lowMax >= yMin && thresholds.lowMax <= yMax * 1.08;
  const showHighLine =
    thresholds.highMin >= yMin && thresholds.highMin <= yMax * 1.08;

  const hoveredValue = hoveredIndex !== null ? values[hoveredIndex] : null;
  const hoveredState = hoveredIndex !== null ? states[hoveredIndex] : null;
  const hoveredX = hoveredIndex !== null ? getXCenter(hoveredIndex) : 0;

  return (
    <section
      id="chart"
      aria-labelledby="chart-heading"
      className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-5"
    >
      {/* Chart Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="chart-heading" className="text-base font-semibold text-white">
            Sequence Timeline
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-300">
            {STATE_ORDER.map((state, idx) => {
              const rangeLabel =
                state === 'Low'
                  ? `< ${thresholds.lowMax}`
                  : state === 'High'
                    ? `> ${thresholds.highMin}`
                    : `${thresholds.lowMax}–${thresholds.highMin}`;
              return (
                <React.Fragment key={state}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-neutral-300">
                      ·
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-[2px] ${STATE_THEMES[state].barClass}`}
                      aria-hidden="true"
                    />
                    <span className="text-neutral-300">{state}</span>
                    <span className="font-mono text-neutral-300 tabular-nums">
                      ({rangeLabel})
                    </span>
                  </span>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Scale Toggle */}
          <div
            className="inline-flex items-center p-1 bg-black/85 border border-white/[0.15] rounded-lg"
            role="group"
            aria-label="Y-axis scale mode"
          >
            <button
              type="button"
              onClick={() => setScaleMode('linear')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                effectiveScale === 'linear'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Linear
            </button>
            <button
              type="button"
              onClick={() => setScaleMode('log')}
              disabled={hasNegative}
              title={hasNegative ? 'Log scale requires non-negative values' : 'Compress high spikes for readability'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                effectiveScale === 'log'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Log Scale
            </button>
          </div>

          {/* Chart Type Toggle */}
          <div
            className="inline-flex items-center p-1 bg-black/85 border border-white/[0.15] rounded-lg"
            role="group"
            aria-label="Chart visualization type"
          >
            <button
              type="button"
              onClick={() => setChartMode('bar')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                chartMode === 'bar'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              Bars
            </button>
            <button
              type="button"
              onClick={() => setChartMode('line')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                chartMode === 'line'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              Line
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Chart Viewport */}
      <div ref={containerRef} className="relative w-full select-none">
        {total === 0 ? (
          <div className="h-[320px] flex items-center justify-center text-sm text-neutral-300 border border-dashed border-white/[0.15] rounded-lg">
            Paste numbers above and click Analyze Sequence to visualize the timeline.
          </div>
        ) : (
          <>
            <svg
              width={containerWidth}
              height={CHART_HEIGHT}
              viewBox={`0 0 ${containerWidth} ${CHART_HEIGHT}`}
              onMouseMove={handlePointerMove}
              onMouseLeave={() => setHoveredIndex(null)}
              role="img"
              aria-label={`Sequence ${chartMode} chart of ${total} historical values`}
              className="block w-full overflow-visible"
            >
              {/* Horizontal Grid Lines & Y-Axis Labels */}
              {yTicks.map((tick, idx) => {
                const y = mapY(tick);
                return (
                  <g key={`y-${idx}`}>
                    <line
                      x1={PADDING.left}
                      x2={containerWidth - PADDING.right}
                      y1={y}
                      y2={y}
                      stroke="rgba(255,255,255,0.06)"
                      strokeWidth={1}
                    />
                    <text
                      x={PADDING.left - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-neutral-400 font-mono text-[11px] tabular-nums"
                    >
                      {tick >= 100 ? Math.round(tick) : formatNumber(tick, tick % 1 === 0 ? 0 : 1)}
                    </text>
                  </g>
                );
              })}

              {/* Threshold Guide Lines */}
              {showLowLine && (
                <g>
                  <line
                    x1={PADDING.left}
                    x2={containerWidth - PADDING.right}
                    y1={lowLineY}
                    y2={lowLineY}
                    stroke="#A3A3A3"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={containerWidth - PADDING.right + 8}
                    y={lowLineY + 3.5}
                    className="fill-red-400/90 font-mono text-[10px] tabular-nums"
                  >
                    {thresholds.lowMax}
                  </text>
                </g>
              )}

              {showHighLine && (
                <g>
                  <line
                    x1={PADDING.left}
                    x2={containerWidth - PADDING.right}
                    y1={highLineY}
                    y2={highLineY}
                    stroke="#EF4444"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={containerWidth - PADDING.right + 8}
                    y={highLineY + 3.5}
                    className="fill-red-400/90 font-mono text-[10px] tabular-nums"
                  >
                    {thresholds.highMin}
                  </text>
                </g>
              )}

              {/* Hover Vertical Crosshair */}
              {hoveredIndex !== null && (
                <line
                  x1={hoveredX}
                  x2={hoveredX}
                  y1={PADDING.top}
                  y2={PADDING.top + innerHeight}
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth={1}
                />
              )}

              {/* Data Series: Bar Mode */}
              {chartMode === 'bar' &&
                values.map((val, idx) => {
                  const state = states[idx];
                  const theme = STATE_THEMES[state];
                  const x = getXCenter(idx) - barWidth / 2;
                  const yVal = mapY(val);
                  const rectY = Math.min(yVal, baselineY);
                  const rectHeight = Math.max(2, Math.abs(baselineY - yVal));
                  const isHovered = hoveredIndex === idx;
                  const isHighlighted = highlightSet?.has(idx + 1) ?? false;
                  const isDimmed =
                    (highlightSet !== null && !isHighlighted) ||
                    (hoveredIndex !== null && !isHovered && highlightSet === null);

                  return (
                    <rect
                      key={idx}
                      x={x}
                      y={rectY}
                      width={barWidth}
                      height={rectHeight}
                      rx={Math.min(3, barWidth / 2)}
                      fill={theme.hex}
                      fillOpacity={
                        isHovered || isHighlighted ? 1 : isDimmed ? 0.42 : 0.85
                      }
                      stroke={isHovered || isHighlighted ? '#FFFFFF' : 'none'}
                      strokeWidth={isHovered || isHighlighted ? 1 : 0}
                    />
                  );
                })}

              {/* Data Series: Line Mode */}
              {chartMode === 'line' && (
                <g>
                  <path
                    d={linePath}
                    fill="none"
                    stroke="rgba(255,255,255,0.35)"
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {values.map((val, idx) => {
                    const state = states[idx];
                    const theme = STATE_THEMES[state];
                    const cx = getXCenter(idx);
                    const cy = mapY(val);
                    const isHovered = hoveredIndex === idx;
                    const isHighlighted = highlightSet?.has(idx + 1) ?? false;
                    const baseRadius = total > 120 ? 2.2 : total > 60 ? 3 : 4;
                    const r = isHovered ? baseRadius + 2.5 : isHighlighted ? baseRadius + 1.8 : baseRadius;

                    return (
                      <circle
                        key={idx}
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={theme.hex}
                        fillOpacity={
                          highlightSet && !isHighlighted ? 0.3 : 1
                        }
                        stroke={isHovered || isHighlighted ? '#FFFFFF' : '#000000'}
                        strokeWidth={isHovered || isHighlighted ? 1.75 : 1.25}
                      />
                    );
                  })}
                </g>
              )}

              {/* X-Axis Labels */}
              {xTicks.map((idx) => (
                <text
                  key={`x-${idx}`}
                  x={getXCenter(idx)}
                  y={CHART_HEIGHT - 12}
                  textAnchor="middle"
                  className="fill-neutral-400 font-mono text-[11px] tabular-nums"
                >
                  #{idx + 1}
                </text>
              ))}
            </svg>

            {/* Floating Hover Tooltip */}
            {hoveredIndex !== null && hoveredValue !== null && hoveredState !== null && (
              <div
                style={{
                  left:
                    hoveredX > containerWidth * 0.65
                      ? `${Math.max(12, hoveredX - 186)}px`
                      : `${Math.min(containerWidth - 188, hoveredX + 14)}px`,
                  top: '16px',
                }}
                className="pointer-events-none absolute z-10 w-44 bg-black/95 border border-white/[0.14] rounded-lg px-3 py-2.5 shadow-xl"
              >
                <div className="flex items-center justify-between text-[11px] text-neutral-300 font-mono tabular-nums">
                  <span>Round #{hoveredIndex + 1}</span>
                  <span>of {total}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-semibold text-white tabular-nums">
                    {formatNumber(hoveredValue)}
                  </span>
                  <span
                    className={`text-xs font-semibold ${STATE_THEMES[hoveredState].textClass}`}
                  >
                    {hoveredState}
                  </span>
                </div>
                {hoveredIndex < total - 1 && (
                  <div className="mt-1.5 pt-1.5 border-t border-white/[0.15] flex items-center justify-between text-[11px] text-neutral-300 font-mono tabular-nums">
                    <span>Next (#{hoveredIndex + 2})</span>
                    <span className={STATE_THEMES[states[hoveredIndex + 1]].textClass}>
                      {formatNumber(values[hoveredIndex + 1])} {states[hoveredIndex + 1]}
                    </span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
