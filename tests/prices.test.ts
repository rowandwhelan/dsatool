import { describe, expect, it } from "vitest";
import { readDay, type Exchange, type LogRow } from "../pipeline/exchanges.ts";
import {
  FLUX,
  countTwoWay,
  estimate,
  findTrades as find,
  pastError,
  solve as solveAll,
  tradeChance,
} from "../pipeline/prices.ts";
import type { Item } from "../src/lib/types.ts";

const NOW = 1_800_000_000;
const item = (id: number, recipe?: Item["recipe"]): [number, Item] => [
  id,
  { id, name: `${id}`, desc: "", icon: "", cell: 0, rarity: 0, stack: 1, recipe },
];
const ITEMS = new Map([
  item(1),
  item(5),
  item(123),
  item(226),
  item(256),
  item(305),
  item(240, { count: 1, time: 10, input: [{ id: 1, count: 8 }], fabs: ["Engineering"] }),
]);
const findTrades = (e: Exchange[], now: number) => find(e, now, ITEMS);
const solve = (t: ReturnType<typeof find>) => solveAll(t).prices;
const deal = (
  a: string,
  b: string,
  ab: Record<number, number>,
  ba: Record<number, number>,
  more: Partial<Exchange> = {},
): Exchange => ({
  time: NOW - 3600,
  zone: "Freeport",
  serv: 0,
  a,
  b,
  ab,
  ba,
  loot: false,
  ...more,
});
/** Prices that the solver must find again: iron 0.04, core 0.5, cannon 2.5. */
const TRUE: Record<number, number> = { 1: 0.04, 5: 1, 123: 0.5, 226: 2.5 };

function market(count: number, seed = 7): Exchange[] {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // Cannons are never sold for flux here. Only the chain cannon - core - iron - flux gives their price.
  const links = [
    [1, 5],
    [1, 123],
    [123, 226],
  ] as const;
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = links[i % 3]!;
    const worth = 20 + rand() * 200;
    const noise = Math.exp((rand() - 0.5) * 0.4);
    return deal(
      `A${i}`,
      `B${i}`,
      { [x]: Math.round((worth / TRUE[x]!) * noise) },
      { [y]: Math.max(1, Math.round(worth / TRUE[y]!)) },
    );
  });
}
const price = (m: Map<number, number>, id: number) => Math.exp(m.get(id)!);

describe("reading the log", () => {
  const row = (time: number, src: string, dst: string, item: number, count: number): LogRow => ({
    time,
    zone: "Freeport",
    serv: 0,
    src,
    dst,
    item,
    count,
  });
  it("joins both directions of one meeting and splits meetings that are far apart", () => {
    const { exchanges } = readDay([
      row(0, "{A}", "{B}", 1, 100),
      row(60, "{B}", "{A}", 5, 4),
      row(90, "{A}", "{B}", 1, 20),
      row(9000, "{A}", "{B}", 2, 1),
    ]);
    expect(exchanges).toHaveLength(2);
    expect(exchanges[0]).toMatchObject({ a: "A", b: "B", ab: { 1: 120 }, ba: { 5: 4 }, loot: false });
  });
  it("keeps loot and farmed items out of deals", () => {
    const { exchanges, farmed } = readDay([
      row(0, "{B} hurt", "{A}", 1, 50),
      row(1, "{A}", "{B}", 5, 1),
      row(2, "Red Sniper", "{A}", 2, 64),
      row(3, "{A}", "killed", 1, 9),
    ]);
    expect(exchanges.find((e) => e.loot)).toMatchObject({ ba: { 1: 50 }, ab: {} });
    expect(exchanges.filter((e) => !e.loot)).toHaveLength(1);
    expect(farmed).toEqual({ A: { 2: 64 } });
  });
  it("keeps each realm and zone separate even within the same five minutes", () => {
    const { exchanges } = readDay([
      row(0, "{A}", "{B}", 1, 100),
      { ...row(15, "{B}", "{A}", 5, 200), serv: 1 },
      { ...row(25, "{B}", "{A}", 5, 10), zone: "Raven" },
      row(40, "{B}", "{A}", 5, 4),
    ]);
    expect(exchanges).toHaveLength(3);
    expect(countTwoWay(exchanges)).toBe(1);
    expect(findTrades(exchanges, NOW)).toMatchObject([{ a: [[1, 100]], b: [[5, 4]], group: "few one flux" }]);
  });
});

describe("choosing trades", () => {
  it("ignores Ephemeral history when judging an otherwise independent sale", () => {
    const sale = deal("A", "B", { 1: 100 }, { 5: 4 });
    const other = [deal("A", "B", { 1: 500 }, {}, { serv: 1 }), { ...sale, serv: 1 }];
    expect(findTrades([sale, ...other], NOW)).toEqual(findTrades([sale], NOW));
    expect(countTwoWay([sale, ...other])).toBe(1);
  });
  it("drops one-way gifts, items that go both ways, loot, the Ephemeral realm and other zones", () => {
    const x = { 1: 100 },
      y = { 5: 4 };
    const kept = findTrades(
      [
        deal("A", "B", x, y),
        deal("C", "D", x, {}),
        deal("E", "F", x, { 1: 5, 5: 4 }),
        deal("G", "H", x, y, { loot: true }),
        deal("I", "J", x, y, { serv: 1 }),
        deal("K", "L", x, y, { zone: "Raven" }),
      ],
      NOW,
    );
    expect(kept.map((t) => t.pair)).toEqual(["A|B"]);
  });
  it("groups swaps by how often the two ships also move items one way", () => {
    const moves = Array.from({ length: 3 }, () => deal("A", "B", { 1: 5000 }, {}));
    const [own, plain] = findTrades(
      [...moves, deal("A", "B", { 1: 9000 }, { 226: 1 }), deal("C", "D", { 1: 100 }, { 5: 4 })],
      NOW,
    );
    expect([own!.group, plain!.group]).toEqual(["many one goods", "none one flux"]);
  });
  it("learns that ships which move items one way rarely trade", () => {
    const own = Array.from({ length: 60 }, (_, i) => [
      ...Array.from({ length: 3 }, () => deal(`O${i}`, `P${i}`, { 1: 500 }, {})),
      deal(`O${i}`, `P${i}`, { 1: 10 ** (1 + (i % 5)) }, { 5: 1 + ((i * 13) % 90) }),
    ]).flat();
    const { share } = solveAll(findTrades([...market(300), ...own], NOW));
    expect(share.get("none one flux")).toBeGreaterThan(0.9);
    expect(share.get("many one flux")).toBeLessThan(0.4);
  });
  it("values a crafted item by its materials, so a token cannot get the price of a gift", () => {
    const tokens = Array.from({ length: 40 }, (_, i) => deal(`T${i}`, `U${i}`, { 240: 1 }, { 226: 100 }));
    const trades = findTrades([...market(300), ...tokens], NOW);
    const s = solveAll(trades);
    expect(s.prices.has(240)).toBe(false);
    expect(Math.exp(s.prices.get(226)!)).toBeCloseTo(2.5, 0);
    expect(tradeChance(trades.at(-1)!, s)).toBeLessThan(0.01);
  });
});

describe("solving prices", () => {
  it("finds prices through a chain of barter", () => {
    const p = solve(findTrades(market(300), NOW));
    for (const id of [1, 123, 226]) expect(price(p, id) / TRUE[id]!).toBeCloseTo(1, 0.8);
    expect(price(p, FLUX)).toBe(1);
  });
  it("is not pulled away when a third of the swaps are self-transfers", () => {
    const junk = Array.from({ length: 150 }, (_, i) =>
      deal(`X${i}`, `Y${i}`, { 1: 10 ** (1 + (i % 4)) }, { [i % 2 ? 226 : 123]: 1 + ((i * 7) % 60) }),
    );
    const p = solve(findTrades([...market(300), ...junk], NOW));
    for (const id of [1, 123, 226]) expect(Math.abs(Math.log(price(p, id) / TRUE[id]!))).toBeLessThan(0.25);
  });
  it("uses bundles", () => {
    const bundles = Array.from({ length: 40 }, (_, i) => deal(`P${i}`, `Q${i}`, { 256: 2, 123: 8 }, { 5: 10 }));
    expect(price(solve(findTrades([...market(300), ...bundles], NOW)), 256)).toBeCloseTo(3, 0);
  });
  it("gives no price when too few people traded an item", () => {
    const { prices, thin } = estimate(findTrades([...market(150), deal("R", "S", { 305: 1 }, { 5: 9000 })], NOW), 20);
    expect(prices.map((p) => p.id).sort()).toEqual([1, 123, 226]);
    expect(thin).toEqual([{ id: 305, traders: 1 }]);
    for (const p of prices) expect(p.low <= p.flux && p.flux <= p.high).toBe(true);
  });
  it("lands on the price that most players use, not between two prices", () => {
    const sale = (i: number, flux: number) => deal(`G${i}`, `H${i}`, { 256: 1 }, { 5: flux });
    const sales = [
      ...Array.from({ length: 14 }, (_, i) => sale(i, 24)),
      ...Array.from({ length: 6 }, (_, i) => sale(20 + i, 15)),
    ];
    expect(price(solve(findTrades([...market(150), ...sales], NOW)), 256)).toBeCloseTo(24, 5);
  });
  it("follows the market when a price changes", () => {
    const old = market(300).map((e) => ({ ...e, time: NOW - 80 * 86_400 }));
    const recent = Array.from({ length: 20 }, (_, i) => deal(`V${i}`, `W${i}`, { 1: 1000 }, { 5: 80 }));
    expect(price(solve(findTrades([...old, ...recent], NOW)), 1)).toBeCloseTo(0.08, 2);
  });
  it("does not let one shop outvote everybody else", () => {
    const shop = Array.from({ length: 60 }, (_, i) => deal("AAA", `S${i}`, { 256: 1 }, { 5: 9 }));
    const others = Array.from({ length: 24 }, (_, i) => deal(`T${i}`, `U${i}`, { 256: 1 }, { 5: 3 }));
    expect(price(solve(findTrades([...market(150), ...shop, ...others], NOW)), 256)).toBeCloseTo(3, 1);
  });
  it("needs several sellers before it gives a price", () => {
    const shop = Array.from({ length: 30 }, (_, i) => deal("AAA", `S${i}`, { 256: 1 }, { 5: 9 }));
    expect(estimate(findTrades([...market(150), ...shop], NOW), 20).prices.map((p) => p.id)).not.toContain(256);
  });
  it("recognizes a sale of a crafted item, but does not use it for prices", () => {
    const loaders = deal("AA", "BB", { 240: 100 }, { 5: 32 });
    const trades = findTrades([...market(300), ...Array.from({ length: 20 }, (_, i) => ({ ...loaders, a: `L${i}` }))], NOW);
    const s = solveAll(trades);
    expect(tradeChance(trades.at(-1)!, s)).toBeGreaterThan(0.5);
    expect(price(s.prices, 1)).toBeCloseTo(0.04, 2);
  });
  it("checks only prices available then, against a full fortnight of later sales", () => {
    const start = Date.parse("2026-01-01") / 1000;
    const sales = [1, 3, 5, 8].map((n, i) => deal(`A${i}`, `B${i}`, { 1: 100 }, { 5: n }, { time: start + i }));
    const history = { "2026-01-01": { 1: 0.05 }, "2026-01-02": { 1: 10 } };
    const end = start + 14 * 86_400;
    expect(pastError(sales, end - 1, ITEMS, history)).toEqual({ cases: 0, typical: null });
    const result = pastError([...sales, ...Array(15).fill(sales[0]), { ...sales[1]!, serv: 1, a: "D" }], end, ITEMS, history);
    expect(result.cases).toBe(1);
    expect(result.typical).toBeCloseTo(0.25);
  });
});
