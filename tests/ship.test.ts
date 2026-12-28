import { describe, expect, it } from "vitest";
import {
  AMMO,
  SECONDS_PER_FUEL,
  fromUnit,
  hull,
  shields,
  damage,
  thrusterFuel,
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
  it("only counts complete positions and uses measured fuel duration per thruster", () => {
    expect(hull(30, 30, 12)).toEqual({ slots: 40, cannonSlots: 28 });
    expect(hull(0, 30, 0).slots).toBe(0);
    expect(thrusterFuel(12, 20, SECONDS_PER_FUEL)).toBe(120);
    expect(thrusterFuel(3, 10, 90)).toBe(21);
    expect(thrusterFuel(0, 10, 0)).toBe(0);
  });
  it("handles a ship with no room", () => expect(hull(0, 0, 0)).toMatchObject({ slots: 0, cannonSlots: 0 }));
});

describe("weapons", () => {
  const input = { cannon: "cannon", ammo: "standard", count: 28, aiming: 0.5, firing: 0.5, minutes: 20 } as const;
  it("gives damage and ammo for normal cannons", () => {
    const w = weapons(input);
    expect(w.dps!.max).toBeCloseTo(933.33, 2);
    expect(w).toMatchObject({ ammo: 5600, loadersPerCannon: 1 });
  });
  it("expects two thirds of the ammo saved with obtuse cannons", () =>
    expect(weapons({ ...input, cannon: "obtuse" }).ammo).toBe(1400));
  it("shows zero supplies without a minus sign when no cannons fit", () => {
    const result = weapons({ ...input, count: 0 });
    for (const amount of [result.ammo, result.shots, result.loadersPerCannon, result.dps?.max]) expect(amount).toBe(0);
  });
  it("needs more loaders for faster cannons", () => {
    expect(weapons({ ...input, cannon: "acute" }).loadersPerCannon).toBe(2);
    expect(weapons({ ...input, cannon: "machine" }).loadersPerCannon).toBe(3);
  });
  it("has a damage value for every ammo, and prefers the player's own reading", () => {
    for (const ammo of Object.keys(AMMO) as AmmoId[]) expect(damage({ ammo }), ammo).not.toBeNull();
    expect(damage({ ammo: "flak" })).toEqual([300, 300]);
    expect(damage({ ammo: "flak", measured: null })).toEqual([300, 300]);
    expect(damage({ ammo: "flak", measured: 0 })).toEqual([0, 0]);
    expect(damage({ ammo: "punch" })).toEqual([75, 75]);
    expect(damage({ ammo: "sniper", bounces: 1 })).toEqual([300, 300]);
    expect(damage({ ammo: "betaFlak", close: true })).toEqual([150, 150]);
    expect(damage({ ammo: "sniper", measured: 120, bounces: 2 })).toEqual([270, 270]);
    expect(damage({ ammo: "betaFlak", measured: 120, close: true })).toEqual([60, 60]);
    expect(damage({ ammo: "betaScatter", measured: 120, close: true })).toEqual([120, 120]);
  });
  it("models armed and unarmed damage from the June 2026 update", () => {
    expect(damage({ ammo: "betaSlug", close: true })).toEqual([125, 125]);
    expect(damage({ ammo: "betaSlug" })).toEqual([250, 250]);
    expect(damage({ ammo: "betaSniper", close: true, bounces: 2 })).toEqual([75, 150]);
    expect(damage({ ammo: "betaSniper", bounces: 1 })).toEqual([200, 350]);
    expect(damage({ ammo: "betaSniper", bounces: 2 })).toEqual([250, 400]);
    expect(damage({ ammo: "slug" })).toEqual([200, 400]);
  });
  it("applies spin milestones, warp and firing duty to supplies and average damage", () => {
    const machine = { ...input, cannon: "machine" } as const;
    expect(weapons({ ...machine, spin: "start" }).rate).toBeCloseTo(1 / 3);
    expect(weapons({ ...machine, spin: "ten" }).rate).toBe(1);
    expect(weapons({ ...machine, spin: "full" }).rate).toBe(2);
    expect(weapons({ ...input, warp: true }).ammo).toBe(2800);
    expect(weapons({ ...input, firing: 0 })).toMatchObject({ dps: { min: 0, max: 0 }, ammo: 0, loadersPerCannon: 0 });
    expect(weapons({ ...input, cannon: "burst" })).toMatchObject({ ammo: null, dps: null });
  });
});
