import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import back from "lucide-static/icons/arrow-left.svg?raw";
import { mount, BoneRows, Icon, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart, Spark } from "../ui/chart.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { Item, Price, PriceData } from "../lib/types.ts";
import { compact, count, flux, itemName, matches, percent } from "../lib/format.ts";
import { FLUX, fluxValues } from "../lib/value.ts";
import { canCraft, materials } from "../lib/blueprint.ts";

interface Row {
  item: Item;
  flux?: number;
  trade?: Price;
}
const range = ({ low, high }: Price) => (flux(low) === flux(high) ? flux(low) : `${flux(low)} to ${flux(high)}`);
const options = [
  ["all", "All"],
  ["traded", "Traded"],
  ["crafted", "Crafted"],
  ["missing", "Unpriced"],
] as const;

function Detail({ row, data, byId }: { row: Row; data: PriceData; byId: Map<number, Item> }) {
  const { item, trade } = row;
  const history = data.history.flux[item.id];
  const chart = useMemo(() => {
    const start = history?.findIndex((v) => v !== null) ?? -1;
    return { days: data.history.days.slice(start), series: [{ name: "Flux each", slot: 1, values: history?.slice(start) ?? [] }] };
  }, [history, data.history.days]);
  const [amount, setAmount] = useState("1");
  const [unit, change] = useState<"items" | "flux">("items");
  const price = row.flux;
  const valid = Number(amount) > 0 && Number(amount) <= 1e9;
  return (
    <section class="stack panel">
      <h2>
        <ItemLabel item={item} />
      </h2>
      {trade && (
        <dl class="facts across">
          <div>
            <dt>Usual range in flux</dt>
            <dd>{range(trade)}</dd>
          </div>
          <div>
            <dt>Ship pairs</dt>
            <dd>{count(trade.traders)}</dd>
          </div>
          <div>
            <dt>Flux trades</dt>
            <dd>{count(trade.direct)}</dd>
          </div>
          <div>
            <dt>Barter or mixed</dt>
            <dd>{count(trade.trades - trade.direct)}</dd>
          </div>
        </dl>
      )}
      {trade &&
        (history && history.filter((v) => v !== null).length > 1 ? (
          <LineChart {...chart} format={flux} axis={compact} fit height={230} label={`Flux per ${itemName(item.name)}`} />
        ) : (
          <p class="muted">{flux(trade.flux)} flux each. No earlier price to compare.</p>
        ))}
      {canCraft(item) && (
        <>
          <h3>Materials per item</h3>
          <div class="goods">
            {Object.entries(materials({ [item.id]: 1 }, byId, false)).map(([id, n]) => (
              <ItemLabel key={id} item={byId.get(Number(id))} before={compact(n)} />
            ))}
          </div>
        </>
      )}
      {price === undefined ? (
        <p class="muted">No reliable price from Freeport trades or material costs.</p>
      ) : (
        <div class="converter">
          <Segments
            label="Convert from"
            options={[
              ["items", "Items"],
              ["flux", "Flux"],
            ]}
            value={unit}
            onChange={change}
          />
          <input
            aria-label={unit === "items" ? "Item quantity" : "Flux amount"}
            type="number"
            value={amount}
            min={0}
            max={1e9}
            step="any"
            aria-invalid={!valid}
            onInput={(e) => setAmount(e.currentTarget.value)}
          />
          <output>
            {valid
              ? unit === "items"
                ? `${flux(price * Number(amount))} flux`
                : `${flux(Number(amount) / price)} items`
              : "Enter a positive amount up to 1 billion."}
          </output>
        </div>
      )}
      <div class="actions">
        <a class="button" href={`/economy/?items=${item.id}`}>
          Supply history
        </a>
        <a class="button" href={`/farming/?item=${item.id}`}>
          Farming sources
        </a>
      </div>
    </section>
  );
}

function Market({ items, data, byId }: { items: Item[]; data: PriceData; byId: Map<number, Item> }) {
  const [query, setQuery] = useParam("q", true);
  const [mode, setMode] = useParam("filter", true);
  const show = options.find(([id]) => id === mode)?.[0] ?? "all";
  const [open, setOpen] = useParam("item");
  const action = useRef<HTMLButtonElement>(null);
  const previous = useRef<{ y: number; focus: HTMLElement | null } | null>(null);
  useLayoutEffect(() => {
    if (open) {
      scrollTo(0, 0);
      if (previous.current) action.current?.focus({ preventScroll: true });
    } else if (previous.current) {
      scrollTo(0, previous.current.y);
      previous.current.focus?.focus({ preventScroll: true });
    }
  }, [open]);
  const all = useMemo(() => {
    const values = fluxValues(items, data),
      trades = new Map(data.prices.map((p) => [p.id, p]));
    return items.filter((i) => i.id !== FLUX).map((item) => ({ item, flux: values.get(item.id), trade: trades.get(item.id) }));
  }, [items, data]);
  const rows = all.filter(
    (r) =>
      matches(itemName(r.item.name), query ?? "") &&
      (show === "all" || show === (r.trade ? "traded" : r.flux !== undefined ? "crafted" : "missing")),
  );
  const current = all.find((r) => String(r.item.id) === open);
  return (
    <div class="stack">
      {open && (
        <>
          <div>
            <button class="button" ref={action} onClick={() => (previous.current ? history.back() : setOpen(null))}>
              <Icon svg={back} />
              All prices
            </button>
          </div>
          {current ? <Detail key={open} row={current} data={data} byId={byId} /> : <p class="muted">This item is unavailable.</p>}
        </>
      )}
      <section hidden={!!open} class="panel">
        <div class="bar spread">
          <Search value={query ?? ""} onInput={(q) => setQuery(q || null)} label="Find an item" />
          <Segments label="Items to show" value={show} onChange={setMode} options={options} />
        </div>
        {rows.length ? (
          <Table<Row>
            rows={rows}
            id={(r) => r.item.id}
            start={["based", -1]}
            pick={(r) => {
              previous.current = { y: scrollY, focus: document.activeElement as HTMLElement };
              setOpen(String(r.item.id));
            }}
            columns={[
              { key: "item", label: "Item", cell: (r) => <ItemLabel item={r.item} />, sort: (r) => r.item.name },
              {
                key: "trend",
                label: "Price trend",
                wide: true,
                cell: (r) => (r.trade ? <Spark values={data.history.flux[r.item.id] ?? []} /> : null),
              },
              { key: "range", label: "Usual range", wide: true, num: true, cell: (r) => (r.trade ? range(r.trade) : null) },
              {
                key: "flux",
                label: "Flux",
                num: true,
                cell: (r) => (r.flux === undefined ? <span class="muted">Unpriced</span> : <b>{flux(r.flux)}</b>),
                sort: (r) => r.flux ?? null,
              },
              {
                key: "based",
                label: "Source",
                num: true,
                cell: (r) =>
                  r.trade ? (
                    `${count(r.trade.trades)} trades`
                  ) : r.flux !== undefined ? (
                    "Materials"
                  ) : (
                    <span class="muted">{data.thin.some((t) => t.id === r.item.id && t.traders > 0) ? "Limited" : "None"}</span>
                  ),
                sort: (r) => r.trade?.trades ?? (r.flux === undefined ? null : 0),
              },
            ]}
          />
        ) : (
          <p class="muted">No items match these filters.</p>
        )}
      </section>
    </div>
  );
}

function Prices() {
  const items = useItems(),
    prices = useData<PriceData>("prices.json");
  return (
    <>
      <div class="head price-head">
        <h1>Prices</h1>
        <details class="more">
          <summary title="How prices are calculated">
            {prices.data ? `Freeport, last ${prices.data.windowDays} days` : "How prices are calculated"}
          </summary>
          {prices.data && (
            <div class="stack">
              <p class="note">
                Of {count(prices.data.exchanges)} two-way exchanges in Freeport, {count(prices.data.trades)} looked like trades.
                Recent sales for flux carry the most weight. Barter uses the flux value of the other items.
              </p>
              <p class="note">
                The logs do not identify owners. Frequent one-way transfers between two ships reduce their weight. Ephemeral
                exchanges are excluded. Material costs use crafting recipes.
              </p>
              {prices.data.pastError.typical !== null && (
                <p class="note">
                  Median error was {percent(prices.data.pastError.typical, 1)} across {prices.data.pastError.cases} comparisons with
                  sales over the next two weeks.
                </p>
              )}
            </div>
          )}
        </details>
      </div>
      <Ready<[Item[], PriceData]>
        need={[items, prices]}
        what="Prices"
        bone={
          <div class="panel">
            <BoneRows rows={14} />
          </div>
        }
      >
        {(list, data) => <Market items={list} data={data} byId={items.byId!} />}
      </Ready>
    </>
  );
}
mount(<Prices />);
