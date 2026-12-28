import type { Counts, Item } from "./types.ts";

/** Decoder for ship blueprints. Spec: https://drednot.io/c/coder-docs/t/blueprint-specification */

const MAX_TEXT = 10_000;
const MAX_BYTES = 30_000;
export const MAX_COMMANDS = 1000;

export class BlueprintError extends Error {}

export interface Blueprint {
  width: number;
  height: number;
  commands: number;
  items: Counts;
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // Stop early, so that a small text cannot expand without limit.
    if (size > MAX_BYTES) {
      void reader.cancel();
      throw new BlueprintError("This blueprint is larger than the game allows.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) (out.set(c, at), (at += c.length));
  return out;
}

const END = Symbol("end");
type Value = number | bigint | string | boolean | null | Uint8Array | Value[];

function parse(bytes: Uint8Array): Value {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const take = (n: number) => ((at += n), at - n);
  const chunk = (n: number) => {
    const from = take(n);
    if (at > bytes.length) throw new RangeError("cut off");
    return bytes.slice(from, at);
  };
  const length = [() => view.getUint8(take(1)), () => view.getUint16(take(2), true), () => view.getUint32(take(4), true)];
  const list = (end: number, depth: number): Value[] => {
    if (depth > 8) throw new RangeError("too deep");
    const out: Value[] = [];
    for (let v = next(end, depth); v !== END; v = next(end, depth)) out.push(v as Value);
    return out;
  };
  function next(end: number, depth: number): Value | typeof END {
    const tag = view.getUint8(take(1));
    if (tag <= 0x3f) return tag;
    if (tag <= 0x7f) return tag - 0x80;
    if (tag === end) return END;
    switch (tag) {
      case 0x80:
        return view.getUint8(take(1));
      case 0x81:
        return view.getUint16(take(2), true);
      case 0x82:
        return view.getUint32(take(4), true);
      case 0x83:
        return view.getBigUint64(take(8), true);
      case 0x84:
        return view.getInt8(take(1));
      case 0x85:
        return view.getInt16(take(2), true);
      case 0x86:
        return view.getInt32(take(4), true);
      case 0x87:
        return view.getBigInt64(take(8), true);
      case 0x88:
        return view.getFloat32(take(4), true);
      case 0x89:
        return view.getFloat64(take(8), true);
      case 0x8a:
      case 0x8b:
      case 0x8c:
        return new TextDecoder().decode(chunk(length[tag - 0x8a]!()));
      case 0x8d:
        return true;
      case 0x8e:
        return false;
      case 0x8f:
        return null;
      case 0x90:
        return list(0x91, depth + 1);
      case 0x92:
        return list(0x93, depth + 1);
      case 0x94:
      case 0x95:
      case 0x96:
        return chunk(length[tag - 0x94]!());
      default:
        throw new RangeError(`tag ${tag}`);
    }
  }
  const root = next(-1, 0) as Value;
  if (at !== bytes.length) throw new RangeError("trailing data");
  return root;
}

/** Each set bit places one item. Signed values are read as their 64 raw bits. */
function countBits(bits: number | bigint): number {
  let n = 0;
  for (let b = BigInt.asUintN(64, BigInt(bits)); b; b &= b - 1n) n++;
  return n;
}

export async function decodeBlueprint(text: string): Promise<Blueprint> {
  const base64 = text.trim().replace(/^DSA:/, "").replace(/\s+/g, "");
  if (base64.length > MAX_TEXT) throw new BlueprintError("This blueprint is longer than the game allows.");
  let root: Value;
  try {
    root = parse(await inflate(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))));
  } catch (e) {
    if (e instanceof BlueprintError) throw e;
    throw new BlueprintError("This is not a blueprint, or part of it is missing. Copy it again from the game.");
  }
  const [version, width, height, commands] = Array.isArray(root) ? root : [];
  if (
    (version !== 0 && version !== -1) ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    ![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 100) ||
    !Array.isArray(commands)
  ) {
    throw new BlueprintError("This blueprint uses a format that this page cannot read.");
  }
  const items: Counts = {};
  let builds = 0;
  for (const command of commands) {
    if (!Array.isArray(command) || !Number.isInteger(command[0])) throw new BlueprintError("Invalid blueprint command.");
    if (command[0] !== 0) continue;
    const [, x, y, item, bits] = command;
    if (
      typeof item !== "number" ||
      !Number.isInteger(item) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      (bits !== undefined && (bits === 0 || bits === 0n || (typeof bits !== "bigint" && !Number.isSafeInteger(bits))))
    )
      throw new BlueprintError("This blueprint uses a format that this page cannot read.");
    builds++;
    items[item] = (items[item] ?? 0) + (typeof bits === "number" || typeof bits === "bigint" ? countBits(bits) : 1);
  }
  if (!builds) throw new BlueprintError("This blueprint has no build commands.");
  return { width, height, commands: builds, items };
}

export const canCraft = (item: Item | undefined) => Boolean(item?.recipe?.input.length && item.recipe.fabs.length);

/** Breaks items down to materials. Items with no recipe stay as they are. */
export function materials(items: Counts, byId: Map<number, Item>, whole = true): Counts {
  const out: Counts = {};
  const visit = (id: number, count: number, depth: number) => {
    const item = byId.get(id);
    if (!canCraft(item) || depth > 5) out[id] = (out[id] ?? 0) + count;
    else for (const part of item!.recipe!.input) visit(part.id, (count / item!.recipe!.count) * part.count, depth + 1);
  };
  for (const [id, count] of Object.entries(items)) visit(Number(id), count, 0);
  if (whole) for (const id in out) out[id] = Math.ceil(out[id]! - 1e-9);
  return out;
}

/** Based on Blueyescat/dsatools, bpeditor/util.ts. Each mask bit places one object. */
export function rcdFuel(items: Counts) {
  return Math.ceil(Object.values(items).reduce((n, count) => n + count, 0) / 10);
}

// Items explicitly skipped by the game, as listed under Limits in the blueprint spec.
const EXCLUDED = new Set([121, 122, 218, 219, 220, 239, 243, 253]);
export function blueprintParts(counts: Counts, catalog: Map<number, Item>) {
  const build: Counts = {},
    skipped: Counts = {};
  for (const [id, n] of Object.entries(counts)) {
    const key = Number(id);
    if (EXCLUDED.has(key) || !catalog.has(key)) skipped[id] = n;
    else build[id] = n;
  }
  return { build, skipped };
}
