import { canCraft, materials } from "./blueprint.ts";
import type { Counts, Item, PriceData } from "./types.ts";

export const FLUX = 5;

/** Flux for one of each item: from trades, or from materials for items that can be crafted. */
export function fluxValues(items: Item[], data: PriceData): Map<number, number> {
  const values = new Map<number, number>([[FLUX, 1], ...data.prices.map((p) => [p.id, p.flux] as [number, number])]);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const item of items) {
    if (values.has(item.id) || !canCraft(item)) continue;
    const parts = Object.entries(materials({ [item.id]: 1 }, byId, false));
    if (parts.every(([id]) => values.has(Number(id))))
      values.set(
        item.id,
        parts.reduce((sum, [id, n]) => sum + n * values.get(Number(id))!, 0),
      );
  }
  return values;
}

export function total(items: Counts, values: Map<number, number>) {
  let flux = 0;
  let unpriced = 0;
  for (const [id, n] of Object.entries(items)) {
    const v = values.get(Number(id));
    if (v === undefined) unpriced++;
    else flux += v * n;
  }
  return { flux, unpriced };
}
