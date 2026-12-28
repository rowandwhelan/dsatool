import { AMMO, CANNONS, MAX_MATRIX, MAX_SIZE, SECONDS_PER_FUEL, SPIN, type AmmoId, type Battery, type CannonId } from "./ship.ts";

/** Everything the calculator needs to rebuild a ship. */
export interface Setup {
  width: number;
  height: number;
  thrusters: number;
  starter: number;
  /** Null fills every free position. */
  cannons: number | null;
  seconds: number;
  batteries: Battery[];
  /** The battery with its projector switched on. Null switches them all on. */
  active: number | null;
  matrix: number;
  fuel: "cores" | "boosters";
  load: number;
  safe: boolean;
  warp: boolean;
  cannon: CannonId;
  ammo: AmmoId;
  /** Damage of one hit. Null uses the known value for the ammo. */
  damage: number | null;
  close: boolean;
  bounces: number;
  spin: keyof typeof SPIN;
  burstRate: number;
  aiming: number;
  firing: number;
  minutes: number;
}
export const MAX_BATTERIES = 6;
export const MAX_EQUIPMENT = 200;
export const MAX_DAMAGE = 100_000;

interface Field<T> {
  key: string;
  start: T;
  /** Undefined rejects the text, so that the field keeps its starting value. */
  read: (raw: string) => T | undefined;
  write?: (value: T) => string;
}
function parse(raw: string, max: number, whole = true, min = 0) {
  const n = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
  return n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : undefined;
}
const number = (key: string, start: number, max: number, whole = true, min = 0): Field<number> => ({
  key,
  start,
  read: (raw) => parse(raw, max, whole, min),
});
const orNull = (key: string, max: number): Field<number | null> => ({ key, start: null, read: (raw) => parse(raw, max) });
const flag = (key: string): Field<boolean> => ({
  key,
  start: false,
  read: (raw) => (raw === "1" ? true : undefined),
  write: (on) => (on ? "1" : "0"),
});
const choice = <T extends string>(key: string, start: NoInfer<T>, all: Record<T, unknown>): Field<T> => ({
  key,
  start,
  read: (raw) => (Object.hasOwn(all, raw) ? (raw as T) : undefined),
});

const FIELDS: { [K in keyof Setup]: Field<Setup[K]> } = {
  width: number("w", 30, MAX_SIZE),
  height: number("h", 30, MAX_SIZE),
  thrusters: number("thrusters", 12, MAX_EQUIPMENT),
  starter: number("starter", 0, MAX_EQUIPMENT),
  cannons: orNull("cannons", MAX_EQUIPMENT),
  seconds: number("burn", SECONDS_PER_FUEL, 86_400, false, 1),
  batteries: {
    key: "shields",
    start: [{ generators: 20, tanks: 10 }],
    read: (raw) => {
      const list = raw.split("_").map((bank) => {
        const [generators, tanks, extra] = bank.split("x").map((n) => parse(n, MAX_EQUIPMENT));
        return generators === undefined || tanks === undefined || extra !== undefined ? null : { generators, tanks };
      });
      return list.length <= MAX_BATTERIES && list.every((b) => b !== null) ? list : undefined;
    },
    write: (list) => list.map((b) => `${b.generators}x${b.tanks}`).join("_"),
  },
  active: orNull("projector", MAX_BATTERIES - 1),
  matrix: number("puzzles", 0, MAX_MATRIX),
  fuel: choice("fuel", "cores", { cores: 1, boosters: 1 }),
  load: number("load", 0.5, 1, false),
  safe: flag("safe"),
  warp: flag("warp"),
  cannon: choice("cannon", "cannon", CANNONS),
  ammo: choice("ammo", "standard", AMMO),
  damage: orNull("damage", MAX_DAMAGE),
  close: flag("close"),
  bounces: number("bounces", 0, 2),
  spin: choice("spin", "full", SPIN),
  burstRate: number("burst", 0, 1000, false),
  aiming: number("aim", 0.5, 1, false),
  firing: number("firing", 0.5, 1, false),
  minutes: number("minutes", 20, 600),
};
const NAMES = Object.keys(FIELDS) as (keyof Setup)[];

/** Reads a ship from a link. Anything missing or invalid keeps its starting value. */
export function readSetup(search: string): Setup {
  const params = new URLSearchParams(search);
  const read = <K extends keyof Setup>(name: K) => {
    const raw = params.get(FIELDS[name].key);
    return (raw === null ? undefined : FIELDS[name].read(raw)) ?? FIELDS[name].start;
  };
  const setup = Object.fromEntries(NAMES.map((name) => [name, read(name)])) as unknown as Setup;
  if (setup.active !== null && (setup.batteries.length < 2 || setup.active >= setup.batteries.length)) setup.active = null;
  return setup;
}

/** The query string for a ship, with only the values that differ from the starting ship. */
export function writeSetup(setup: Setup): string {
  const params = new URLSearchParams();
  const add = <K extends keyof Setup>(name: K) => {
    const { key, start, write = String } = FIELDS[name];
    if (setup[name] === null) return;
    const text = write(setup[name]);
    if (start === null || text !== write(start)) params.set(key, text);
  };
  NAMES.forEach(add);
  return params.toString();
}
