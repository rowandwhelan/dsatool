import { useMemo } from "preact/hooks";
import { mount, Bone, Head, ItemLabel, Meter, Ready, Segments, Table } from "../ui/parts.tsx";
import { LineChart } from "../ui/chart.tsx";
import { useSelection } from "../ui/compare.tsx";
import { useData, useItems, useOption } from "../ui/data.ts";
import type { WeaponDay } from "../lib/types.ts";
import { compact, count, day, itemName, percent } from "../lib/format.ts";
import { usage, type GroupBy } from "../lib/weapons.ts";

const RANGES = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["all", "All"],
] as const;
const rate = (n: number) => percent(n, 2);
const axis = (n: number) => (n === 0 ? "0%" : String(+(100 * n).toPrecision(3)) + "%");

function Stats({ all, range }: { all: WeaponDay[]; range: string }) {
  const [by, setBy] = useOption<GroupBy>("by", ["ammo", "weapon", "both"], "ammo");
  const [metric, setMetric] = useOption("metric", ["share", "shots"] as const, "share");
  const items = useItems();
  const byName = useMemo(() => new Map(items.data?.map((i) => [itemName(i.name), i])), [items.data]);
  const { days, rows, total, perDay, valid, defaults } = useMemo(() => {
    const period = range === "all" ? all : all.slice(-Number(range));
    const rows = usage(period, by).filter((r) => r.shots > 0);
    return {
      days: period.map((d) => d.day),
      rows,
      total: rows.reduce((n, r) => n + r.shots, 0),
      perDay: period.map((_, i) => rows.reduce((n, r) => n + r.daily[i]!, 0)),
      valid: new Set(rows.map((r) => r.name)),
      defaults: rows.slice(0, 3).map((r) => r.name),
    };
  }, [all, by, range]);
  const sel = useSelection(by === "ammo" ? "lines" : by, defaults, valid);
  const series = useMemo(
    () =>
      sel.chosen.map(({ id, slot }) => {
        const row = rows.find((r) => r.name === id)!;
        return {
          name: id,
          slot,
          values: metric === "shots" ? row.daily : row.daily.map((v, i) => (perDay[i] ? v / perDay[i]! : null)),
        };
      }),
    [rows, sel.slots, metric],
  );

  return (
    <div class="stack">
      <section class="panel">
        <div class="bar spread">
          <Segments
            variant="tabs"
            label="Group by"
            value={by}
            onChange={setBy}
            options={[
              ["ammo", "Ammo"],
              ["weapon", "Cannon"],
              ["both", "Both"],
            ]}
          />
          <Segments
            label="Daily statistic"
            value={metric}
            onChange={setMetric}
            options={[
              ["share", "Share of shots"],
              ["shots", "Shots per day"],
            ]}
          />
        </div>
        {series.length ? (
          <LineChart
            days={days}
            series={series}
            remove={sel.remove}
            clear={sel.clear}
            format={metric === "share" ? rate : count}
            axis={metric === "share" ? axis : compact}
            label={metric === "share" ? "Share of shots" : "Shots per day"}
          />
        ) : (
          <div class="plot-empty muted">{rows.length ? "Select rows below to chart them." : "No shots in this period."}</div>
        )}
      </section>
      <section class="panel">
        <div class="bar spread">
          <h2>{count(total)} shots</h2>
          <span class="note" role="status">
            {sel.help}
          </span>
        </div>
        <Table
          key={by}
          rows={rows}
          id={(r) => r.name}
          start={["shots", -1]}
          pick={(r) => sel.toggle(r.name)}
          picked={(r) => sel.slots.includes(r.name)}
          disabled={(r) => sel.full && !sel.slots.includes(r.name)}
          columns={[
            {
              key: "name",
              label: by === "ammo" ? "Ammo" : by === "weapon" ? "Cannon" : "Loadout",
              cell: (r) => (
                <span class="item">
                  {sel.swatch(r.name)}
                  <ItemLabel item={byName.get(r.name.split(", ").at(-1)!)} label={r.name} />
                </span>
              ),
              sort: (r) => r.name,
            },
            {
              key: "shots",
              label: "Shots/day",
              num: true,
              cell: (r) => (
                <>
                  {compact(Math.round(r.shots / days.length))}
                  <small class="narrow">{percent(r.shots / total, 1)} share</small>
                </>
              ),
              sort: (r) => r.shots,
            },
            {
              key: "share",
              label: "Share",
              num: true,
              wide: true,
              cell: (r) => percent(r.shots / total, 1),
              sort: (r) => r.shots,
            },
            { key: "bar", label: "", wide: true, cell: (r) => <Meter share={r.shots / rows[0]!.shots} /> },
            {
              key: "hit",
              label: "Hit rate",
              num: true,
              cell: (r) => (
                <>
                  {percent((r.ship + r.bot) / r.shots, 1)}
                  <small class="narrow">Ships {r.ship + r.bot ? percent(r.ship / (r.ship + r.bot)) : "N/A"}</small>
                </>
              ),
              sort: (r) => (r.ship + r.bot) / r.shots,
            },
            {
              key: "ship",
              label: "Hits on ships",
              num: true,
              wide: true,
              cell: (r) => (r.ship + r.bot ? percent(r.ship / (r.ship + r.bot), 1) : "N/A"),
              sort: (r) => (r.ship + r.bot ? r.ship / (r.ship + r.bot) : null),
            },
          ]}
        />
        <p class="note table-note">
          {day(days[0]!)} to {day(days.at(-1)!)}. Hit rate counts hits on bots and ships. Hits on ships is the share of those
          hits.
        </p>
      </section>
    </div>
  );
}
function Weapons() {
  const [range, setRange] = useOption(
    "range",
    RANGES.map((v) => v[0]),
    "30",
  );
  const data = useData<WeaponDay[]>(range === "7" || range === "30" ? "weapons-30.json" : "weapons.json");
  return (
    <>
      <Head
        title="Weapon stats"
        actions={<Segments variant="period" label="Time" value={range} onChange={setRange} options={RANGES} />}
      />
      <Ready<[WeaponDay[]]> need={[data]} what="Weapon stats" bone={<Bone height={380} />}>
        {(all) => (all.length ? <Stats all={all} range={range} /> : <p>No shots recorded.</p>)}
      </Ready>
    </>
  );
}
mount(<Weapons />);
