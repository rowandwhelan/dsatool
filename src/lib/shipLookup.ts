import type { Counts, ShipIndexRow, ShipRecord } from "./types.ts";

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

export function shipCode(input: string) {
  const code = input.trim().replace(/^\{\s*([a-f\d]+)\s*\}$/i, "$1");
  return /^[a-f\d]+$/i.test(code) ? code.toUpperCase() : null;
}

/** Newest first within each match group. Normalize player names and sort only once per snapshot. */
export function shipDirectory(rows: ShipIndexRow[]) {
  const byCode = new Map(rows.map((row) => [row[0], row]));
  const recent = [...rows].sort((a, b) => (a[3] === b[3] ? 0 : a[3] > b[3] ? -1 : 1));
  const names = recent.map((r) => normalize(r[1]));
  function find(text: string) {
    const query = normalize(text);
    if (!query) return recent;
    const code = shipCode(query);
    const exact: ShipIndexRow[] = [];
    const prefix: ShipIndexRow[] = [];
    const contains: ShipIndexRow[] = [];
    const codes: ShipIndexRow[] = [];
    recent.forEach((row, i) => {
      if (row[0] === code) return;
      const name = names[i]!;
      if (name === query) exact.push(row);
      else if (name.startsWith(query)) prefix.push(row);
      else if (name.includes(query)) contains.push(row);
      else if (code && row[0].startsWith(code)) codes.push(row);
    });
    const match = code && byCode.get(code);
    return (match ? [match] : []).concat(exact, prefix, contains, codes);
  }
  return { byCode, find };
}

export function validIndex(data: unknown): data is ShipIndexRow[] {
  return (
    Array.isArray(data) &&
    data.every(
      (entry) =>
        Array.isArray(entry) &&
        typeof entry[0] === "string" &&
        /^[A-F\d]+$/.test(entry[0]) &&
        typeof entry[1] === "string" &&
        Number.isInteger(entry[2]) &&
        typeof entry[3] === "string" &&
        Number.isFinite(Date.parse(entry[3])),
    )
  );
}

function validCounts(value: unknown): value is Counts {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(([id, amount]) => /^\d+$/.test(id) && Number.isFinite(amount))
  );
}

export function validRecord(value: unknown): value is ShipRecord {
  if (!value || typeof value !== "object") return false;
  const ship = value as Partial<ShipRecord>;
  return (
    typeof ship.name === "string" &&
    Number.isInteger(ship.color) &&
    typeof ship.lastSeen === "string" &&
    validCounts(ship.items) &&
    validCounts(ship.farmed) &&
    Array.isArray(ship.transfers) &&
    ship.transfers.every(
      (t) =>
        t &&
        typeof t.other === "string" &&
        /^[A-F\d]+$/.test(t.other) &&
        Number.isFinite(new Date(t.time * 1000).getTime()) &&
        typeof t.time === "number" &&
        typeof t.zone === "string" &&
        (t.realm === 0 || t.realm === 1) &&
        ["trade", "transfer", "loot"].includes(t.kind) &&
        validCounts(t.got) &&
        validCounts(t.gave),
    )
  );
}
