import type { PackedShips, ShipIndexRow } from "./types.ts";

const DAY_MS = 86_400_000;

/**
 * The list of every ship is large, so it is stored by column. Codes are sorted, and each one is
 * the distance from the one before it. Days count back from the newest.
 */
export function packShips(rows: ShipIndexRow[]): PackedShips {
  const sorted = [...rows].sort((a, b) => parseInt(a[0], 16) - parseInt(b[0], 16));
  const newest = sorted.reduce((max, r) => (r[3] > max ? r[3] : max), "");
  let previous = 0;
  return {
    newest,
    codes: sorted
      .map(([code]) => {
        const n = parseInt(code, 16);
        const step = (n - previous).toString(36);
        previous = n;
        return step;
      })
      .join(" "),
    // The game does not allow line breaks in names. Replace them anyway, so that one name cannot shift the others.
    names: sorted.map((r) => r[1].replace(/\n/g, " ")).join("\n"),
    colors: sorted.map((r) => r[2].toString(36)).join(" "),
    days: sorted.map((r) => Math.round((Date.parse(newest) - Date.parse(r[3])) / DAY_MS).toString(36)).join(" "),
  };
}

export function unpackShips(packed: PackedShips): ShipIndexRow[] | null {
  const { newest, codes, names, colors, days } = packed;
  if (![newest, codes, names, colors, days].every((v) => typeof v === "string") || !Number.isFinite(Date.parse(newest)))
    return null;
  const [name, color, day] = [names.split("\n"), colors.split(" "), days.split(" ")];
  const steps = codes.split(" ");
  if (![name, color, day].every((column) => column.length === steps.length)) return null;
  const dates = new Map<string, string>();
  const date = (ago: string) => {
    if (!dates.has(ago)) dates.set(ago, new Date(Date.parse(newest) - parseInt(ago, 36) * DAY_MS).toISOString().slice(0, 10));
    return dates.get(ago)!;
  };
  let code = 0;
  return steps.map((step, i) => [
    (code += parseInt(step, 36)).toString(16).toUpperCase(),
    name[i]!,
    parseInt(color[i]!, 36),
    date(day[i]!),
  ]);
}
