import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import arrowLeft from "lucide-static/icons/arrow-left.svg?raw";
import previous from "lucide-static/icons/chevron-left.svg?raw";
import next from "lucide-static/icons/chevron-right.svg?raw";
import { type Column, mount, Bone, BoneRows, Failed, Head, Icon, ItemLabel, Search, Segments, Table } from "../ui/parts.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { Counts, Item, PackedShips, PriceData, RecentShips, ShipIndexRow, ShipRecord, ShipShard } from "../lib/types.ts";
import { unpackShips } from "../lib/shipIndex.ts";
import { count, day, flux, matches, moment } from "../lib/format.ts";
import { fluxValues, total } from "../lib/value.ts";
import { shipCode, shipDirectory, validRecord, validIndex } from "../lib/shipLookup.ts";
import "../ships.css";

const VIEWS = [
  ["items", "Inventory"],
  ["farmed", "Farmed"],
  ["activity", "Activity"],
] as const;
const FILTERS = [
  ["all", "All activity"],
  ["trade", "Trades"],
  ["transfer", "Transfers"],
  ["loot", "Loot"],
] as const;
type Filter = (typeof FILTERS)[number][0];
type View = (typeof VIEWS)[number][0];
type Directory = ReturnType<typeof shipDirectory>;
type Open = (code: string) => void;
const RESULTS = 50;
const EVENTS = 25;

function Identity({ row }: { row: ShipIndexRow }) {
  return (
    <span class="ship-identity">
      <span class="ship-color" style={{ backgroundColor: "#" + row[2].toString(16).padStart(6, "0") }} />
      <bdi>{row[1].trim() || "Unnamed ship"}</bdi>
    </span>
  );
}

function Goods({ label, items, byId }: { label: string; items: Counts; byId: Map<number, Item> }) {
  const list = Object.entries(items).sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  return (
    <div class="ship-goods">
      <span class="muted">{label}</span>
      <div>
        {list.map(([id, n]) => (
          <ItemLabel key={id} item={byId.get(Number(id))} id={Number(id)} before={count(n)} />
        ))}
      </div>
    </div>
  );
}

interface Contents {
  ship: ShipRecord;
  byId: Map<number, Item>;
  directory: Directory | null;
  open: Open;
}

function Activity({ ship, directory, byId, open }: Contents) {
  const [filter, setFilter] = useState<Filter>(history.state?.activity?.filter ?? "all");
  const [shown, setShown] = useState<number>(history.state?.activity?.shown ?? EVENTS);
  const moves = ship.transfers.filter((t) => filter === "all" || t.kind === filter);
  useEffect(() => {
    if (history.state?.activity) scrollTo(0, history.state.activity.scroll);
  }, []);
  return (
    <>
      <div class="bar ship-controls">
        <select
          aria-label="Activity type"
          value={filter}
          onChange={(e) => {
            setFilter(e.currentTarget.value as Filter);
            setShown(EVENTS);
          }}
        >
          {FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span class="muted">Last 30 days</span>
      </div>
      {!moves.length && (
        <p class="ship-empty muted">{filter === "all" ? "No activity between ships." : "No matching activity."}</p>
      )}
      {moves.slice(0, shown).map((t, i) => {
        const other = directory?.byCode.get(t.other);
        const label =
          t.kind === "loot"
            ? Object.keys(t.got).length
              ? "Looted"
              : "Looted by"
            : t.kind === "trade"
              ? "Trade with"
              : "Transfer with";
        return (
          <article class="ship-event" key={i}>
            <header>
              <div>
                {label}{" "}
                {
                  <a
                    href={`?ship=${t.other}`}
                    onClick={(event) => {
                      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.button !== 0) return;
                      event.preventDefault();
                      history.replaceState({ activity: { filter, shown, scroll: scrollY } }, "");
                      open(t.other);
                    }}
                  >
                    {other && <bdi>{other[1].trim() || "Unnamed ship"} </bdi>}
                    <code>{`{${t.other}}`}</code>
                  </a>
                }
              </div>
              <span class="muted">{moment(t.time)}</span>
              <span class="muted">
                {t.zone}
                {t.realm === 1 && ", Ephemeral realm"}
              </span>
            </header>
            <div>
              <Goods label="Received" items={t.got} byId={byId} />
              <Goods label="Sent" items={t.gave} byId={byId} />
            </div>
          </article>
        );
      })}
      {moves.length > shown && (
        <button class="button ship-more" onClick={() => setShown(shown + EVENTS)}>
          Show more ({count(moves.length - shown)} left)
        </button>
      )}
      <p class="note ship-help">
        A trade is an exchange in Freeport that matches market prices. A transfer is any other move between ships.
      </p>
    </>
  );
}

function Inventory({
  items,
  byId,
  values,
  failed,
  farmed,
}: {
  items: Counts;
  byId: Map<number, Item>;
  values: Map<number, number> | null;
  failed: boolean;
  farmed: boolean;
}) {
  const [query, setQuery] = useState("");
  const contents = Object.entries(items);
  const rows = contents
    .map(([key, n]) => {
      const id = Number(key);
      const value = values?.get(id);
      return { id, n, name: byId.get(id)?.name ?? `Item ${id}`, flux: value == null ? null : value * n };
    })
    .filter((r) => matches(r.name, query));
  if (!contents.length)
    return (
      <p class="ship-empty muted">
        {farmed ? "No items collected from bots or mines in the last 30 days." : "This ship is empty."}
      </p>
    );
  const columns: Column<(typeof rows)[number]>[] = [
    { key: "item", label: "Item", cell: (r) => <ItemLabel item={byId.get(r.id)} id={r.id} />, sort: (r) => r.name },
    { key: "n", label: "Count", num: true, cell: (r) => count(r.n), sort: (r) => r.n },
  ];
  if (!failed)
    columns.push({
      key: "flux",
      label: "Flux",
      num: true,
      sort: (r) => r.flux,
      cell: (r) =>
        r.flux !== null ? flux(r.flux) : !values ? <Bone height={16} width="54px" /> : <span class="muted">No price</span>,
    });
  return (
    <>
      <div class="bar ship-controls">
        <Search label="Filter items" value={query} onInput={setQuery} />
        {farmed && <span class="muted">Last 30 days</span>}
      </div>
      {rows.length ? (
        <Table rows={rows} id={(r) => r.id} start={["n", -1]} columns={columns} href={(r) => `/prices/?item=${r.id}`} />
      ) : (
        <p class="ship-empty muted">No matching items.</p>
      )}
    </>
  );
}

const NotFound = ({ children }: { children: ComponentChildren }) => (
  <section class="panel">
    <h1>Ship not found</h1>
    <p class="muted table-note">{children}</p>
  </section>
);

function Details({ code, directory, open }: { code: string; directory: Directory | null; open: Open }) {
  const shard = useData<ShipShard>(`ships/${code.slice(-2).padStart(2, "0")}.json`);
  const record = shard.data?.[code];
  const ship = useMemo(() => (validRecord(record) ? record : null), [record]);
  const row: ShipIndexRow | undefined = ship ? [code, ship.name, ship.color, ship.lastSeen] : directory?.byCode.get(code);
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const values = useMemo(
    () => (items.data && prices.data ? fluxValues(items.data, prices.data) : null),
    [items.data, prices.data],
  );
  const [view, setView] = useState<View>(history.state?.activity ? "activity" : "items");
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${row?.[1].trim() || "Ship"} {${code}} | DSA Tool`;
    return () => {
      document.title = previousTitle;
    };
  }, [row?.[1]]);
  const worth = ship && values ? total(ship.items, values) : null;
  const missing = shard.data !== null && !ship;
  const failed = shard.failed || items.failed || prices.failed;
  if (missing) return <NotFound>No ship with the code {`{${code}}`} was active in the last 30 days.</NotFound>;

  return (
    <section class="panel ship-details">
      <div class="ship-overview">
        <div>
          <h1>{row ? <Identity row={row} /> : <Bone height={30} width="240px" />}</h1>
          <code class="muted">{`{${code}}`}</code>
        </div>
        <dl>
          <div>
            <dt>Last active</dt>
            <dd>{row ? day(row[3]) : <Bone height={20} width="90px" />}</dd>
          </div>
          <div>
            <dt>Inventory value</dt>
            <dd>
              {worth ? (
                `${worth.flux === 0 ? "0" : flux(worth.flux)} flux`
              ) : failed ? (
                "Not loaded"
              ) : (
                <Bone height={20} width="100px" />
              )}
            </dd>
          </div>
        </dl>
      </div>
      {!(shard.failed || items.failed) && (
        <Segments
          label="Ship details"
          options={VIEWS}
          value={view}
          onChange={(nextView) => {
            history.replaceState(null, "");
            setView(nextView);
          }}
        />
      )}
      <div class="ship-body" key={view}>
        {shard.failed ? (
          <Failed what="This ship" retry={shard.retry} />
        ) : items.failed ? (
          <Failed what="Items" retry={items.retry} />
        ) : !ship || !items.byId ? (
          <BoneRows rows={7} />
        ) : (
          <>
            {prices.failed && <Failed what="Prices" retry={prices.retry} />}
            {view === "activity" ? (
              <Activity ship={ship} directory={directory} byId={items.byId} open={open} />
            ) : (
              <Inventory items={ship[view]} byId={items.byId} values={values} failed={prices.failed} farmed={view === "farmed"} />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Ships() {
  const [hex, setHex] = useParam("ship");
  const [search, setQuery] = useParam("q", true);
  const query = search ?? "";
  const [offset, setOffset] = useState(0);
  // The list of every ship is large. Get it when someone is about to search, turn the page or open a ship.
  const [everyone, wantEveryone] = useState(false);
  const all = everyone || !!query.trim() || offset > 0 || !!hex;
  const recent = useData<RecentShips>("ships/recent.json");
  const packed = useData<PackedShips>(all ? "ships/index.json" : null);
  const complete = useMemo(() => {
    const rows = packed.data && unpackShips(packed.data);
    return validIndex(rows) ? shipDirectory(rows) : null;
  }, [packed.data]);
  const partial = useMemo(() => (validIndex(recent.data?.rows) ? shipDirectory(recent.data.rows) : null), [recent.data]);
  const directory = complete ?? partial;
  const broken = packed.data !== null && !complete;
  const source = all && !complete && (query.trim() || offset > 0) ? packed : recent;
  const indexError = (broken || source.failed) && <Failed what="Ships" retry={broken ? () => location.reload() : source.retry} />;
  const results = useMemo(
    () => (complete ? complete.find(query) : query.trim() || offset > 0 ? undefined : partial?.find("")),
    [complete, partial, query, offset],
  );
  const amount = complete ? results?.length : results && recent.data?.total;
  const selected = shipCode(hex ?? "");
  const resultView = useRef<HTMLElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const lastPick = useRef<{ code: string; scroll: number } | null>(null);
  useEffect(() => {
    if (!hex && lastPick.current) {
      const { code, scroll } = lastPick.current;
      const i = results?.slice(offset, offset + RESULTS).findIndex((r) => r[0] === code) ?? -1;
      resultView.current?.querySelectorAll<HTMLButtonElement>("tbody button")[i]?.focus({ preventScroll: true });
      scrollTo(0, scroll);
      lastPick.current = null;
    }
  }, [hex]);
  const open = (code: string) => {
    if (!hex) lastPick.current = { code, scroll: scrollY };
    setHex(code);
    scrollTo(0, 0);
    requestAnimationFrame(() => returnButton.current?.focus({ preventScroll: true }));
  };
  function page(start: number) {
    setOffset(start);
    resultView.current?.scrollIntoView({ block: "start" });
  }
  return (
    <>
      {!hex && <Head title="Ship lookup">Ships active in the last 30 days.</Head>}
      {hex ? (
        <>
          <button ref={returnButton} class="plain ship-return" onClick={() => setHex(null)}>
            <Icon svg={arrowLeft} />
            {query.trim() ? "Back to results" : "All ships"}
          </button>
          {selected ? (
            <Details key={selected} code={selected} directory={directory} open={open} />
          ) : (
            <NotFound>A ship code has only the numbers 0 to 9 and the letters A to F.</NotFound>
          )}
        </>
      ) : (
        <section class="panel ship-results" ref={resultView}>
          <form
            class="bar ship-controls"
            role="search"
            onFocusIn={() => wantEveryone(true)}
            onPointerEnter={() => wantEveryone(true)}
            onSubmit={(event) => {
              event.preventDefault();
              if (results?.[offset]) open(results[offset][0]);
            }}
          >
            <Search
              value={query}
              onInput={(value) => {
                setQuery(value);
                setOffset(0);
              }}
              label="Ship name or code"
            />
            <span role="status" class="muted">
              {!results && !indexError ? (
                <Bone height={16} width="82px" />
              ) : amount ? (
                `${count(amount)} ${amount === 1 ? "ship" : "ships"}`
              ) : (
                ""
              )}
            </span>
          </form>
          {indexError ||
            (!results ? (
              <BoneRows rows={12} height={30} />
            ) : !results.length ? (
              <p role="status" class="ship-empty muted">
                No ships found. Try a shorter name or paste the ship code.
              </p>
            ) : (
              <>
                <Table
                  rows={results.slice(offset, offset + RESULTS)}
                  id={(r) => r[0]}
                  pick={(r) => open(r[0])}
                  columns={[
                    { key: "name", label: "Ship", cell: (r) => <Identity row={r} /> },
                    { key: "hex", label: "Code", cell: (r) => <code>{`{${r[0]}}`}</code> },
                    {
                      key: "seen",
                      label: "Last active",
                      num: true,
                      cell: (r) => (
                        <span class="ship-date">
                          {day(r[3])}
                          <Icon svg={next} />
                        </span>
                      ),
                    },
                  ]}
                />
                {amount! > RESULTS && (
                  <nav class="ship-pages" aria-label="Ship results">
                    <span role="status">
                      Page {count(offset / RESULTS + 1)} of {count(Math.ceil(amount! / RESULTS))}
                    </span>
                    <button
                      class="icon-button"
                      aria-label="Previous page"
                      disabled={!offset}
                      onClick={() => page(offset - RESULTS)}
                    >
                      <Icon svg={previous} />
                    </button>
                    <button
                      class="icon-button"
                      aria-label="Next page"
                      disabled={offset + RESULTS >= amount!}
                      onClick={() => page(offset + RESULTS)}
                    >
                      <Icon svg={next} />
                    </button>
                  </nav>
                )}
              </>
            ))}
        </section>
      )}
    </>
  );
}
mount(<Ships />);
