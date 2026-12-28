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

export const SPEED_LIMIT = 60;
export function hull(width: number, height: number, thrusters: number) {
  const slots = width > 0 && height > 0 ? Math.floor(width / 3) * 2 + Math.floor(height / 3) * 2 : 0;
  return { slots, cannonSlots: Math.max(0, slots - thrusters) };
}

/**
 * Top speed with thrusters spread evenly around the hull, from tests on ships for the first version of this tool.
 * A thruster pushes with 1000 forwards and 250 to each side. Larger hulls need more push.
 */
export const topSpeed = (width: number, height: number, thrusters: number) =>
  Math.min(SPEED_LIMIT, Math.floor((20 + 0.4 * (thrusters * 750 + 1125)) / (2 * Math.sqrt((width + 2) * (height + 2)))));

/** The fewest thrusters that reach the speed limit. */
export function thrustersForTopSpeed(width: number, height: number) {
  let n = 0;
  while (topSpeed(width, height, n) < SPEED_LIMIT) n++;
  return n;
}

/** Each thruster burns one Thruster Fuel a minute. */
export const thrusterFuel = (thrusters: number, minutes: number) => thrusters * minutes;

export const CANNONS = {
  cannon: { name: "Cannon", id: 226, rate: 1 / 1.5, saves: 0 },
  acute: { name: "Acute Cannon", id: 263, rate: 1, saves: 0 },
  obtuse: { name: "Obtuse Cannon", id: 265, rate: 1 / 2, saves: 2 / 3 },
  machine: { name: "Machine Cannon", id: 229, rate: 2, saves: 0 },
  // The delay between bursts is not constant, so a burst cannon has damage for one burst and no rate.
  burst: { name: "Burst Cannon", id: 228, rate: null, saves: 0 },
};
/** Shots in one burst with three burst charges, the most that fit. */
export const BURST_SHOTS = 4;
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
/** Where a shot hits: after flak splits, before it splits, or before beta ammo arms (2 world blocks). */
export type Range = "far" | "near" | "unarmed";
export interface Hit {
  ammo: AmmoId;
  range?: Range;
  bounces?: number;
}
/**
 * Damage of one shot, from least to most.
 * Standard, slug, sniper bounces and the beta rules are in https://drednot.io/changelog.html.
 * ScatterShot, flak, punch and yank were tested in the game after the cannon balance update of July 22, 2024.
 * Beta ammo has the damage of its regular type unless the changelog says otherwise.
 */
export function damage({ ammo, range = "far", bounces = 0 }: Hit): readonly [number, number] {
  const armed = range === "unarmed" ? 0.5 : 1;
  switch (ammo) {
    case "standard":
      return [200, 200];
    case "slug":
      return [200, 400];
    case "sniper":
      return bounces > 0 ? [300, 300] : [150, 150];
    case "scatter":
    case "betaScatter":
      return [300, 300];
    case "flak":
      return range === "far" ? [300, 300] : [150, 150];
    case "betaFlak":
      return range === "far" ? [300, 300] : [150 * armed, 150 * armed];
    case "punch":
    case "yank":
      return [75, 75];
    case "betaSlug":
      return [250 * armed, 250 * armed];
    case "betaSniper": {
      // Damage grows from 150 to 300 with flight time. An unarmed shot does not bounce.
      const bonus = range === "unarmed" ? 0 : 50 * Math.min(2, bounces);
      return [(150 + bonus) * armed, (300 + bonus) * armed];
    }
  }
}
export const SPIN = { start: 1 / 3, ten: 1, full: 2 };
export interface WeaponInput extends Hit {
  cannon: CannonId;
  spin?: keyof typeof SPIN;
  count: number;
  aiming: number;
  firing: number;
  minutes: number;
  warp?: boolean;
}
const up = (n: number) => Math.max(0, Math.ceil(n - 1e-6));
export function weapons(input: WeaponInput) {
  const { cannon, count, aiming, firing, minutes, spin = "full", warp } = input;
  const gun = CANNONS[cannon];
  const [least, most] = damage(input);
  const inRange = count * aiming;
  if (gun.rate === null) {
    const shots = inRange * BURST_SHOTS;
    return { burst: { shots, damage: { min: shots * least, max: shots * most } }, steady: null };
  }
  const rate = (cannon === "machine" ? SPIN[spin] : gun.rate) * (warp ? 0.5 : 1);
  const shots = inRange * rate;
  const used = shots * firing * (1 - gun.saves);
  return {
    burst: null,
    steady: {
      /** Damage each second while the cannons fire. */
      dps: { min: shots * least, max: shots * most },
      shots,
      rate,
      /** Ammo for the whole fight, with the pauses. */
      ammo: up(used * minutes * 60),
      roundsPerSecond: used,
      loadersPerCannon: count ? up(rate * (1 - gun.saves) * 1.5) : 0,
    },
  };
}
