import type { DropTable } from "../src/lib/types.ts";

/**
 * Reads bot_drops.txt. Bots start at column 0, tables are indented once, and rows twice.
 * A line that fits none of these stops the run, so a format change cannot silently lose drops.
 */
export function parseDrops(text: string): DropTable[] {
  const out: DropTable[] = [];
  let scope: DropTable["scope"] = "bot";
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (/^==.*zone.*==$/i.test(line)) {
      scope = "zone";
      continue;
    }
    if (/^\S/.test(line)) {
      out.push({ bot: line.trim(), scope, tables: [] });
      continue;
    }
    const bot = out.at(-1);
    const row = /^\s+([\d.]+)%\s+(?:(\d+)x (.+)|Nothing)$/.exec(line.trimEnd());
    if (bot && /^\s+Table \d+$/.test(line)) bot.tables.push([]);
    else if (bot && row) bot.tables.at(-1)!.push({ chance: Number(row[1]) / 100, count: Number(row[2] ?? 0), item: row[3] ?? null });
    else if (!(bot && line.trim() === "No Drops")) throw new Error(`bot_drops.txt has a line that is not understood: ${line}`);
  }
  if (out.length === 0) throw new Error("bot_drops.txt has no bots");
  return out;
}
