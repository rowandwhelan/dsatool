import type { Counts } from "../src/lib/types.ts";

export interface LogRow {
  time: number;
  zone: string;
  serv: number;
  item: number;
  count: number;
  src: string;
  dst: string;
}

/** Everything that moved between two ships in one meeting. `a` is always less than `b`. */
export interface Exchange {
  time: number;
  zone: string;
  serv: number;
  a: string;
  b: string;
  /** Items that went from a to b, and from b to a. */
  ab: Counts;
  ba: Counts;
  /** True when the items were shot out of the source ship, not given. */
  loot: boolean;
}

export interface DayActivity {
  exchanges: Exchange[];
  /** Items each ship picked up from bots and the world. */
  farmed: Record<string, Counts>;
}

/** Movements between the same two ships that are this close together belong to one meeting. */
const GAP_SECONDS = 300;
const SHIP = /^\{([0-9A-F]+)\}( hurt)?$/i;

const add = (to: Counts, item: number, n: number) => (to[item] = (to[item] ?? 0) + n);

export function readDay(rows: LogRow[]): DayActivity {
  const meetings = new Map<string, { row: LogRow; from: string }[]>();
  const farmed: Record<string, Counts> = {};
  for (const row of rows) {
    const dst = SHIP.exec(row.dst)?.[1];
    if (!dst) continue;
    const src = SHIP.exec(row.src);
    if (!src) {
      add((farmed[dst] ??= {}), row.item, row.count);
      continue;
    }
    const from = src[1]!;
    if (from === dst) continue;
    const [a, b] = from < dst ? [from, dst] : [dst, from];
    // A ship that was shot is a separate event from a deal between the same two ships.
    const pair = src[2] ? `${from}>${dst}` : `${a}|${b}`;
    const key = `${pair}:${row.serv}:${row.zone}`;
    let list = meetings.get(key);
    if (!list) meetings.set(key, (list = []));
    list.push({ row, from });
  }

  const exchanges: Exchange[] = [];
  for (const [key, list] of meetings) {
    list.sort((x, y) => x.row.time - y.row.time);
    const [a, b] = key.split(":", 1)[0]!.split(/[|>]/).sort() as [string, string];
    let current: Exchange | null = null;
    let last = 0;
    for (const { row, from } of list) {
      if (!current || row.time - last > GAP_SECONDS) {
        current = { time: Math.round(row.time), zone: row.zone, serv: row.serv, a, b, ab: {}, ba: {}, loot: key.includes(">") };
        exchanges.push(current);
      }
      add(from === a ? current.ab : current.ba, row.item, row.count);
      last = row.time;
    }
  }
  return { exchanges, farmed };
}
