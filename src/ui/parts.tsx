import "../styles.css";
import { hydrate, render, type ComponentChildren } from "preact";
import { useId, useState, useRef } from "preact/hooks";
import searchIcon from "lucide-static/icons/search.svg?raw";
import clearIcon from "lucide-static/icons/x.svg?raw";
import sortIcon from "lucide-static/icons/arrow-up-down.svg?raw";
import arrowIcon from "lucide-static/icons/arrow-down.svg?raw";
import type { Item } from "../lib/types.ts";
import { itemName } from "../lib/format.ts";
import { iconPosition } from "../lib/icon.ts";
import type { Loaded } from "./data.ts";

declare global {
  /** Set by tools/prerender.mjs, which draws pages during the build. */
  var drawPage: ((page: ComponentChildren) => void) | undefined;
}
export function mount(page: ComponentChildren) {
  if (globalThis.drawPage) return globalThis.drawPage(page);
  const app = document.getElementById("app")!;
  // The build drew the page without any choices in the address. With choices it looks different, so draw it again.
  if (app.firstChild && !location.search) return hydrate(page, app);
  app.textContent = "";
  render(page, app);
}

export const Icon = ({ svg }: { svg: string }) => <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;

export const Head = ({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ComponentChildren;
  actions?: ComponentChildren;
}) => (
  <div class="head">
    <div>
      <h1>{title}</h1>
      {children && <p class="muted">{children}</p>}
    </div>
    {actions}
  </div>
);

export const ItemIcon = ({ item }: { item: Item | undefined }) => (
  <span class="icon" aria-hidden="true" style={item && { "--at": iconPosition(item.cell) }} />
);

export function ItemLabel({
  item,
  id,
  before,
  label,
}: {
  item: Item | undefined;
  id?: number;
  before?: string;
  /** Shown instead of the item name. */
  label?: string;
}) {
  return (
    <span class="item">
      <ItemIcon item={item} />
      <span>
        {before && `${before} `}
        {label ?? (item ? itemName(item.name) : `Item ${id}`)}
      </span>
    </span>
  );
}

export const Bone = ({ height, width = "100%" }: { height: number; width?: string }) => (
  <span class="bone" style={{ height: `${height}px`, width }} />
);
export const BoneRows = ({ rows, height = 24 }: { rows: number; height?: number }) => (
  <div aria-label="Loading" role="status">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} style={{ padding: "9px 0" }}>
        <Bone height={height} />
      </div>
    ))}
  </div>
);
export const Failed = ({ retry, what }: { retry: () => void; what: string }) => (
  <div class="error" role="alert">
    <span>{what} did not load.</span>
    <button class="button" onClick={retry}>
      Try again
    </button>
  </div>
);
/** Shows a skeleton, then the content or an error for everything that a region needs. */
export function Ready<T extends unknown[]>({
  need,
  what,
  bone,
  children,
}: {
  need: { [K in keyof T]: Loaded<T[K]> };
  what: string;
  bone: ComponentChildren;
  children: (...data: T) => ComponentChildren;
}) {
  const list = need as Loaded<unknown>[];
  const failed = list.filter((n) => n.failed);
  if (failed.length) return <Failed what={what} retry={() => failed.forEach((f) => f.retry())} />;
  if (list.some((n) => n.data === null)) return <>{bone}</>;
  return <>{children(...(list.map((n) => n.data) as T))}</>;
}

export function Search({ value, onInput, label }: { value: string; onInput: (v: string) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div class="search">
      <Icon svg={searchIcon} />
      <input
        ref={input}
        type="search"
        placeholder={label}
        aria-label={label}
        value={value}
        onInput={(e) => onInput(e.currentTarget.value)}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onInput("");
            input.current?.focus();
          }}
        >
          <Icon svg={clearIcon} />
        </button>
      )}
    </div>
  );
}

export function Segments<T extends string>({
  value,
  options,
  onChange,
  label,
  variant = "default",
}: {
  variant?: "default" | "tabs" | "period";
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  const name = useId();
  return (
    <div class={`segments ${variant}`} role="radiogroup" aria-label={label}>
      {options.map(([key, text]) => (
        <label key={key}>
          <input type="radio" aria-label={text} name={name} checked={value === key} onChange={() => onChange(key)} />
          <span>{variant === "period" && key !== "all" ? (key === "365" ? "1Y" : key + "D") : text}</span>
        </label>
      ))}
    </div>
  );
}

export const Meter = ({ share }: { share: number }) => (
  <div class="meter" aria-hidden="true">
    <i style={{ width: `${Math.min(100, share * 100)}%` }} />
  </div>
);

export interface Column<R> {
  key: string;
  label: string;
  cell: (row: R) => ComponentChildren;
  /** Gives the column a sort button. Rows with null go last. */
  sort?: (row: R) => number | string | null;
  num?: boolean;
  /** Hidden on small screens. */
  wide?: boolean;
}
export function Table<R>({
  rows,
  columns,
  id,
  start,
  pick,
  picked,
  disabled,
  href,
  onHover,
}: {
  rows: R[];
  columns: Column<R>[];
  id: (row: R) => string | number;
  start?: [key: string, direction: 1 | -1];
  /** Makes each full row a button. */
  pick?: (row: R) => void;
  /** Makes each full row a link. */
  href?: (row: R) => string;
  onHover?: (row: R | null) => void;
  disabled?: (row: R) => boolean;
  picked?: (row: R) => boolean;
}) {
  const [[key, direction], setSort] = useState<[string, 1 | -1]>(start ?? ["", 1]);
  const by = columns.find((c) => c.key === key)?.sort;
  const sorted = by
    ? [...rows].sort((x, y) => {
        const [a, b] = [by(x), by(y)];
        if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
        return direction * (typeof a === "string" ? a.localeCompare(b as string) : a - (b as number));
      })
    : rows;
  return (
    <div class="scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                class={`${c.num ? "num" : ""} ${c.wide ? "wide" : ""}`}
                aria-sort={key === c.key && by ? (direction === 1 ? "ascending" : "descending") : undefined}
              >
                {c.sort ? (
                  <button
                    class="plain"
                    onClick={() => setSort([c.key, key === c.key ? (direction === 1 ? -1 : 1) : c.num ? -1 : 1])}
                  >
                    {c.label}
                    <Icon svg={key === c.key ? arrowIcon : sortIcon} />
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const on = picked?.(row) ?? false;
            const blocked = disabled?.(row) ?? false;
            const link = href?.(row);
            return (
              <tr
                key={id(row)}
                onPointerEnter={onHover && (() => onHover(row))}
                onPointerLeave={onHover && (() => onHover(null))}
                class={`${(pick && !blocked) || link ? "pick" : ""} ${on ? "on" : ""}`}
                onClick={
                  (pick && !blocked) || link
                    ? (event) => {
                        if (
                          (event.target as Element).closest("a,button,input,select,label,summary") ||
                          window.getSelection()?.toString()
                        )
                          return;
                        if (!link) pick!(row);
                        else if (event.ctrlKey || event.metaKey || event.shiftKey) open(link);
                        else location.href = link;
                      }
                    : undefined
                }
              >
                {columns.map((c, i) => (
                  <td key={c.key} class={`${c.num ? "num" : ""} ${c.wide ? "wide" : ""}`}>
                    {link && i === 0 ? (
                      <a class="plain cover" href={link}>
                        {c.cell(row)}
                      </a>
                    ) : pick && i === 0 ? (
                      <button
                        disabled={blocked}
                        class="plain cover"
                        aria-pressed={picked ? on : undefined}
                        onClick={(event) => {
                          if (!event.detail || !window.getSelection()?.toString()) pick(row);
                        }}
                      >
                        {c.cell(row)}
                      </button>
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
