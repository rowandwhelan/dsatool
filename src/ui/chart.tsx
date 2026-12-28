import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import x from "lucide-static/icons/x.svg?raw";
import { compact, count, day } from "../lib/format.ts";
import { Icon } from "./parts.tsx";
import "./chart.css";

export interface Series {
  name: string;
  slot: number;
  values: (number | null)[];
}
export const MAX_SERIES = 6;
function css(name: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error("Missing chart color " + name);
  return value;
}
const color = (slot: number) => css(`--series-${slot}`);
/** Rounds the top of a scale up to a gridline, so that no line runs past the last label. */
function ceiling(max: number) {
  if (!(max > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * unit >= max / 4)! * unit;
  return Math.ceil(max / step - 1e-9) * step;
}
const dateFormat = (months: boolean) =>
  new Intl.DateTimeFormat("en-US", { month: "short", ...(months ? { year: "2-digit" } : { day: "numeric" }), timeZone: "UTC" });

export function LineChart({
  days,
  series,
  log = false,
  format = count,
  axis = compact,
  height = 252,
  label,
  remove,
  clear,
  fit = false,
  readout,
  dailyBars = false,
}: {
  days: string[];
  series: Series[];
  log?: boolean;
  format?: (n: number) => string;
  axis?: (n: number) => string;
  height?: number;
  label: string;
  remove?: (slot: number) => void;
  clear?: () => void;
  fit?: boolean;
  dailyBars?: boolean;
  readout?: (at: number) => ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const instance = useRef<uPlot | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const at = Math.min(index ?? days.length - 1, days.length - 1);
  const drawable = series.some((s) => s.values.some((n) => n !== null && (!log || n > 0)));
  useLayoutEffect(() => {
    setIndex(null);
    const el = box.current;
    if (!el || !drawable) return;
    const bars = dailyBars && days.length > 1 && days.length <= 90;
    const column = document.createElement("div");
    column.className = "active-column";
    const positions: { left: number; top: number; width: number; height: number }[] = [];
    const highlight = (plot: uPlot) => {
      const i = plot.cursor.left != null && plot.cursor.left >= 0 ? plot.cursor.idx : null;
      setIndex(i ?? null);
      if (!bars) return;
      const box = positions[i ?? days.length - 1];
      if (!box) return;
      const scale = plot.bbox.width / plot.over.clientWidth;
      Object.assign(column.style, {
        left: (box.left - plot.bbox.left) / scale + "px",
        top: (box.top - plot.bbox.top) / scale + "px",
        width: box.width / scale + "px",
        height: box.height / scale + "px",
      });
    };
    const grid = { stroke: css("--line"), width: 1, dash: [3, 4] };
    const style = { stroke: css("--muted"), font: '12px "Inter Variable", sans-serif', grid, ticks: { show: false } };
    const dates = dateFormat(days.length > 365);
    // Anchor the first and last dates even when automatic month ticks would
    // leave just one date on a narrow plot. Choose intermediate observations.
    const ticks = (u: uPlot) => {
      const x = u.data[0];
      if (x.length < 2) return Array.from(x);
      const intervals = Math.max(1, Math.min(x.length - 1, Math.floor((u.width - 84) / 96)));
      return Array.from({ length: intervals + 1 }, (_, i) => x[Math.round((i * (x.length - 1)) / intervals)]!);
    };
    const plot = new uPlot(
      {
        width: el.clientWidth,
        height,
        legend: { show: false },
        padding: [12, bars ? 20 : 28, 0, 0],
        tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), "Etc/UTC"),
        cursor: {
          y: false,
          x: !bars,
          points: { size: 9, show: !bars },
          drag: { x: false, y: false },
          lock: false,
          move: (u, left, top) => (left < 0 ? [left, top] : [u.valToPos(u.data[0][u.posToIdx(left)]!, "x"), top]),
        },
        scales: {
          x: bars ? { range: (_, min, max) => [min - 43200, max + 43200] } : {},
          y: log ? { distr: 3 } : fit ? {} : { range: (_, __, max) => [0, ceiling(max)] },
        },
        axes: [
          {
            ...style,
            grid: { show: false },
            splits: ticks,
            size: 32,
            gap: 10,
            values: (_, ticks) => ticks.map((t) => (t == null ? "" : dates.format(t * 1000))),
          },
          {
            ...style,
            space: bars ? 32 : 42,
            size: bars ? 46 : 56,
            gap: 9,
            values: (_, ticks) => ticks.map((t) => (t == null ? "" : axis(t))),
          },
        ],
        series: [
          {},
          ...series.map((s) => ({
            stroke: color(s.slot),
            paths: bars
              ? uPlot.paths.bars!({
                  size: [0.74, 48],
                  radius: [0.12, 0],
                  each: (_, __, idx, left, top, width, height) => {
                    positions[idx] = { left, top, width, height };
                  },
                })
              : undefined,
            width: bars ? 0 : series.length === 1 ? 2.25 : 2,
            fill: bars ? css("--column") : series.length === 1 ? color(s.slot) + "17" : undefined,
            points: { show: !bars && (days.length < 3 || (s.values.includes(null) && days.length <= 60)), size: 5 },
          })),
        ],
        hooks: { setCursor: [highlight], draw: bars ? [highlight] : [] },
      },
      [days.map((d) => Date.parse(d) / 1000), ...series.map((s) => (log ? s.values.map((v) => v || null) : s.values))],
      el,
    );
    if (bars) plot.over.appendChild(column);
    instance.current = plot;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth !== plot.width) plot.setSize({ width: el.clientWidth, height });
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      plot.destroy();
      instance.current = null;
    };
  }, [days, series, log, height, fit, drawable, axis, dailyBars]);

  const point = (left: number) => {
    const p = instance.current;
    if (p) p.setCursor({ left: Math.max(0, Math.min(left, p.over.clientWidth)), top: height / 2 });
  };
  const value = (s: Series) => (s.values[at] == null ? "No data" : format(s.values[at]!));
  return (
    <div class={dailyBars ? "plot activity-plot" : "plot"}>
      {readout ? (
        readout(at)
      ) : (
        <div class="readout">
          <time>{at >= 0 && day(days[at]!)}</time>
          {series.map((s) => (
            <div key={s.slot} class="trace">
              <i class="swatch" style={{ background: `var(--series-${s.slot})` }} />
              <span>{s.name}</span>
              <b>{value(s)}</b>
              {remove && (
                <button aria-label={`Remove ${s.name}`} onClick={() => remove(s.slot)}>
                  <Icon svg={x} />
                </button>
              )}
            </div>
          ))}
          {clear && series.length > 1 && (
            <button class="clear" onClick={clear}>
              Clear all
            </button>
          )}
        </div>
      )}
      {drawable ? (
        <div
          class="chart"
          tabIndex={0}
          role="slider"
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={at + 1}
          aria-valuetext={day(days[at]!) + ", " + series.map((s) => s.name + " " + value(s)).join(", ")}
          ref={box}
          style={{ height }}
          onPointerDown={(e) => {
            const p = instance.current;
            if (p) point(e.clientX - p.over.getBoundingClientRect().left);
          }}
          onPointerMove={(e) => {
            const p = instance.current;
            if (p && e.pointerType !== "mouse") point(e.clientX - p.over.getBoundingClientRect().left);
          }}
          onKeyDown={(e) => {
            const p = instance.current;
            if (!p) return;
            const next = (
              {
                Home: 0,
                End: days.length - 1,
                ArrowLeft: at - 1,
                ArrowRight: at + 1,
                ArrowUp: at + 1,
                ArrowDown: at - 1,
              } as Record<string, number>
            )[e.key];
            if (next === undefined) return;
            e.preventDefault();
            point(p.valToPos(p.data[0][Math.min(days.length - 1, Math.max(0, next))]!, "x"));
          }}
        />
      ) : (
        <p class="muted">
          {log ? "No positive values to plot. Turn off log scale to see zeros." : "No observations in this period."}
        </p>
      )}
    </div>
  );
}

export function Spark({ values }: { values: (number | null)[] }) {
  const valid = values.filter((v) => v !== null);
  if (valid.length < 2) return <span class="muted">No trend</span>;
  const lo = Math.min(...valid),
    hi = Math.max(...valid);
  const path = values
    .map((v, i) =>
      v === null
        ? ""
        : `${values[i - 1] == null ? "M" : "L"}${(i * 94) / (values.length - 1)} ${hi === lo ? 14 : 25 - (22 * (v - lo)) / (hi - lo)}`,
    )
    .join(" ");
  const last = values.at(-1);
  return (
    <svg class="spark" viewBox="-1 0 98 28" aria-hidden="true">
      <path d={path} stroke="currentColor" stroke-width="1.65" fill="none" stroke-linejoin="round" />
      {last != null && <circle cx={94} cy={hi === lo ? 14 : 25 - (22 * (last - lo)) / (hi - lo)} r={2.2} fill="currentColor" />}
    </svg>
  );
}
