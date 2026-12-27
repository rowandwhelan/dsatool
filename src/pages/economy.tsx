import { useEffect, useMemo, useState } from "preact/hooks";
import { mount, Bone, BoneRows, Failed, Head, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart } from "../ui/chart.tsx";
import { useSelection } from "../ui/compare.tsx";
import { load, useData, useItems, useOption } from "../ui/data.ts";
import type { EconomyRow, EconomySeries, Item } from "../lib/types.ts";
import { change, compact, count, day, itemName, matches } from "../lib/format.ts";

const RANGES = [
  ["30", "30 days"],
  ["90", "90 days"],
  ["365", "1 year"],
  ["all", "All"],
] as const;
const DEFAULT = ["1", "2", "5"];

function Economy() {
  const items = useItems(),
    days = useData<string[]>("economy/days.json"),
    latest = useData<EconomyRow[]>("economy/latest.json");
  const [range, setRange] = useOption(
    "range",
    RANGES.map((v) => v[0]),
    "90",
  );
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
  const chart = useMemo(() => {
    if (!loaded?.list || loaded.key !== key || !days.data || !items.byId) return null;
    const from = range === "all" ? 0 : Math.max(0, days.data.length - Number(range));
    return {
      days: days.data.slice(from),
      series: sel.chosen.map((c, i) => ({
        name: itemName(items.byId!.get(Number(c.id))?.name ?? `Item ${c.id}`),
        slot: c.slot,
        values: loaded.list![i]![kind].slice(from),
      })),
    };
  }, [loaded, key, days.data, items.byId, range, kind]);

  return (
    <>
      <Head
        title="Economy"
        actions={<Segments variant="period" label="Time" value={range} onChange={setRange} options={RANGES} />}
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
                return (
                  <span class={c === null ? "muted" : r.week! > before! ? "up" : r.week! < before! ? "down" : ""}>
                    {c ?? "N/A"}
                  </span>
                );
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
