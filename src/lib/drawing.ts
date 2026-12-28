/** Draws a blueprint with the textures from the game. This file and its libraries load only when they are needed. */
import { BuildCmd, ConfigCmd, FixedAngle, decodeSync, type Item, type Shape } from "dsabp-js";

/** One placed item, in canvas pixels. */
export interface Piece {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Drawing {
  width: number;
  height: number;
  pieces: Piece[];
}
/** Blocks of space around the hull, for cannons and thrusters. */
const MARGIN = 3;

export const imagePath = (name: string) => (name.startsWith("item/") ? `/data/icons/${name}.png` : `/images/game/${name}.png`);
/**
 * dsabp-js starts a worker that imports the file it is in. A worker has no page to draw on, so the
 * drawing library must stay in a file of its own. The worker also needs names that the build shortens,
 * so decode without it.
 */
async function library() {
  const lib = await import("dsabp-js-img");
  lib.setCustomImagePathHandler(imagePath);
  return lib;
}

function* placements(commands: unknown[]): Generator<{ item: Item; x: number; y: number; shape?: Shape; config?: ConfigCmd }> {
  let config: ConfigCmd | undefined;
  for (const cmd of commands) {
    if (cmd instanceof ConfigCmd) config = cmd;
    if (!(cmd instanceof BuildCmd)) continue;
    const { item, x, y, shape } = cmd;
    if (!item || x === undefined || y === undefined) continue;
    const columns = cmd.bits ? cmd.bits.toArray() : [true];
    for (const [i, on] of columns.entries()) if (on) yield { item, x: x + i, y, shape, config };
  }
}

export async function draw(canvas: HTMLCanvasElement, text: string): Promise<Drawing> {
  const blueprint = decodeSync(text.trim());
  const { BpRenderer, getDrawItemData, getShipBackgroundData } = await library();
  // Draw on a spare canvas, so that a newer blueprint cannot mix with this one.
  const spare = document.createElement("canvas");
  const renderer = new BpRenderer(spare as never);
  await renderer.render(blueprint, MARGIN);

  const { tiles } = await getShipBackgroundData(renderer, blueprint);
  const offset = Math.ceil(MARGIN * renderer.squareSize);
  const pieces: Piece[] = [];
  for (const { item, x, y, shape, config } of placements(blueprint.commands ?? [])) {
    const tile = tiles[x]?.[y]?.type;
    const onHull = tile && tile !== "paint" && item.buildInfo?.[0]?.allow_world;
    const vertical = y === 0 ? FixedAngle.DOWN : FixedAngle.UP;
    const side = !onHull ? undefined : tile === "wallV" ? (x === 0 ? FixedAngle.LEFT : FixedAngle.RIGHT) : vertical;
    const [part] = await getDrawItemData(renderer, item, x, y, shape, config, side as FixedAngle);
    if (!part) continue;
    pieces.push({
      id: item.id,
      x: offset + part.pos.x + part.drawPosOff.x,
      y: offset + part.pos.y + part.drawPosOff.y,
      w: part.size.w,
      h: part.size.h,
    });
  }
  canvas.width = spare.width;
  canvas.height = spare.height;
  canvas.getContext("2d")!.drawImage(spare, 0, 0);
  return { width: spare.width, height: spare.height, pieces };
}

/** The smallest piece at a point, because a tank can sit inside a larger frame. */
export const pieceAt = (pieces: Piece[], x: number, y: number) =>
  pieces
    .filter((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h)
    .reduce<Piece | null>((best, p) => (best && best.w * best.h <= p.w * p.h ? best : p), null);
