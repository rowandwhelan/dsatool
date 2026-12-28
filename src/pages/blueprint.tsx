import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import example from "lucide-static/icons/file-input.svg?raw";
import clear from "lucide-static/icons/x.svg?raw";
import { mount, Icon, BoneRows, Failed, Head, ItemLabel, Ready, Segments, Table } from "../ui/parts.tsx";
import { useData, useItems, type Loaded } from "../ui/data.ts";
import type { Counts, Item, PriceData } from "../lib/types.ts";
import { MAX_COMMANDS, blueprintParts, rcdFuel, decodeBlueprint, materials, type Blueprint } from "../lib/blueprint.ts";
import { count, flux, itemName } from "../lib/format.ts";
import { fluxValues, total } from "../lib/value.ts";
import type { Drawing, Piece } from "../lib/drawing.ts";
import "./blueprint.css";

const EXAMPLE = "DSA:m8CgoDBhAgMTU8OLxv//J05gYOJoeMkPogUaQFw2gUYGxokTGEREG/5MnDgRAA==";

/** The ship with the textures from the game. Point at a piece to see what it is. */
function Picture({
  text,
  lit,
  onLit,
  byId,
  values,
}: {
  text: string;
  lit: number | null;
  onLit: (id: number | null) => void;
  byId: Map<number, Item>;
  values: Map<number, number>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [failed, setFailed] = useState(false);
  const [tip, setTip] = useState<Piece | null>(null);
  useEffect(() => {
    let current = true;
    setDrawing(null);
    setFailed(false);
    setTip(null);
    const spare = document.createElement("canvas");
    import("../lib/drawing.ts")
      .then((m) => m.draw(spare, text))
      .then(
        (result) => {
          const target = canvas.current;
          if (!current || !target) return;
          target.width = result.width;
          target.height = result.height;
          target.getContext("2d")!.drawImage(spare, 0, 0);
          setDrawing(result);
        },
        () => current && setFailed(true),
      );
    return () => void (current = false);
  }, [text]);
  const point = async (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (!drawing) return;
    const box = e.currentTarget.getBoundingClientRect();
    const { pieceAt } = await import("../lib/drawing.ts");
    const found = pieceAt(
      drawing.pieces,
      ((e.clientX - box.left) / box.width) * drawing.width,
      ((e.clientY - box.top) / box.height) * drawing.height,
    );
    setTip(found);
    onLit(found?.id ?? null);
  };
  const leave = () => {
    setTip(null);
    onLit(null);
  };
  const item = tip && byId.get(tip.id);
  const price = tip ? values.get(tip.id) : undefined;
  return (
    <section class="drawing" aria-label="Drawing of the blueprint">
      {failed && <p class="muted">This blueprint could not be drawn.</p>}
      {!drawing && !failed && <span class="muted">Drawing the ship</span>}
      <div onPointerMove={point} onPointerDown={point} onPointerLeave={leave} hidden={!drawing}>
        <canvas ref={canvas} />
        {drawing && (
          <svg viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden="true">
            {drawing.pieces
              .filter((p) => p.id === lit)
              .map((p, i) => (
                <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} />
              ))}
          </svg>
        )}
        {drawing && tip && (
          <span
            class="drawing-tip"
            style={{ left: `${(100 * (tip.x + tip.w / 2)) / drawing.width}%`, top: `${(100 * tip.y) / drawing.height}%` }}
          >
            {item ? itemName(item.name) : `Item ${tip.id}`} {price !== undefined && <span>{flux(price)} flux</span>}
          </span>
        )}
      </div>
    </section>
  );
}

function Result({
  bp,
  text,
  items,
  byId,
  prices,
}: {
  bp: Blueprint;
  text: string;
  items: Item[];
  byId: Map<number, Item>;
  prices: Loaded<PriceData>;
}) {
  const values = useMemo(() => (prices.data ? fluxValues(items, prices.data) : new Map<number, number>()), [items, prices.data]);
  const [view, setView] = useState<"items" | "materials">("items");
  const [lit, setLit] = useState<number | null>(null);
  const { build, skipped } = blueprintParts(bp.items, byId);
  const listed: Counts = view === "items" ? build : materials(build, byId);
  const rows = Object.entries(listed).map(([id, n]) => {
    const value = values.get(Number(id));
    return { id: Number(id), n, flux: value === undefined ? null : value * n };
  });
  const worth = total(build, values);
  const placed = Object.values(build).reduce((n, v) => n + v, 0);
  const cannons = (blocks: number) => Math.trunc(((blocks - 2) / 3) * 10) / 10;
  return (
    <div class="stack">
      {prices.failed && <Failed what="Prices" retry={prices.retry} />}
      <dl class="blueprint-value">
        <div>
          <dt>Items</dt>
          <dd>
            {flux(worth.flux)} flux
            {worth.unpriced > 0 && (
              <small>
                {count(worth.unpriced)} {worth.unpriced === 1 ? "item has" : "items have"} no price
              </small>
            )}
          </dd>
        </div>
        <div>
          <dt>RCD fuel</dt>
          <dd>
            {count(rcdFuel(build))} flux
            <small>to place {count(placed)} items</small>
          </dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>
            {bp.width} by {bp.height}
            <small>
              {cannons(bp.width)} by {cannons(bp.height)} cannons
            </small>
          </dd>
        </div>
        <div>
          <dt>Build commands</dt>
          <dd class={bp.commands > MAX_COMMANDS ? "warn" : ""}>
            {count(bp.commands)}
            <small>of {count(MAX_COMMANDS)} allowed</small>
          </dd>
        </div>
      </dl>
      {Object.keys(skipped).length > 0 && (
        <p class="warn">
          The RCD skips{" "}
          {Object.entries(skipped)
            .map(([id, n]) => [count(n), itemName(byId.get(+id)?.name ?? "Item " + id)].join(" "))
            .join(", ")}
          .
        </p>
      )}
      <div class="blueprint-body">
        <Picture text={text} lit={lit} onLit={setLit} byId={byId} values={values} />
        {rows.length > 0 && (
          <section class="panel">
            <div class="bar">
              <Segments
                variant="tabs"
                label="List"
                value={view}
                onChange={setView}
                options={[
                  ["items", "Items"],
                  ["materials", "Materials"],
                ]}
              />
            </div>
            <Table
              key={view}
              rows={rows}
              id={(r) => r.id}
              start={["n", -1]}
              href={(r) => `/prices/?item=${r.id}`}
              picked={(r) => r.id === lit}
              onHover={(r) => setLit(r?.id ?? null)}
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
                  cell: (r) => (r.flux === null ? <span class="muted">No price</span> : flux(r.flux)),
                  sort: (r) => r.flux,
                },
              ]}
            />
          </section>
        )}
      </div>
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
        title="Blueprint"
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
          <textarea
            ref={editor}
            rows={3}
            spellcheck={false}
            placeholder="Paste a DSA blueprint to see it drawn, with its cost and materials"
            aria-label="Blueprint"
            aria-invalid={typeof bp === "string"}
            value={text}
            onInput={(e) => {
              setBp(null);
              setText(e.currentTarget.value);
            }}
          />
          <p class="warn table-note" role="status">
            {typeof bp === "string" ? bp : ""}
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
            {(list) => <Result bp={bp} text={text} items={list} byId={items.byId!} prices={prices} />}
          </Ready>
        )}
      </div>
    </>
  );
}
mount(<Page />);
