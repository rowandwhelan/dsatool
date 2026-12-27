import { useState } from "preact/hooks";
import { mount, BoneRows, Head, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart } from "../ui/chart.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { Item, Price, PriceData } from "../lib/types.ts";
import { compact, count, flux, itemName, matches, percent } from "../lib/format.ts";
import { FLUX, fluxValues } from "../lib/value.ts";
import { canCraft, materials } from "../lib/blueprint.ts";

interface Row {
  item: Item;
  flux: number;
  trade?: Price;
}

function Detail({ row, data, byId }: { row: Row; data: PriceData; byId: Map<number, Item> }) {
  const history = data.history.flux[row.item.id];
  return (
    <div class="stack" style={{ padding: "6px 0" }}>
      {row.trade && history ? (
        <LineChart days={data.history.days} series={[{ name: itemName(row.item.name), slot: 1, values: history }]} format={flux} axis={compact} height={200} label={`Flux price of ${row.item.name} over time`} />
      ) : (
        <div class="goods">
          {Object.entries(materials({ [row.item.id]: 1 }, byId, false)).map(([id, n]) => (
            <ItemLabel key={id} item={byId.get(Number(id))} before={compact(n)} />
          ))}
        </div>
      )}
      {row.trade && (
        <p class="note">
          {count(row.trade.trades)} trades between {count(row.trade.traders)} pairs of ships. {row.trade.direct === row.trade.trades ? "All" : count(row.trade.direct)} of them were for flux only.
        </p>
      )}
    </div>
  );
}

function Prices() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<"all" | "traded" | "crafted">("all");
  const [open, setOpen] = useParam("item");
  return (
    <>
      <Head title="Prices">What items sell for in flux, from trades between ships in Freeport.</Head>
      <div class="stack">
        <section class="panel">
          <div class="bar">
            <Search value={query} onInput={setQuery} label="Find an item" />
            <Segments label="Items to show" value={show} onChange={setShow} options={[["all", "All"], ["traded", "Traded"], ["crafted", "Crafted"]]} />
          </div>
          <Ready<[Item[], PriceData]> need={[items, prices]} what="Prices" bone={<BoneRows rows={14} />}>
            {(list, data) => {
              const values = fluxValues(list, data);
              const trades = new Map(data.prices.map((p) => [p.id, p]));
              const rows: Row[] = list
                .filter((i) => i.id !== FLUX && values.has(i.id) && matches(i.name, query))
                .map((item) => ({ item, flux: values.get(item.id)!, trade: trades.get(item.id) }))
                .filter((r) => show === "all" || (show === "traded") === Boolean(r.trade));
              if (!rows.length) return <p class="muted">No item with a price matches this search.</p>;
              return (
                <Table
                  rows={rows}
                  id={(r) => r.item.id}
                  start={["based", -1]}
                  pick={(r) => setOpen(open === String(r.item.id) ? null : String(r.item.id))}
                  picked={(r) => open === String(r.item.id)}
                  detail={(r) => <Detail row={r} data={data} byId={items.byId!} />}
                  columns={[
                    { key: "item", label: "Item", cell: (r) => <ItemLabel item={r.item} />, sort: (r) => r.item.name },
                    { key: "flux", label: "Flux each", num: true, cell: (r) => <b>{flux(r.flux)}</b>, sort: (r) => r.flux },
                    { key: "per", label: "Items for 1 flux", num: true, cell: (r) => (r.flux < 1 ? flux(1 / r.flux) : ""), sort: (r) => (r.flux < 1 ? 1 / r.flux : null) },
                    { key: "range", label: "Likely range", num: true, wide: true, cell: (r) => (r.trade ? `${flux(r.trade.low)} to ${flux(r.trade.high)}` : "") },
                    { key: "based", label: "Based on", num: true, wide: true, cell: (r) => (r.trade ? `${count(r.trade.traders)} traders` : <span class="muted">Materials</span>), sort: (r) => r.trade?.traders ?? null },
                  ]}
                />
              );
            }}
          </Ready>
        </section>
        <Ready<[Item[], PriceData]> need={[items, prices]} what="Prices" bone={null}>
          {(list, data) => {
            const values = fluxValues(list, data);
            const missing = data.thin.filter((t) => t.traders > 0 && !values.has(t.id) && !canCraft(items.byId!.get(t.id)));
            return (
              <>
                <details class="panel more">
                  <summary>Items without a price ({missing.length})</summary>
                  <p class="note" style={{ marginBottom: "12px" }}>These items were traded, but by too few players or at prices that are too far apart.</p>
                  <div class="goods">
                    {missing.map((t) => (
                      <ItemLabel key={t.id} item={items.byId!.get(t.id)} id={t.id} />
                    ))}
                  </div>
                </details>
                <details class="panel more">
                  <summary>How prices are worked out</summary>
                  <div class="stack" style={{ gap: "10px" }}>
                    <p class="note">The game logs every item that moves between two ships, but not why. In the last {data.windowDays} days, {count(data.exchanges)} exchanges went both ways. About {percent(data.trades / data.exchanges)} of them look like real trades.</p>
                    <p class="note">An exchange counts as a trade when both sides are worth about the same. Exchanges between ships that often send items one way count for less, because one player probably owns both.</p>
                    <p class="note">Trades without flux also count. If 2 cannons go for 100 iron, and iron sells for flux, then the cannon gets a flux price too. Recent trades count more.</p>
                    <p class="note">Items that you can craft show the cost of their materials. The Ephemeral realm is not included.</p>
                  </div>
                </details>
              </>
            );
          }}
        </Ready>
      </div>
    </>
  );
}
mount(<Prices />);
