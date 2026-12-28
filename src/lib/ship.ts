/**
 * https://drednot.io/c/guides/t/new-shield-system
 * https://drednot.io/changelog.html (July 2024, June 2025, February and June 2026).
 * The later balance notes supersede the guide's original per-generator puzzles.
 */
const BASE_HEALTH = 5000;
export const HEALTH_CAP = 50_000;
const TANK = 1000;
const LEAK = 0.01;
const HP_PER = { cores: 5000, boosters: 500 };
export const MAX_MATRIX = 4;

export interface Battery {
  generators: number;
  tanks: number;
}
export interface ShieldInput {
  batteries: Battery[];
  /** Omit to power all banks. Otherwise this is the index with its projector switched on. */
  active?: number;
  matrix: number;
  fuel: keyof typeof HP_PER;
  load: number;
  safe?: boolean;
  warp?: boolean;
}
export function shields({ batteries, active, matrix, fuel, load, safe, warp }: ShieldInput) {
  const generators = batteries.reduce((n, b) => n + b.generators, 0);
  const tanks = batteries.reduce((n, b) => n + b.tanks, 0);
  const usableGenerators = batteries.reduce((n, b) => n + (b.tanks ? b.generators : 0), 0);
  const puzzles = Math.min(matrix, MAX_MATRIX, usableGenerators);
  const perGenerator = (100 / (0.9 + 0.1 * generators)) * load * (warp ? 0.75 : 1);
  let projected = 0,
    activeOutput = 0,
    reserveOutput = 0;
  batteries.forEach((b, i) => {
    if (!b.tanks) return;
    const on = active === undefined || active === i;
    const multiplier = 1 + Math.min(1.5, 0.25 * puzzles + (on ? 0 : 1));
    const rate = perGenerator * b.generators * multiplier;
    if (on) {
      projected += b.tanks;
      activeOutput += rate;
    } else reserveOutput += rate;
  });
  const health = Math.min(HEALTH_CAP, BASE_HEALTH + projected * TANK);
  const capacity = health - BASE_HEALTH;
  const leak = capacity * LEAK;
  const passive = safe ? 1000 : 100;
  const filling = activeOutput + passive;
  // Continuous approximation of dHP/dt = filling - 0.01 * HP. Banks cannot
  // share generators, so a combined refill time would misrepresent their rates.
  const banksOn = batteries.filter((b, i) => b.tanks && (active === undefined || active === i)).length;
  const refill = !capacity ? 0 : banksOn > 1 || filling <= leak ? null : -Math.log1p(-leak / filling) / LEAK;
  const output = activeOutput + reserveOutput;
  return {
    generators,
    usableGenerators,
    tanks,
    health,
    overCap: BASE_HEALTH + projected * TANK > HEALTH_CAP,
    projected,
    activeOutput,
    reserveOutput,
    output,
    leak,
    passive,
    refill,
    banksOn,
    regen: filling - leak,
    fuelPerMinute: (output * 60) / HP_PER[fuel],
    idleFuelPerMinute: (Math.min(activeOutput, Math.max(0, leak - passive)) * 60) / HP_PER[fuel],
    blocks: generators * 8 + tanks * 4,
  };
}

export const MAX_SIZE = 78;
export type Unit = "blocks" | "cannons" | "world";
export const toUnit = (blocks: number, unit: Unit) =>
  unit === "blocks" ? blocks : unit === "cannons" ? blocks / 3 : (blocks + 2) / 8;
export const fromUnit = (n: number, unit: Unit) =>
  Math.max(0, Math.min(MAX_SIZE, Math.round(unit === "blocks" ? n : unit === "cannons" ? n * 3 : n * 8 - 2)));

export function hull(width: number, height: number, thrusters: number) {
  const slots = width > 0 && height > 0 ? Math.floor(width / 3) * 2 + Math.floor(height / 3) * 2 : 0;
  return { slots, cannonSlots: Math.max(0, slots - thrusters) };
}

/**
 * One Thruster Fuel lasts two minutes and one Explosive lasts one minute, from the community wiki:
 * https://drednotio.fandom.com/wiki/Thruster. The game does not publish a duration.
 */
export const SECONDS_PER_FUEL = 120;
/** Starter thrusters use no fuel. */
export function thrusterFuel(powered: number, minutes: number, secondsPerFuel: number) {
  return powered === 0 || minutes === 0 ? 0 : secondsPerFuel > 0 ? powered * Math.ceil((minutes * 60) / secondsPerFuel) : null;
}

export const CANNONS = {
  cannon: { name: "Cannon", rate: 1 / 1.5, saves: 0 },
  acute: { name: "Acute Cannon", rate: 1, saves: 0 },
  obtuse: { name: "Obtuse Cannon", rate: 1 / 2, saves: 2 / 3 },
  machine: { name: "Machine Cannon", rate: 2, saves: 0 },
  burst: { name: "Burst Cannon", rate: null, saves: 0 },
};
export type CannonId = keyof typeof CANNONS;
export const AMMO = {
  standard: { name: "Standard", id: 150 },
  slug: { name: "Slug", id: 156 },
  sniper: { name: "Sniper", id: 153 },
  scatter: { name: "ScatterShot", id: 151 },
  flak: { name: "Flak", id: 152 },
  punch: { name: "Punch", id: 154 },
  yank: { name: "Yank", id: 155 },
  betaSniper: { name: "Beta Sniper", id: 402 },
  betaSlug: { name: "Beta Slug", id: 405 },
  betaScatter: { name: "Beta ScatterShot", id: 400 },
  betaFlak: { name: "Beta Flak", id: 401 },
};
export type AmmoId = keyof typeof AMMO;
/**
 * The game does not publish these. They come from this tool's update of July 31, 2024, after the rebalance of July 22.
 * The wiki still shows the older values. The beta versions have no known value, so they start from the regular ammo.
 */
export const HITS_2024: Partial<Record<AmmoId, number>> = {
  sniper: 150,
  scatter: 300,
  flak: 300,
  punch: 75,
  yank: 75,
  betaScatter: 300,
  betaFlak: 300,
};
export interface Hit {
  ammo: AmmoId;
  close?: boolean;
  bounces?: number;
  /** Damage of one hit before any selected bounce or arming modifier. Omit to use the 2024 value. */
  measured?: number | null;
}
export function damage({ ammo, close, bounces = 0, measured }: Hit) {
  switch (ammo) {
    case "standard":
      return [200, 200] as const;
    case "slug":
      return [200, 400] as const;
    case "betaSlug":
      return close ? ([125, 125] as const) : ([250, 250] as const);
    case "betaSniper": {
      // The published range is exponential in flight time. No curve or time
      // constant is published, so show bounds, including the arming penalty.
      if (close) return [75, 150] as const;
      const bonus = 50 * Math.min(2, bounces);
      return [150 + bonus, 300 + bonus] as const;
    }
    default: {
      let hit = measured ?? HITS_2024[ammo];
      if (hit === undefined) return null;
      if (ammo === "sniper" && bounces > 0) hit += 150;
      if (ammo === "betaFlak" && close) hit /= 2;
      return [hit, hit] as const;
    }
  }
}
export const SPIN = { start: 1 / 3, ten: 1, full: 2 };
export interface WeaponInput extends Hit {
  cannon: CannonId;
  spin?: keyof typeof SPIN;
  burstRate?: number;
  count: number;
  aiming: number;
  firing: number;
  minutes: number;
  warp?: boolean;
}
const up = (n: number) => Math.max(0, Math.ceil(n - 1e-6));
export function weapons(input: WeaponInput) {
  const { cannon, count, aiming, firing, minutes, spin = "full", warp, burstRate } = input;
  const gun = CANNONS[cannon];
  const base = cannon === "machine" ? SPIN[spin] : (gun.rate ?? (burstRate || null));
  const rate = base === null ? null : base * (warp ? 0.5 : 1);
  const hits = damage(input);
  const shots = !count || !aiming || !firing ? 0 : rate === null ? null : count * aiming * rate * firing;
  const used = shots === null ? null : shots * (1 - gun.saves);
  const dps = shots === 0 ? { min: 0, max: 0 } : shots === null || !hits ? null : { min: shots * hits[0], max: shots * hits[1] };
  return {
    dps,
    shots,
    rate,
    ammo: minutes === 0 ? 0 : used === null ? null : up(used * minutes * 60),
    roundsPerSecond: used,
    loadersPerCannon: shots === 0 ? 0 : rate === null ? null : up(rate * (1 - gun.saves) * 1.5),
  };
}
