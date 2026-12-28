/** Puts every item icon in one picture, so that a page needs one download instead of one for each item. */
import { PNG } from "pngjs";
import { ICON_COLUMNS, ICON_SIZE } from "../src/lib/icon.ts";

/** Scales by area, because a few icons are larger than the others. */
function resize(from: PNG): PNG {
  if (from.width === ICON_SIZE && from.height === ICON_SIZE) return from;
  const to = new PNG({ width: ICON_SIZE, height: ICON_SIZE });
  const stepX = from.width / ICON_SIZE,
    stepY = from.height / ICON_SIZE;
  for (let y = 0; y < ICON_SIZE; y++) {
    for (let x = 0; x < ICON_SIZE; x++) {
      let area = 0,
        alpha = 0;
      const color = [0, 0, 0];
      for (let sy = Math.floor(y * stepY); sy < Math.min(from.height, (y + 1) * stepY); sy++) {
        for (let sx = Math.floor(x * stepX); sx < Math.min(from.width, (x + 1) * stepX); sx++) {
          const part =
            (Math.min(sx + 1, (x + 1) * stepX) - Math.max(sx, x * stepX)) *
            (Math.min(sy + 1, (y + 1) * stepY) - Math.max(sy, y * stepY));
          const at = (sy * from.width + sx) * 4;
          const a = from.data[at + 3]! * part;
          for (let c = 0; c < 3; c++) color[c]! += from.data[at + c]! * a;
          alpha += a;
          area += part;
        }
      }
      const at = (y * ICON_SIZE + x) * 4;
      for (let c = 0; c < 3; c++) to.data[at + c] = alpha ? Math.round(color[c]! / alpha) : 0;
      to.data[at + 3] = Math.round(alpha / area);
    }
  }
  return to;
}

/** Icons in item order. A missing icon leaves its cell empty. */
export function iconSheet(icons: (Buffer | null)[]): Buffer {
  if (icons.length > ICON_COLUMNS ** 2) throw new Error("The icon sheet is full. Raise ICON_COLUMNS");
  const sheet = new PNG({ width: ICON_COLUMNS * ICON_SIZE, height: ICON_COLUMNS * ICON_SIZE });
  icons.forEach((file, i) => {
    if (!file) return;
    const icon = resize(PNG.sync.read(file));
    PNG.bitblt(icon, sheet, 0, 0, ICON_SIZE, ICON_SIZE, (i % ICON_COLUMNS) * ICON_SIZE, Math.floor(i / ICON_COLUMNS) * ICON_SIZE);
  });
  // Hidden colors under transparent pixels only make the file larger.
  for (let at = 0; at < sheet.data.length; at += 4) if (!sheet.data[at + 3]) sheet.data.fill(0, at, at + 3);
  return PNG.sync.write(sheet, { deflateLevel: 9, deflateStrategy: 0 });
}
