import { useMemo, useState } from "preact/hooks";
import arrow from "lucide-static/icons/arrow-up-right.svg?raw";
import { mount, Bone, Head, Icon, ItemLabel, Ready, Segments } from "../ui/parts.tsx";
import { useData, useItems } from "../ui/data.ts";
import { LineChart, Spark } from "../ui/chart.tsx";
import type { Item, PriceData, FarmData, WeaponDay } from "../lib/types.ts";
import { compact, count, day, flux, percent } from "../lib/format.ts";
import { usage } from "../lib/weapons.ts";
import "./home.css";

function SectionLink({ href, title }: { href: string; title: string }) {
  return (
    <a class="section-link" href={href}>
      <h2>{title}</h2>
      <Icon svg={arrow} />
    </a>
  );
}

function Activity({ days, values }: { days: string[]; values: number[] }) {
  const [span, change] = useState("30");
  const data = useMemo(
    () => ({ days: days.slice(-Number(span)), series: [{ name: "Ships", slot: 1, values: values.slice(-Number(span)) }] }),
    [days, values, span],
  );
  return (
    <>
      <div class="spread">
        <SectionLink href="/ships/" title="Active ships" />
        <Segments
          label="Activity period"
          value={span}
          onChange={change}
          options={[
            ["30", "30 days"],
            ["90", "90 days"],
            ["365", "1 year"],
          ]}
        />
      </div>
      <LineChart {...data} label="Daily active ships" height={200} />
    </>
  );
}
function Home() {
  const items = useItems(),
    prices = useData<PriceData>("prices.json");
  const ships = useData<number[]>("economy/ships.json"),
    days = useData<string[]>("economy/days.json");
  const farming = useData<FarmData>("farming/30.json"),
    weapons = useData<WeaponDay[]>("weapons.json");
  return (
    <>
      <Head
        title="Overview"
        actions={<span class="muted">{days.data?.length ? "Activity through " + day(days.data.at(-1)!) : null}</span>}
      />
      <div class="overview">
        <section class="panel activity">
          <Ready<[string[], number[]]> need={[days, ships]} bone={<Bone height={290} />} what="Ship activity">
            {(d, v) => <Activity days={d} values={v} />}
          </Ready>
        </section>
        <section class="panel">
          <div class="spread">
            <SectionLink title="Ammo usage" href="/weapons/" />
            <small>30 days</small>
          </div>
          <Ready<[WeaponDay[], Item[]]> need={[weapons, items]} what="Ammo usage" bone={<Bone height={245} />}>
            {(all, list) => {
              const rows = usage(all.slice(-30), "ammo");
              const total = rows.reduce((n, r) => n + r.shots, 0);
              return total ? (
                <div class="ranking">
                  {rows.slice(0, 5).map((r) => {
                    const item = list.find((i) => i.name.replace(/\u03b2 /, "Beta ") === r.name);
                    return (
                      <a key={r.name} href={`/weapons/?lines=${encodeURIComponent(r.name)}`}>
                        <div class="spread">
                          {item ? <ItemLabel item={item} /> : r.name}
                          <b>{percent(r.shots / total, 1)}</b>
                        </div>
                        <div class="meter">
                          <i style={{ width: percent(r.shots / total, 2) }} />
                        </div>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <p class="muted">No shots recorded.</p>
              );
            }}
          </Ready>
        </section>
        <section class="panel">
          <Ready<[Item[], PriceData]> need={[items, prices]} what="Trade prices" bone={<Bone height={340} />}>
            {(_, data) => (
              <>
                <div class="spread">
                  <SectionLink title="Most traded" href="/prices/" />
                  <small>{data.windowDays} days</small>
                </div>
                <div class="leaderboard market">
                  <div>
                    <span>Item</span>
                    <span>Trades</span>
                    <span>Price trend</span>
                    <span>Flux each</span>
                  </div>
                  {data.prices
                    .slice()
                    .sort((a, b) => b.trades - a.trades)
                    .slice(0, 7)
                    .map((p) => (
                      <a key={p.id} href={`/prices/?item=${p.id}`}>
                        <ItemLabel item={items.byId!.get(p.id)} id={p.id} />
                        <span>{count(p.trades)}</span>
                        <span>
                          <Spark values={data.history.flux[p.id] ?? []} />
                        </span>
                        <b>{flux(p.flux)}</b>
                      </a>
                    ))}
                  {!data.prices.length && <p>No reliable trade prices yet.</p>}
                </div>
              </>
            )}
          </Ready>
        </section>
        <section class="panel">
          <div class="spread">
            <SectionLink title="Most collected" href="/farming/" />
            <small>30 days</small>
          </div>
          <Ready<[Item[], FarmData]> need={[items, farming]} what="Items collected" bone={<Bone height={310} />}>
            {(_, data) => {
              const amounts = new Map<number, number>();
              for (const row of data.rows) amounts.set(row.item, (amounts.get(row.item) ?? 0) + row.grabbed);
              return (
                <div class="leaderboard">
                  <div>
                    <span>Item</span>
                    <span>Collected</span>
                  </div>
                  {[...amounts]
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 7)
                    .map(([id, n]) => (
                      <a key={id} href={`/farming/?item=${id}`}>
                        <ItemLabel item={items.byId!.get(id)} id={id} />
                        <b>{compact(n)}</b>
                      </a>
                    ))}
                  {!amounts.size && <p>No items collected.</p>}
                </div>
              );
            }}
          </Ready>
        </section>
      </div>
    </>
  );
}
mount(<Home />);
