import { useEffect, useMemo, useState } from "preact/hooks";
import { mount, Bone, BoneRows, Failed, Head, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart, MAX_SERIES, type Series } from "../ui/chart.tsx";
import { load, useData, useItems, useParam } from "../ui/data.ts";
import type { EconomyRow, EconomySeries, Item } from "../lib/types.ts";
import { change, compact, itemName, matches } from "../lib/format.ts";

const RANGES = [["30", "30 days"], ["90", "90 days"], ["365", "1 year"], ["all", "All"]] as const;

function Economy() {
  const items = useItems();
  const days = useData<string[]>("economy/days.json");
  const latest = useData<EconomyRow[]>("economy/latest.json");
  const [param, setParam] = useParam("items");
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("90");
  const [kind, setKind] = useState<"held" | "moved">("held");
  const [log, setLog] = useState(false);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; list: EconomySeries[] } | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Each place in the list is a color. An empty place stays free, so the other lines keep their color.
  const slots = useMemo(() => (param ?? "1,2,5").split(",").slice(0, MAX_SERIES).map((s) => (/^\d+$/.test(s) ? Number(s) : null)), [param]);
  const chosen = slots.flatMap((id, i) => (id === null ? [] : [{ id, slot: i + 1 }]));
  const key = chosen.map((c) => c.id).join();

  useEffect(() => {
    let current = true;
    Promise.all(chosen.map((c) => load<EconomySeries>(`economy/${c.id}.json`))).then(
      (list) => current && setLoaded({ key, list }),
      () => current && setLoaded("failed"),
    );
    return () => void (current = false);
  }, [key, attempt]);

  const toggle = (id: number) => {
    const next: (number | null)[] = [...slots];
    const at = next.indexOf(id);
    if (at >= 0) next[at] = null;
    else if (next.includes(null)) next[next.indexOf(null)] = id;
    else if (next.length < MAX_SERIES) next.push(id);
    else return;
    while (next.length && next.at(-1) === null) next.pop();
    setParam(next.map((n) => n ?? "").join() || "none");
  };

  const ready = loaded !== "failed" && loaded?.key === key ? loaded.list : null;
  const chart = useMemo(() => {
    if (!ready || !days.data || !items.byId) return null;
    const from = range === "all" ? 0 : Math.max(0, days.data.length - Number(range));
    const series: Series[] = chosen.map((c, i) => ({ name: itemName(items.byId!.get(c.id)?.name ?? `Item ${c.id}`), slot: c.slot, values: ready[i]![kind].slice(from) }));
    return { days: days.data.slice(from), series };
  }, [ready, days.data, items.data, range, kind]);

  return (
    <>
      <Head title="Economy">How many of each item are on active ships, from the game's daily data.</Head>
      <div class="stack">
        <section class="panel">
          <div class="bar">
            <Segments label="Time" value={range} onChange={setRange} options={RANGES} />
            <Segments label="Amount" value={kind} onChange={setKind} options={[["held", "On ships"], ["moved", "Moved between ships"]]} />
            <label class="check">
              <input type="checkbox" checked={log} onChange={(e) => setLog(e.currentTarget.checked)} />
              Log scale
            </label>
          </div>
          <div style={{ minHeight: "372px" }}>
            {loaded === "failed" || days.failed ? (
              <Failed what="The chart" retry={() => (days.failed && days.retry(), setLoaded(null), setAttempt((n) => n + 1))} />
            ) : chosen.length === 0 ? (
              <p class="muted">Select items in the table to draw them here.</p>
            ) : chart ? (
              <LineChart {...chart} log={log} label={`${kind === "held" ? "Items on ships" : "Items moved between ships"} over time`} />
            ) : (
              <Bone height={372} />
            )}
          </div>
        </section>
        <section class="panel">
          <div class="bar">
            <Search value={query} onInput={setQuery} label="Find an item" />
            <span class="muted">{chosen.length} of {MAX_SERIES} drawn</span>
          </div>
          <Ready<[Item[], EconomyRow[]]> need={[items, latest]} what="The items" bone={<BoneRows rows={14} />}>
            {(_, all) => {
              const rows = all.filter((r) => matches(items.byId!.get(r.id)?.name ?? "", query));
              if (!rows.length) return <p class="muted">No item matches this search.</p>;
              return (
                <Table
                  rows={rows}
                  id={(r) => r.id}
                  start={["held", -1]}
                  pick={(r) => toggle(r.id)}
                  picked={(r) => slots.includes(r.id)}
                  columns={[
                    {
                      key: "item", label: "Item", sort: (r) => items.byId!.get(r.id)?.name ?? "",
                      cell: (r) => (
                        <span class="item">
                          <span class="swatch" style={slots.includes(r.id) ? { background: `var(--series-${slots.indexOf(r.id) + 1})` } : undefined} />
                          <ItemLabel item={items.byId!.get(r.id)} id={r.id} />
                        </span>
                      ),
                    },
                    { key: "held", label: "On ships", num: true, cell: (r) => compact(r.held), sort: (r) => r.held },
                    { key: "week", label: "1 week", num: true, cell: (r) => change(r.week, r.weekBefore) ?? "", sort: (r) => (r.weekBefore ? r.week! / r.weekBefore : null) },
                    { key: "month", label: "1 month", num: true, wide: true, cell: (r) => change(r.week, r.monthBefore) ?? "", sort: (r) => (r.monthBefore ? r.week! / r.monthBefore : null) },
                    { key: "moved", label: "Moved in a day", num: true, wide: true, cell: (r) => compact(r.moved), sort: (r) => r.moved },
                  ]}
                />
              );
            }}
          </Ready>
        </section>
      </div>
    </>
  );
}
mount(<Economy />);
