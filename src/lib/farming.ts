import type { DropTable, FarmRow } from "./types.ts";

/** The data calls sources "Red Sniper", "bot - zombie boss" or "block - iron mine". */
export const sourceName = (src: string) => {
  const name = src.replace(/^(bot|block) - /, "");
  return name[0]!.toUpperCase() + name.slice(1);
};
/** Tiered zones end in a Roman numeral. Loot grows by 100% for each tier. */
export const lootFactor = (zone: string) => ({ II: 2, III: 3 })[/ (II|III)$/.exec(zone)?.[1] ?? ""] ?? 1;

/** Average number of an item from one kill in a zone. Null when the drop list does not have the bot. */
export function perKill(drops: DropTable[], src: string, zone: string, item: string): number | null {
  const bot = drops.find((d) => d.scope === "bot" && d.bot === src);
  if (!bot) return null;
  return lootFactor(zone) * bot.tables.flat().reduce((n, d) => n + (d.item === item ? d.chance * d.count : 0), 0);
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
