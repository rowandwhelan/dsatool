import { useEffect, useId, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import reset from "lucide-static/icons/rotate-ccw.svg?raw";
import remove from "lucide-static/icons/x.svg?raw";
import minus from "lucide-static/icons/minus.svg?raw";
import plus from "lucide-static/icons/plus.svg?raw";
import link from "lucide-static/icons/link.svg?raw";
import done from "lucide-static/icons/check.svg?raw";
import { BoneRows, Failed, Head, Icon, ItemIcon, ItemLabel, Meter, Segments } from "../ui/parts.tsx";
import { useItems } from "../ui/data.ts";
import {
  AMMO,
  BURST_SHOTS,
  CANNONS,
  MAX_MATRIX,
  MAX_SIZE,
  SPEED_LIMIT,
  damage,
  fromUnit,
  hull,
  shields,
  thrusterFuel,
  thrustersForTopSpeed,
  topSpeed,
  toUnit,
  weapons,
  type AmmoId,
  type Battery,
  type CannonId,
  type Range,
  type Unit,
} from "../lib/ship.ts";
import { compact, count, duration, percent } from "../lib/format.ts";
import { materials } from "../lib/blueprint.ts";
import { FIELD_KEYS, MAX_BATTERIES, readSetup, writeSetup, type Setup } from "../lib/setup.ts";
import type { Item } from "../lib/types.ts";
import "./calculator.css";

const UNITS = [
  ["blocks", "Blocks"],
  ["cannons", "Cannons"],
  ["world", "World blocks"],
] as const;
/** Ammo whose damage depends on where it hits. */
const RANGES: Partial<Record<AmmoId, readonly (readonly [Range, string])[]>> = {
  flak: [
    ["far", "After it splits"],
    ["near", "Before it splits"],
  ],
  betaFlak: [
    ["far", "After it splits"],
    ["near", "Before"],
    ["unarmed", "Within 2 blocks"],
  ],
  betaSniper: [
    ["far", "Further away"],
    ["unarmed", "Within 2 blocks"],
  ],
  betaSlug: [
    ["far", "Further away"],
    ["unarmed", "Within 2 blocks"],
  ],
};
const CORE = 123,
  BOOSTER = 105,
  THRUSTER_FUEL = 6;

function Numeric({
  label,
  value,
  max = 200,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(+value.toFixed(3));
  const invalid = shown !== "" && (+shown > max || +shown < 0 || (step === 1 && !Number.isInteger(+shown)));
  const id = useId();
  const adjust = (delta: number) => {
    setDraft(null);
    onChange(Math.min(max, Math.max(0, value + delta)));
  };
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <div class="number-field">
        <input
          id={id}
          type="number"
          inputMode={step === 1 ? "numeric" : "decimal"}
          min={0}
          max={max}
          step={step}
          value={shown}
          aria-invalid={invalid}
          onInput={(e) => {
            const v = e.currentTarget.value;
            setDraft(v);
            onChange(Math.min(max, Math.max(0, step === 1 ? Math.round(+v) : +v)));
          }}
          onBlur={() => setDraft(null)}
        />
        {step === 1 && (
          <div class="adjust">
            <button type="button" disabled={value <= 0} aria-label={`Decrease ${label}`} onClick={() => adjust(-1)}>
              <Icon svg={minus} />
            </button>
            <button type="button" disabled={value >= max} aria-label={`Increase ${label}`} onClick={() => adjust(1)}>
              <Icon svg={plus} />
            </button>
          </div>
        )}
      </div>
      {invalid && <small class="warn">Enter 0 to {count(max)}.</small>}
    </div>
  );
}

const Slide = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => (
  <label class="field">
    <span>
      {label}
      <b>{percent(value)}</b>
    </span>
    <input
      type="range"
      style={{ "--level": percent(value) }}
      min={0}
      max={100}
      step={5}
      value={value * 100}
      onInput={(e) => onChange(+e.currentTarget.value / 100)}
    />
  </label>
);

/** Two amounts that share a row of positions. Drag, click or use the arrow keys to move the split. */
function Split({
  slots,
  left,
  right,
  onChange,
}: {
  slots: number;
  left: number;
  right: number;
  onChange: (left: number) => void;
}) {
  const [held, setHeld] = useState(false);
  const move = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    onChange(Math.min(slots, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * slots))));
  };
  return (
    <div
      class="slot-bar"
      role="slider"
      tabIndex={0}
      aria-label="Thrusters on the hull"
      aria-valuemin={0}
      aria-valuemax={slots}
      aria-valuenow={left}
      aria-valuetext={`${left} thrusters, ${right} cannons`}
      style={{ "--slots": slots || 1, "--left": percent(left / (slots || 1), 3) }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setHeld(true);
        move(e);
      }}
      onPointerMove={(e) => held && move(e)}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onKeyDown={(e) => {
        const next = { ArrowLeft: left - 1, ArrowDown: left - 1, ArrowRight: left + 1, ArrowUp: left + 1, Home: 0, End: slots }[
          e.key
        ];
        if (next === undefined) return;
        e.preventDefault();
        onChange(Math.min(slots, Math.max(0, next)));
      }}
    >
      <i style={{ width: percent(left / (slots || 1), 3) }} />
      <i style={{ width: percent(right / (slots || 1), 3) }} />
      <b />
    </div>
  );
}

/** Pick one item by its picture. */
function Pick<T extends string>({
  label,
  value,
  options,
  items,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, { name: string; id: number }][];
  items: Map<number, Item> | null;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset class="picks">
      <legend>{label}</legend>
      <div>
        {options.map(([key, o]) => (
          <label key={key}>
            <input type="radio" name={name} aria-label={o.name} checked={value === key} onChange={() => onChange(key)} />
            <ItemIcon item={items?.get(o.id)} />
            <span>{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
const entries = <K extends string, V>(all: Record<K, V>) => Object.entries(all) as [K, V][];

function Facts({ rows }: { rows: [ComponentChildren, ComponentChildren][] }) {
  return (
    <dl class="facts">
      {rows.map(([label, n], i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{n}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Takes the current address, because the address bar updates a moment after the ship does. */
function CopyLink({ address }: { address: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(""), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      class="button copy-link"
      onClick={() =>
        // The clipboard is missing outside secure pages and can be blocked.
        Promise.resolve()
          .then(() => navigator.clipboard.writeText(new URL(address, location.href).href))
          .then(
            () => setState("copied"),
            () => setState("failed"),
          )
      }
    >
      <Icon svg={state === "copied" ? done : link} />
      <span role="status" class="button-text">
        {state === "copied" ? "Copied" : state === "failed" ? "Not copied" : "Copy link"}
      </span>
    </button>
  );
}

const Supply = ({ item, id, amount }: { item: Item | undefined; id: number; amount: ComponentChildren }) => (
  <a class="supply" href={`/prices/?item=${id}`} title="See the price">
    <ItemLabel item={item} id={id} />
    <b>{amount}</b>
  </a>
);

function Form({ onReset }: { onReset: () => void }) {
  const items = useItems();
  const [unit, setUnit] = useState<Unit>("blocks");
  const [setup, setSetup] = useState(() => readSetup(location.search));
  const set = (change: Partial<Setup>) => setSetup((now) => ({ ...now, ...change }));
  // Keep the ship in the address bar, so a refresh, Back or a shared link restores it.
  // Browsers limit how often a page can do this, so wait for a slider to settle.
  const query = writeSetup(setup);
  const address = "/" + (query && "?" + query);
  useEffect(() => {
    const timer = setTimeout(() => {
      // Other parts of the page keep their own values in the address.
      const params = new URLSearchParams(location.search);
      const mine = new URLSearchParams(query);
      for (const key of FIELD_KEYS) {
        if (mine.has(key)) params.set(key, mine.get(key)!);
        else params.delete(key);
      }
      history.replaceState(history.state, "", "/" + (params.size ? "?" + params : "") + location.hash);
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);
  const { width, height, batteries, matrix, fuel, load, safe, warp } = setup;
  const { cannon, ammo, aiming, firing, minutes, spin, range, bounces } = setup;
  const active = setup.active ?? undefined;

  const h = hull(width, height, setup.thrusters);
  const thrusters = Math.min(h.slots, setup.thrusters);
  const guns = Math.min(h.cannonSlots, setup.cannons ?? h.cannonSlots);
  const valid = width > 0 && height > 0;
  const s = shields({ batteries, active, matrix, fuel, load, safe, warp });
  const capacity = Math.min(MAX_MATRIX, s.usableGenerators);
  const w = weapons({ cannon, ammo, count: guns, aiming, firing, minutes, warp, spin, range, bounces });
  const hit = damage({ ammo, range, bounces });
  const enough = thrustersForTopSpeed(width, height);
  const result = w.burst?.damage ?? w.steady!.dps;
  const span = ({ min, max }: { min: number; max: number }) => (min === max ? count(max) : `${count(min)} to ${count(max)}`);
  const shieldFuel = Math.ceil(s.fuelPerMinute * minutes);
  const size = { max: toUnit(MAX_SIZE, unit), step: unit === "blocks" ? 1 : unit === "cannons" ? 0.001 : 0.125 };
  const ranges = RANGES[ammo];
  const parts: [number, number][] = [
    [AMMO[ammo].id, w.steady ? w.steady.ammo : Math.ceil(w.burst!.shots)],
    [fuel === "cores" ? CORE : BOOSTER, shieldFuel],
    [THRUSTER_FUEL, thrusterFuel(thrusters, minutes)],
  ];
  const recipe = items.byId?.get(AMMO[ammo].id)?.recipe;
  const raw = items.byId ? materials(Object.fromEntries(parts.filter(([id]) => id !== CORE)), items.byId) : null;
  const update = (index: number, change: Partial<Battery>) =>
    set({ batteries: batteries.map((b, i) => (i === index ? { ...b, ...change } : b)) });
  const space = valid ? s.blocks / (width * height) : 0;
  const problem = !valid
    ? "Enter a width and a height."
    : space > 1
      ? "The shields need more room than this hull has."
      : s.generators !== s.usableGenerators
        ? "Add a tank to every battery with a generator."
        : null;
  const usable = !problem;

  return (
    <>
      <Head
        title="Ship calculator"
        actions={
          <div class="actions">
            <CopyLink address={address} />
            <button class="button" onClick={onReset}>
              <Icon svg={reset} />
              <span class="button-text">Reset</span>
            </button>
          </div>
        }
      />
      <div class="workbench">
        <section class="card hull" id="hull">
          <div class="spread">
            <h2>Hull</h2>
            <Segments value={unit} onChange={setUnit} label="Unit" options={UNITS} />
          </div>
          <div class="pair" key={unit}>
            <Numeric label="Width" value={toUnit(width, unit)} {...size} onChange={(v) => set({ width: fromUnit(v, unit) })} />
            <Numeric label="Height" value={toUnit(height, unit)} {...size} onChange={(v) => set({ height: fromUnit(v, unit) })} />
          </div>
          <div class="mounts">
            <div class="spread">
              <b>{h.slots} hull positions</b>
              <span class="muted">{h.slots - thrusters - guns} free</span>
            </div>
            <Split slots={h.slots} left={thrusters} right={guns} onChange={(thrusters) => set({ thrusters })} />
          </div>
          <div class="pair mount-fields">
            <Numeric label="Thrusters" value={thrusters} max={h.slots} onChange={(thrusters) => set({ thrusters })} />
            <Numeric
              label="Cannons"
              value={guns}
              max={h.cannonSlots}
              onChange={(v) => set({ cannons: v === h.cannonSlots ? null : v })}
            />
          </div>
          <label class="check">
            <input
              type="checkbox"
              checked={setup.cannons === null}
              onChange={(e) => set({ cannons: e.currentTarget.checked ? null : guns })}
            />
            Fill free positions with cannons
          </label>
          <Facts
            rows={[
              ["Top speed", `${valid ? topSpeed(width, height, thrusters) : 0} of ${SPEED_LIMIT}`],
              [
                "Thrusters for top speed",
                <>
                  {valid && enough !== thrusters && enough <= h.slots && (
                    <button class="use" onClick={() => set({ thrusters: enough })}>
                      Use them
                    </button>
                  )}
                  {valid ? enough : 0}
                </>,
              ],
              ["Fuel per minute", count(thrusters)],
            ]}
          />
        </section>

        <section class="card shields" id="shields">
          <div class="spread">
            <h2>Shields</h2>
            <button
              class="button small"
              disabled={batteries.length >= MAX_BATTERIES}
              onClick={() => set({ batteries: [...batteries, { ...batteries.at(-1)! }] })}
            >
              <Icon svg={plus} />
              Add battery
            </button>
          </div>
          {batteries.map((b, i) => (
            <div key={i} class="bank">
              <Numeric
                label={batteries.length === 1 ? "Generators" : `Generators ${i + 1}`}
                value={b.generators}
                onChange={(generators) => update(i, { generators })}
              />
              <Numeric
                label={batteries.length === 1 ? "Tanks" : `Tanks ${i + 1}`}
                value={b.tanks}
                onChange={(tanks) => update(i, { tanks })}
              />
              {batteries.length > 1 && (
                <button
                  class="icon-button"
                  aria-label={`Remove battery ${i + 1}`}
                  onClick={() =>
                    set({
                      active:
                        active === undefined || active === i || batteries.length === 2 ? null : active > i ? active - 1 : active,
                      batteries: batteries.filter((_, j) => j !== i),
                    })
                  }
                >
                  <Icon svg={remove} />
                </button>
              )}
            </div>
          ))}
          {batteries.length > 1 && (
            <label class="field">
              <span>Active projectors</span>
              <select
                value={active ?? "all"}
                onChange={(e) => set({ active: e.currentTarget.value === "all" ? null : +e.currentTarget.value })}
              >
                <option value="all">All batteries</option>
                {batteries.map((_, i) => (
                  <option key={i} value={i}>
                    Battery {i + 1} only
                  </option>
                ))}
              </select>
            </label>
          )}
          <div class="pair">
            <Slide label="Generator use" value={load} onChange={(load) => set({ load })} />
            <label class="field">
              <span>
                Solved puzzles
                <b>
                  {Math.min(capacity, matrix)} of {capacity}
                </b>
              </span>
              <input
                type="range"
                style={{ "--level": percent(capacity ? Math.min(matrix, capacity) / capacity : 0) }}
                min={0}
                max={capacity}
                disabled={!capacity}
                step={1}
                value={Math.min(matrix, capacity)}
                onInput={(e) => set({ matrix: +e.currentTarget.value })}
              />
            </label>
          </div>
          <div class="spread">
            <Segments
              label="Generator fuel"
              value={fuel}
              onChange={(fuel) => set({ fuel })}
              options={[
                ["cores", "Cores"],
                ["boosters", "Boosters"],
              ]}
            />
            <label class="check">
              <input type="checkbox" checked={safe} onChange={(e) => set({ safe: e.currentTarget.checked })} />
              Safe zone
            </label>
          </div>
          <Facts
            rows={[
              ["Generators make", `${count(s.activeOutput)} HP/s`],
              ["Ship regenerates", `${count(s.passive)} HP/s`],
              ["Tanks leak when full", `${count(s.leak)} HP/s`],
              ["Regeneration when full", `${s.regen < 0 ? "\u2212" : ""}${count(Math.abs(s.regen))} HP/s`],
              ...(active === undefined ? [] : [["Reserve batteries make", `${count(s.reserveOutput)} HP/s`] as [string, string]]),
              ...(s.banksOn > 1
                ? []
                : [["Time to fill", s.refill === null ? "Never fills" : duration(s.refill)] as [string, string]]),
              [`${fuel === "cores" ? "Cores" : "Boosters"} per minute`, compact(+s.fuelPerMinute.toFixed(2))],
              ["Hull space used", percent(space)],
            ]}
          />
          <Meter share={space} />
        </section>

        <section class="card guns" id="guns">
          <h2>Weapons</h2>
          <div class="gun-columns">
            <div>
              <Pick
                label="Cannon"
                value={cannon}
                options={entries(CANNONS)}
                items={items.byId}
                onChange={(cannon: CannonId) => set({ cannon })}
              />
              {cannon === "machine" && (
                <div class="field">
                  <span>Time since it started firing</span>
                  <Segments
                    label="Machine cannon spin"
                    value={spin}
                    onChange={(spin) => set({ spin })}
                    options={[
                      ["start", "0 s"],
                      ["ten", "10 s"],
                      ["full", "30 s"],
                    ]}
                  />
                </div>
              )}
              <div class="pair">
                <Slide label="Cannons in range" value={aiming} onChange={(aiming) => set({ aiming })} />
                {w.steady && <Slide label="Time spent firing" value={firing} onChange={(firing) => set({ firing })} />}
              </div>
              <Facts
                rows={
                  w.steady
                    ? [
                        ["Shots per second", compact(w.steady.shots)],
                        ["Each cannon fires", `${compact(w.steady.rate)} per second`],
                        ["Loaders per cannon", w.steady.loadersPerCannon],
                        ...(recipe
                          ? [
                              ["Fabricators to keep up", Math.ceil((w.steady.roundsPerSecond * recipe.time) / recipe.count)] as [
                                string,
                                number,
                              ],
                            ]
                          : []),
                      ]
                    : [
                        ["Each cannon fires", `${BURST_SHOTS} shots with 3 burst charges`],
                        ["Shots in one burst", compact(w.burst!.shots)],
                      ]
                }
              />
            </div>
            <div>
              <Pick
                label="Ammo"
                value={ammo}
                options={entries(AMMO)}
                items={items.byId}
                onChange={(ammo: AmmoId) => set({ ammo, bounces: 0, range: "far" })}
              />
              {ranges && (
                <div class="field">
                  <span>Where it hits</span>
                  <Segments label="Where it hits" value={range} onChange={(range) => set({ range })} options={ranges} />
                </div>
              )}
              {(ammo === "sniper" || (ammo === "betaSniper" && range !== "unarmed")) && (
                <Numeric
                  label="Bounces"
                  value={Math.min(bounces, ammo === "sniper" ? 1 : 2)}
                  max={ammo === "sniper" ? 1 : 2}
                  onChange={(bounces) => set({ bounces })}
                />
              )}
              <Facts rows={[["Damage per shot", span({ min: hit[0], max: hit[1] })]]} />
            </div>
          </div>
        </section>

        <div class="results">
          <div class="summary">
            <dl aria-live="polite">
              <div>
                <dt>Cannons</dt>
                <dd>{valid ? guns : 0}</dd>
              </div>
              <div>
                <dt>Shield HP</dt>
                <dd>{usable ? count(s.health) : 0}</dd>
              </div>
              <div>
                <dt>{w.burst ? "Burst damage" : "DPS"}</dt>
                <dd>{valid ? span(result) : 0}</dd>
              </div>
            </dl>
          </div>
          <div class="fight">
            <label class="check">
              <input type="checkbox" checked={warp} onChange={(e) => set({ warp: e.currentTarget.checked })} />
              Emergency warp
            </label>
            <p role="status" class={problem ? "warn" : "note"}>
              {problem ??
                (warp
                  ? "Cannons fire half as fast. Generators and thrusters lose 25%."
                  : s.overCap
                    ? "Shields stop at 50,000 HP."
                    : "")}
            </p>
            <div class="spread">
              <h2>Supplies for</h2>
              <div class="minutes">
                <Numeric label="minutes" value={minutes} max={600} onChange={(minutes) => set({ minutes })} />
              </div>
            </div>
            {items.failed ? (
              <Failed what="Supplies" retry={items.retry} />
            ) : !items.byId ? (
              <BoneRows rows={5} height={32} />
            ) : (
              <>
                {parts.map(([id, n]) => (
                  <Supply
                    key={id}
                    item={items.byId!.get(id)}
                    id={id}
                    amount={count(usable ? n : 0) + (w.burst && id === AMMO[ammo].id ? " a burst" : "")}
                  />
                ))}
                <h3>{w.burst ? "Materials for one burst and the fuel" : "Materials to craft them"}</h3>
                {[1, 2].map((id) => (
                  <Supply key={id} item={items.byId!.get(id)} id={id} amount={count(usable ? (raw?.[id] ?? 0) : 0)} />
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export function Calculator() {
  const [revision, resetForm] = useState(0);
  return (
    <Form
      key={revision}
      onReset={() => {
        const params = new URLSearchParams(location.search);
        FIELD_KEYS.forEach((key) => params.delete(key));
        history.replaceState(history.state, "", "/" + (params.size ? "?" + params : ""));
        resetForm((n) => n + 1);
      }}
    />
  );
}
