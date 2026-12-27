import { mount, BoneRows, ItemLabel, Ready, Table } from "../ui/parts.tsx";
import { useData, useItems } from "../ui/data.ts";
import type { Item, Meta, PriceData } from "../lib/types.ts";
import { day, flux } from "../lib/format.ts";

const TOOLS = [
  ["calculator", "Calculator", "Shields, cannons, ammo and thrusters for a ship design"],
  ["blueprint", "Blueprint cost", "Items, materials and flux value of a blueprint"],
  ["prices", "Prices", "What items sell for, from real trades"],
  ["economy", "Economy", "Item counts on active ships, day by day"],
  ["drops", "Drops", "What bots drop and how often"],
  ["farming", "Farming", "The zones and bots that give the most of an item"],
  ["weapons", "Weapons", "What players shoot with, and how often they hit"],
  ["ships", "Ships", "What a ship holds, and where its items came from and went"],
] as const;
const SHOWN = 8;

function Home() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const meta = useData<Meta>("meta.json");
  return (
    <>
      <div class="head">
        <h1>Tools for drednot.io</h1>
        <p class="muted">{meta.data ? `Game data from ${day(meta.data.latest)}` : "\u00a0"}</p>
      </div>
      <div class="home">
        <section class="panel">
          <ul class="tools">
            {TOOLS.map(([page, name, what]) => (
              <li key={page}>
                <a href={`/${page}/`}>
                  <b>{name}</b>
                  <span class="muted">{what}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section class="panel">
          <h2>Most traded items</h2>
          <Ready<[Item[], PriceData]> need={[items, prices]} what="Prices" bone={<BoneRows rows={SHOWN + 1} />}>
            {(_, data) => (
              <Table
                rows={data.prices.slice(0, SHOWN)}
                id={(p) => p.id}
                columns={[
                  { key: "item", label: "Item", cell: (p) => <ItemLabel item={items.byId!.get(p.id)} id={p.id} /> },
                  { key: "flux", label: "Flux each", num: true, cell: (p) => flux(p.flux) },
                ]}
              />
            )}
          </Ready>
        </section>
      </div>
    </>
  );
}
mount(<Home />);
