import { useState } from "preact/hooks";
import { mount, BoneRows, Head, ItemLabel, Meter, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { DropTable, FarmData, Item } from "../lib/types.ts";
import { compact, itemName, matches, percent } from "../lib/format.ts";
import { perKill, sourceName, spots } from "../lib/farming.ts";

function Farming() {
  const items = useItems();
  const [span, setSpan] = useState<"7" | "30">("7");
  const farm = useData<FarmData>(`farming/${span}.json`);
  const drops = useData<DropTable[]>("drops.json");
  const [by, setBy] = useState<"source" | "zone">("source");
  const [param, setParam] = useParam("item");
  const [query, setQuery] = useState("");
  const chosen = Number(param ?? 5);
  return (
    <>
      <Head title="Farming">Where items come from in the game, counted across all players.</Head>
      <Ready<[Item[], FarmData, DropTable[]]> need={[items, farm, drops]} what="Farming data" bone={<div class="side"><div class="panel"><BoneRows rows={12} /></div><div class="panel"><BoneRows rows={12} /></div></div>}>
        {(_, data, tables) => {
          const totals = new Map<number, number>();
          for (const r of data.rows) totals.set(r.item, (totals.get(r.item) ?? 0) + r.total);
          const list = [...totals].sort((a, b) => b[1] - a[1]).map(([id]) => items.byId!.get(id)).filter((i): i is Item => Boolean(i));
          const item = items.byId!.get(chosen);
          const rows = spots(data.rows, chosen, by);
          const most = rows[0]?.total ?? 1;
          const shown = list.filter((i) => matches(i.name, query));
          return (
            <div class="side">
              <section class="panel" aria-label="Items">
                <div class="bar"><Search value={query} onInput={setQuery} label="Find an item" /></div>
                <div class="list">
                  {shown.map((i) => (
                    <button key={i.id} aria-pressed={i.id === chosen} onClick={() => setParam(String(i.id))}><ItemLabel item={i} /></button>
                  ))}
                  {!shown.length && <p class="muted" style={{ padding: "0 8px" }}>No bot, mine or chest gives an item with this name.</p>}
                </div>
              </section>
              <section class="panel">
                <h2>{item ? itemName(item.name) : "Unknown item"}</h2>
                <div class="bar">
                  <Segments label="Group by" value={by} onChange={setBy} options={[["source", "Bots and mines"], ["zone", "Zones"]]} />
                  <Segments label="Time" value={span} onChange={setSpan} options={[["7", "7 days"], ["30", "30 days"]]} />
                </div>
                {rows.length === 0 ? (
                  <p class="muted">Nothing gave this item in the last {data.days} days.</p>
                ) : (
                  <Table
                    rows={rows}
                    id={(r) => `${r.zone}|${r.src}`}
                    start={["total", -1]}
                    columns={[
                      { key: "zone", label: "Zone", cell: (r) => r.zone, sort: (r) => r.zone },
                      ...(by === "source" ? [{ key: "src", label: "From", cell: (r: (typeof rows)[number]) => sourceName(r.src!), sort: (r: (typeof rows)[number]) => sourceName(r.src!) }] : []),
                      { key: "total", label: "Per day", num: true, cell: (r) => compact(Math.round((r.total / data.days) * 10) / 10), sort: (r) => r.total },
                      { key: "bar", label: "", wide: true, cell: (r) => <Meter share={r.total / most} /> },
                      { key: "taken", label: "Picked up", num: true, wide: by === "source", cell: (r) => percent(r.grabbed / r.total), sort: (r) => r.grabbed / r.total },
                      ...(by === "source" ? [{ key: "kill", label: "Per kill", num: true, cell: (r: (typeof rows)[number]) => { const n = item && perKill(tables, r.src!, r.zone, item.name); return n ? compact(Number(n.toPrecision(2))) : ""; }, sort: (r: (typeof rows)[number]) => (item && perKill(tables, r.src!, r.zone, item.name)) || null }] : []),
                    ]}
                  />
                )}
                <p class="note" style={{ marginTop: "14px" }}>Busy zones have high totals because more players farm there. To compare bots, use the average per kill.</p>
              </section>
            </div>
          );
        }}
      </Ready>
    </>
  );
}
mount(<Farming />);
