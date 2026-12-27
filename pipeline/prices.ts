import type { Exchange } from "./exchanges.ts";
import { canCraft, materials } from "../src/lib/blueprint.ts";
import { FLUX } from "../src/lib/value.ts";
import type { Counts, Item } from "../src/lib/types.ts";

/**
 * Finds flux prices from trades between ships.
 *
 * The log shows which items moved between two ships, but not why. A two-way exchange can be a
 * trade, or a player who moves things between their own ships, or a gift with a token in return.
 * So each exchange is treated as one of two things:
 *
 * - A trade. Both sides are worth about the same.
 * - Something else. The two sides can be far apart.
 *
 * The solver repeats two steps until they settle. It works out how likely each exchange is to be a
 * trade at the current prices, then moves the prices to balance the likely trades. It also learns
 * how often each group of exchanges is a trade, for example between ships that often send items one
 * way. An item that nobody sells for flux still gets a price when trades connect it to flux.
 *
 * Players agree on round prices, such as 24 flux for a Machine Cannon, and an average falls between
 * them. So in the last step, each trade says what an item was worth in it, and the price is the
 * median of those values. Recent trades count more there, so prices follow the market.
 *
 * An item that can be crafted counts as worth its materials. It does not affect the price of those
 * materials, because players often hand over a cheap crafted item as a token for a large gift.
 */

export { FLUX };
/** Server index 1 is the Ephemeral realm. It is wiped monthly and its prices are not tracked. */
const PERSISTENT_REALM = 0;
const MARKET = "Freeport";
const MAX_KINDS = 4;
/** After this many days a trade counts half as much: to find the trades, and to set the price. */
const HALF_LIFE = { find: 45, price: 14 };
/** The price from the first step counts as this many recent trades. It decides for items that are rarely sold. */
const PRIOR_TRADES = 1;
/**
 * How much a trade without flux counts, next to a sale for flux. In tests against later trades, flux
 * sales alone were as good for items that have them, and barter at full weight could go far wrong for
 * new items. Barter is there for the items that are rarely sold for flux.
 */
const BARTER_WEIGHT = 0.25;
/** A busy shop must not set a price alone, so each ship counts as at most this many trades for an item. */
const MAX_SHIP_WEIGHT = 10;
const MIN_TRADERS = 5;
const MIN_SHOPS = 3;
const MAX_SPREAD = 2.5;
/** Limits for the spread of the log ratio, for trades and for other exchanges. */
const NOISE = { start: 1, least: 0.12, most: 0.35 };
const OTHER = { start: 3, least: 1.5 };

type Side = [item: number, count: number][];
export interface Trade {
  source: Exchange;
  pair: string;
  time: number;
  a: Side;
  b: Side;
  /** Materials of the crafted items on each side. They add value but do not affect prices. */
  craftedA: Side;
  craftedB: Side;
  /** Days before the date of the prices. */
  age: number;
  /** Lower than 1 when one ship has many trades of the same item. */
  weight: number;
  /** Exchanges in one group are equally likely to be trades before the prices are known. */
  group: string;
  direct: boolean;
}
export interface Solution {
  /** Natural log of each price. */
  prices: Map<number, number>;
  /** Share of exchanges in each group that are trades. */
  share: Map<string, number>;
  noise: number;
  other: number;
}
export interface Estimate {
  id: number;
  flux: number;
  low: number;
  high: number;
  traders: number;
  trades: number;
  direct: number;
}

const pairKey = (e: Exchange) => `${e.a}|${e.b}`;
const kinds = (c: Counts) => Object.keys(c).length;
const twoWay = (e: Exchange) => kinds(e.ab) > 0 && kinds(e.ba) > 0;
export const isBarter = (e: Exchange) => !e.loot && twoWay(e) && !Object.keys(e.ab).some((id) => id in e.ba);

/** Counts every exchange in the market where both ships gave something. */
export const countTwoWay = (exchanges: Exchange[]) => exchanges.filter((e) => e.serv === PERSISTENT_REALM && e.zone === MARKET && !e.loot && twoWay(e)).length;

export function findTrades(exchanges: Exchange[], now: number, items: Map<number, Item>): Trade[] {
  const oneWay = new Map<string, number>();
  for (const e of exchanges) {
    if (e.serv !== PERSISTENT_REALM || e.loot || twoWay(e)) continue;
    oneWay.set(pairKey(e), (oneWay.get(pairKey(e)) ?? 0) + 1);
  }

  const trades: Trade[] = [];
  const perShip = new Map<string, number>();
  const shipItems = (t: Trade) => t.pair.split("|").flatMap((ship) => [...t.a, ...t.b].filter(([id]) => id !== FLUX).map(([id]) => `${ship}:${id}`));
  for (const e of exchanges) {
    if (e.serv !== PERSISTENT_REALM || e.zone !== MARKET || !isBarter(e)) continue;
    const [na, nb] = [kinds(e.ab), kinds(e.ba)];
    if (na > MAX_KINDS || nb > MAX_KINDS) continue;
    const list = (c: Counts): Side => Object.entries(c).map(([id, n]) => [Number(id), n]);
    const crafted = (c: Counts) => list(materials(Object.fromEntries(Object.entries(c).filter(([id]) => canCraft(items.get(Number(id))))), items, false));
    const found = (c: Counts) => list(c).filter(([id]) => !canCraft(items.get(id)));
    const [a, b] = [found(e.ab), found(e.ba)];
    const pair = pairKey(e);
    const gifts = oneWay.get(pair) ?? 0;
    const paysFlux = (na === 1 && FLUX in e.ab) || (nb === 1 && FLUX in e.ba);
    trades.push({
      source: e,
      pair,
      time: e.time,
      a,
      b,
      craftedA: crafted(e.ab),
      craftedB: crafted(e.ba),
      age: (now - e.time) / 86_400,
      weight: 1,
      group: [gifts === 0 ? "none" : gifts <= 2 ? "few" : "many", na === 1 && nb === 1 ? "one" : Math.min(na, nb) === 1 ? "mixed" : "bundle", paysFlux ? "flux" : "goods", ...([...a, ...b].some(([id]) => id !== FLUX) ? [] : ["crafted"])].join(" "),
      direct: na === 1 && nb === 1 && paysFlux,
    });
    for (const key of shipItems(trades.at(-1)!)) perShip.set(key, (perShip.get(key) ?? 0) + 1);
  }
  for (const t of trades) t.weight = Math.min(1, ...shipItems(t).map((key) => MAX_SHIP_WEIGHT / perShip.get(key)!));
  return trades;
}

const allItems = (t: Trade) => [...t.a, ...t.b, ...t.craftedA, ...t.craftedB].map(([id]) => id);

/** Keeps only trades whose items are all linked to flux by a chain of trades. */
function linkedToFlux(trades: Trade[]): Trade[] {
  const near = new Map<number, Set<number>>();
  for (const t of trades) {
    if (!t.a.length || !t.b.length) continue;
    const ids = [...t.a, ...t.b].map(([id]) => id);
    for (const id of ids) {
      if (!near.has(id)) near.set(id, new Set());
      for (const other of ids) near.get(id)!.add(other);
    }
  }
  const seen = new Set([FLUX]);
  const queue = [FLUX];
  while (queue.length) for (const id of near.get(queue.pop()!) ?? []) if (!seen.has(id)) seen.add(id), queue.push(id);
  return trades.filter((t) => allItems(t).every((id) => seen.has(id)));
}

/** Solves A x = b in place for a symmetric positive definite matrix. */
function solveSystem(A: Float64Array, b: Float64Array, n: number) {
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < j; k++) {
      const f = A[j * n + k]!;
      if (f !== 0) for (let i = j; i < n; i++) A[i * n + j]! -= A[i * n + k]! * f;
    }
    const d = Math.sqrt(A[j * n + j]!);
    for (let i = j; i < n; i++) A[i * n + j]! /= d;
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) b[i]! -= A[i * n + k]! * b[k]!;
    b[i]! /= A[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i]! -= A[k * n + i]! * b[k]!;
    b[i]! /= A[i * n + i]!;
  }
}

const value = (side: Side, prices: Map<number, number>) => side.reduce((sum, [id, n]) => sum + n * Math.exp(prices.get(id)!), 0);

/** How far an exchange is from balanced, as a log ratio. Null when an item has no price. */
export function imbalance(t: Trade, prices: Map<number, number>): number | null {
  if (!allItems(t).every((id) => prices.has(id))) return null;
  return Math.log((value(t.a, prices) + value(t.craftedA, prices)) / (value(t.b, prices) + value(t.craftedB, prices)));
}

const bell = (r: number, spread: number) => Math.exp(-0.5 * (r / spread) ** 2) / spread;
function chance(r: number, share: number, noise: number, other: number) {
  const trade = share * bell(r, noise);
  return trade / (trade + (1 - share) * bell(r, other) + 1e-300);
}
/** How likely an exchange is to be a trade, 0 to 1. */
export function tradeChance(t: Trade, s: Solution): number | null {
  const r = imbalance(t, s.prices);
  return r === null ? null : chance(r, s.share.get(t.group) ?? 0, s.noise, s.other);
}

function balance(input: Trade[]): Solution {
  const trades = linkedToFlux(input);
  const ids = [FLUX, ...new Set(trades.flatMap(allItems).filter((id) => id !== FLUX))];
  const at = new Map(ids.map((id, i) => [id, i]));
  const groups = [...new Set(trades.map((t) => t.group))];
  const n = ids.length;
  const logs = new Float64Array(n);
  const flat = new Float64Array(n).fill(1);

  // Flat arrays, because this runs many times. Entry signs: +1 for side a and -1 for side b.
  const entries = trades.map((t) => {
    const list = [
      ...t.a.map(([id, c]) => [at.get(id)!, c, 1, 1]), ...t.craftedA.map(([id, c]) => [at.get(id)!, c, 1, 0]),
      ...t.b.map(([id, c]) => [at.get(id)!, c, -1, 1]), ...t.craftedB.map(([id, c]) => [at.get(id)!, c, -1, 0]),
    ] as [number, number, number, number][];
    return { item: list.map((e) => e[0]), count: list.map((e) => e[1]), sign: list.map((e) => e[2]), votes: list.map((e) => e[3] === 1 && e[0] !== 0), weight: t.weight * 0.5 ** (t.age / HALF_LIFE.find), group: groups.indexOf(t.group) };
  });
  type Entry = (typeof entries)[number];
  const sides = [0, 0];
  const ratio = (e: Entry) => {
    sides[0] = sides[1] = 0;
    for (let i = 0; i < e.item.length; i++) sides[e.sign[i]! > 0 ? 0 : 1]! += e.count[i]! * flat[e.item[i]!]!;
    return Math.log(sides[0]! / sides[1]!);
  };

  const A = new Float64Array(n * n);
  const g = new Float64Array(n);
  const step = (set: Entry[], influence: (r: number, e: Entry) => number, ridge: number) => {
    A.fill(0);
    g.fill(0);
    for (const e of set) {
      const r = ratio(e);
      const w = e.weight * influence(r, e);
      if (w < 1e-6) continue;
      const slope = e.item.map((it, i) => (e.votes[i] ? (e.sign[i]! * e.count[i]! * flat[it]!) / sides[e.sign[i]! > 0 ? 0 : 1]! : 0));
      for (let i = 0; i < slope.length; i++) {
        if (slope[i] === 0) continue;
        g[e.item[i]!]! -= w * r * slope[i]!;
        for (let j = 0; j < slope.length; j++) A[e.item[i]! * n + e.item[j]!]! += w * slope[i]! * slope[j]!;
      }
    }
    for (let i = 0; i < n; i++) A[i * n + i]! += ridge;
    solveSystem(A, g, n);
    let largest = 0;
    for (let i = 1; i < n; i++) {
      const move = Math.max(-2, Math.min(2, g[i]!));
      logs[i]! += move;
      flat[i] = Math.exp(logs[i]!);
      largest = Math.max(largest, Math.abs(move));
    }
    return largest;
  };

  // One-for-one swaps have a single best answer from any starting point, so they set the start.
  const simple = entries.filter((_, i) => trades[i]!.a.length === 1 && trades[i]!.b.length === 1 && !trades[i]!.craftedA.length && !trades[i]!.craftedB.length);
  for (let i = 0; i < 60; i++) if (step(simple, (r) => 1 / Math.max(Math.abs(r), 0.02), 1e-6) < 1e-3) break;

  const share = groups.map(() => 0.4);
  let noise = NOISE.start;
  let other = OTHER.start;
  for (let round = 0; round < 40; round++) {
    const moved = step(entries, (r, e) => chance(r, share[e.group]!, noise, other), 1e-4);
    const likely = groups.map(() => 0.8);
    const all = groups.map(() => 2);
    const near = [0, 1e-9];
    const far = [0, 1e-9];
    for (const e of entries) {
      const r = ratio(e);
      const c = chance(r, share[e.group]!, noise, other);
      likely[e.group]! += e.weight * c;
      all[e.group]! += e.weight;
      near[0]! += e.weight * c * r * r;
      near[1]! += e.weight * c;
      far[0]! += e.weight * (1 - c) * r * r;
      far[1]! += e.weight * (1 - c);
    }
    for (let i = 0; i < groups.length; i++) share[i] = likely[i]! / all[i]!;
    other = Math.max(OTHER.least, Math.sqrt(far[0]! / far[1]!));
    // Narrow slowly. A tight limit at the start would lock onto whichever swaps happened to fit first.
    const next = Math.max(noise * 0.8, Math.min(NOISE.most, Math.max(NOISE.least, Math.sqrt(near[0]! / near[1]!))));
    const settled = Math.abs(next - noise) < 1e-3 && moved < 1e-3;
    noise = next;
    if (settled) break;
  }
  return { prices: new Map(ids.map((id, i) => [id, logs[i]!])), share: new Map(groups.map((name, i) => [name, share[i]!])), noise, other };
}

type Point = [value: number, weight: number];
function weightedQuantile(points: Point[], q: number): number {
  points.sort((x, y) => x[0] - y[0]);
  const goal = q * points.reduce((sum, [, w]) => sum + w, 0);
  let sum = 0;
  for (const [value, w] of points) if ((sum += w) >= goal) return value;
  return points.at(-1)![0];
}

/** Each place where an item is on one side of an exchange. */
interface Use {
  t: Trade;
  own: number;
  count: number;
}
function findUses(trades: Trade[], prices: Map<number, number>): Map<number, Use[]> {
  const uses = new Map<number, Use[]>();
  for (const t of trades) {
    if (!allItems(t).every((id) => prices.has(id))) continue;
    [t.a, t.b].forEach((side, own) => {
      for (const [id, count] of side) {
        if (id === FLUX) continue;
        if (!uses.has(id)) uses.set(id, []);
        uses.get(id)!.push({ t, own, count });
      }
    });
  }
  return uses;
}

/** What one item was worth in an exchange, if both sides were equal. Null when it was a small part of its side. */
function impliedValue({ t, own, count }: Use, id: number, prices: Map<number, number>): { value: number; part: number } | null {
  const sides = [value(t.a, prices) + value(t.craftedA, prices), value(t.b, prices) + value(t.craftedB, prices)];
  const mine = count * Math.exp(prices.get(id)!);
  const rest = sides[own]! - mine;
  const left = sides[1 - own]! - rest;
  const part = mine / sides[own]!;
  return left <= 0 || part < 0.5 ? null : { value: Math.log(left / count), part };
}
const recency = (t: Trade) => 0.5 ** (t.age / HALF_LIFE.price);

export function solve(trades: Trade[]): Solution {
  const first = balance(trades);
  const prices = new Map(first.prices);
  const current: Solution = { ...first, prices };
  const uses = findUses(trades, prices);
  // Each price depends on the others, so repeat until they agree.
  for (let round = 0; round < 6; round++) {
    let moved = 0;
    for (const [id, list] of uses) {
      const points: Point[] = [[first.prices.get(id)!, PRIOR_TRADES]];
      for (const use of list) {
        const implied = impliedValue(use, id, prices);
        if (!implied) continue;
        // Most sales for flux alone are real, and a median can ignore the rest. Barter must look like a trade.
        const real = use.t.direct ? first.share.get(use.t.group)! : BARTER_WEIGHT * tradeChance(use.t, current)!;
        points.push([implied.value, use.t.weight * real * implied.part * recency(use.t)]);
      }
      const next = weightedQuantile(points, 0.5);
      moved = Math.max(moved, Math.abs(next - prices.get(id)!));
      prices.set(id, next);
    }
    if (moved < 0.005) break;
  }
  return current;
}

function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Finds the busier of the two ships, because one shop sets the price of all its trades. */
function shops(trades: Trade[]): (t: Trade) => string {
  const busy = new Map<string, number>();
  for (const t of trades) for (const ship of t.pair.split("|")) busy.set(ship, (busy.get(ship) ?? 0) + 1);
  return (t) => t.pair.split("|").reduce((x, y) => (busy.get(x)! >= busy.get(y)! ? x : y));
}
const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;

export function estimate(trades: Trade[], resamples = 60) {
  const best = solve(trades);
  const random = randomFrom(1);
  const shop = shops(trades);
  const groups = [...Map.groupBy(trades, shop).values()];
  const samples = new Map<number, number[]>();
  for (let i = 0; i < resamples; i++) {
    const draw = Array.from({ length: groups.length }, () => groups[Math.floor(random() * groups.length)]!).flat();
    for (const [id, p] of solve(draw).prices) {
      if (!samples.has(id)) samples.set(id, []);
      samples.get(id)!.push(p);
    }
  }

  const prices: Estimate[] = [];
  const thin: { id: number; traders: number }[] = [];
  const uses = findUses(trades, best.prices);
  for (const [id, p] of best.prices) {
    if (id === FLUX) continue;
    const points: Point[] = [];
    const pairs = new Set<string>();
    const sellers = new Set<string>();
    const buyers = new Set<string>();
    let direct = 0;
    for (const use of uses.get(id) ?? []) {
      const implied = impliedValue(use, id, best.prices);
      const likely = tradeChance(use.t, best)!;
      if (!implied || likely < 0.5) continue;
      points.push([implied.value, use.t.weight * likely * implied.part * recency(use.t) * (use.t.direct ? 1 : BARTER_WEIGHT)]);
      pairs.add(use.t.pair);
      const { a, b } = use.t.source;
      sellers.add(use.own === 0 ? a : b);
      buyers.add(use.own === 0 ? b : a);
      if (use.t.direct) direct++;
    }
    // How far the price moves when other players happen to be in the data.
    const spread = samples.get(id)?.sort((x, y) => x - y) ?? [];
    const steady = spread.length >= resamples * 0.9 && quantile(spread, 0.9) - quantile(spread, 0.1) <= Math.log(MAX_SPREAD);
    if (steady && pairs.size >= MIN_TRADERS && Math.min(sellers.size, buyers.size) >= MIN_SHOPS) {
      const [low, high] = [weightedQuantile(points, 0.25), weightedQuantile(points, 0.75)];
      prices.push({ id, flux: Math.exp(p), low: Math.exp(Math.min(p, low)), high: Math.exp(Math.max(p, high)), traders: pairs.size, trades: points.length, direct });
    } else thin.push({ id, traders: pairs.size });
  }
  const found = trades.filter((t) => (tradeChance(t, best) ?? 0) >= 0.5).length;
  return { prices, thin, solution: best, trades: found };
}

const median = (values: number[]) => {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2;
};

/** Compare saved prices with independent flux sales in the next two weeks.
 * Select dates before examining sales. Each pair gets one vote per item in each period.
 */
export function pastError(exchanges: Exchange[], now: number, items: Map<number, Item>, history: Record<string, Counts>, periods = 8) {
  const errors: number[] = [];
  const span = 14 * 86_400;
  let end = now;
  let tested = 0;
  for (const day of Object.keys(history).sort().reverse()) {
    const start = Date.parse(day) / 1000;
    if (start + span > end) continue;
    if (tested++ >= periods) break;
    end = start;
    const sales = new Map<number, Map<string, number[]>>();
    const next = exchanges.filter((e) => e.time >= start && e.time < start + span);
    for (const t of findTrades(next, start + span, items)) {
      if (!t.direct || !t.group.startsWith("none ") || t.craftedA.length || t.craftedB.length) continue;
      const [item, paid] = t.a[0]![0] === FLUX ? [t.b[0]!, t.a[0]!] : [t.a[0]!, t.b[0]!];
      if (!sales.has(item[0])) sales.set(item[0], new Map());
      const pairs = sales.get(item[0])!;
      if (!pairs.has(t.pair)) pairs.set(t.pair, []);
      pairs.get(t.pair)!.push(paid[1] / item[1]);
    }
    for (const [id, paid] of sales) {
      const price = history[day]![id];
      if (paid.size < 4 || price === undefined) continue;
      const actual = median([...paid.values()].map(median));
      errors.push(Math.abs(price - actual) / actual);
    }
  }
  return { cases: errors.length, typical: errors.length ? median(errors) : null };
}
