import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import chartIcon from "lucide-static/icons/chart-line.svg?raw";
import pickaxe from "lucide-static/icons/pickaxe.svg?raw";
import exchange from "lucide-static/icons/arrow-left-right.svg?raw";
import "./prices.css";
import back from "lucide-static/icons/arrow-left.svg?raw";
import { mount, BoneRows, Icon, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { LineChart, Spark } from "../ui/chart.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { Item, Price, PriceData } from "../lib/types.ts";
import { compact, count, day, flux, itemName, matches, percent } from "../lib/format.ts";
import { FLUX, fluxValues } from "../lib/value.ts";
import { canCraft, materials } from "../lib/blueprint.ts";

interface Row {
  item: Item;
  flux?: number;
  trade?: Price;
}
const range = ({ low, high }: Price) => (flux(low) === flux(high) ? flux(low) : `${flux(low)} to ${flux(high)}`);
/** Players quote cheap items as an amount for one flux. */
const perFlux = (price: number) => (price > 0 && price < 0.95 ? `${compact(1 / price)} per flux` : null);
const options = [
  ["all", "All"],
  ["traded", "Traded"],
  ["crafted", "Crafted"],
  ["missing", "Unpriced"],
] as const;

function Converter({ price }: { price: number }) {
  const [{ side, raw }, set] = useState({ side: "items", raw: "" });
  const invalid = raw !== "" && (!Number.isFinite(Number(raw)) || Number(raw) <= 0 || Number(raw) > 1e9);
  const field = (key: string, label: string, ratio: number) => (
    <label class="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        aria-invalid={side === key && invalid}
        value={side === key ? raw : invalid || !raw ? "" : Number((Number(raw) * ratio).toPrecision(3))}
        placeholder="0"
        onInput={(e) => set({ side: key, raw: e.currentTarget.value })}
      />
    </label>
  );
  return (
    <div class="converter">
      <h2>Convert</h2>
      <div>
        {field("items", "Item quantity", 1 / price)}
        <Icon svg={exchange} />
        {field("flux", "Flux amount", price)}
      </div>
      {invalid && (
        <p class="warn" role="alert">
          Enter a positive amount up to 1 billion.
        </p>
      )}
    </div>
  );
}

function Detail({ row, data, byId }: { row: Row; data: PriceData; byId: Map<number, Item> }) {
  const { item, trade } = row;
  const history = data.history.flux[item.id];
  const chart = useMemo(() => {
    const start = history?.findIndex((v) => v !== null) ?? -1;
    return {
      days: data.history.days.slice(start),
      series: [{ name: "Flux each", slot: 1, values: history?.slice(start) ?? [] }],
    };
  }, [history, data.history.days]);
  const price = row.flux;
  return (
    <section class="panel quote">
      <div class="stack quote-main">
        <h1>
          <ItemLabel item={item} />
        </h1>
        {trade && history && chart.series[0]!.values.filter((v) => v !== null).length > 1 ? (
          <LineChart
            {...chart}
            format={flux}
            axis={compact}
            fit
            height={236}
            label={`Flux per ${itemName(item.name)}`}
            readout={(at) => {
              const value = chart.series[0]!.values[at];
              return (
                <div class="quote-value">
                  <b>{value == null ? "No price" : flux(value)}</b>
                  {value != null && ["flux each", perFlux(value)].filter(Boolean).join(", ")}
                  <time>{day(chart.days[at]!)}</time>
                </div>
              );
            }}
          />
        ) : price !== undefined ? (
          <div class="quote-value">
            <b>{flux(price)}</b> {["flux each", perFlux(price)].filter(Boolean).join(", ")}{" "}
            <span>{trade ? "No previous trades" : "Material cost"}</span>
          </div>
        ) : (
          <p class="muted">No reliable price from Freeport trades or material costs.</p>
        )}
        {canCraft(item) && (
          <div class="recipe">
            <h3>Materials per item</h3>
            <div class="goods">
              {Object.entries(materials({ [item.id]: 1 }, byId, false)).map(([id, n]) => (
                <ItemLabel key={id} item={byId.get(Number(id))} before={compact(n)} />
              ))}
            </div>
          </div>
        )}
        <div class="actions">
          <a class="button" href={`/economy/?items=${item.id}`}>
            <Icon svg={chartIcon} />
            Supply history
          </a>
          <a class="button" href={`/farming/?item=${item.id}`}>
            <Icon svg={pickaxe} />
            Farming sources
          </a>
        </div>
      </div>
      {price !== undefined && (
        <aside class="quote-side">
          {price > 0 && <Converter price={price} />}
          {trade && (
            <dl class="facts">
              <div>
                <dt>Usual range</dt>
                <dd>{range(trade)} flux</dd>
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
        </aside>
      )}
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
    <div class="stack market">
      {open && (
        <>
          <div class="spread">
            <button class="back" ref={action} onClick={() => (previous.current ? history.back() : setOpen(null))}>
              <Icon svg={back} />
              All prices
            </button>
            <span class="note">Freeport, last {data.windowDays} days</span>
          </div>
          {current ? <Detail key={open} row={current} data={data} byId={byId} /> : <h1>This item is unavailable.</h1>}
        </>
      )}
      <section hidden={!!open} class="panel">
        <div class="head price-head">
          <h1>Prices</h1>
          <details class="more">
            <summary title="How prices are calculated">Freeport, last {data.windowDays} days</summary>
            <div class="stack">
              <p class="note">
                Of {count(data.exchanges)} two-way exchanges in Freeport, {count(data.trades)} looked like trades. Recent sales
                for flux carry the most weight. Barter uses the flux value of the other items.
              </p>
              <p class="note">
                The logs do not identify owners. Frequent one-way transfers between two ships reduce their weight. Ephemeral
                exchanges are excluded. Material costs use crafting recipes.
              </p>
              {data.pastError.typical !== null && (
                <p class="note">
                  Median error was {percent(data.pastError.typical, 1)} across {data.pastError.cases} comparisons with sales over
                  the next two weeks.
                </p>
              )}
            </div>
          </details>
        </div>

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
                cell: (r) =>
                  r.flux === undefined ? (
                    <span class="muted">Unpriced</span>
                  ) : (
                    <>
                      <b>{flux(r.flux)}</b>
                      {perFlux(r.flux) && <small class="rate">{perFlux(r.flux)}</small>}
                    </>
                  ),
                sort: (r) => r.flux ?? null,
              },
              {
                key: "based",
                label: "Based on",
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
          <div class="empty">
            <p>No items match these filters.</p>
            <button
              class="button"
              onClick={() => {
                setQuery(null);
                setMode(null);
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function Prices() {
  const items = useItems(),
    prices = useData<PriceData>("prices.json");
  return (
    <Ready<[Item[], PriceData]>
      need={[items, prices]}
      what="Prices"
      bone={
        <div class="panel">
          <BoneRows rows={14} height={32} />
        </div>
      }
    >
      {(list, data) => <Market items={list} data={data} byId={items.byId!} />}
    </Ready>
  );
}
mount(<Prices />);
