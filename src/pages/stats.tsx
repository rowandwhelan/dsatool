import { useMemo } from "preact/hooks";
import rise from "lucide-static/icons/trending-up.svg?raw";
import fall from "lucide-static/icons/trending-down.svg?raw";
import arrow from "lucide-static/icons/arrow-right.svg?raw";
import { Bone, BoneRows, Icon, ItemLabel, Ready, Segments, Table } from "../ui/parts.tsx";
import { useData, useItems, useOption } from "../ui/data.ts";
import { LineChart, Spark } from "../ui/chart.tsx";
import type { Item, PriceData, FarmData, WeaponDay } from "../lib/types.ts";
import { compact, count, day, flux, itemName, percent } from "../lib/format.ts";
import { usage } from "../lib/weapons.ts";
import "./stats.css";

const DAY_MS = 86_400_000;
const periods = [
  ["30", "30 days"],
  ["90", "90 days"],
  ["365", "1 year"],
  ["all", "All"],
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
    const cutoff = latest && span !== "all" ? Date.parse(latest) - (Number(span) - 1) * DAY_MS : 0;
    let start = dates.length;
    while (start > 0 && Date.parse(dates[start - 1]!) >= cutoff) start--;
    return {
      start,
      days: dates.slice(start),
      series: [{ name: "Active ships", slot: 1, values: ships.data?.slice(start) ?? [] }],
    };
  }, [days.data, ships.data, span]);
  return (
    <section class="activity">
      <h2>
        <a href="/ships/">
          Active ships
          <Icon svg={arrow} />
        </a>
      </h2>
      <Segments variant="period" label="Activity period" value={span} options={periods} onChange={change} />
      <Ready<[string[], number[]]>
        need={[days, ships]}
        bone={
          <>
            <div class="ship-count" role="status" aria-label="Loading ship count">
              <Bone height={32} width="6em" />
              <Bone height={16} width="7em" />
              <Bone height={14} width="10em" />
            </div>
            <Bone height={180} />
          </>
        }
        what="Ship activity"
      >
        {(dates, counts) =>
          !data.days.length ? (
            <p class="activity-empty">No ship records yet.</p>
          ) : (
            <LineChart
              days={data.days}
              series={data.series}
              label="Daily active ships"
              height={180}
              dailyBars
              readout={(at) => {
                const now = data.series[0]!.values[at]!;
                const previous = data.start + at - 1;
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
                          ? "Same as the day before"
                          : count(Math.abs(diff)) + (diff > 0 ? " more" : " fewer") + " than the day before"}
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

const skeleton = <BoneRows rows={12} height={34} />;

function TradeBoard() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  return (
    <Ready<[Item[], PriceData]> need={[items, prices]} what="Trade prices" bone={skeleton}>
      {(_, data) => (
        <Table
          rows={data.prices}
          id={(p) => p.id}
          href={(p) => `/prices/?item=${p.id}`}
          start={["trades", -1]}
          columns={[
            {
              key: "item",
              label: "Item",
              cell: (p) => <ItemLabel item={items.byId!.get(p.id)} id={p.id} />,
              sort: (p) => items.byId!.get(p.id)?.name ?? "",
            },
            {
              key: "trend",
              label: "Price history",
              cell: (p) => (
                <Spark values={data.history.flux[p.id] ?? []} days={data.history.days} format={(n) => `${flux(n)} flux`} />
              ),
            },
            { key: "ships", label: "Ship pairs", num: true, wide: true, cell: (p) => count(p.traders), sort: (p) => p.traders },
            {
              key: "trades",
              label: `Trades in ${data.windowDays} days`,
              num: true,
              wide: true,
              cell: (p) => count(p.trades),
              sort: (p) => p.trades,
            },
            { key: "flux", label: "Flux each", num: true, cell: (p) => <b>{flux(p.flux)}</b>, sort: (p) => p.flux },
          ]}
        />
      )}
    </Ready>
  );
}

function AmmoBoard() {
  const items = useItems();
  const weapons = useData<WeaponDay[]>("weapons-30.json");
  const byName = useMemo(() => new Map(items.data?.map((i) => [itemName(i.name), i])), [items.data]);
  return (
    <Ready<[Item[], WeaponDay[]]> need={[items, weapons]} what="Ammo use" bone={skeleton}>
      {(_, all) => {
        const rows = usage(all, "ammo").filter((r) => r.shots > 0);
        const total = rows.reduce((n, r) => n + r.shots, 0);
        const days = all.map((d) => d.day);
        return (
          <Table
            rows={rows}
            id={(r) => r.name}
            href={(r) => `/weapons/?lines=${encodeURIComponent(r.name)}`}
            start={["shots", -1]}
            columns={[
              {
                key: "ammo",
                label: "Ammo",
                cell: (r) => <ItemLabel item={byName.get(r.name)} label={r.name} />,
                sort: (r) => r.name,
              },
              {
                key: "trend",
                label: "Daily shots",
                cell: (r) => <Spark values={r.daily} days={days} format={(n) => `${count(n)} shots`} />,
              },
              {
                key: "hit",
                label: "Hit rate",
                num: true,
                wide: true,
                cell: (r) => percent((r.ship + r.bot) / r.shots, 1),
                sort: (r) => (r.ship + r.bot) / r.shots,
              },
              {
                key: "shots",
                label: "Shots in 30 days",
                num: true,
                wide: true,
                cell: (r) => count(r.shots),
                sort: (r) => r.shots,
              },
              {
                key: "share",
                label: "Share",
                num: true,
                cell: (r) => <b>{percent(r.shots / total, 1)}</b>,
                sort: (r) => r.shots,
              },
            ]}
          />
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
        const amounts = new Map<number, { id: number; grabbed: number; total: number }>();
        for (const row of data.rows) {
          const a = amounts.get(row.item) ?? { id: row.item, grabbed: 0, total: 0 };
          a.grabbed += row.grabbed;
          a.total += row.total;
          amounts.set(row.item, a);
        }
        return (
          <Table
            rows={[...amounts.values()].filter((a) => a.total > 0)}
            id={(a) => a.id}
            href={(a) => `/farming/?item=${a.id}&days=30`}
            start={["total", -1]}
            columns={[
              {
                key: "item",
                label: "Item",
                cell: (a) => <ItemLabel item={items.byId!.get(a.id)} id={a.id} />,
                sort: (a) => items.byId!.get(a.id)?.name ?? "",
              },
              {
                key: "daily",
                label: "Each day",
                num: true,
                cell: (a) => compact(Math.round(a.grabbed / data.days)),
                sort: (a) => a.grabbed,
              },
              {
                key: "dropped",
                label: `Dropped in ${data.days} days`,
                num: true,
                wide: true,
                cell: (a) => count(a.total),
                sort: (a) => a.total,
              },
              {
                key: "rate",
                label: "Picked up",
                num: true,
                wide: true,
                cell: (a) => percent(a.grabbed / a.total, 1),
                sort: (a) => a.grabbed / a.total,
              },
              { key: "total", label: "Collected", num: true, cell: (a) => <b>{compact(a.grabbed)}</b>, sort: (a) => a.grabbed },
            ]}
          />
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
  const label = { prices: "All prices", weapons: "Weapon stats", farming: "Where to farm" }[view];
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
      <Board key={view} />
    </section>
  );
}

export const Stats = () => (
  <>
    <Activity />
    <Rankings />
  </>
);
