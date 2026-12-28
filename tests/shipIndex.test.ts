import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { iconSheet } from "../pipeline/sheet.ts";
import { ICON_COLUMNS, ICON_SIZE, iconPosition } from "../src/lib/icon.ts";
import { packShips, unpackShips } from "../src/lib/shipIndex.ts";
import type { ShipIndexRow } from "../src/lib/types.ts";

describe("packed ship list", () => {
  const rows: ShipIndexRow[] = [
    ["1A2B3", "Beacon", 0xffffff, "2026-03-31"],
    ["7", "", 0, "2026-04-02"],
    ["FF", "\u6b66\u8535 \u{1f451}", 0x1234, "2026-02-28"],
    ["FE", "two  spaces ", 1, "2026-04-02"],
  ];
  it("restores every ship, sorted by code", () => {
    expect(unpackShips(packShips(rows))).toEqual([rows[1], rows[3], rows[2], rows[0]]);
  });
  it("keeps one odd name from shifting the others", () => {
    const packed = packShips([
      ["1", "a\nb", 0, "2026-01-01"],
      ["2", "c", 0, "2026-01-01"],
    ]);
    expect(unpackShips(packed)?.map((r) => r[1])).toEqual(["a b", "c"]);
  });
  it("rejects a file that is cut off", () => {
    const packed = packShips(rows);
    expect(unpackShips({ ...packed, colors: packed.colors.slice(0, 4) })).toBeNull();
    expect(unpackShips({ ...packed, newest: "" })).toBeNull();
    expect(unpackShips({} as never)).toBeNull();
  });
});

describe("icon sheet", () => {
  const icon = (size: number, color: [number, number, number, number]) => {
    const png = new PNG({ width: size, height: size });
    for (let i = 0; i < png.data.length; i += 4) png.data.set(color, i);
    return PNG.sync.write(png);
  };
  it("puts icons of any size in their own cells", () => {
    const sheet = PNG.sync.read(iconSheet([icon(32, [255, 0, 0, 255]), null, icon(44, [0, 0, 255, 128])]));
    const at = (cell: number) => {
      const x = (cell % ICON_COLUMNS) * ICON_SIZE + ICON_SIZE / 2,
        y = Math.floor(cell / ICON_COLUMNS) * ICON_SIZE + ICON_SIZE / 2;
      return [...sheet.data.subarray((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 4)];
    };
    expect([at(0), at(1), at(2), at(3)]).toEqual([
      [255, 0, 0, 255],
      [0, 0, 0, 0],
      [0, 0, 255, 128],
      [0, 0, 0, 0],
    ]);
  });
  it("points at the corners of the sheet", () => {
    expect(iconPosition(0)).toBe("0% 0%");
    expect(iconPosition(ICON_COLUMNS ** 2 - 1)).toBe("100% 100%");
  });
});
