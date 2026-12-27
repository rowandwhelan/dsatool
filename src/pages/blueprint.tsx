import { useEffect, useRef, useState } from "preact/hooks";
import example from "lucide-static/icons/file-input.svg?raw";
import clear from "lucide-static/icons/x.svg?raw";
import { mount, Icon, Bone, BoneRows, Failed, Head, ItemLabel, Ready, Table } from "../ui/parts.tsx";
import { useData, useItems, type Loaded } from "../ui/data.ts";
import type { Counts, Item, PriceData } from "../lib/types.ts";
import { MAX_COMMANDS, blueprintParts, rcdFuel, decodeBlueprint, materials, type Blueprint } from "../lib/blueprint.ts";
import { count, flux } from "../lib/format.ts";
import { fluxValues, total } from "../lib/value.ts";

const EXAMPLE = "DSA:m8CgoDBhAgMTU8OLxv//J05gYOJoeMkPogUaQFw2gUYGxokTGEREG/5MnDgRAA==";

function Result({ bp, items, byId, prices }: { bp: Blueprint; items: Item[]; byId: Map<number, Item>; prices: Loaded<PriceData> }) {
  const values = prices.data ? fluxValues(items, prices.data) : new Map<number, number>();
  const rows = (c: Counts) =>
    Object.entries(c).map(([id, n]) => ({ id: Number(id), n, flux: values.has(Number(id)) ? values.get(Number(id))! * n : null }));
  const list = (title: string, c: Counts) => (
    <section class="panel">
      <h2>{title}</h2>
      <Table
        rows={rows(c)}
        id={(r) => r.id}
        start={["n", -1]}
        columns={[
          {
            key: "item",
            label: "Item",
            cell: (r) => <ItemLabel item={byId.get(r.id)} id={r.id} />,
            sort: (r) => byId.get(r.id)?.name ?? "",
          },
          { key: "n", label: "Count", num: true, cell: (r) => count(r.n), sort: (r) => r.n },
          {
            key: "flux",
            label: "Flux",
            num: true,
            cell: (r) =>
              !prices.data && !prices.failed ? (
                <Bone height={18} width="48px" />
              ) : prices.failed ? (
                <span class="muted">Unavailable</span>
              ) : r.flux === null ? (
                <span class="muted">No price</span>
              ) : (
                flux(r.flux)
              ),
            sort: (r) => r.flux,
          },
        ]}
      />
    </section>
  );
  const { build, skipped } = blueprintParts(bp.items, byId);
  const worth = total(build, values);
  const rcd = rcdFuel(build);
  return (
    <div class="stack">
      {prices.failed && <Failed what="Prices" retry={prices.retry} />}
      <section class="panel blueprint-value">
        <dl class="facts across">
          <div>
            <dt>Item value</dt>
            <dd>
              {prices.data ? (
                !rcd ? (
                  "0 flux"
                ) : worth.unpriced && worth.flux === 0 ? (
                  "No prices"
                ) : (
                  <>
                    {worth.unpriced ? "At least " : ""}
                    {flux(worth.flux)} flux
                  </>
                )
              ) : prices.failed ? (
                "Unavailable"
              ) : (
                <Bone height={22} width="100px" />
              )}
            </dd>
          </div>
          <div>
            <dt>Estimated RCD fuel</dt>
            <dd>{count(rcd)} flux</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>
              {bp.width} by {bp.height} blocks
            </dd>
          </div>
          <div>
            <dt>Build commands</dt>
            <dd class={bp.commands > MAX_COMMANDS ? "warn" : ""}>
              {count(bp.commands)}
              {bp.commands > MAX_COMMANDS && `, but the game allows ${count(MAX_COMMANDS)}`}
            </dd>
          </div>
        </dl>
        <p class="note" style={{ marginTop: "12px" }}>
          The{" "}
          <a href="https://github.com/Blueyescat/dsatools/blob/988c320e6452d0aaea63315d4a766674e347d669/client/src/bpeditor/util.ts#L290-L300">
            community estimate
          </a>{" "}
          counts one flux per ten placements, rounded up. This blueprint places{" "}
          {count(Object.values(build).reduce((n, v) => n + v, 0))} items.
        </p>
      </section>
      {Object.keys(skipped).length > 0 && (
        <p class="warn">
          The estimate skips restricted and unknown items.{" "}
          {Object.entries(skipped)
            .map(([id, n]) => [count(n), byId.get(+id)?.name ?? "Item " + id].join(" "))
            .join(", ")}
        </p>
      )}
      {Object.keys(build).length > 0 && (
        <div class="two">
          {list("Items", build)}
          {list("Materials", materials(build, byId))}
        </div>
      )}
    </div>
  );
}

function Page() {
  const items = useItems();
  const prices = useData<PriceData>("prices.json");
  const editor = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [bp, setBp] = useState<Blueprint | string | null>(null);
  useEffect(() => {
    let current = true;
    if (!text.trim()) return;
    decodeBlueprint(text).then(
      (b) => current && setBp(b),
      (e: Error) => current && setBp(e.message),
    );
    return () => void (current = false);
  }, [text]);
  return (
    <>
      <Head
        title="Blueprint cost"
        actions={
          <button
            class="button"
            onClick={() => {
              setBp(null);
              setText(text ? "" : EXAMPLE);
              if (text) editor.current?.focus();
            }}
          >
            <Icon svg={text ? clear : example} />
            {text ? "Clear" : "Load example"}
          </button>
        }
      />
      <div class="stack">
        <div class="panel">
          <label class="field">
            <textarea
              ref={editor}
              rows={4}
              spellcheck={false}
              placeholder="Paste your DSA blueprint here"
              aria-label="Blueprint"
              aria-invalid={typeof bp === "string"}
              value={text}
              onInput={(e) => {
                setBp(null);
                setText(e.currentTarget.value);
              }}
            />
          </label>
          <p class={typeof bp === "string" ? "warn table-note" : "note table-note"} role="status">
            {typeof bp === "string" ? bp : "Blueprints are decoded on this device."}
          </p>
        </div>
        {bp && typeof bp !== "string" && (
          <Ready<[Item[]]>
            need={[items]}
            what="Item data"
            bone={
              <div class="panel">
                <BoneRows rows={8} />
              </div>
            }
          >
            {(list) => <Result bp={bp} items={list} byId={items.byId!} prices={prices} />}
          </Ready>
        )}
      </div>
    </>
  );
}
mount(<Page />);
