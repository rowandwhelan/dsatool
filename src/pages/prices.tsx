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

const range = ({ low, high }: Price) => (flux(low) === flux(high) ? flux(low) : `${flux(low)} to ${flux(high)}`);

function Detail({ row, data, byId }: { row: Row; data: PriceData; byId: Map<number, Item> }) {
  const history = data.history.flux[row.item.id];
  return (
    <div class="stack" style={{ padding: "6px 0" }}>
      {row.trade ? history && history.filter((price) => price !== null).length > 1 && (
        <LineChart days={data.history.days} series={[{ name: itemName(row.item.name), slot: 1, values: history }]} format={flux} axis={compact} height={200} label={`Flux price of ${row.item.name} over time`} />
      ) : (
        <div class="goods">
          {Object.entries(materials({ [row.item.id]: 1 }, byId, false)).map(([id, n]) => (
            <ItemLabel key={id} item={byId.get(Number(id))} before={compact(n)} />
          ))}
        </div>
      )}
      {row.flux < 1 && <p class="note narrow">{flux(1 / row.flux)} items per flux</p>}
      {row.trade && (
        <p class="note">
          {count(row.trade.trades)} likely trades between {count(row.trade.traders)} ship pairs. {count(row.trade.direct)} for flux alone and {count(row.trade.trades - row.trade.direct)} involving other items. <span class="narrow">Usual price range of {range(row.trade)} flux.</span>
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
      <Head title="Prices">Freeport trade prices and crafting costs in flux.</Head>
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
                    { key: "per", label: "Items for 1 flux", num: true, wide: true, cell: (r) => (r.flux < 1 ? flux(1 / r.flux) : ""), sort: (r) => (r.flux < 1 ? 1 / r.flux : null) },
                    { key: "range", label: "Usual range", num: true, wide: true, cell: (r) => (r.trade ? range(r.trade) : "") },
                    { key: "based", label: "Based on", num: true, cell: (r) => (r.trade ? `${count(r.trade.trades)} trades` : <span class="muted">Materials</span>), sort: (r) => r.trade?.trades ?? null },
                  ]}
                />
              );
            }}
          </Ready>
        </section>
        {items.byId && prices.data && <PriceNotes data={prices.data} byId={items.byId} query={query} show={show} />}
      </div>
    </>
  );
}

function PriceNotes({ data, byId, query, show }: { data: PriceData; byId: Map<number, Item>; query: string; show: string }) {
  const missing = data.thin.filter((t) => t.traders > 0 && !canCraft(byId.get(t.id)) && matches(byId.get(t.id)?.name ?? "", query));
  return (
    <>
      {show !== "crafted" && missing.length > 0 && <details class="panel more" open={Boolean(query.trim())}>
        <summary>Items without a price ({missing.length})</summary>
        <p class="note" style={{ marginBottom: "12px" }}>These items were traded, but by too few players or at prices that are too far apart.</p>
        <div class="goods">
          {missing.map((t) => (
            <ItemLabel key={t.id} item={byId.get(t.id)} id={t.id} />
          ))}
        </div>
      </details>}
      <details class="panel more">
        <summary>How prices are worked out</summary>
        <div class="stack" style={{ gap: "10px" }}>
          <p class="note">The game logs every item that moves between two ships, but not why. In the last {data.windowDays} days, {count(data.exchanges)} exchanges in Freeport went both ways. {count(data.trades)} of them look like real trades.</p>
          <p class="note">An exchange counts as a trade when both sides are worth about the same. Exchanges between ships that often send items one way count for less, because both ships may belong to one player.</p>
          <p class="note">Trades without flux also count. If 2 cannons go for 100 iron, and iron sells for flux, then the cannon gets a flux price too. Sales for flux count more than other trades, and recent trades count more than old ones.</p>
          {data.pastError.typical !== null && <p class="note">Across {count(data.pastError.cases)} past comparisons, the median error was {percent(data.pastError.typical, 1)}. Each comparison uses the median flux sale price over the following two weeks.</p>}
          <p class="note">Items that you can craft show the cost of their materials. The Ephemeral realm is not included.</p>
        </div>
      </details>
    </>
  );
}
mount(<Prices />);
