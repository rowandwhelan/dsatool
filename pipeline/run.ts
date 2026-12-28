/** Downloads new dumps and writes the JSON files that the site reads. Runs once a day. */
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PRICE_DAYS, dayState, newestDay, readMissingDays } from "./days.ts";
import { parseDrops } from "./drops.ts";
import type { DayActivity, Exchange } from "./exchanges.ts";
import { iconSheet } from "./sheet.ts";
import { countTwoWay, estimate, findTrades, pastError, tradeChance } from "./prices.ts";
import { FIRST_DAY, MissingDump, STATE, addDays, dayFile, dayRange, daysBetween, icon, pool, readState, sharedFile, writeState } from "./source.ts";
import { packShips } from "../src/lib/shipIndex.ts";
import type { Counts, EconomyRow, EconomySeries, FarmData, FarmRow, Item, Meta, PriceData, RecentShips, ShipIndexRow, ShipRecord, ShipShard, WeaponDay } from "../src/lib/types.ts";

const OUT = "static/data";
const SHIP_DAYS = 30;
/** Ships on the first page of the ship list. */
const RECENT_SHIPS = 50;
const HISTORY_STEP = 7;
/** A price needs enough trades behind it, so history starts after this many days of logs. */
const HISTORY_WARMUP = 45;

interface Summary {
  count_ships: number;
  items_held: Counts;
  items_moved: Counts;
  items_new: { zone: string; src: string; item: number; total: number; grabbed: number }[];
  weapon_stats?: Counts;
}
interface RawItem {
  id: number;
  name: string;
  desc: string;
  image: string;
  rarity: number;
  max_stack: number;
  fab_recipe?: Item["recipe"];
}
interface RawShip {
  hex_code: string;
  name: string;
  color: number;
  items: Counts;
}

async function write(name: string, value: unknown) {
  const path = join(OUT, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}
const sum = (to: Counts, from: Counts) => {
  for (const [id, n] of Object.entries(from)) to[id] = (to[id] ?? 0) + n;
};

const started = Date.now();
const log = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(1)}s  ${text}`);

const summaries = (await readState<Record<string, Summary>>("summaries.json.gz")) ?? {};
const lastKnown = Object.keys(summaries).sort().at(-1);
const snapshot = process.argv.includes("--snapshot");
if (snapshot && !lastKnown) throw new Error("No summaries in the saved data");
const latest = snapshot ? lastKnown! : await newestDay();
if (lastKnown && latest < lastKnown) throw new Error("The latest dump is older than the saved data");
const shared = (name: string) => snapshot ? readFile(join(STATE, name), "utf8") : sharedFile(name);
await rm(OUT, { recursive: true, force: true });

// Items and drops
const schema = await shared("item_schema.json");
const dropText = await shared("bot_drops.txt");
const raw = JSON.parse(schema) as RawItem[];
const items: Item[] = raw.map((i, cell) => ({ id: i.id, name: i.name, desc: i.desc, icon: i.image, cell, rarity: i.rarity, stack: i.max_stack, recipe: i.fab_recipe }));
const byId = new Map(items.map((i) => [i.id, i]));
const validItem = (i: Item) => Number.isSafeInteger(i.id) && typeof i.name === "string" && i.name.length > 0
  && typeof i.icon === "string" && /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(i.icon)
  && (!i.recipe || (Number.isSafeInteger(i.recipe.count) && i.recipe.count > 0 && Array.isArray(i.recipe.fabs)
    && Array.isArray(i.recipe.input) && i.recipe.input.every((part) => byId.has(part.id) && Number.isSafeInteger(part.count) && part.count > 0)));
if (!items.length || byId.size !== items.length || !items.every(validItem)) throw new Error("item_schema.json has an unexpected shape");
await write("items.json", items);
const drops = parseDrops(dropText);
if (!snapshot) {
  await mkdir(STATE, { recursive: true });
  await writeFile(join(STATE, "item_schema.json"), schema);
  await writeFile(join(STATE, "bot_drops.txt"), dropText);
}
await write("drops.json", drops);
await pool([...new Set(items.map((i) => i.icon))], 8, async (image) => {
  const kept = join(STATE, "icons", `${image}.png`);
  if (!existsSync(kept)) {
    if (snapshot) return;
    // A missing picture must not stop the daily update.
    const png = await icon(image).catch(() => null);
    if (!png) return console.warn(`No icon for ${image}`);
    await mkdir(dirname(kept), { recursive: true });
    await writeFile(kept, png);
  }
  const to = join(OUT, "icons", `${image}.png`);
  await mkdir(dirname(to), { recursive: true });
  await copyFile(kept, to);
});
const pictures = await Promise.all(items.map((i) => readFile(join(OUT, "icons", `${i.icon}.png`)).catch(() => null)));
await writeFile(join(OUT, "icons.png"), iconSheet(pictures));
log(`${items.length} items, ${drops.length} drop tables`);

// Catch up after outages and retry gaps between previously saved days.
const newDays = snapshot ? [] : dayRange(FIRST_DAY, latest).filter((d) => !summaries[d]);
await pool(newDays, 12, async (day) => {
  try {
    summaries[day] = (await dayFile(day, "summary.json")) as Summary;
  } catch (e) {
    if (!(e instanceof MissingDump)) throw e;
  }
});
if (!snapshot) await writeState("summaries.json.gz", summaries);
const days = Object.keys(summaries).sort();
log(`${newDays.length} new summaries, ${days.length} in total`);

await write("meta.json", { latest, firstDay: days[0]!, activeShips: summaries[latest]!.count_ships } satisfies Meta);
// The date in a dump URL is midnight after the reported day of activity.
await write("economy/days.json", days.map(day=>addDays(day,-1)));
await write("economy/ships.json", days.map((day) => summaries[day]!.count_ships));
const average = (id: number, from: number, to: number) => {
  const span = days.filter((d) => daysBetween(d, latest) >= from && daysBetween(d, latest) < to);
  return span.length < (to - from) / 2 ? null : span.reduce((n, d) => n + (summaries[d]!.items_held[id] ?? 0), 0) / span.length;
};
const rows: EconomyRow[] = [];
for (const { id, name } of items) {
  // Retired items stay in the catalog, but nobody can have one.
  if (name.includes("DEPRECATED")) continue;
  const series: EconomySeries = { held: days.map((d) => summaries[d]!.items_held[id] ?? 0), moved: days.map((d) => summaries[d]!.items_moved[id] ?? 0) };
  if (series.held.every((n) => n === 0) && series.moved.every((n) => n === 0)) continue;
  await write(`economy/${id}.json`, series);
  rows.push({ id, held: series.held.at(-1)!, moved: series.moved.at(-1)!, week: average(id, 0, 7), weekBefore: average(id, 7, 14), monthBefore: average(id, 30, 37) });
}
await write("economy/latest.json", rows);

for (const span of [7, 30]) {
  const total = new Map<string, FarmRow>();
  for (const day of days.filter((d) => daysBetween(d, latest) < span)) {
    for (const r of summaries[day]!.items_new) {
      const key = `${r.item}|${r.zone}|${r.src}`;
      const row = total.get(key) ?? { item: r.item, zone: r.zone, src: r.src, total: 0, grabbed: 0 };
      row.total += r.total;
      row.grabbed += r.grabbed;
      total.set(key, row);
    }
  }
  await write(`farming/${span}.json`, { days: span, rows: [...total.values()].sort((a, b) => b.total - a.total) } satisfies FarmData);
}

const weapons: WeaponDay[] = days.filter((d) => summaries[d]!.weapon_stats).map((day) => {
  const shots: WeaponDay["shots"] = {};
  for (const [key, n] of Object.entries(summaries[day]!.weapon_stats!)) {
    const [weapon, ammo, result] = key.split(" > ");
    const slot = ["Ship", "Bot", "Miss"].indexOf(result!);
    if (slot < 0) throw new Error(`Unknown shot result: ${key}`);
    (shots[`${weapon} > ${ammo}`] ??= [0, 0, 0])[slot] = Math.round(n * 10) / 10;
  }
  // A dump has the shots from the day before its date.
  return { day: addDays(day, -1), shots };
});
await write("weapons.json", weapons);
await write("weapons-30.json", weapons.slice(-30));
log(`economy, farming and ${weapons.length} days of weapon stats`);

// Prices
if (!snapshot) await readMissingDays(latest);
const oldest = addDays(latest, 1 - PRICE_DAYS);
if (!snapshot) {
  for (const file of await readdir(join(STATE, "days"))) {
    if (/^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(file) && file.slice(0, 10) < oldest) await rm(join(STATE, "days", file));
  }
}
const activity = new Map<string, DayActivity>();
for (const day of dayRange(oldest, latest)) {
  const found = await readState<DayActivity>(dayState(day));
  if (!found) throw new Error(`Missing activity for ${day}`);
  activity.set(day, found);
}
const exchangesUpTo = (day: string): Exchange[] => [...activity].filter(([d]) => d <= day).flatMap(([, a]) => a.exchanges);
const at = (day: string) => Date.parse(day) / 1000;
const everything = exchangesUpTo(latest);
const marketWindow = everything.filter((e) => e.time < at(latest));
const trades = findTrades(marketWindow, at(latest), byId);
const { prices, thin, solution, trades: likely } = estimate(trades);
const exchanges = countTwoWay(marketWindow);
if (prices.length < 5) throw new Error("Too few prices. The log format may have changed");

const saved = await readState<Record<string, Counts>>("price-history.json.gz");
if ((snapshot || saved !== null) && !Object.keys(saved ?? {}).length) throw new Error("Missing saved price history");
const history = saved ?? {};
const pricePoint = (estimates: typeof prices): Counts => Object.fromEntries(estimates.map((p) => [p.id, Number(p.flux.toPrecision(4))]));
if (!Object.keys(history).length) {
  const first = [...activity.keys()][0]!;
  for (let day = addDays(latest, -HISTORY_STEP); daysBetween(first, day) >= HISTORY_WARMUP; day = addDays(day, -HISTORY_STEP)) {
    const earlier = exchangesUpTo(day).filter((e) => e.time < at(day));
    history[day] = pricePoint(estimate(findTrades(earlier, at(day), byId)).prices);
    log(`Rebuilt prices for ${day}`);
  }
}
history[latest] = pricePoint(prices);
const past = pastError(everything, at(latest), byId, history);
if (!snapshot) await writeState("price-history.json.gz", history);
const historyDays = Object.keys(history).sort();
await write("prices.json", {
  windowDays: PRICE_DAYS,
  prices: prices.sort((a, b) => b.trades - a.trades),
  thin: thin.sort((a, b) => b.traders - a.traders),
  exchanges,
  trades: likely,
  pastError: past,
  history: { days: historyDays, flux: Object.fromEntries(prices.map((p) => [p.id, historyDays.map((d) => history[d]![p.id] ?? null)])) },
} satisfies PriceData);
log(`${likely} likely trades in ${exchanges} exchanges, ${prices.length} prices, ${thin.length} items without a reliable price`);
if (past.typical !== null) log(`Median past error ${(past.typical * 100).toFixed(1)}% in ${past.cases} comparisons`);

// Ships. A dump covers the day before its date, so a ship was last active one day before.
const ships = (await readState<Record<string, Omit<ShipRecord, "farmed" | "transfers">>>("ships.json.gz")) ?? {};
const firstShipDay = addDays(latest, 1 - SHIP_DAYS);
const seen = Object.values(ships).reduce((max, s) => (s.lastSeen > max ? s.lastSeen : max), addDays(firstShipDay, -1));
if (snapshot && seen < latest) throw new Error("Ship data is older than the latest summary");
await pool(dayRange(addDays(seen, 1), latest), 4, async (day) => {
  try {
    for (const s of (await dayFile(day, "ships.json.gz")) as RawShip[]) {
      if ((ships[s.hex_code]?.lastSeen ?? "") < day) ships[s.hex_code] = { name: s.name, color: s.color, lastSeen: day, items: s.items };
    }
  } catch (e) {
    if (!(e instanceof MissingDump) || day === latest) throw e;
  }
});
for (const [hex, s] of Object.entries(ships)) if (s.lastSeen < firstShipDay) delete ships[hex];
if (!snapshot) await writeState("ships.json.gz", ships);

const records: Record<string, ShipRecord> = Object.fromEntries(Object.entries(ships).map(([hex, s]) => [hex, { ...s, lastSeen: addDays(s.lastSeen, -1), farmed: {}, transfers: [] }]));
const isTrade = new Set(trades.filter((t) => (tradeChance(t, solution) ?? 0) >= 0.5).map((t) => t.source));
for (const [day, { exchanges, farmed }] of activity) {
  if (day < firstShipDay) continue;
  for (const [hex, counts] of Object.entries(farmed)) if (records[hex]) sum(records[hex].farmed, counts);
  for (const e of exchanges) {
    const kind = e.loot ? "loot" : isTrade.has(e) ? "trade" : "transfer";
    const shared = { time: e.time, kind, zone: e.zone, realm: e.serv === 0 ? 0 : 1 } as const;
    records[e.a]?.transfers.push({ ...shared, other: e.b, got: e.ba, gave: e.ab });
    records[e.b]?.transfers.push({ ...shared, other: e.a, got: e.ab, gave: e.ba });
  }
}

const shards = new Map<string, ShipShard>();
for (const [hex, record] of Object.entries(records)) {
  record.transfers.sort((x, y) => y.time - x.time);
  const key = hex.slice(-2).toUpperCase();
  if (!shards.has(key)) shards.set(key, {});
  shards.get(key)![hex] = record;
}
for (const [key, shard] of shards) await write(`ships/${key}.json`, shard);
const directory = Object.entries(records).map(([hex, s]): ShipIndexRow => [hex, s.name, s.color, s.lastSeen]);
await write("ships/index.json", packShips(directory));
const recent = [...directory].sort((a, b) => b[3].localeCompare(a[3])).slice(0, RECENT_SHIPS);
await write("ships/recent.json", { total: directory.length, rows: recent } satisfies RecentShips);
log(`${Object.keys(records).length} active ships`);
