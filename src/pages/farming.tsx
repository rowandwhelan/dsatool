import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import chevrons from "lucide-static/icons/chevrons-up-down.svg?raw";
import next from "lucide-static/icons/chevron-right.svg?raw";
import close from "lucide-static/icons/x.svg?raw";
import down from "lucide-static/icons/arrow-down.svg?raw";
import { mount, Bone, BoneRows, Failed, Head, Icon, ItemLabel, Ready, Segments } from "../ui/parts.tsx";
import { useData, useParam, type Loaded } from "../ui/data.ts";
import type { DropTable, FarmData, Item } from "../lib/types.ts";
import { compact, count, itemName, matches, percent } from "../lib/format.ts";
import { sourceName, spots, yieldFor } from "../lib/farming.ts";
import { FLUX } from "../lib/value.ts";
import "../farming.css";

function ItemPicker({ items, selected, choose }: { items: Item[]; selected?: Item; choose: (id: number) => void }) {
  const id = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const active = useRef<HTMLLIElement>(null);
  const open = query !== null;
  const list = items.filter((i) => matches(itemName(i.name), query ?? ""));
  const current = list[index];
  useLayoutEffect(() => {
    if (open) field.current?.focus({ preventScroll: true });
    const node = active.current;
    const list = node?.parentElement;
    if (node && list) {
      const y = node.offsetTop;
      if (y < list.scrollTop) list.scrollTop = y;
      else if (y + node.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = y + node.offsetHeight - list.clientHeight;
    }
  }, [query, index]);
  const start = () => {
    setQuery("");
    setIndex(
      Math.max(
        0,
        items.findIndex((i) => i.id === selected?.id),
      ),
    );
  };
  const pick = (item: Item) => {
    if (item.id !== selected?.id) choose(item.id);
    setQuery(null);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div class="farm-picker">
      <button
        ref={trigger}
        class="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={start}
        aria-label={selected ? `Change item, ${itemName(selected.name)}` : "Choose an item"}
      >
        {selected ? <ItemLabel key={selected.id} item={selected} /> : "Choose an item"}
        <Icon svg={chevrons} />
      </button>
      {open && (
        <div class="farm-options">
          <input
            type="search"
            list={undefined}
            role="combobox"
            aria-label="Find an item"
            placeholder="Find an item"
            ref={field}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={current && `${id}-${current.id}`}
            value={query}
            onInput={(e) => {
              setQuery(e.currentTarget.value);
              setIndex(0);
            }}
            onBlur={() => setQuery(null)}
            onKeyDown={(e) => {
              if (e.isComposing) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex(Math.max(0, Math.min(index + (e.key === "ArrowDown" ? 1 : -1), list.length - 1)));
              } else if (e.key === "Escape" || (e.key === "Enter" && current)) {
                e.preventDefault();
                if (e.key === "Enter" && current) pick(current);
                else trigger.current?.focus({ preventScroll: true });
                setQuery(null);
              }
            }}
          />
          <ul role="listbox" id={id} aria-label="Items" onMouseDown={(e) => e.preventDefault()}>
            {list.map((item, i) => (
              <li
                key={item.id}
                id={`${id}-${item.id}`}
                role="option"
                aria-selected={index === i}
                ref={index === i ? active : null}
                onClick={() => pick(item)}
              >
                <ItemLabel item={item} />
              </li>
            ))}
          </ul>
          {!list.length && (
            <p class="note" role="status">
              No drops match this item name.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Ranking({ data, items, drops }: { data: FarmData; items: Item[]; drops: Loaded<DropTable[]> }) {
  const [param, setParam] = useParam("item");
  const [group, setGroup] = useParam("by");
  const [sort, setSort] = useParam("rank", true);
  const [zone, setZone] = useParam("zone");
  const by = group === "zone" && !zone ? "zone" : "source";
  const item = items.find((i) => i.id === Number(param ?? FLUX));
  const available = new Set(data.rows.map((r) => r.item));
  const choices = items.filter((i) => available.has(i.id)).sort((a, b) => a.name.localeCompare(b.name));
  const rows = item
    ? spots(zone ? data.rows.filter((r) => r.zone === zone) : data.rows, item.id, by).map((r) => {
        const drop = drops.data && r.src ? yieldFor(drops.data, r.src, r.zone, item.name) : null;
        return {
          ...r,
          daily: r.total / data.days,
          picked: r.total ? r.grabbed / r.total : null,
          average: drop?.average ?? null,
          bot: drop?.source.bot,
        };
      })
    : [];
  const waiting = by === "source" && !drops.data && !drops.failed;
  const perBot = waiting || rows.some((r) => r.average !== null);
  const metric = sort === "average" && perBot ? "average" : sort === "picked" ? "picked" : "daily";
  rows.sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1));
  const max = metric === "picked" ? 1 : (rows[0]?.[metric] ?? 0);
  const labels = { daily: "Dropped per day", picked: "Picked up", average: "Per kill" };
  const titles = { daily: "Per day", picked: "Picked up", average: "Per kill" };
  const others = (["daily", "picked", "average"] as const).filter((m) => m !== metric && (m !== "average" || perBot));
  const total = rows.reduce((sum, r) => sum + r.total, 0);
  const grabbed = rows.reduce((sum, r) => sum + r.grabbed, 0);
  const controls = (
    <div class="bar loot-controls">
      <ItemPicker items={choices} selected={item} choose={(id) => setParam(String(id))} />
      <Segments
        label="Group by"
        value={by}
        onChange={(next) => {
          setZone(null);
          setGroup(next);
        }}
        options={[
          ["source", "Sources"],
          ["zone", "Zones"],
        ]}
      />
      {zone && (
        <button class="button" onClick={() => setZone(null)} aria-label={`Show every zone, not only ${zone}`}>
          {zone}
          <Icon svg={close} />
        </button>
      )}
    </div>
  );
  if (!item)
    return (
      <>
        {controls}
        <p class="muted" role="status">
          Unknown item. Choose an item to see where it drops.
        </p>
      </>
    );
  if (!rows.length)
    return (
      <>
        {controls}
        <p class="muted" role="status">
          No {itemName(item.name)} drops recorded in the last {data.days} days.
        </p>
      </>
    );
  return (
    <>
      {controls}
      <p class="farm-summary" role="status">
        Ships picked up <strong>{count(grabbed)}</strong> of <strong>{count(total)}</strong> drops across both realms.
      </p>
      {by === "source" && drops.failed && <Failed what="Per-kill averages" retry={drops.retry} />}
      <div class={`farm-chart ${perBot ? "farm-per-bot" : ""}`}>
        <div class="farm-row loot-head">
          <span>{by === "source" ? "Source" : "Zone"}</span>
          {others.map((key) => (
            <button key={key} onClick={() => setSort(key)} title={`Sort by ${labels[key].toLowerCase()}`}>
              {titles[key]}
            </button>
          ))}
          <span class="sorted">
            <Icon svg={down} />
            {titles[metric]}
          </span>
        </div>
        <ol>
          {rows.map((r) => {
            const show = (key: keyof typeof labels) => {
              const n = r[key];
              if (key === "average" && waiting) return <Bone width="46px" height={16} />;
              // Blocks and event bots have no drop table, so there is no number for one kill.
              if (n === null) return null;
              return key === "picked" ? percent(n, 1) : compact(n);
            };
            const share = max > 0 ? (r[metric] ?? 0) / max : 0;
            const body = (
              <>
                <span class="farm-source">
                  {r.src ? (
                    <>
                      {sourceName(r.src)}
                      <small>{r.zone}</small>
                    </>
                  ) : (
                    r.zone
                  )}
                </span>
                {others.map((key) => (
                  <span class="farm-stat" key={key}>
                    <small>{labels[key]}</small>
                    {show(key)}
                  </span>
                ))}
                <span class="loot-value">
                  <span class="loot-track" aria-hidden="true">
                    {share > 0 && <i style={{ width: `${100 * share}%` }} />}
                  </span>
                  <span>
                    <small>{labels[metric]}</small>
                    {show(metric)}
                  </span>
                </span>
                {r.bot && <Icon svg={next} />}
              </>
            );
            return (
              <li key={`${r.zone}|${r.src}`}>
                {r.bot ? (
                  <a class="farm-row" href={`/drops/?bot=${encodeURIComponent(r.bot)}`} title={`See ${r.bot} drop rates`}>
                    {body}
                  </a>
                ) : by === "zone" ? (
                  <button class="farm-row" onClick={() => setZone(r.zone)} title={`See what drops it in ${r.zone}`}>
                    {body}
                    <Icon svg={next} />
                  </button>
                ) : (
                  <div class="farm-row">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      {perBot && (
        <p class="note">
          Per kill is the average from the <a href="https://pub.drednot.io/prod/econ/bot_drops.txt">official drop tables</a> with
          the bonus of the zone.
        </p>
      )}
    </>
  );
}

function Farming() {
  const items = useData<Item[]>("items.json");
  const [days, setDays] = useParam("days");
  const span = days === "30" ? "30" : "7";
  const farm = useData<FarmData>(`farming/${span}.json`);
  const drops = useData<DropTable[]>("drops.json");
  return (
    <>
      <Head
        title="Farming"
        actions={
          <Segments
            variant="period"
            label="Time period"
            value={span}
            onChange={setDays}
            options={[
              ["7", "7 days"],
              ["30", "30 days"],
            ]}
          />
        }
      />
      <section class="panel loot-panel">
        <Ready<[Item[], FarmData]> need={[items, farm]} what="Farming data" bone={<BoneRows rows={12} height={38} />}>
          {(list, data) => <Ranking data={data} items={list} drops={drops} />}
        </Ready>
      </section>
    </>
  );
}
mount(<Farming />);
