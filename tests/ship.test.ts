import { describe, expect, it } from "vitest";
import { fromUnit, hull, shields, speed, toUnit, weapons } from "../src/lib/ship.ts";

const base = { swap: false, matrix: 0, fuel: "cores", load: 1 } as const;
const one = (generators: number, tanks = 0) => shields({ ...base, batteries: [{ generators, tanks }] });

describe("shields", () => {
  it.each([[1, 100], [5, 357], [10, 526], [15, 625], [20, 690], [40, 816]])("%i generators make %i HP/s, as in the official guide", (n, hp) => {
    expect(Math.round(one(n).output)).toBe(hp);
  });
  it("adds 1000 HP per tank and stops at 50,000", () => {
    expect(one(0, 2).health).toBe(7000);
    expect(one(0, 45)).toMatchObject({ health: 50_000, overCap: false });
    expect(one(0, 60)).toMatchObject({ health: 50_000, overCap: true });
  });
  it("leaks 1% per second from active tanks only", () => {
    const batteries = [{ generators: 10, tanks: 10 }, { generators: 10, tanks: 10 }];
    expect(shields({ ...base, batteries }).leak).toBe(200);
    const swapped = shields({ ...base, batteries, swap: true });
    expect(swapped.leak).toBe(100);
    expect(swapped.health).toBe(15_000);
    expect(swapped.efficiency).toBe(1.5);
  });
  it("adds 25% per matrix puzzle and limits the total bonus to 150%", () => {
    expect(shields({ ...base, batteries: [{ generators: 10, tanks: 10 }], matrix: 4 }).efficiency).toBe(2);
    const batteries = Array.from({ length: 4 }, () => ({ generators: 5, tanks: 5 }));
    expect(shields({ ...base, batteries, swap: true, matrix: 4 }).efficiency).toBe(1 + 0.25 * 1 + 0.75 * 1.5);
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
  it("finds the fewest thrusters for top speed", () => {
    const { thrustersForTopSpeed: n, slots } = hull(30, 30, 12);
    expect(slots).toBe(40);
    expect(n).toBe(12);
    expect(speed(30, 30, n!)).toBeGreaterThanOrEqual(60);
    expect(speed(30, 30, n! - 1)).toBeLessThan(60);
  });
  it("handles a ship with no room", () => expect(hull(0, 0, 0)).toMatchObject({ slots: 0, cannonSlots: 0 }));
});

describe("weapons", () => {
  const input = { cannon: "cannon", ammo: "standard", count: 28, aiming: 0.5, firing: 0.5, minutes: 20 } as const;
  it("gives damage and ammo for normal cannons", () => {
    const w = weapons(input);
    expect(w.dps.max).toBeCloseTo(1866.7, 1);
    expect(w).toMatchObject({ ammo: 5600, iron: 1400, explosives: 1400, fabricators: 2, loadersPerCannon: 1 });
  });
  it("saves two thirds of the ammo with obtuse cannons", () => expect(weapons({ ...input, cannon: "obtuse" }).ammo).toBe(1400));
  it("shows zero supplies without a minus sign when no cannons fit", () => {
    const result = weapons({ ...input, count: 0 });
    for (const amount of [result.ammo, result.iron, result.explosives, result.fabricators]) expect(amount).toBe(0);
  });
  it("needs more loaders for faster cannons", () => {
    expect(weapons({ ...input, cannon: "acute" }).loadersPerCannon).toBe(2);
    expect(weapons({ ...input, cannon: "machine" }).loadersPerCannon).toBe(3);
  });
  it("gives no minimum for pellets that can miss", () => expect(weapons({ ...input, ammo: "scatter" }).dps.min).toBeNull());
});
