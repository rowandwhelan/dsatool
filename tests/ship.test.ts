import { describe, expect, it } from "vitest";
import {
  AMMO,
  damage,
  fromUnit,
  hull,
  shields,
  thrusterFuel,
  thrustersForTopSpeed,
  topSpeed,
  toUnit,
  weapons,
  type AmmoId,
} from "../src/lib/ship.ts";

const base = { matrix: 0, fuel: "cores", load: 1 } as const;
const one = (generators: number, tanks = 1) => shields({ ...base, batteries: [{ generators, tanks }] });

describe("shields", () => {
  it.each([
    [1, 100],
    [5, 357],
    [10, 526],
    [15, 625],
    [20, 690],
    [40, 816],
  ])("%i generators make %i HP/s, as in the official guide", (n, hp) => {
    expect(Math.round(one(n).output)).toBe(hp);
  });
  it("adds 1000 HP per tank and stops at 50,000", () => {
    expect(one(0, 2).health).toBe(7000);
    expect(one(0, 45)).toMatchObject({ health: 50_000, overCap: false });
    expect(one(0, 60)).toMatchObject({ health: 50_000, overCap: true });
  });
  it("leaks 1% per second from active tanks only", () => {
    const batteries = [
      { generators: 10, tanks: 10 },
      { generators: 10, tanks: 10 },
    ];
    expect(shields({ ...base, batteries }).leak).toBe(200);
    const swapped = shields({ ...base, batteries, active: 0 });
    expect(swapped.leak).toBe(100);
    expect(swapped.health).toBe(15_000);
    expect(swapped.output).toBeCloseTo(one(20).output * 1.5);
  });
  it("adds 25% per matrix puzzle and limits the total bonus to 150%", () => {
    expect(shields({ ...base, batteries: [{ generators: 10, tanks: 10 }], matrix: 4 }).output).toBeCloseTo(2 * one(10).output);
    const batteries = Array.from({ length: 4 }, () => ({ generators: 5, tanks: 5 }));
    expect(shields({ ...base, batteries, active: 0, matrix: 4 }).output).toBeCloseTo(
      one(20).output * (1 + 0.25 * 1 + 0.75 * 1.5),
    );
  });
  it("checks connected generators before adding puzzle bonuses", () => {
    expect(one(20, 0)).toMatchObject({ output: 0, health: 5000, fuelPerMinute: 0 });
    expect(shields({ ...base, batteries: [{ generators: 1, tanks: 4 }], matrix: 4 }).output).toBe(125);
  });
  it("does not pool unequal banks or count reserve output towards active regen", () => {
    const batteries = [
      { generators: 1, tanks: 3 },
      { generators: 9, tanks: 20 },
    ];
    const s = shields({ ...base, batteries, active: 0 });
    expect(s.health).toBe(8000);
    expect(s.regen).toBeCloseTo(100 + 100 / 1.9 - 30);
    expect(s.reserveOutput).toBeCloseTo(1800 / 1.9);
    expect(shields({ ...base, batteries, active: 1 }).health).toBe(25000);
    expect(shields({ ...base, batteries }).refill).toBeNull();
  });
  it("respects generator use, warp and safe zone regen", () => {
    const batteries = [{ generators: 1, tanks: 10 }];
    expect(shields({ ...base, batteries, load: 0 })).toMatchObject({ refill: null, regen: 0, output: 0, fuelPerMinute: 0 });
    expect(shields({ ...base, batteries, load: 0.5, warp: true }).output).toBe(37.5);
    expect(shields({ ...base, batteries, safe: true }).passive).toBe(1000);
  });
  it("uses ten times as many boosters as cores", () => {
    const batteries = [{ generators: 20, tanks: 10 }];
    expect(shields({ ...base, batteries }).fuelPerMinute).toBeCloseTo(8.28, 2);
    expect(shields({ ...base, batteries, fuel: "boosters" }).fuelPerMinute).toBeCloseTo(82.8, 1);
  });
  it("burns fuel at rest only for the leak that free regeneration does not cover", () => {
    expect(one(20, 10).idleFuelPerMinute).toBe(0);
    expect(one(20, 30).idleFuelPerMinute).toBeCloseTo(2.4);
    expect(one(1, 40).idleFuelPerMinute).toBeCloseTo(1.2);
  });
  it("says when the leak is larger than the output", () => {
    expect(one(0, 9).refill).toBeGreaterThan(0);
    expect(one(0, 10).refill).toBeNull();
    expect(one(0, 0).refill).toBe(0);
  });
});

describe("hull", () => {
  it("converts units both ways", () => {
    for (const unit of ["blocks", "cannons", "world"] as const) expect(fromUnit(toUnit(30, unit), unit)).toBe(30);
    expect(toUnit(30, "world")).toBe(4);
    expect(fromUnit(500, "blocks")).toBe(78);
  });
  it("only counts complete positions", () => {
    expect(hull(30, 30, 12)).toEqual({ slots: 40, cannonSlots: 28 });
    expect(hull(0, 30, 0).slots).toBe(0);
    expect(hull(0, 0, 0)).toMatchObject({ slots: 0, cannonSlots: 0 });
  });
  it("burns one fuel a minute in each thruster", () => expect(thrusterFuel(12, 20)).toBe(240));
  it("gives the same number of thrusters for top speed as the first version of the tool", () => {
    expect(thrustersForTopSpeed(30, 30)).toBe(12);
    // Copied from calculateSpeed() in the first version, which wrote "at speed limit, perfect!".
    const speed = (x: number, y: number, n: number) =>
      Math.floor((20 + 0.4 * (n * 750 + 1125)) / (((x + 2) * (y + 2)) ** 0.5 * 2));
    const perfect = (x: number, y: number, n: number) => !(speed(x, y, n - 1) > 60) && !(speed(x, y, n) < 60);
    for (let x = 6; x <= 78; x += 3)
      for (let y = 6; y <= 78; y += 3) expect(perfect(x, y, thrustersForTopSpeed(x, y)), `${x} by ${y}`).toBe(true);
  });
  it("never goes over the speed limit", () => {
    expect(topSpeed(30, 30, 12)).toBe(60);
    expect(topSpeed(30, 30, 40)).toBe(60);
    expect(topSpeed(30, 30, 6)).toBeLessThan(60);
  });
});

describe("weapons", () => {
  const input = { cannon: "cannon", ammo: "standard", count: 28, aiming: 0.5, firing: 0.5, minutes: 20 } as const;
  it("gives damage while firing, and ammo for the whole fight", () => {
    const { steady } = weapons(input);
    // The first version of the tool gave the same 1,867 for this ship.
    expect(steady!.dps.max).toBeCloseTo(1866.67, 2);
    expect(steady).toMatchObject({ ammo: 5600, loadersPerCannon: 1 });
    expect(weapons({ ...input, firing: 1 }).steady).toMatchObject({ dps: steady!.dps, ammo: 11200 });
  });
  it("expects two thirds of the ammo saved with obtuse cannons", () =>
    expect(weapons({ ...input, cannon: "obtuse" }).steady!.ammo).toBe(1400));
  it("shows zero supplies without a minus sign when no cannons fit", () => {
    const { steady } = weapons({ ...input, count: 0 });
    for (const amount of [steady!.ammo, steady!.shots, steady!.loadersPerCannon, steady!.dps.max]) expect(amount).toBe(0);
  });
  it("needs more loaders for faster cannons", () => {
    expect(weapons({ ...input, cannon: "acute" }).steady!.loadersPerCannon).toBe(2);
    expect(weapons({ ...input, cannon: "machine" }).steady!.loadersPerCannon).toBe(3);
  });
  it("gives a burst cannon the damage of one burst, because its delay changes", () => {
    const w = weapons({ ...input, cannon: "burst" });
    expect(w).toEqual({ steady: null, burst: { shots: 56, damage: { min: 11200, max: 11200 } } });
  });
  it("applies spin and warp to the rate", () => {
    const machine = { ...input, cannon: "machine" } as const;
    expect(weapons({ ...machine, spin: "start" }).steady!.rate).toBeCloseTo(1 / 3);
    expect(weapons({ ...machine, spin: "ten" }).steady!.rate).toBe(1);
    expect(weapons(machine).steady!.rate).toBe(2);
    expect(weapons({ ...input, warp: true }).steady!.ammo).toBe(2800);
  });
});

describe("damage", () => {
  it("has a tested or published value for every ammo", () => {
    const all = Object.fromEntries((Object.keys(AMMO) as AmmoId[]).map((ammo) => [ammo, damage({ ammo })]));
    expect(all).toEqual({
      standard: [200, 200],
      slug: [200, 400],
      sniper: [150, 150],
      scatter: [300, 300],
      flak: [300, 300],
      punch: [75, 75],
      yank: [75, 75],
      betaSniper: [150, 300],
      betaSlug: [250, 250],
      betaScatter: [300, 300],
      betaFlak: [300, 300],
    });
  });
  it("adds bounces", () => {
    expect(damage({ ammo: "sniper", bounces: 1 })).toEqual([300, 300]);
    expect(damage({ ammo: "betaSniper", bounces: 2 })).toEqual([250, 400]);
  });
  it("halves beta ammo that has not armed, and flak that has not split", () => {
    expect(damage({ ammo: "flak", range: "near" })).toEqual([150, 150]);
    expect(damage({ ammo: "betaFlak", range: "near" })).toEqual([150, 150]);
    expect(damage({ ammo: "betaFlak", range: "unarmed" })).toEqual([75, 75]);
    expect(damage({ ammo: "betaSlug", range: "unarmed" })).toEqual([125, 125]);
    expect(damage({ ammo: "betaSniper", range: "unarmed", bounces: 2 })).toEqual([75, 150]);
    // The changelog: Beta ScatterShot "does not and will not" have an arming penalty.
    expect(damage({ ammo: "betaScatter", range: "unarmed" })).toEqual([300, 300]);
  });
});
