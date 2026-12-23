import React, { useRef, useState } from 'react';
import type { LogVolume } from '../types/cups';
import { LOG_SERIES } from '../utils/logSeries';

interface LogVolumeChartProps {
  volume: LogVolume;
  /** Zooms the page into one bar's stretch of time, in Unix seconds. */
  onPick: (from: number, to: number) => void;
}

const SERIES = LOG_SERIES;

const plural = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

/**
 * How much was logged over the period, by level, as lnav, Grafana and Kibana
 * show it: it answers "when?" at a glance, and a click on a bar zooms in.
 */
export const LogVolumeChart: React.FC<LogVolumeChartProps> = ({ volume, onPick }) => {
  const [hover, setHover] = useState<number | null>(null);
  // The chart is one tab stop: Tab reaches this bar (the newest at first),
  // and the arrow keys, Home and End move between bars.
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const barRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const start = Date.parse(volume.start);
  const stepMs = volume.step_seconds * 1000;
  const bars = volume.errors.map((errors, i) => ({
    errors,
    warnings: volume.warnings[i] ?? 0,
    other: volume.other[i] ?? 0,
    from: start + i * stepMs,
  }));
  const max = Math.max(1, ...bars.map((b) => b.errors + b.warnings + b.other));
  const spansDays = bars.length * stepMs > 36 * 3_600_000;

  const formatTime = (ms: number, withDay: boolean) =>
    new Date(ms).toLocaleString(undefined, withDay
      ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
      : { hour: '2-digit', minute: '2-digit' });
  const describe = (i: number) => {
    const b = bars[i];
    const sameDay = new Date(b.from).toDateString() === new Date(b.from + stepMs).toDateString();
    const when = `${formatTime(b.from, true)} – ${formatTime(b.from + stepMs, !sameDay)}`;
    // "info and other": the grey that the level filter's Info dot names also
    // holds debug and any other level.
    return { when, counts: `${plural(b.errors, 'error')} · ${plural(b.warnings, 'warning')} · ${b.other.toLocaleString()} info and other` };
  };

  // A zoom swaps in fewer bars under a still mouse: forget a hover past the end.
  const hovered = hover !== null && hover < bars.length ? describe(hover) : null;
  const tabStop = focusIndex !== null && focusIndex < bars.length ? focusIndex : bars.length - 1;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next =
      e.key === 'ArrowLeft' ? tabStop - 1
      : e.key === 'ArrowRight' ? tabStop + 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? bars.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(bars.length - 1, next));
    setFocusIndex(i);
    barRefs.current[i]?.focus();
  };
  return (
    // No title, legend or hint of its own: the level filter above names the
    // colours, and the tooltip says a click zooms in.
    <div>
      <div className="relative">
        {/* The tooltip sits above the bar it describes, kept inside the chart. */}
        {hovered && hover !== null && hover < bars.length && (
          <div
            role="status"
            className="absolute bottom-full mb-1 z-10 px-2 py-1 rounded-md bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs whitespace-nowrap shadow-md pointer-events-none"
            style={{
              left: `${((hover + 0.5) / bars.length) * 100}%`,
              transform: `translateX(${hover < bars.length / 4 ? '0' : hover > (bars.length * 3) / 4 ? '-100%' : '-50%'})`,
            }}
          >
            <div className="font-semibold">{hovered.when}</div>
            <div>{hovered.counts}</div>
            <div className="text-slate-300 dark:text-slate-600">Click to zoom in</div>
          </div>
        )}
        <div
          role="group"
          aria-label="Matching lines over time. Use the arrow keys to move between bars."
          className="flex items-end gap-[2px] h-16 border-b border-slate-300 dark:border-slate-600"
          onMouseLeave={() => setHover(null)}
          onKeyDown={onKeyDown}
        >
          {bars.map((b, i) => {
            const d = describe(i);
            return (
              <button
                key={b.from}
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                type="button"
                tabIndex={i === tabStop ? 0 : -1}
                onClick={() => onPick(b.from / 1000, (b.from + stepMs) / 1000)}
                onMouseEnter={() => setHover(i)}
                onFocus={() => {
                  setHover(i);
                  setFocusIndex(i);
                }}
                onBlur={() => setHover(null)}
                aria-label={`${d.when}: ${d.counts}. Zoom in.`}
                // The whole column is the target, not just the coloured part.
                className={`flex-1 h-full flex flex-col-reverse justify-start gap-[2px] cursor-pointer rounded-t-sm ${hover === i ? 'bg-slate-100 dark:bg-slate-700/60' : ''}`}
              >
                {SERIES.map((s) => {
                  const n = b[s.key];
                  if (n === 0) return null;
                  return (
                    <span
                      key={s.key}
                      className={`block w-full first:rounded-none last:rounded-t-sm ${s.className}`}
                      style={{ height: `${(n / max) * 100}%`, minHeight: 2 }}
                    />
                  );
                })}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex justify-between mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        <span>{formatTime(start, spansDays)}</span>
        <span>{formatTime(start + bars.length * stepMs, spansDays)}</span>
      </div>
    </div>
  );
};
