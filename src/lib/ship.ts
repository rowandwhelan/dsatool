/**
 * Ship math. Sources:
 * - Shields: https://drednot.io/c/guides/t/new-shield-system and the July 22, 2024 and February 1, 2026 updates.
 * - Cannons and ammo: the July 17 and 22, 2024, June 16, 2025, and June 1 and 8, 2026 updates.
 * - Thrust and the damage of ScatterShot, Flak, Punch and Yank: measured for the first version of
 *   this site in July 2024. The game does not publish them.
 */

// Shields
const BASE_HEALTH = 5000;
export const HEALTH_CAP = 50_000;
const TANK = 1000;
const LEAK = 0.01;
const PASSIVE_REGEN = 100;
const HP_PER = { cores: 5000, boosters: 500 };
const MATRIX_BONUS = 0.25;
export const MAX_MATRIX = 4;
const MAX_BONUS = 1.5;

export interface Battery {
  generators: number;
  tanks: number;
}
export interface ShieldInput {
  batteries: Battery[];
  /** Only one battery is active at a time, and the crew rotates between them. */
  swap: boolean;
  /** Solved matrix puzzles that are still running. */
  matrix: number;
  fuel: keyof typeof HP_PER;
  /** Share of the maximum generator output in use, 0 to 1. */
  load: number;
}

export function shields({ batteries, swap, matrix, fuel, load }: ShieldInput) {
  const generators = batteries.reduce((n, b) => n + b.generators, 0);
  const tanks = batteries.reduce((n, b) => n + b.tanks, 0);
  const active = swap && batteries.length > 1 ? 1 / batteries.length : 1;
  const puzzles = MATRIX_BONUS * Math.min(matrix, MAX_MATRIX);
  // Generators on a passive battery get +100%.
  const efficiency = 1 + active * Math.min(MAX_BONUS, puzzles) + (1 - active) * Math.min(MAX_BONUS, 1 + puzzles);
  const output = (generators * 100 * efficiency) / (0.1 * generators + 0.9);
  const usable = tanks * TANK * active;
  const leak = usable * LEAK;
  const filling = output + PASSIVE_REGEN;
  const refill = filling > leak ? -Math.log(1 - leak / filling) / (LEAK * active) : null;
  return {
    generators,
    tanks,
    health: Math.min(HEALTH_CAP, BASE_HEALTH + usable),
    overCap: BASE_HEALTH + usable > HEALTH_CAP,
    efficiency,
    output,
    leak,
    regen: Math.max(0, filling - leak),
    /** Seconds to fill every tank from empty. Null when the leak is larger than the output. */
    refill: tanks === 0 ? 0 : refill,
    fuelPerMinute: (output * load * 60) / HP_PER[fuel],
    /** The ship regenerates some health without fuel, and that pays for the first part of the leak. */
    idleFuelPerMinute: (Math.min(output, Math.max(0, leak - PASSIVE_REGEN)) * 60) / HP_PER[fuel],
    /** Generators use 8 blocks and tanks 4. One third more is needed for access. */
    blocks: ((generators * 8 + tanks * 4) * 4) / 3,
  };
}

// Hull
export const MAX_SIZE = 78;
export type Unit = "blocks" | "cannons" | "world";
export const toUnit = (blocks: number, unit: Unit) => (unit === "blocks" ? blocks : unit === "cannons" ? blocks / 3 : (blocks + 2) / 8);
export const fromUnit = (n: number, unit: Unit) =>
  Math.max(0, Math.min(MAX_SIZE, Math.round(unit === "blocks" ? n : unit === "cannons" ? n * 3 : n * 8 - 2)));

const SPEED_CAP = 60;
export function speed(width: number, height: number, thrusters: number) {
  const mass = Math.sqrt((width + 2) * (height + 2)) * 2;
  return Math.floor((20 + 0.4 * (thrusters * 750 + 1125)) / mass);
}
export function hull(width: number, height: number, thrusters: number) {
  const slots = Math.floor(width / 3) * 2 + Math.floor(height / 3) * 2;
  let needed = 0;
  while (needed < slots && speed(width, height, needed) < SPEED_CAP) needed++;
  return {
    slots,
    thrustersForTopSpeed: speed(width, height, needed) >= SPEED_CAP ? needed : null,
    speedShare: Math.min(1, speed(width, height, thrusters) / SPEED_CAP),
    cannonSlots: Math.max(0, slots - thrusters),
  };
}

// Weapons
export interface Cannon {
  name: string;
  /** Shots per second. */
  rate: number;
  /** Chance that a shot uses no ammo. */
  saves: number;
  note?: string;
}
export const CANNONS = {
  cannon: { name: "Cannon", rate: 1 / 1.5, saves: 0 },
  acute: { name: "Acute Cannon", rate: 1, saves: 0, note: "Aims only 30 degrees to each side." },
  obtuse: { name: "Obtuse Cannon", rate: 1 / 2, saves: 2 / 3, note: "Two of three shots use no ammo." },
  machine: { name: "Machine Cannon", rate: 2, saves: 0, note: "At full spin, which takes 30 seconds. It damages itself without cooling cells." },
} satisfies Record<string, Cannon>;
export type CannonId = keyof typeof CANNONS;

export interface Ammo {
  name: string;
  /** Damage for the worst and best hit. No minimum when single pellets can miss. */
  min?: number;
  max: number;
  note?: string;
}
export const AMMO = {
  standard: { name: "Standard", min: 200, max: 200 },
  scatter: { name: "ScatterShot", max: 300, note: "Maximum when every pellet hits." },
  flak: { name: "Flak", min: 150, max: 300, note: "Minimum before it splits, maximum after." },
  sniper: { name: "Sniper", min: 150, max: 300, note: "Maximum after a bounce." },
  slug: { name: "Slug", min: 200, max: 400, note: "Gains damage as it falls." },
  punch: { name: "Punch", min: 75, max: 75 },
  yank: { name: "Yank", min: 75, max: 75 },
  betaScatter: { name: "Beta ScatterShot", max: 300, note: "Maximum when every pellet hits. Slows the target." },
  betaFlak: { name: "Beta Flak", min: 75, max: 300, note: "Half damage within 2 overworld blocks." },
  betaSniper: { name: "Beta Sniper", min: 75, max: 400, note: "Gains damage with distance, and 50 for each of two bounces. Half damage within 2 overworld blocks." },
  betaSlug: { name: "Beta Slug", min: 125, max: 250, note: "Half damage within 2 overworld blocks." },
} satisfies Record<string, Ammo>;
export type AmmoId = keyof typeof AMMO;

/** Rounds up, but ignores floating point noise, so 1400.0000000000002 stays 1400. */
const up = (n: number) => Math.max(0, Math.ceil(n - 1e-6));

const LOADER_SECONDS = 1.5;
/** One fabricator makes 4 shots each second from 1 iron and 1 explosives. */
const AMMO_PER_CRAFT = 4;

export interface WeaponInput {
  cannon: CannonId;
  ammo: AmmoId;
  count: number;
  /** Share of the cannons that can aim at the target, 0 to 1. */
  aiming: number;
  /** Share of the time spent firing, 0 to 1. */
  firing: number;
  minutes: number;
}
export function weapons({ cannon, ammo, count, aiming, firing, minutes }: WeaponInput) {
  const gun: Cannon = CANNONS[cannon];
  const shot: Ammo = AMMO[ammo];
  const shots = count * aiming * gun.rate;
  const used = shots * (1 - gun.saves) * firing;
  const total = up(used * minutes * 60);
  return {
    dps: { min: shot.min === undefined ? null : shots * shot.min, max: shots * shot.max },
    ammo: total,
    iron: up(total / AMMO_PER_CRAFT),
    explosives: up(total / AMMO_PER_CRAFT),
    fabricators: up(used / AMMO_PER_CRAFT),
    loadersPerCannon: Math.max(1, up(gun.rate * (1 - gun.saves) * LOADER_SECONDS)),
  };
}
