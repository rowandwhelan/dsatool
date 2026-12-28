import { describe, expect, it } from "vitest";
import { perKill, sourceName, spots } from "../src/lib/farming.ts";
import { usage } from "../src/lib/weapons.ts";
import { fluxValues, total } from "../src/lib/value.ts";
import { change, compact, flux, itemName, matches } from "../src/lib/format.ts";
import type { DropTable, Item, PriceData } from "../src/lib/types.ts";

describe("farming", () => {
  const rows = [
    { item: 2, zone: "Falcon", src: "Red Sniper", total: 50, grabbed: 25 },
    { item: 2, zone: "Falcon", src: "block - iron mine", total: 10, grabbed: 10 },
    { item: 1, zone: "Falcon", src: "Red Sniper", total: 99, grabbed: 0 },
  ];
  it("groups one item by source or by zone", () => {
    expect(spots(rows, 2, "source")).toHaveLength(2);
    expect(spots(rows, 2, "zone")).toEqual([{ zone: "Falcon", src: null, total: 60, grabbed: 35 }]);
    expect(sourceName("block - iron mine")).toBe("Iron mine");
  });
  it("averages drops per kill and applies the zone tier", () => {
    const drops: DropTable[] = [
      {
        bot: "Red Sniper",
        scope: "bot",
        tables: [[{ chance: 0.5, count: 64, item: "Explosives" }], [{ chance: 1, count: 4, item: "Explosives" }]],
      },
    ];
    expect(perKill(drops, "Red Sniper", "Sparrow I", "Explosives")).toBe(36);
    expect(perKill(drops, "Red Sniper", "Falcon", "Explosives")).toBe(72);
    expect(perKill(drops, "Red Sniper", "Sparrow III", "Explosives")).toBe(108);
    expect(perKill(drops, "bot - zombie", "Vulture", "Explosives")).toBeNull();
  });
});
it("adds split flak to flak and keeps each day apart", () => {
  const u = usage(
    [
      { day: "a", shots: { "Cannon > Flak Ammo": [0, 5, 5], "Acute Cannon > Flak Ammo (Split)": [1, 2, 7] } },
      { day: "b", shots: { "Cannon > \u03b2 Sniper Ammo": [1, 0, 0] } },
    ],
    "ammo",
  );
  expect(u).toEqual([
    { name: "Flak Ammo", shots: 20, ship: 1, bot: 7, daily: [20, 0] },
    { name: "Beta Sniper Ammo", shots: 1, ship: 1, bot: 0, daily: [0, 1] },
  ]);
});
it("values items by trade price, then by materials, and counts items without a price", () => {
  const item = (id: number, recipe?: Item["recipe"]): Item => ({
    id,
    name: "",
    desc: "",
    icon: "",
    cell: 0,
    rarity: 0,
    stack: 1,
    recipe,
  });
  const craft = (id: number, from: number) => item(id, { count: 1, time: 1, fabs: ["X"], input: [{ id: from, count: 8 }] });
  const values = fluxValues([item(1), item(9), craft(230, 1), craft(231, 9)], { prices: [{ id: 1, flux: 0.04 }] } as PriceData);
  expect(values.get(230)).toBeCloseTo(0.32);
  expect(values.has(231)).toBe(false);
  expect(total({ 1: 100, 5: 3, 9: 2 }, values)).toEqual({ flux: 7, unpriced: 1 });
});
it("formats numbers and names", () => {
  expect([compact(9999), compact(1234567), flux(0.04216), flux(18534), flux(3.166), flux(1.1)]).toEqual([
    "9,999",
    "1.23M",
    "0.0422",
    "18,500",
    "3.17",
    "1.10",
  ]);
  expect([change(110, 100), change(95, 100), change(5, null), change(5, 0)]).toEqual(["+10%", "\u22125.0%", null, null]);
  expect([itemName("Cannon (Packaged)"), itemName("Fabricator (Munitions, Packaged)")]).toEqual([
    "Cannon",
    "Fabricator (Munitions)",
  ]);
  expect(matches("\u03b2 ScatterShot Ammo", "beta scatter")).toBe(true);
  expect([matches("Shield Core", "core sh"), matches("Iron", "")]).toEqual([true, true]);
});
