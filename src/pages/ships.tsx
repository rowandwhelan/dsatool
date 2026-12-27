import { useMemo, useState } from "preact/hooks";
import { mount, BoneRows, Failed, Head, ItemLabel, Ready, Search, Segments, Table } from "../ui/parts.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { Counts, Item, PriceData, ShipIndexRow, ShipRecord, ShipShard } from "../lib/types.ts";
import { count, day, flux, moment } from "../lib/format.ts";
import { fluxValues, total } from "../lib/value.ts";

const KINDS = { trade: "Likely trade", transfer: "Transfer", loot: "Loot" } as const;
const FILTERS = [["all", "All"], ["trade", "Trades"], ["transfer", "Transfers"], ["loot", "Loot"]] as const;
const PAGE = 25;
const color = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

function Goods({ label, items, byId }: { label: string; items: Counts; byId: Map<number, Item> }) {
  const list = Object.entries(items).sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  return (
    <div>
      <small>{label}</small>
      <div class="goods">{list.map(([id, n]) => <ItemLabel key={id} item={byId.get(Number(id))} id={Number(id)} before={count(n)} />)}</div>
    </div>
  );
}

function Ship({ hex, ship, names, byId, values, open }: { hex: string; ship: ShipRecord; names: Map<string, string>; byId: Map<number, Item>; values: Map<number, number>; open: (hex: string) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [shown, setShown] = useState(PAGE);
  const [source, setSource] = useState<"items" | "farmed">("items");
  const worth = total(ship.items, values);
  const moves = ship.transfers.filter((t) => filter === "all" || t.kind === filter);
  const rows = Object.entries(ship[source]).map(([id, n]) => ({ id: Number(id), n, flux: values.has(Number(id)) ? values.get(Number(id))! * n : null }));
  return (
    <div class="stack">
      <section class="panel">
        <h2 class="item" style={{ display: "flex" }}><span class="ship-dot" style={{ background: color(ship.color) }} /><span class="ship-name">{ship.name || "No name"}</span></h2>
        <dl class="facts across">
          <div><dt>Code</dt><dd>{`{${hex}}`}</dd></div>
          <div><dt>Last active</dt><dd>{day(ship.lastSeen)}</dd></div>
          <div><dt>Value of its items</dt><dd>{worth.unpriced ? "At least " : ""}{flux(worth.flux)} flux</dd></div>
        </dl>
      </section>
      <section class="panel">
        <div class="bar"><Segments label="Items" value={source} onChange={setSource} options={[["items", "On the ship"], ["farmed", "Farmed in 30 days"]]} /></div>
        {rows.length ? (
          <Table
            rows={rows}
            id={(r) => r.id}
            start={["flux", -1]}
            columns={[
              { key: "item", label: "Item", cell: (r) => <ItemLabel item={byId.get(r.id)} id={r.id} />, sort: (r) => byId.get(r.id)?.name ?? "" },
              { key: "n", label: "Count", num: true, cell: (r) => count(r.n), sort: (r) => r.n },
              { key: "flux", label: "Flux", num: true, cell: (r) => (r.flux === null ? <span class="muted">No price</span> : flux(r.flux)), sort: (r) => r.flux },
            ]}
          />
        ) : (
          <p class="muted">{source === "items" ? "This ship is empty." : "This ship picked up nothing from bots or mines."}</p>
        )}
      </section>
      <section class="panel">
        <h2>Items to and from other ships, last 30 days</h2>
        <div class="bar"><Segments label="Kind" value={filter} onChange={(f) => (setFilter(f), setShown(PAGE))} options={FILTERS} /></div>
        {moves.length === 0 && <p class="muted">None.</p>}
        {moves.slice(0, shown).map((t, i) => (
          <article class="move" key={i}>
            <header>
              <b>{t.kind === "loot" ? (Object.keys(t.got).length ? "Took loot from" : "Lost items to") : `${KINDS[t.kind]} with`}</b>
              <a href={`?ship=${t.other}`} class="ship-name" onClick={(e) => (e.preventDefault(), open(t.other))}>{names.get(t.other) || `{${t.other}}`}</a>
              <span>{moment(t.time)}</span>
              <span>{t.zone}{t.realm === 1 && ", Ephemeral realm"}</span>
            </header>
            <Goods label="Got" items={t.got} byId={byId} />
            <Goods label="Gave" items={t.gave} byId={byId} />
          </article>
        ))}
        {moves.length > shown && <button class="button" style={{ marginTop: "14px" }} onClick={() => setShown(shown + PAGE)}>Show more ({count(moves.length - shown)} left)</button>}
      </section>
      <p class="note">Transfers are exchanges that do not look like a trade, such as gifts and moves between ships of the same player. Trades on the Ephemeral realm also show as transfers, because this site has no prices for it.</p>
    </div>
  );
}

function Ships() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const index = useData<ShipIndexRow[]>("ships/index.json");
  const [hex, setHex] = useParam("ship");
  const [query, setQuery] = useState("");
  const code = hex && /^[0-9A-F]+$/i.test(hex) ? hex.toUpperCase() : null;
  const known = index.data && code ? index.data.some(([h]) => h === code) : null;
  const shard = useData<ShipShard>(code && known ? `ships/${code.slice(-2)}.json` : null);
  const ship = code ? shard.data?.[code] : undefined;
  const names = useMemo(() => new Map(index.data?.map(([h, n]) => [h, n])), [index.data]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/[{}]/g, "");
    if (!q || !index.data) return [];
    const rank = ([h, n]: ShipIndexRow) => (h.toLowerCase() === q ? 0 : n.toLowerCase() === q ? 1 : n.toLowerCase().startsWith(q) ? 2 : n.toLowerCase().includes(q) ? 3 : h.toLowerCase().startsWith(q) ? 4 : 9);
    return index.data.map((r) => [rank(r), r] as const).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || b[1][3].localeCompare(a[1][3])).slice(0, 12).map(([, r]) => r);
  }, [query, index.data]);
  const open = (h: string) => (setHex(h), setQuery(""), scrollTo(0, 0));

  return (
    <>
      <Head title="Ship lookup">Ships that were active in the last 30 days. The data updates once a day.</Head>
      <div class="bar"><Search value={query} onInput={setQuery} label="Ship name or code" /></div>
      <Ready<[Item[], PriceData, ShipIndexRow[]]> need={[items, prices, index]} what="Ships" bone={<div class="panel"><BoneRows rows={6} /></div>}>
        {(list, data) =>
          query.trim() ? (
            <section class="panel">
              {found.length ? (
                <Table
                  rows={found}
                  id={(r) => r[0]}
                  pick={(r) => open(r[0])}
                  columns={[
                    { key: "name", label: "Ship", cell: (r) => <span class="item"><span class="ship-dot" style={{ background: color(r[2]) }} /><span class="ship-name">{r[1] || "No name"}</span></span> },
                    { key: "hex", label: "Code", num: true, cell: (r) => `{${r[0]}}` },
                    { key: "seen", label: "Last active", num: true, wide: true, cell: (r) => day(r[3]) },
                  ]}
                />
              ) : (
                <p class="muted">No active ship has this name or code.</p>
              )}
            </section>
          ) : !hex ? (
            <p class="muted">Search for a ship to see what it holds, who it traded with and who took its items.</p>
          ) : known === false || !code ? (
            <p class="muted ship-name">{`{${hex}}`} does not appear in the last 30 days of ship records.</p>
          ) : shard.failed ? (
            <Failed what="This ship" retry={shard.retry} />
          ) : ship ? (
            <Ship key={code} hex={code} ship={ship} names={names} byId={items.byId!} values={fluxValues(list, data)} open={open} />
          ) : (
            <div class="panel"><BoneRows rows={8} /></div>
          )
        }
      </Ready>
    </>
  );
}
mount(<Ships />);
