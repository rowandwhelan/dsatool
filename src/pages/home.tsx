import { useMemo } from "preact/hooks";
import rise from "lucide-static/icons/trending-up.svg?raw";
import fall from "lucide-static/icons/trending-down.svg?raw";
import arrow from "lucide-static/icons/arrow-right.svg?raw";
import { mount, Bone, BoneRows, Icon, ItemLabel, Ready, Segments } from "../ui/parts.tsx";
import { useData, useItems, useOption } from "../ui/data.ts";
import { LineChart, Spark } from "../ui/chart.tsx";
import type { Item, PriceData, FarmData, WeaponDay } from "../lib/types.ts";
import { compact, count, day, flux, percent } from "../lib/format.ts";
import { usage } from "../lib/weapons.ts";
import "./home.css";

const DAY_MS = 86_400_000;
const periods = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["365", "1 year"],
] as const;
const boards = [
  ["prices", "Most traded"],
  ["weapons", "Ammo use"],
  ["farming", "Most collected"],
] as const;

function Activity() {
  const ships = useData<number[]>("economy/ships.json");
  const days = useData<string[]>("economy/days.json");
  const [span, change] = useOption(
    "range",
    periods.map(([key]) => key),
    "30",
  );
  const data = useMemo(() => {
    const dates = days.data ?? [];
    const latest = dates.at(-1);
    const cutoff = latest ? Date.parse(latest) - (Number(span) - 1) * DAY_MS : 0;
    let start = dates.length;
    while (start > 0 && Date.parse(dates[start - 1]!) >= cutoff) start--;
    return {
      days: dates.slice(start),
      series: [{ name: "Active ships", slot: 1, values: ships.data?.slice(start) ?? [] }],
    };
  }, [days.data, ships.data, span]);
  return (
    <section class="activity">
      <h1>
        <a href="/ships/">
          Active ships
          <Icon svg={arrow} />
        </a>
      </h1>
      <Segments variant="period" label="Activity period" value={span} options={periods} onChange={change} />
      <Ready<[string[], number[]]>
        need={[days, ships]}
        bone={
          <>
            <div class="ship-count" role="status" aria-label="Loading ship activity">
              <Bone height={40} width="6em" />
              <Bone height={16} width="7em" />
              <Bone height={14} width="10em" />
            </div>
            <Bone height={164} />
          </>
        }
        what="Ship activity"
      >
        {(dates, counts) =>
          !data.days.length ? (
            <p class="activity-empty">No ship records yet.</p>
          ) : (
            <LineChart
              {...data}
              label="Daily active ships"
              height={164}
              dailyBars
              readout={(at) => {
                const now = data.series[0]!.values[at]!;
                const previous = dates.length - data.days.length + at - 1;
                const consecutive = previous >= 0 && Date.parse(data.days[at]!) - Date.parse(dates[previous]!) === DAY_MS;
                const diff = consecutive ? now - counts[previous]! : null;
                return (
                  <div class="ship-count">
                    <b>{count(now)}</b>
                    <time>{day(data.days[at]!)}</time>
                    {diff !== null && (
                      <span class="daily-change">
                        {diff !== 0 && <Icon svg={diff > 0 ? rise : fall} />}
                        {diff === 0
                          ? "Same as prior day"
                          : count(Math.abs(diff)) + (diff > 0 ? " more" : " fewer") + " than prior day"}
                      </span>
                    )}
                  </div>
                );
              }}
            />
          )
        }
      </Ready>
    </section>
  );
}

const skeleton = <BoneRows rows={8} height={35} />;

function TradeBoard() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  return (
    <Ready<[Item[], PriceData]> need={[items, prices]} what="Trade prices" bone={skeleton}>
      {(_, data) => (
        <div class="board">
          <div>
            <span>
              Item<span class="narrow">, {data.windowDays} days</span>
            </span>
            <span>Ship pairs</span>
            <span>Trades in {data.windowDays} days</span>
            <span>Price history</span>
            <span>Flux each</span>
          </div>
          {data.prices.slice(0, 7).map((p) => (
            <a key={p.id} href={`/prices/?item=${p.id}`}>
              <ItemLabel item={items.byId!.get(p.id)} id={p.id} />
              <span>{count(p.traders)}</span>
              <span>{count(p.trades)}</span>
              <span>
                <Spark values={data.history.flux[p.id] ?? []} />
              </span>
              <b>{flux(p.flux)}</b>
            </a>
          ))}
          {!data.prices.length && <p>No reliable trade prices yet.</p>}
        </div>
      )}
    </Ready>
  );
}

function AmmoBoard() {
  const items = useItems();
  const weapons = useData<WeaponDay[]>("weapons.json");
  return (
    <Ready<[Item[], WeaponDay[]]> need={[items, weapons]} what="Ammo usage" bone={skeleton}>
      {(list, all) => {
        const rows = usage(all.slice(-30), "ammo");
        const total = rows.reduce((n, r) => n + r.shots, 0);
        return (
          <div class="board">
            <div>
              <span>
                Ammo<span class="narrow">, 30 days</span>
              </span>
              <span>Hit rate</span>
              <span>Shots in 30 days</span>
              <span>Daily shots</span>
              <span>Share</span>
            </div>
            {rows
              .filter((r) => r.shots > 0)
              .slice(0, 7)
              .map((r) => {
                const item = list.find((i) => i.name.replace(/\u03b2 /, "Beta ") === r.name);
                return (
                  <a href={`/weapons/?lines=${encodeURIComponent(r.name)}`} key={r.name}>
                    {item ? <ItemLabel item={item} /> : <span>{r.name}</span>}
                    <span>{percent((r.ship + r.bot) / r.shots, 1)}</span>
                    <span>{count(r.shots)}</span>
                    <span>
                      <Spark values={r.daily} />
                    </span>
                    <b>{percent(r.shots / total, 1)}</b>
                  </a>
                );
              })}
            {!total && <p>No shots recorded.</p>}
          </div>
        );
      }}
    </Ready>
  );
}

function CollectionBoard() {
  const items = useItems();
  const farming = useData<FarmData>("farming/30.json");
  return (
    <Ready<[Item[], FarmData]> need={[items, farming]} what="Items collected" bone={skeleton}>
      {(_, data) => {
        const amounts = new Map<number, { grabbed: number; total: number }>();
        for (const row of data.rows) {
          const a = amounts.get(row.item) ?? { grabbed: 0, total: 0 };
          a.grabbed += row.grabbed;
          a.total += row.total;
          amounts.set(row.item, a);
        }
        return (
          <div class="board">
            <div>
              <span>
                Item<span class="narrow">, {data.days} days</span>
              </span>
              <span>Collected daily</span>
              <span>Dropped in {data.days} days</span>
              <span>Pickup rate</span>
              <span>Total</span>
            </div>
            {[...amounts]
              .sort((a, b) => b[1].grabbed - a[1].grabbed)
              .slice(0, 7)
              .map(([id, a]) => (
                <a key={id} href={`/farming/?item=${id}&days=30`}>
                  <ItemLabel item={items.byId!.get(id)} id={id} />
                  <span>{count(a.grabbed / data.days)}</span>
                  <span>{count(a.total)}</span>
                  <span>{a.total ? percent(a.grabbed / a.total, 1) : "N/A"}</span>
                  <b>{compact(a.grabbed)}</b>
                </a>
              ))}
            {!amounts.size && <p>No items collected.</p>}
          </div>
        );
      }}
    </Ready>
  );
}

function Rankings() {
  const [view, setView] = useOption(
    "board",
    boards.map(([key]) => key),
    "prices",
  );
  const label = { prices: "All prices", weapons: "Weapon stats", farming: "Farming guide" }[view];

  const Board = { prices: TradeBoard, weapons: AmmoBoard, farming: CollectionBoard }[view];
  return (
    <section class="ranking">
      <div class="spread">
        <Segments variant="tabs" label="Rankings" value={view} onChange={setView} options={boards} />
        <a href={view === "farming" ? "/farming/?days=30" : `/${view}/`} class="all">
          {label}
          <Icon svg={arrow} />
        </a>
      </div>
      <Board />
    </section>
  );
}
mount(
  <>
    <Activity />
    <Rankings />
  </>,
);
