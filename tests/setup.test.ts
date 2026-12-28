import { describe, expect, it } from "vitest";
import { readSetup, writeSetup, type Setup } from "../src/lib/setup.ts";
import { itemName } from "../src/lib/format.ts";

const start = readSetup("");
const custom: Setup = {
  width: 78,
  height: 12,
  thrusters: 9,
  starter: 2,
  cannons: 0,
  seconds: 90.5,
  batteries: [
    { generators: 20, tanks: 10 },
    { generators: 0, tanks: 4 },
  ],
  active: 1,
  matrix: 3,
  fuel: "boosters",
  load: 0.35,
  safe: true,
  warp: true,
  cannon: "machine",
  ammo: "betaFlak",
  damage: 0,
  close: true,
  bounces: 2,
  spin: "ten",
  burstRate: 1.25,
  aiming: 1,
  firing: 0,
  minutes: 0,
};

describe("ship links", () => {
  it("keeps the address clean for the starting ship", () => expect(writeSetup(start)).toBe(""));
  it("restores every value, including zeros that differ from the start", () => {
    for (const name of Object.keys(start) as (keyof Setup)[]) expect(custom[name], name).not.toEqual(start[name]);
    expect(readSetup("?" + writeSetup(custom))).toEqual(custom);
  });
  it("only writes what changed", () => expect(writeSetup({ ...start, width: 45 })).toBe("w=45"));
  it.each([
    "?w=-1&h=1e9&thrusters=1.5&load=2&burn=0&minutes=abc&damage=&aim=NaN",
    "?ammo=toString&cannon=__proto__&fuel=coal&spin=&safe=yes&warp=0",
    "?shields=20x10x5&projector=0",
    "?shields=1x1_1x1_1x1_1x1_1x1_1x1_1x1",
    "?shields=&projector=9&other=1",
  ])("ignores values that the form could not produce: %s", (link) => expect(readSetup(link)).toEqual(start));
  it("does not keep a projector for a battery that is not there", () => {
    expect(readSetup("?shields=1x1_2x2&projector=1").active).toBe(1);
    expect(readSetup("?shields=1x1_2x2&projector=2").active).toBeNull();
  });
});

it("names items the way players do", () => {
  expect(itemName("Burst Cannon (Packaged)")).toBe("Burst Cannon");
  expect(itemName("Thruster (Starter, Packaged)")).toBe("Thruster (Starter)");
  expect(itemName("\u03b2 ScatterShot Ammo")).toBe("Beta ScatterShot Ammo");
});
