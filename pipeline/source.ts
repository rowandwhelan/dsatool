import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

/** Official economy dumps. Format: https://drednot.io/c/coder-docs/t/economy-data-dumps */
const BASE = "https://pub.drednot.io/prod/econ";
export const FIRST_DAY = "2022-11-23";
export const STATE = process.env.DSA_STATE ?? ".state";

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
/** The dump folders do not pad the month and day: 2026_1_7. */
const folder = (day: string) => day.split("-").map(Number).join("_");

export class MissingDump extends Error {}

async function get(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.status === 404) throw new MissingDump(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e instanceof MissingDump || attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

/** Set DSA_DUMP_DIR to a folder with downloaded dumps to use them instead of the network. */
async function local(...path: string[]): Promise<Buffer | null> {
  const file = process.env.DSA_DUMP_DIR && join(process.env.DSA_DUMP_DIR, ...path);
  return file && existsSync(file) ? readFile(file) : null;
}

export async function dayFile(day: string, file: string): Promise<unknown> {
  const raw = (await local(file, folder(day))) ?? (await get(`${BASE}/${folder(day)}/${file}`));
  return JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
}
/** The schema and drop table are cached hard upstream, so ask for a fresh copy. */
export const sharedFile = async (file: string) => ((await local(file)) ?? (await get(`${BASE}/${file}?t=${Date.now()}`))).toString("utf8");
export const icon = (image: string) => get(`https://drednot.io/img/${image}.png`);

export async function readState<T>(name: string): Promise<T | null> {
  const path = join(STATE, name);
  return existsSync(path) ? (JSON.parse(gunzipSync(await readFile(path)).toString("utf8")) as T) : null;
}
export async function writeState(name: string, value: unknown) {
  const path = join(STATE, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, gzipSync(JSON.stringify(value), { level: 9 }));
}

export async function pool<T>(jobs: T[], size: number, run: (job: T) => Promise<void>) {
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let job = queue.shift(); job !== undefined; job = queue.shift()) await run(job);
    }),
  );
}
