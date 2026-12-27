import { useEffect, useState } from "preact/hooks";
import { mount, BoneRows, Head, ItemLabel, Ready, Table } from "../ui/parts.tsx";
import { useData, useItems } from "../ui/data.ts";
import type { Counts, Item, PriceData } from "../lib/types.ts";
import { MAX_COMMANDS, decodeBlueprint, materials, type Blueprint } from "../lib/blueprint.ts";
import { count, flux } from "../lib/format.ts";
import { fluxValues, total } from "../lib/value.ts";

/** The original calculator estimated one flux per ten build commands. */
const COMMANDS_PER_FLUX = 10;

function Result({ bp, items, byId, prices }: { bp: Blueprint; items: Item[]; byId: Map<number, Item>; prices: PriceData }) {
  const values = fluxValues(items, prices);
  const rows = (c: Counts) => Object.entries(c).map(([id, n]) => ({ id: Number(id), n, flux: values.has(Number(id)) ? values.get(Number(id))! * n : null }));
  const list = (title: string, c: Counts) => (
    <section class="panel">
      <h2>{title}</h2>
      <Table
        rows={rows(c)}
        id={(r) => r.id}
        start={["flux", -1]}
        columns={[
          { key: "item", label: "Item", cell: (r) => <ItemLabel item={byId.get(r.id)} id={r.id} />, sort: (r) => byId.get(r.id)?.name ?? "" },
          { key: "n", label: "Count", num: true, cell: (r) => count(r.n), sort: (r) => r.n },
          { key: "flux", label: "Flux", num: true, cell: (r) => (r.flux === null ? <span class="muted">No price</span> : flux(r.flux)), sort: (r) => r.flux },
        ]}
      />
    </section>
  );
  const worth = total(bp.items, values);
  const rcd = Math.floor(bp.commands / COMMANDS_PER_FLUX);
  return (
    <div class="stack">
      <section class="panel">
        <dl class="facts across">
          <div><dt>Value of all items</dt><dd>{worth.unpriced ? "At least " : ""}{flux(worth.flux)} flux</dd></div>
          <div><dt>Estimated RCD fuel</dt><dd>{count(rcd)} flux</dd></div>
          <div><dt>Size</dt><dd>{bp.width} by {bp.height} blocks</dd></div>
          <div><dt>Build commands</dt><dd class={bp.commands > MAX_COMMANDS ? "warn" : ""}>{count(bp.commands)}{bp.commands > MAX_COMMANDS && `, but the game allows ${count(MAX_COMMANDS)}`}</dd></div>
        </dl>
        <p class="note" style={{ marginTop: "12px" }}>The fuel estimate uses the original calculator's rate of 1 flux per 10 build commands. A command can place several blocks.</p>
      </section>
      <div class="two">
        {list("Items", bp.items)}
        {list("Materials", materials(bp.items, byId))}
      </div>
    </div>
  );
}

function Page() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const [text, setText] = useState("");
  const [bp, setBp] = useState<Blueprint | string | null>(null);
  useEffect(() => {
    let current = true;
    if (!text.trim()) return setBp(null);
    decodeBlueprint(text).then((b) => current && setBp(b), (e: Error) => current && setBp(e.message));
    return () => void (current = false);
  }, [text]);
  return (
    <>
      <Head title="Blueprint cost">See what a blueprint needs, down to the raw materials.</Head>
      <div class="stack">
        <div>
          <textarea rows={4} spellcheck={false} placeholder="Paste a blueprint. It starts with DSA:" aria-label="Blueprint" aria-invalid={typeof bp === "string"} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          <p class="warn" role="alert" style={{ minHeight: "24px" }}>{typeof bp === "string" ? bp : ""}</p>
        </div>
        {bp && typeof bp !== "string" && (
          <Ready<[Item[], PriceData]> need={[items, prices]} what="Item data" bone={<div class="panel"><BoneRows rows={8} /></div>}>
            {(list, data) => <Result bp={bp} items={list} byId={items.byId!} prices={data} />}
          </Ready>
        )}
      </div>
    </>
  );
}
mount(<Page />);
