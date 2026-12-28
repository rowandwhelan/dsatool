import type { WeaponDay } from "./types.ts";

export interface Usage {
  name: string;
  shots: number;
  ship: number;
  bot: number;
  /** Shots on each day, in the same order as the days. */
  daily: number[];
}
export type GroupBy = "ammo" | "weapon" | "both";

/**
 * Adds up shots by ammo, by weapon, or by both. Flak that hits after it splits is logged as
 * "Flak Ammo (Split)", in fractions of a shot, so it belongs to the same ammo.
 */
export function usage(days: WeaponDay[], by: GroupBy): Usage[] {
  const found = new Map<string, Usage>();
  days.forEach((d, i) => {
    for (const [key, [ship, bot, miss]] of Object.entries(d.shots)) {
      const [weapon, ammo] = key
        .replace(" (Split)", "")
        .replace(/\u03b2 /, "Beta ")
        .split(" > ") as [string, string];
      const name = by === "ammo" ? ammo : by === "weapon" ? weapon : `${weapon}, ${ammo}`;
      let u = found.get(name);
      if (!u) found.set(name, (u = { name, shots: 0, ship: 0, bot: 0, daily: days.map(() => 0) }));
      u.shots += ship + bot + miss;
      u.ship += ship;
      u.bot += bot;
      u.daily[i]! += ship + bot + miss;
    }
  });
  return [...found.values()].sort((a, b) => b.shots - a.shots);
}
