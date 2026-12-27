import { useState } from "preact/hooks";
import { mount, Bone, Head, ItemLabel, Ready, Search } from "../ui/parts.tsx";
import { useData, useItems } from "../ui/data.ts";
import type { DropTable, Item } from "../lib/types.ts";
import { matches } from "../lib/format.ts";

function Drops() {
  const items = useItems();
  const drops = useData<DropTable[]>("drops.json");
  const [query, setQuery] = useState("");
  return (
    <>
      <Head title="Drops">What each bot drops. A bot drops one entry from each of its lists.</Head>
      <div class="bar">
        <Search value={query} onInput={setQuery} label="Find a bot or item" />
      </div>
      <Ready<[Item[], DropTable[]]> need={[items, drops]} what="Drop rates" bone={<div class="cards">{Array.from({ length: 6 }, (_, i) => <Bone key={i} height={230} />)}</div>}>
        {(list, all) => {
          const byName = new Map(list.map((i) => [i.name, i]));
          const found = all.filter((b) => matches(b.bot, query) || b.tables.flat().some((d) => d.item && matches(d.item, query)));
          if (!found.length) return <p class="muted">No bot or item matches this search.</p>;
          return (
            <div class="cards">
              {found.map((b) => (
                <section class="panel" key={b.bot}>
                  <h2>{b.scope === "zone" ? `Any bot in ${b.bot} zones` : b.bot}</h2>
                  {b.tables.length === 0 && <p class="muted">Drops nothing.</p>}
                  {b.tables.map((table, i) => (
                    <table key={i}>
                      {i > 0 && <caption>And one of</caption>}
                      <tbody>
                        {table.map((d, j) => (
                          <tr key={j} class={query && d.item && matches(d.item, query) ? "on pick" : ""}>
                            <td>{d.item ? <ItemLabel item={byName.get(d.item)} before={d.count > 1 ? `${d.count}` : undefined} /> : <span class="item muted"><span class="noicon" />Nothing</span>}</td>
                            <td class="num">{(d.chance * 100).toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ))}
                </section>
              ))}
            </div>
          );
        }}
      </Ready>
      <p class="note" style={{ marginTop: "18px" }}>Finch II and Sparrow II give twice the loot, and Finch III and Sparrow III three times. Bots in Vulture and The Pits are not in the official list.</p>
    </>
  );
}
mount(<Drops />);
