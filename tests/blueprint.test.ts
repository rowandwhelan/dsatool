import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { Blueprint, BuildBits, BuildCmd, Item as LibItem, encodeSync } from "dsabp-js";
import { blueprintParts, decodeBlueprint, materials, rcdFuel } from "../src/lib/blueprint.ts";
import type { Item } from "../src/lib/types.ts";

const wrap = (bytes: number[]) => `DSA:${deflateRawSync(Buffer.from(bytes)).toString("base64")}`;

describe("decodeBlueprint", () => {
  it("rounds RCD fuel up over all placed items, including repeated blocks", async () => {
    const code = encodeSync(
      new Blueprint({
        width: 32,
        height: 12,
        commands: [new BuildCmd({ x: 1, y: 1, item: LibItem.getById(232), bits: new BuildBits(2047n) })],
      }),
    );
    const decoded = await decodeBlueprint(code);
    expect(decoded.commands).toBe(1);
    expect(rcdFuel(decoded.items)).toBe(2);
    expect(rcdFuel({ 232: 1 })).toBe(1);
    expect(rcdFuel({ 232: 9, 233: 1 })).toBe(1);
  });
  it("rejects zero dimensions, empty build lists and zero placement masks", async () => {
    for (const [w, commands] of [
      [0, [0x90, 0, 0, 0, 5, 1, 0x91]],
      [10, []],
      [10, [0x90, 0, 0, 0, 5, 0, 0x91]],
    ] as const) {
      await expect(decodeBlueprint(wrap([0x90, 0, w, 10, 0x90, ...commands, 0x91, 0x91]))).rejects.toThrow(/blueprint/);
    }
  });
  it("agrees with the community library on what a blueprint contains", async () => {
    const text = encodeSync(
      new Blueprint({
        width: 32,
        height: 20,
        commands: [
          new BuildCmd({ x: 0, y: 0, item: LibItem.getById(232), bits: new BuildBits(0b10111n) }),
          new BuildCmd({ x: 5.5, y: 3, item: LibItem.getById(226) }),
          new BuildCmd({ x: 9, y: 3, item: LibItem.getById(226) }),
        ],
      }),
    );
    expect(await decodeBlueprint(text)).toEqual({ width: 32, height: 20, commands: 3, items: { 226: 2, 232: 4 } });
    expect(await decodeBlueprint(text.replace("DSA:", ""))).toMatchObject({ width: 32 });
  });
  it("counts a full row of 64 items and skips configuration commands", async () => {
    // [0, 10, 5, [[1, null], [0, 0, 0, 232, u64 max]]]
    const bytes = [
      0x90,
      0,
      10,
      5,
      0x90,
      0x90,
      1,
      0x8f,
      0x91,
      0x90,
      0,
      0,
      0,
      0x80,
      232,
      0x83,
      ...Array(8).fill(0xff),
      0x91,
      0x91,
      0x91,
    ];
    expect(await decodeBlueprint(wrap(bytes))).toMatchObject({ commands: 1, items: { 232: 64 } });
    const signed = [...bytes];
    signed[signed.indexOf(0x83)] = 0x87;
    expect((await decodeBlueprint(wrap(signed))).items).toEqual({ 232: 64 });
  });
  it.each([
    ["words", "hello there"],
    ["an empty text", ""],
    ["cut off data", wrap([0x90, 0, 10])],
    ["another shape", wrap([5])],
  ])("rejects %s with a clear message", async (_, text) => {
    await expect(decodeBlueprint(text)).rejects.toThrow(/blueprint/);
  });
  it("stops data that expands past the game's limit", async () => {
    await expect(decodeBlueprint(wrap(Array(200_000).fill(0)))).rejects.toThrow(/larger than the game allows/);
  });
});

describe("materials", () => {
  const item = (id: number, recipe?: Item["recipe"]): [number, Item] => [
    id,
    { id, name: `${id}`, desc: "", icon: "", cell: 0, rarity: 0, stack: 1, recipe },
  ];
  const byId = new Map([
    item(1),
    item(5),
    item(226),
    item(232, { count: 1, time: 1, input: [{ id: 1, count: 2 }], fabs: ["Engineering"] }),
    item(150, { count: 4, time: 1, input: [{ id: 1, count: 1 }], fabs: ["Munitions"] }),
    item(250, { count: 1, time: 1, input: [{ id: 1, count: 16 }], fabs: [] }),
  ]);
  it("excludes restricted and missing items from build and fuel totals", () => {
    const items = new Map([...byId, item(220)]);
    expect(blueprintParts({ 220: 20, 232: 8, 777: 1 }, items)).toEqual({ build: { 232: 8 }, skipped: { 220: 20, 777: 1 } });
  });
  it("breaks items down, rounds up, and keeps items that cannot be crafted", () => {
    expect(materials({ 232: 10, 150: 5, 226: 3, 250: 1, 999: 2 }, byId)).toEqual({ 1: 22, 226: 3, 250: 1, 999: 2 });
  });
});
