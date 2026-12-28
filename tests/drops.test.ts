import { expect, it } from "vitest";
import { parseDrops } from "../pipeline/drops.ts";

const TEXT = `Orange Fool
    Table 1
        93.8%    12x Standard Ammo
        6.3%     1x Cannon (Packaged)

Eliminator
    No Drops

== Zone Rare Drops (all bots in the zone) ==

Anarchic
    Table 1
        0.2%     1x Advanced Logistics Controller
        99.8%    Nothing
`;
it("reads bots, empty bots and zone drops", () => {
  const [fool, none, zone] = parseDrops(TEXT);
  expect(fool).toEqual({
    bot: "Orange Fool",
    scope: "bot",
    tables: [
      [
        { chance: 0.938, count: 12, item: "Standard Ammo" },
        { chance: 0.063, count: 1, item: "Cannon (Packaged)" },
      ],
    ],
  });
  expect(none).toEqual({ bot: "Eliminator", scope: "bot", tables: [] });
  expect(zone).toMatchObject({ bot: "Anarchic", scope: "zone" });
  expect(zone!.tables[0]![1]).toEqual({ chance: 0.998, count: 0, item: null });
});
it("fails when the format changes", () =>
  expect(() => parseDrops("Bot\n    Table 1\n        half: 3 Iron\n")).toThrow(/not understood/));
