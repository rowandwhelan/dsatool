import next from "lucide-static/icons/chevron-right.svg?raw";
import { mount, Bone, BoneRows, Failed, Head, Icon, ItemIcon, ItemLabel, Ready, Search } from "../ui/parts.tsx";
import { useData, useItems, useParam } from "../ui/data.ts";
import type { DropTable } from "../lib/types.ts";
import { count, itemName, percent } from "../lib/format.ts";
import { filterDrops } from "../lib/farming.ts";
import "../farming.css";

function Drops() {
  const items = useItems();
  const drops = useData<DropTable[]>("drops.json");
  const [query, setQuery] = useParam("q", true);
  const [selected, setSelected] = useParam("bot");
  const byName = new Map(items.data?.map((i) => [i.name, i]));
  return (
    <>
      <Head title="Drops">Each roll gives one result. Raven and Falcon add an Anarchic bonus roll.</Head>
      <section class="panel loot-panel">
        <div class="bar loot-controls">
          <Search value={query ?? ""} onInput={(q) => setQuery(q || null)} label="Find a bot or item" />
          {drops.data ? (
            <select value={selected ?? ""} aria-label="Drop source" onChange={(e) => setSelected(e.currentTarget.value || null)}>
              <option value="">All sources</option>
              {drops.data.map(({ bot, scope }) => (
                <option key={bot} value={bot}>
                  {scope === "zone" ? `${bot} zone bonus` : bot}
                </option>
              ))}
            </select>
          ) : (
            !drops.failed && <Bone width="170px" height={38} />
          )}
        </div>
        {items.failed && <Failed what="Item images and farming links" retry={items.retry} />}
        <Ready<[DropTable[]]> need={[drops]} what="Drop rates" bone={<BoneRows rows={12} height={30} />}>
          {(all) => {
            const results = filterDrops(all, selected, query ?? "");
            if (!results.length)
              return (
                <div class="loot-empty" role="status">
                  <p>No drops match these filters.</p>
                  <button
                    class="button"
                    onClick={() => {
                      setQuery(null);
                      setSelected(null);
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              );
            return (
              <div class="drop-results">
                {results.map(({ source, title, rolls }) => (
                  <section key={source.bot} class="drop-source">
                    {(!selected || rolls.length > 0) && (
                      <div class="drop-row loot-head">
                        <h2>
                          {selected ? (
                            "Item"
                          ) : (
                            <button onClick={() => setSelected(source.bot)} title={`Show only ${title}`}>
                              {title}
                            </button>
                          )}
                        </h2>
                        {rolls.length > 0 && (
                          <>
                            <span>Quantity</span>
                            <span>Chance</span>
                          </>
                        )}
                      </div>
                    )}
                    {!rolls.length && <p class="muted">No drops from this bot.</p>}
                    {rolls.map(({ number, entries }) => (
                      <div key={number}>
                        {source.tables.length > 1 && <h3>Roll {number}</h3>}
                        <ul>
                          {entries.map((d, j) => {
                            const item = d.item ? byName.get(d.item) : undefined;
                            const cells = (
                              <>
                                {item ? (
                                  <ItemLabel item={item} />
                                ) : (
                                  <span class={`item ${d.item ? "" : "muted"}`}>
                                    <ItemIcon item={undefined} />
                                    {d.item ? itemName(d.item) : "Nothing"}
                                  </span>
                                )}
                                <span>
                                  {d.item && (
                                    <>
                                      <small>Quantity</small>
                                      {count(d.count)}
                                    </>
                                  )}
                                </span>
                                <span class="loot-value">
                                  <span class="loot-track" aria-hidden="true">
                                    <i style={{ width: `${100 * d.chance}%` }} />
                                  </span>
                                  <span>
                                    <small>Chance</small>
                                    {percent(d.chance, 1)}
                                  </span>
                                </span>
                                {item && <Icon svg={next} />}
                              </>
                            );
                            return (
                              <li key={d.item ?? j}>
                                {item ? (
                                  <a
                                    class="drop-row"
                                    href={`/farming/?item=${item.id}`}
                                    title={`Where to farm ${itemName(item.name)}`}
                                  >
                                    {cells}
                                  </a>
                                ) : (
                                  <div class="drop-row">{cells}</div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            );
          }}
        </Ready>
      </section>
      <p class="note drop-notes">
        From the <a href="https://pub.drednot.io/prod/econ/bot_drops.txt">official drop tables</a>. Raven, Falcon and tier II
        zones give double loot. Tier III gives triple loot.
      </p>
    </>
  );
}
mount(<Drops />);
