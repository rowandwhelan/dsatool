import type { Exchange } from "./exchanges.ts";
import { canCraft, materials } from "../src/lib/blueprint.ts";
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
 * An item that can be crafted counts as worth its materials. It does not affect the price of those
 * materials, because players often hand over a cheap crafted item as a token for a large gift.
 */

export const FLUX = 5;
/** Server index 1 is the Ephemeral realm. It is wiped monthly and its prices are not tracked. */
const PERSISTENT_REALM = 0;
const MARKET = "Freeport";
const MAX_KINDS = 4;
const HALF_LIFE_DAYS = 45;
/** One pair of regular customers must not outvote everybody else. */
const MAX_PAIR_WEIGHT = 3;
const MIN_TRADERS = 5;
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

export function findTrades(exchanges: Exchange[], now: number, items: Map<number, Item>): Trade[] {
  const oneWay = new Map<string, number>();
  for (const e of exchanges) if (!e.loot && !twoWay(e)) oneWay.set(pairKey(e), (oneWay.get(pairKey(e)) ?? 0) + 1);

  const trades: Trade[] = [];
  const perPair = new Map<string, number>();
  for (const e of exchanges) {
    if (e.serv !== PERSISTENT_REALM || e.zone !== MARKET || !isBarter(e)) continue;
    const [na, nb] = [kinds(e.ab), kinds(e.ba)];
    if (na > MAX_KINDS || nb > MAX_KINDS) continue;
    const list = (c: Counts): Side => Object.entries(c).map(([id, n]) => [Number(id), n]);
    const crafted = (c: Counts) => list(materials(Object.fromEntries(Object.entries(c).filter(([id]) => canCraft(items.get(Number(id))))), items, false));
    const found = (c: Counts) => list(c).filter(([id]) => !canCraft(items.get(id)));
    const [a, b] = [found(e.ab), found(e.ba)];
    if (![...a, ...b].some(([id]) => id !== FLUX)) continue;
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
      weight: 0.5 ** ((now - e.time) / 86_400 / HALF_LIFE_DAYS),
      group: [gifts === 0 ? "none" : gifts <= 2 ? "few" : "many", na === 1 && nb === 1 ? "one" : Math.min(na, nb) === 1 ? "mixed" : "bundle", paysFlux ? "flux" : "goods"].join(" "),
      direct: na === 1 && nb === 1 && paysFlux,
    });
    perPair.set(pair, (perPair.get(pair) ?? 0) + 1);
  }
  for (const t of trades) t.weight *= Math.min(1, MAX_PAIR_WEIGHT / perPair.get(t.pair)!);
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

export function solve(input: Trade[]): Solution {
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
    return { item: list.map((e) => e[0]), count: list.map((e) => e[1]), sign: list.map((e) => e[2]), votes: list.map((e) => e[3] === 1 && e[0] !== 0), weight: t.weight, group: groups.indexOf(t.group) };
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

function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const byPair = (trades: Trade[]) => [...Map.groupBy(trades, (t) => t.pair).values()];
const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;

export function estimate(trades: Trade[], resamples = 60) {
  const best = solve(trades);
  const random = randomFrom(1);
  const groups = byPair(trades);
  const samples = new Map<number, number[]>();
  for (let i = 0; i < resamples; i++) {
    const draw = Array.from({ length: groups.length }, () => groups[Math.floor(random() * groups.length)]!).flat();
    for (const [id, p] of solve(draw).prices) {
      if (!samples.has(id)) samples.set(id, []);
      samples.get(id)!.push(p);
    }
  }

  const support = new Map<number, { traders: Set<string>; trades: number; direct: number }>();
  let found = 0;
  for (const t of trades) {
    if ((tradeChance(t, best) ?? 0) < 0.5) continue;
    found++;
    for (const [side, crafted] of [[t.a, t.craftedA], [t.b, t.craftedB]] as const) {
      const total = value(side, best.prices) + value(crafted, best.prices);
      for (const [id, c] of side) {
        // An item that is a small part of a bundle says little about its own price.
        if ((c * Math.exp(best.prices.get(id)!)) / total < 0.25) continue;
        if (!support.has(id)) support.set(id, { traders: new Set(), trades: 0, direct: 0 });
        const s = support.get(id)!;
        s.traders.add(t.pair);
        s.trades++;
        if (t.direct && id !== FLUX) s.direct++;
      }
    }
  }

  const prices: Estimate[] = [];
  const thin: { id: number; traders: number }[] = [];
  for (const [id, p] of best.prices) {
    if (id === FLUX) continue;
    const s = support.get(id);
    const spread = samples.get(id)?.sort((x, y) => x - y) ?? [];
    const low = Math.exp(Math.min(p, quantile(spread, 0.1) ?? -Infinity));
    const high = Math.exp(Math.max(p, quantile(spread, 0.9) ?? Infinity));
    if (s && s.traders.size >= MIN_TRADERS && spread.length >= resamples * 0.9 && high / low <= MAX_SPREAD) {
      prices.push({ id, flux: Math.exp(p), low, high, traders: s.traders.size, trades: s.trades, direct: s.direct });
    } else thin.push({ id, traders: s?.traders.size ?? 0 });
  }
  return { prices, thin, solution: best, exchanges: trades.length, trades: found };
}

/** Splits the ship pairs into two random halves, prices each half alone, and compares the results. */
export function halvesDiffer(trades: Trade[], ids: number[], repeats = 5): number {
  const random = randomFrom(3);
  const gaps: number[] = [];
  for (let i = 0; i < repeats; i++) {
    const halves: [Trade[], Trade[]] = [[], []];
    for (const group of byPair(trades)) halves[random() < 0.5 ? 0 : 1].push(...group);
    const [x, y] = halves.map((h) => solve(h).prices) as [Map<number, number>, Map<number, number>];
    for (const id of ids) if (x.has(id) && y.has(id)) gaps.push(Math.abs(x.get(id)! - y.get(id)!));
  }
  return Math.exp(quantile(gaps.sort((a, b) => a - b), 0.5)) - 1;
}
