import { useMemo, useState } from "preact/hooks";
import { mount, Bone, BoneRows, Head, Meter, Ready, Segments, Table } from "../ui/parts.tsx";
import { LineChart } from "../ui/chart.tsx";
import { useData } from "../ui/data.ts";
import type { WeaponDay } from "../lib/types.ts";
import { compact, day, percent } from "../lib/format.ts";
import { usage, type GroupBy } from "../lib/weapons.ts";

const RANGES = [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["all", "All"]] as const;
const LINES = 5;

function Stats({ all }: { all: WeaponDay[] }) {
  const [by, setBy] = useState<GroupBy>("ammo");
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("30");
  const { days, rows, total, series } = useMemo(() => {
    const days = range === "all" ? all : all.slice(-Number(range));
    const rows = usage(days, by);
    // Colors follow the ranking over all time, so a line keeps its color when the range changes.
    const slots = usage(all, by).slice(0, LINES).map((u) => u.name);
    const perDay = days.map((_, i) => rows.reduce((n, r) => n + r.daily[i]!, 0));
    const series = slots.flatMap((name, i) => {
      const u = rows.find((r) => r.name === name);
      return u ? [{ name, slot: i + 1, values: u.daily.map((n, d) => (perDay[d] ? n / perDay[d]! : null)) }] : [];
    });
    return { days: days.map((d) => d.day), rows, total: rows.reduce((n, r) => n + r.shots, 0), series };
  }, [all, by, range]);
  return (
    <div class="stack">
      <div class="bar" style={{ marginBottom: "0px" }}>
        <Segments label="Time" value={range} onChange={setRange} options={RANGES} />
        <Segments label="Group by" value={by} onChange={setBy} options={[["ammo", "Ammo"], ["weapon", "Cannon"], ["both", "Both"]]} />
      </div>
      <section class="panel">
        <h2>Share of all shots</h2>
        <LineChart days={days} series={series} format={(n) => percent(n)} height={280} label="Share of all shots over time" />
      </section>
      <section class="panel">
        <Table
          rows={rows}
          id={(r) => r.name}
          start={["shots", -1]}
          columns={[
            { key: "name", label: by === "ammo" ? "Ammo" : by === "weapon" ? "Cannon" : "Cannon and ammo", cell: (r) => r.name, sort: (r) => r.name },
            { key: "shots", label: "Shots per day", num: true, cell: (r) => compact(Math.round(r.shots / days.length)), sort: (r) => r.shots },
            { key: "share", label: "Share", num: true, cell: (r) => percent(r.shots / total, 1), sort: (r) => r.shots },
            { key: "bar", label: "", wide: true, cell: (r) => <Meter share={r.shots / rows[0]!.shots} /> },
            { key: "hit", label: "Hit rate", num: true, cell: (r) => percent((r.ship + r.bot) / r.shots), sort: (r) => (r.ship + r.bot) / r.shots },
            { key: "ship", label: "Hits on ships", num: true, wide: true, cell: (r) => (r.ship + r.bot ? percent(r.ship / (r.ship + r.bot)) : ""), sort: (r) => (r.ship + r.bot ? r.ship / (r.ship + r.bot) : null) },
          ]}
        />
        <p class="note" style={{ marginTop: "14px" }}>Records start on {day(all[0]!.day)}. Hit rate includes hits on both bots and ships.</p>
      </section>
    </div>
  );
}
function Weapons() {
  const data = useData<WeaponDay[]>("weapons.json");
  return (
    <>
      <Head title="Weapon stats">What all players shoot with, and how often they hit.</Head>
      <Ready<[WeaponDay[]]> need={[data]} what="Weapon stats" bone={<div class="stack"><Bone height={38} width="420px" /><Bone height={370} /><div class="panel"><BoneRows rows={10} /></div></div>}>
        {(all) => all.length ? <Stats all={all} /> : <p class="muted">No shots were recorded.</p>}
      </Ready>
    </>
  );
}
mount(<Weapons />);
