/**
 * Reads each day's log once and keeps only the ship activity that the site needs.
 * Usage: tsx pipeline/days.ts [shard/shards], for example 0/8.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readDay, type LogRow } from "./exchanges.ts";
import { MissingDump, STATE, addDays, dayFile, dayRange, pool, writeState } from "./source.ts";

export const PRICE_DAYS = 180;

/** Dumps appear just after 00:00 UTC. If today's is not up yet, yesterday's is the newest. */
export async function newestDay(): Promise<string> {
  // Lets a developer rebuild an older day from the data in .state, without the network.
  if (process.env.DSA_DAY) return process.env.DSA_DAY;
  const today = new Date().toISOString().slice(0, 10);
  for (const day of [today, addDays(today, -1), addDays(today, -2)]) {
    try {
      await dayFile(day, "summary.json");
      return day;
    } catch (e) {
      if (!(e instanceof MissingDump)) throw e;
    }
  }
  throw new Error("No dump in the last three days");
}

export const dayState = (day: string) => `days/${day}.json.gz`;

export async function readMissingDays(latest: string, shard = 0, shards = 1) {
  const missing = dayRange(addDays(latest, 1 - PRICE_DAYS), latest).filter(
    (day, i) => i % shards === shard && !existsSync(join(STATE, dayState(day))),
  );
  await pool(missing, 2, async (day) => {
    try {
      await writeState(dayState(day), readDay((await dayFile(day, "log.json.gz")) as LogRow[]));
    } catch (e) {
      if (!(e instanceof MissingDump)) throw e;
      console.warn(`No log for ${day}`);
    }
  });
  console.log(`Read ${missing.length} days`);
}

if (process.argv[1]?.endsWith("days.ts")) {
  const [shard, shards] = (process.argv[2] ?? "0/1").split("/").map(Number);
  await readMissingDays(await newestDay(), shard, shards);
}
