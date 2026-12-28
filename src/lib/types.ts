/** Shapes of the JSON files that the daily pipeline writes and the site reads. */

export type Counts = Record<string, number>;

export interface Recipe {
  count: number;
  time: number;
  input: { id: number; count: number }[];
  fabs: string[];
}

export interface Item {
  id: number;
  name: string;
  desc: string;
  icon: string;
  /** Place in the icon sheet. */
  cell: number;
  rarity: number;
  stack: number;
  recipe?: Recipe;
}

export interface Meta {
  /** Date of the newest dump, YYYY-MM-DD. The dump covers the 24 hours before 00:00 UTC on this date. */
  latest: string;
  firstDay: string;
  activeShips: number;
}

export interface EconomyRow {
  id: number;
  held: number;
  moved: number;
  /** Averages of 7 days, because the total depends on who played on a day: now, 1 week ago and 30 days ago. */
  week: number | null;
  weekBefore: number | null;
  monthBefore: number | null;
}

/** One file per item. Each value belongs to the day at the same index in economy/days.json. */
export interface EconomySeries {
  held: number[];
  moved: number[];
}

export interface DropTable {
  bot: string;
  scope: "bot" | "zone";
  tables: { chance: number; count: number; item: string | null }[][];
}

export interface FarmRow {
  item: number;
  zone: string;
  src: string;
  total: number;
  grabbed: number;
}
export interface FarmData {
  days: number;
  rows: FarmRow[];
}

export interface WeaponDay {
  day: string;
  /** Keyed by "Weapon > Ammo". Values are shots that hit a ship, hit a bot, and missed. */
  shots: Record<string, [ship: number, bot: number, miss: number]>;
}

export interface Price {
  id: number;
  /** Flux for one item. */
  flux: number;
  /** Half of the recent trades are between these two. */
  low: number;
  high: number;
  /** Different pairs of ships whose trades agree with this price. */
  traders: number;
  trades: number;
  /** Trades where this item was swapped directly for flux. */
  direct: number;
}
export interface PriceData {
  windowDays: number;
  prices: Price[];
  /** Items that were traded, but not enough to give a price. */
  thin: { id: number; traders: number }[];
  /** Two-way exchanges in Freeport, and how many of them are likely trades. */
  exchanges: number;
  trades: number;
  /** Typical gap between a price and the median sale in the next two weeks, in past periods. 0.14 means 14%. */
  pastError: { cases: number; typical: number | null };
  history: { days: string[]; flux: Record<string, (number | null)[]> };
}

export type ShipIndexRow = [hex: string, name: string, color: number, lastSeen: string];
/** Every ship, stored by column. See shipIndex.ts. */
export interface PackedShips {
  newest: string;
  codes: string;
  names: string;
  colors: string;
  days: string;
}
/** The ships that a visitor sees before searching. */
export interface RecentShips {
  total: number;
  rows: ShipIndexRow[];
}

export interface ShipTransfer {
  time: number;
  other: string;
  got: Counts;
  gave: Counts;
  kind: "trade" | "transfer" | "loot";
  zone: string;
  realm: 0 | 1;
}
export interface ShipRecord {
  name: string;
  color: number;
  lastSeen: string;
  items: Counts;
  farmed: Counts;
  transfers: ShipTransfer[];
}
export type ShipShard = Record<string, ShipRecord>;
