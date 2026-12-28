import { useMemo } from "preact/hooks";
import { useParam } from "./data.ts";
import { MAX_SERIES } from "./chart.tsx";

export function useSelection(param: string, defaults: string[], valid: Set<string>, separator = "|") {
  const [raw, write] = useParam(param);
  // Keep empty positions so removing a line does not recolor the others.
  const slots = useMemo(() => {
    const seen = new Set<string>();
    return (raw === null ? defaults : raw.split(separator)).slice(0, MAX_SERIES).map((id) => {
      if (!id || seen.has(id) || !valid.has(id)) return "";
      seen.add(id);
      return id;
    });
  }, [raw, defaults, valid, separator]);
  const chosen = slots.flatMap((id, i) => (id ? [{ id, slot: i + 1 }] : []));
  const full = chosen.length === MAX_SERIES;
  function toggle(id: string) {
    const next = slots.slice();
    const index = slots.indexOf(id);
    if (index >= 0) next[index] = "";
    else if (slots.includes("")) next[slots.indexOf("")] = id;
    else if (!full) next.push(id);
    else return;
    write(next.join(separator));
  }
  return {
    chosen,
    slots,
    toggle,
    /** Replaces every line. */
    set: (ids: string[]) => write(ids.slice(0, MAX_SERIES).join(separator)),
    full,
    remove: (slot: number) => toggle(slots[slot - 1]!),
    clear: () => write("none"),
    swatch: (id: string) => (
      <i
        class={slots.includes(id) ? "swatch chosen" : "swatch"}
        style={slots.includes(id) ? { background: `var(--series-${slots.indexOf(id) + 1})` } : undefined}
      />
    ),
    help: full ? "Remove a line to compare another." : "Select rows to add lines, up to six.",
  };
}
