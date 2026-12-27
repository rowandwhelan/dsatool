import type { DropTable, FarmRow } from "./types.ts";
import { matches } from "./format.ts";

/** The data calls sources "Red Sniper", "bot - zombie boss" or "block - iron mine". */
export const sourceName = (src: string) => {
  const name = src.replace(/^(bot|block) - /, "");
  return name[0]!.toUpperCase() + name.slice(1);
};

// https://drednot.io/changelog.html (Dec 8, 2023 and Jun 8 / Nov 29, 2026).
// The two Anarchic zones also receive the extra table in bot_drops.txt.
const anarchic = (zone: string) => zone === "Falcon" || zone === "Raven";
export function lootFactor(zone: string) {
  if (anarchic(zone)) return 2;
  const tier = /^(?:Finch|Sparrow) (II|III)$/.exec(zone)?.[1];
  return tier === "III" ? 3 : tier === "II" ? 2 : 1;
}

/** The game publishes rounded percentages. Sum the listed contributions across all rolls. */
export function yieldFor(drops: DropTable[], src: string, zone: string, item: string) {
  const bot = drops.find((d) => d.scope === "bot" && d.bot === src);
  if (!bot) return null;
  const bonus = anarchic(zone) && drops.find((d) => d.scope === "zone" && d.bot === "Anarchic");
  const tables = bonus ? [bot, bonus] : [bot];
  let source: DropTable | undefined;
  let average = 0;
  for (const table of tables) {
    for (const d of table.tables.flat()) {
      if (d.item !== item) continue;
      source ??= table;
      average += d.chance * d.count;
    }
  }
  return source ? { average: lootFactor(zone) * average, source } : null;
}

export function perKill(drops: DropTable[], src: string, zone: string, item: string): number | null {
  return yieldFor(drops, src, zone, item)?.average ?? null;
}

/** Keep roll numbers from the original list, including when only one item matches. */
export function filterDrops(drops: DropTable[], selected: string | null, query: string) {
  return drops
    .filter((d) => !selected || d.bot === selected)
    .flatMap((source) => {
      const title = source.scope === "zone" ? `${source.bot} zone bonus` : source.bot;
      const rolls = source.tables.flatMap((table, index) => {
        const entries = table.filter((d) => matches(`${title} ${d.item ?? "Nothing"}`, query));
        return entries.length ? [{ number: index + 1, entries }] : [];
      });
      if (rolls.length || (!source.tables.length && matches(title, query))) return [{ source, title, rolls }];
      return [];
    });
}

export interface Spot {
  zone: string;
  src: string | null;
  total: number;
  grabbed: number;
}
export function spots(rows: FarmRow[], item: number, by: "source" | "zone"): Spot[] {
  const found = new Map<string, Spot>();
  for (const r of rows) {
    if (r.item !== item) continue;
    const src = by === "source" ? r.src : null;
    const spot = found.get(`${r.zone}|${src}`) ?? { zone: r.zone, src, total: 0, grabbed: 0 };
    spot.total += r.total;
    spot.grabbed += r.grabbed;
    found.set(`${r.zone}|${src}`, spot);
  }
  return [...found.values()].sort((a, b) => b.total - a.total);
}
