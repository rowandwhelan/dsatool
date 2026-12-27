import { describe, expect, it } from "vitest";
import { shipCode, shipDirectory, validIndex, validRecord } from "../src/lib/shipLookup.ts";
import type { ShipIndexRow } from "../src/lib/types.ts";

const rows: ShipIndexRow[] = [
  ["DEAD", "Beacon", 0, "2026-04-01"],
  ["AA01", "DEAD", 0, "2026-04-02"],
  ["AA02", "Deadly", 0, "2026-04-04"],
  ["AA03", "Red Dead", 0, "2026-04-05"],
  ["DEAD0", "", 0, "2026-04-06"],
  ["AA04", "dead", 0, "2026-04-03"],
];
const directory = shipDirectory(rows);
const codes = (text: string) => directory.find(text).map((s) => s[0]);

describe("ship lookup", () => {
  it("orders by code, name, name prefix, substring and code prefix, newest first within each", () => {
    expect(codes(" Dead ")).toEqual(["DEAD", "AA04", "AA01", "AA02", "AA03", "DEAD0"]);
  });
  it("accepts copied ship codes and respects braces in actual names", () => {
    expect(codes("{dead}")).toEqual(["DEAD", "DEAD0"]);
    expect(shipCode(" { abc } ")).toBe("ABC");
    expect(shipCode("{a}{bc}")).toBeNull();
    expect(shipCode("../AB")).toBeNull();
    expect(shipDirectory([["AB", "{ Fleet }", 0, "2026-04-01"]]).find("{ fleet }")).toHaveLength(1);
  });
  it("keeps unnamed ships and all matches beyond the first page without changing the source", () => {
    expect(codes(" ")[0]).toBe("DEAD0");
    expect(rows[0]?.[0]).toBe("DEAD");
    const many = Array.from({ length: 80 }, (_, i): ShipIndexRow => [i.toString(16).toUpperCase(), "Storage", 0, "2026-04-01"]);
    expect(shipDirectory(many).find("storage")).toHaveLength(80);
  });
});

describe("ship snapshots", () => {
  it("rejects incomplete or malformed index entries", () => {
    expect(validIndex(rows)).toBe(true);
    expect(validIndex([["DEAD", "Ship", 0, "invalid"]])).toBe(false);
    expect(validIndex([null])).toBe(false);
  });
  it("distinguishes empty ships from missing records and broken transfers", () => {
    const empty = { name: "", color: 0, lastSeen: "2026-04-05", items: {}, farmed: {}, transfers: [] };
    expect(validRecord(empty)).toBe(true);
    expect(validRecord(undefined)).toBe(false);
    expect(validRecord({ ...empty, transfers: [{}] })).toBe(false);
    expect(validRecord({ ...empty, items: { 5: "1" } })).toBe(false);
  });
});
