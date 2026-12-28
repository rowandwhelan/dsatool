const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });
const three = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });
const exactlyThree = new Intl.NumberFormat("en-US", { minimumSignificantDigits: 3, maximumSignificantDigits: 3 });

export const count = (n: number) => whole.format(n);
export const compact = (n: number) => (Math.abs(n) < 10_000 ? (Number.isInteger(n) ? whole : three).format(n) : short.format(n));
/** Flux amounts. Three digits are as exact as the prices are. */
export const flux = (n: number) => (n >= 1000 ? whole.format(Number(n.toPrecision(3))) : exactlyThree.format(n));
export const percent = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;
export const change = (now: number | null, before: number | null) => {
  if (now === null || !before) return null;
  const c = now / before - 1;
  return `${c >= 0 ? "+" : "\u2212"}${Math.abs(c * 100).toFixed(Math.abs(c) < 0.1 ? 1 : 0)}%`;
};
const dayFormat = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const day = (iso: string) => dayFormat.format(Date.parse(iso));
const timeFormat = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const moment = (seconds: number) => timeFormat.format(seconds * 1000);
export function duration(seconds: number) {
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
/** Names in the game data say "(Packaged)" for anything that can be built, and mark beta items with a Greek letter. */
export const itemName = (name: string) =>
  name
    .replace(/ \(Packaged\)$/, "")
    .replace(/, Packaged\)$/, ")")
    .replace(/^\u03b2 /, "Beta ");
const searchable = (s: string) => s.toLowerCase().replace(/\u03b2/g, "beta");
export const matches = (name: string, query: string) => {
  const text = searchable(name);
  return searchable(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
};
