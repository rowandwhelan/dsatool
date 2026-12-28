import { useEffect, useMemo, useState } from "preact/hooks";
import arrow from "lucide-static/icons/arrow-up-right.svg?raw";
import { mount, Bone, BoneRows, Failed, Head, Icon, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart } from "../ui/chart.tsx";
import { useSelection } from "../ui/compare.tsx";
import { load, useData, useItems, useOption, useParam } from "../ui/data.ts";
import type { EconomyRow, EconomySeries, Item } from "../lib/types.ts";
import { change, compact, count, day, itemName, matches } from "../lib/format.ts";

const RANGES = [
  ["30", "30 days"],
  ["90", "90 days"],
  ["365", "1 year"],
  ["all", "All"],
] as const;
const DEFAULT = ["1", "2", "5"];
/** The item groups from the first version of this page. */
const GROUPS: [string, number[]][] = [
  ["Materials", [1, 2, 4, 5]],
  ["Shields", [123, 256, 257]],
  ["Cannons", [226, 263, 265, 229, 228]],
  ["Ultra rares", [305, 307, 306, 102, 246]],
  ["Scanners", [120, 115, 116]],
  ["Balls", [51, 53, 55, 56]],
  ["Vulture items", [162, 164, 258]],
  ["Ice, RCD and backpacks", [234, 122, 108]],
];
const isDay = (text: string | null): text is string => !!text && /^\d{4}-\d{2}-\d{2}$/.test(text);

function Economy() {
  const items = useItems(),
    days = useData<string[]>("economy/days.json"),
    latest = useData<EconomyRow[]>("economy/latest.json");
  const [range, setRange] = useOption(
    "range",
    RANGES.map((v) => v[0]),
    "90",
  );
  const [fromParam, setFrom] = useParam("from", true);
  const [toParam, setTo] = useParam("to", true);
  const [kind, setKind] = useOption("view", ["held", "moved"] as const, "held");
  const [log, setLog] = useState(false);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; list: EconomySeries[] | null } | null>(null);
  const [attempt, retry] = useState(0);
  const valid = useMemo(() => new Set(latest.data?.map((r) => String(r.id))), [latest.data]);
  const sel = useSelection("items", DEFAULT, valid, ",");
  const key = sel.slots.join(",");
  useEffect(() => {
    let current = true;
    Promise.all(sel.chosen.map((c) => load<EconomySeries>(`economy/${c.id}.json`))).then(
      (list) => current && setLoaded({ key, list }),
      () => current && setLoaded({ key, list: null }),
    );
    return () => {
      current = false;
    };
  }, [key, attempt]);
  const all = days.data;
  const firstDay = all?.[0] ?? "",
    lastDay = all?.at(-1) ?? "";
  const custom = isDay(fromParam) || isDay(toParam);
  const start = isDay(fromParam)
    ? fromParam
    : range === "all" || custom
      ? firstDay
      : (all?.[Math.max(0, all.length - Number(range))] ?? "");
  const end = isDay(toParam) ? toParam : lastDay;
  const chart = useMemo(() => {
    if (!loaded?.list || loaded.key !== key || !all || !items.byId) return null;
    const after = all.findIndex((d) => d > end);
    const from = Math.max(
        0,
        all.findIndex((d) => d >= start),
      ),
      to = after < 0 ? all.length : after;
    return {
      days: all.slice(from, to),
      series: sel.chosen.map((c, i) => ({
        name: itemName(items.byId!.get(Number(c.id))?.name ?? `Item ${c.id}`),
        slot: c.slot,
        values: loaded.list![i]![kind].slice(from, to),
      })),
    };
  }, [loaded, key, all, items.byId, start, end, kind]);

  return (
    <>
      <Head
        title="Economy"
        actions={
          <div class="actions">
            <label class="date">
              From
              <input
                type="date"
                value={start}
                min={firstDay}
                max={end}
                onChange={(e) => setFrom(e.currentTarget.value || null)}
              />
            </label>
            <label class="date">
              to
              <input type="date" value={end} min={start} max={lastDay} onChange={(e) => setTo(e.currentTarget.value || null)} />
            </label>
            <Segments
              variant="period"
              label="Time"
              value={custom ? "" : range}
              onChange={(value) => {
                setFrom(null);
                setTo(null);
                setRange(value as typeof range);
              }}
              options={RANGES as readonly (readonly [string, string])[]}
            />
          </div>
        }
      />
      <div class="stack">
        <section class="panel">
          <div class="bar spread">
            <Segments
              variant="tabs"
              label="Amount"
              value={kind}
              onChange={setKind}
              options={[
                ["held", "On active ships"],
                ["moved", "Moved between ships"],
              ]}
            />
            <label class="check">
              <input type="checkbox" checked={log} onChange={(e) => setLog(e.currentTarget.checked)} />
              Log scale
            </label>
          </div>
          <Ready<[Item[], string[], EconomyRow[]]> need={[items, days, latest]} what="Chart data" bone={<Bone height={300} />}>
            {() =>
              !sel.chosen.length ? (
                <div class="plot-empty muted">Select an item below to chart it.</div>
              ) : loaded?.key === key && !loaded.list ? (
                <Failed
                  what="Item history"
                  retry={() => {
                    setLoaded(null);
                    retry((n) => n + 1);
                  }}
                />
              ) : chart ? (
                <LineChart
                  {...chart}
                  log={log}
                  remove={sel.remove}
                  clear={sel.clear}
                  label={kind === "held" ? "Items on ships" : "Items moved"}
                />
              ) : (
                <Bone height={300} />
              )
            }
          </Ready>
          {log && <p class="note">Zero values leave gaps on a log scale.</p>}
        </section>
        <section class="panel">
          <div class="chips" role="group" aria-label="Compare a group">
            {GROUPS.map(([name, ids]) => {
              const wanted = ids.map(String).filter((id) => valid.has(id));
              const on = wanted.length === sel.chosen.length && wanted.every((id) => sel.slots.includes(id));
              return (
                <button key={name} aria-pressed={on} onClick={() => sel.set(wanted)}>
                  {name}
                </button>
              );
            })}
          </div>
          <div class="bar spread">
            <Search value={query} onInput={setQuery} label="Find an item" />
            <span class="note" role="status">
              {sel.help}
            </span>
          </div>
          <Ready<[Item[], EconomyRow[]]> need={[items, latest]} what="Items" bone={<BoneRows rows={12} />}>
            {(_, all) => {
              const rows = all.filter((r) => matches(items.byId!.get(r.id)?.name ?? "", query));
              const delta = (r: EconomyRow, before: number | null) => {
                const c = change(r.week, before);
                return <span class={c === null ? "muted" : r.week! > before! ? "up" : r.week! < before! ? "down" : ""}>{c}</span>;
              };
              return rows.length ? (
                <Table
                  rows={rows}
                  id={(r) => r.id}
                  start={["held", -1]}
                  pick={(r) => sel.toggle(String(r.id))}
                  picked={(r) => sel.slots.includes(String(r.id))}
                  disabled={(r) => sel.full && !sel.slots.includes(String(r.id))}
                  columns={[
                    {
                      key: "item",
                      label: "Item",
                      sort: (r) => items.byId!.get(r.id)?.name ?? "",
                      cell: (r) => (
                        <span class="item">
                          {sel.swatch(String(r.id))}
                          <ItemLabel item={items.byId!.get(r.id)} id={r.id} />
                        </span>
                      ),
                    },
                    {
                      key: "held",
                      label: "On ships",
                      num: true,
                      cell: (r) => (
                        <>
                          <span class="wide">{count(r.held)}</span>
                          <span class="narrow">
                            {compact(r.held)}
                            <small>Moved {compact(r.moved)}</small>
                          </span>
                        </>
                      ),
                      sort: (r) => r.held,
                    },
                    {
                      key: "week",
                      label: "1 week",
                      num: true,
                      cell: (r) => (
                        <>
                          {delta(r, r.weekBefore)}
                          <small class="narrow">1 mo {delta(r, r.monthBefore)}</small>
                        </>
                      ),
                      sort: (r) => (r.weekBefore && r.week !== null ? r.week / r.weekBefore : null),
                    },
                    {
                      key: "month",
                      label: "1 month",
                      wide: true,
                      num: true,
                      cell: (r) => delta(r, r.monthBefore),
                      sort: (r) => (r.monthBefore && r.week !== null ? r.week / r.monthBefore : null),
                    },
                    {
                      key: "moved",
                      label: "Moved in 24h",
                      wide: true,
                      num: true,
                      cell: (r) => count(r.moved),
                      sort: (r) => r.moved,
                    },
                    {
                      key: "price",
                      label: "",
                      wide: true,
                      num: true,
                      cell: (r) => (
                        <a class="row-link" href={`/prices/?item=${r.id}`}>
                          Price
                          <Icon svg={arrow} />
                        </a>
                      ),
                    },
                  ]}
                />
              ) : (
                <p class="muted">No matching items.</p>
              );
            }}
          </Ready>
          <p class="note table-note">
            {days.data && `Activity on ${day(days.data.at(-1)!)}. `}Changes compare seven-day averages of items on active ships.
          </p>
        </section>
      </div>
    </>
  );
}
mount(<Economy />);
