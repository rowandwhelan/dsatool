import { expect, it } from "vitest";
import { filterDrops, perKill, yieldFor } from "../src/lib/farming.ts";
import type { DropTable } from "../src/lib/types.ts";
import { compact } from "../src/lib/format.ts";

const drops: DropTable[] = [
  {
    bot: "The Lazer Enthusiast",
    scope: "bot",
    tables: [
      [
        { item: "Flux Crystals", count: 64, chance: 0.45 },
        { item: "Flux RCD", count: 1, chance: 0.1 },
      ],
      [{ item: "Flak Ammo", count: 1000, chance: 0.25 }],
    ],
  },
  { bot: "Eliminator", scope: "bot", tables: [] },
  {
    bot: "Anarchic",
    scope: "zone",
    tables: [
      [
        { item: "Advanced Logistics Controller", count: 1, chance: 0.002 },
        { item: null, count: 0, chance: 0.998 },
      ],
    ],
  },
];
const bot = drops[0]!.bot;
const bonus = "Advanced Logistics Controller";

it("uses the Anarchic bonus table only for bots in Raven and Falcon", () => {
  for (const zone of ["Falcon", "Raven"]) {
    expect(yieldFor(drops, bot, zone, bonus)).toEqual({ average: 0.004, source: drops[2] });
    expect(perKill(drops, bot, zone, "Flux Crystals")).toBeCloseTo(57.6);
    expect(perKill(drops, "block - vault", zone, bonus)).toBeNull();
  }
  expect(perKill(drops, bot, "Sparrow II", bonus)).toBeNull();
  expect(perKill(drops, bot, "Sparrow II", "Flak Ammo")).toBe(500);
  expect(perKill(drops, bot, "Sparrow III", "Flak Ammo")).toBe(750);
  expect(perKill(drops, bot, "Falcon", "Unlisted")).toBeNull();
  expect(compact(1 / 30)).toBe("0.0333");
});

it("matches across bot and item names without changing roll numbers or odds", () => {
  expect(filterDrops(drops, null, "lazer flak")).toMatchObject([
    { rolls: [{ number: 2, entries: [{ item: "Flak Ammo", chance: 0.25 }] }] },
  ]);
  expect(filterDrops(drops, bot, "rcd")[0]?.rolls[0]?.entries).toHaveLength(1);
  expect(filterDrops(drops, bot, "Anarchic")).toEqual([]);
  expect(filterDrops(drops, "Eliminator", "")).toMatchObject([{ rolls: [] }]);
  expect(filterDrops(drops, null, "nothing")).toMatchObject([{ title: "Anarchic zone bonus" }]);
});
