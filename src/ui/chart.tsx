import { useEffect, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { compact, day } from "../lib/format.ts";

export interface Series {
  name: string;
  /** Color slot, 1 to 6. It stays with the series when others are removed. */
  slot: number;
  values: (number | null)[];
}
export const MAX_SERIES = 6;

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function LineChart({ days, series, log = false, format = compact, axis: axisFormat = format, height = 340, label }: {
  days: string[];
  series: Series[];
  log?: boolean;
  format?: (n: number) => string;
  /** Shorter numbers for the axis, when the values need more digits. */
  axis?: (n: number) => string;
  height?: number;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ at: number; left: number; flip: boolean } | null>(null);

  useEffect(() => {
    setTip(null);
    const el = box.current!;
    const grid = { stroke: css("--line"), width: 1 };
    const axis = { stroke: css("--muted"), font: '12px "Rubik Variable", sans-serif', grid, ticks: { show: false } };
    const plot = new uPlot(
      {
        width: el.clientWidth,
        height,
        legend: { show: false },
        padding: [12, 22, 0, 0],
        tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), "Etc/UTC"),
        cursor: {
          y: false,
          points: { size: 8 },
          drag: { x: false, y: false },
          // The line stops at each day, so that it always marks the day that the box describes.
          move: (u, left, top) => (left < 0 ? [left, top] : [u.valToPos(u.data[0][u.posToIdx(left)]!, "x"), top]),
        },
        scales: { y: log ? { distr: 3 } : { range: (_, min, max) => (min === null ? [0, 1] : [0, (max || 1) * 1.08]) } },
        axes: [{ ...axis, grid: { show: false } }, { ...axis, size: 58, values: (_, ticks) => ticks.map((t) => (t === null ? "" : axisFormat(t))) }],
        series: [{}, ...series.map((s) => ({ stroke: css(`--series-${s.slot}`), width: 2, points: { show: days.length < 3 || (s.values.includes(null) && days.length <= 60) } }))],
        hooks: {
          setCursor: [
            (u) => {
              const { idx, left } = u.cursor;
              setTip(idx == null || left == null || left < 0 ? null : { at: idx, left: left + u.bbox.left / devicePixelRatio, flip: left > u.over.clientWidth / 2 });
            },
          ],
        },
      },
      // A log scale has no zero, so days with none of an item are left out.
      [days.map((d) => Date.parse(d) / 1000), ...series.map((s) => (log ? s.values.map((v) => v || null) : s.values))],
      el,
    );
    const watch = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height }));
    watch.observe(el);
    return () => {
      watch.disconnect();
      plot.destroy();
    };
  }, [days, series, log, height]);

  return (
    <div>
      {series.length > 1 && (
        <ul class="legend">
          {series.map((s) => (
            <li key={s.name}>
              <span class="swatch" style={{ background: `var(--series-${s.slot})` }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div class="chart" role="img" aria-label={label} style={{ height: `${height}px` }}>
        <div ref={box} />
        {tip && tip.at < days.length && (
          <div class="tip" style={tip.flip ? { right: `calc(100% - ${tip.left - 12}px)` } : { left: `${tip.left + 12}px` }}>
            <p>{day(days[tip.at]!)}</p>
            {series.map((s) => (
              <div key={s.name}>
                <span class="swatch" style={{ background: `var(--series-${s.slot})` }} />
                <b>{s.values[tip.at] == null ? "None" : format(s.values[tip.at]!)}</b>
                <span>{s.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
