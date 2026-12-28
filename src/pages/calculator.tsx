import { useEffect, useId, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import reset from "lucide-static/icons/rotate-ccw.svg?raw";
import remove from "lucide-static/icons/x.svg?raw";
import minus from "lucide-static/icons/minus.svg?raw";
import plus from "lucide-static/icons/plus.svg?raw";
import link from "lucide-static/icons/link.svg?raw";
import done from "lucide-static/icons/check.svg?raw";
import { BoneRows, Failed, Head, Icon, ItemLabel, Meter, Segments, mount } from "../ui/parts.tsx";
import { useItems } from "../ui/data.ts";
import {
  AMMO,
  CANNONS,
  HITS_2024,
  MAX_MATRIX,
  MAX_SIZE,
  SECONDS_PER_FUEL,
  fromUnit,
  hull,
  shields,
  thrusterFuel,
  toUnit,
  weapons,
  type AmmoId,
  type Battery,
  type CannonId,
  type Unit,
} from "../lib/ship.ts";
import { compact, count, duration, percent } from "../lib/format.ts";
import { materials } from "../lib/blueprint.ts";
import { MAX_BATTERIES, MAX_DAMAGE, readSetup, writeSetup, type Setup } from "../lib/setup.ts";
import "./calculator.css";

const UNITS = [
  ["blocks", "Blocks"],
  ["cannons", "Cannons"],
  ["world", "World blocks"],
] as const;
const SECTIONS = [
  ["hull", "Hull"],
  ["shields", "Shields"],
  ["guns", "Weapons"],
] as const;
const ammoNotes: Partial<Record<AmmoId, string>> = {
  slug: "Gains damage as it falls.",
  sniper: "A single bounce adds 150 damage.",
  betaSniper:
    "Damage rises with flight time. Each of up to two bounces adds 50. Unarmed hits deal half damage and cannot bounce.",
  betaSlug: "Deals 250 damage once armed and 125 before that.",
  betaFlak: "Unarmed hits deal half damage.",
  betaScatter: "Slows the target. No close-range penalty.",
  scatter: "Counts a hit with every pellet.",
  flak: "Counts a hit after the shell splits. Closer hits deal less.",
};

function Numeric({
  label,
  value,
  max = 200,
  step = 1,
  min = 0,
  fallback,
  optional = false,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  /** Used when the field is cleared. */
  fallback?: number;
  max?: number;
  step?: number;
  optional?: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (optional && !value ? "" : String(+value.toFixed(3)));
  const invalid = shown !== "" && (+shown > max || +shown < min || (step === 1 && !Number.isInteger(+shown)));
  const id = useId();
  const adjust = (delta: number) => {
    setDraft(null);
    onChange(Math.min(max, Math.max(min, value + delta)));
  };
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <div class="number-field">
        <input
          id={id}
          type="number"
          inputMode={step === 1 ? "numeric" : "decimal"}
          min={min}
          max={max}
          step={step}
          value={shown}
          placeholder={optional ? "Not set" : fallback === undefined ? undefined : String(fallback)}
          aria-invalid={invalid}
          onInput={(e) => {
            const v = e.currentTarget.value;
            setDraft(v);
            onChange(
              v === "" && fallback !== undefined ? fallback : Math.min(max, Math.max(min, step === 1 ? Math.round(+v) : +v)),
            );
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
      {invalid && (
        <small class="warn">
          Using {+value.toFixed(3)}. Enter {min} to {count(max)}.
        </small>
      )}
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

function Calculator({ onReset }: { onReset: () => void }) {
  const items = useItems();
  const [tab, setTab] = useState("hull");
  const [unit, setUnit] = useState<Unit>("blocks");
  const [setup, setSetup] = useState(() => readSetup(location.search));
  const set = (change: Partial<Setup>) => setSetup((now) => ({ ...now, ...change }));
  // Keep the ship in the address bar, so a refresh, Back or a shared link restores it.
  // Browsers limit how often a page can do this, so wait for a slider to settle.
  const query = writeSetup(setup);
  const address = location.pathname + (query && "?" + query);
  useEffect(() => {
    const timer = setTimeout(() => history.replaceState(history.state, "", address), 150);
    return () => clearTimeout(timer);
  }, [address]);
  const { width, height, starter, seconds, batteries, matrix, fuel, load, safe, warp } = setup;
  const { cannon, ammo, aiming, firing, minutes, spin, burstRate, close, bounces } = setup;
  const active = setup.active ?? undefined;
  const reading = HITS_2024[ammo];

  const h = hull(width, height, setup.thrusters);
  const thrusters = Math.min(h.slots, setup.thrusters);
  const guns = Math.min(h.cannonSlots, setup.cannons ?? h.cannonSlots);
  const valid = width > 0 && height > 0;
  const s = shields({ batteries, active, matrix, fuel, load, safe, warp });
  const capacity = Math.min(MAX_MATRIX, s.usableGenerators);
  const w = weapons({
    cannon,
    ammo,
    count: guns,
    aiming,
    firing,
    minutes,
    warp,
    spin,
    burstRate,
    measured: setup.damage,
    close,
    bounces,
  });
  const dps = !valid
    ? "N/A"
    : !w.dps
      ? "Unknown"
      : w.dps.min === w.dps.max
        ? count(w.dps.max)
        : `${count(w.dps.min)} to ${count(w.dps.max)}`;
  const shieldFuel = Math.ceil(s.fuelPerMinute * minutes);
  const power = thrusterFuel(thrusters - Math.min(thrusters, starter), minutes, seconds);
  const size = { max: toUnit(MAX_SIZE, unit), step: unit === "blocks" ? 1 : unit === "cannons" ? 0.001 : 0.125 };
  const hasDelay = ["betaSniper", "betaSlug", "betaFlak"].includes(ammo);
  const parts: [number, number | null][] = [
    [AMMO[ammo].id, w.ammo],
    [fuel === "cores" ? 123 : 105, shieldFuel],
    [6, power],
  ];
  const recipe = items.byId?.get(AMMO[ammo].id)?.recipe;
  const raw = items.byId
    ? materials(
        Object.fromEntries(parts.filter((part): part is [number, number] => part[1] !== null && part[0] !== 123)),
        items.byId,
      )
    : null;
  const update = (index: number, change: Partial<Battery>) =>
    set({ batteries: batteries.map((b, i) => (i === index ? { ...b, ...change } : b)) });
  const fit = width * height >= s.blocks;
  const validSetup = valid && fit && s.generators === s.usableGenerators;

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
      <div class="stack planner">
        <div class="workbench">
          <section class="panel stack">
            <Segments variant="tabs" label="Ship systems" value={tab} onChange={setTab} options={SECTIONS} />
            {tab === "hull" && (
              <div class="stack settings">
                <div class="spread">
                  <h2>Hull size</h2>
                  <Segments value={unit} onChange={setUnit} label="Unit" options={UNITS} />
                </div>
                <div class="pair" key={unit}>
                  <Numeric
                    label="Width"
                    value={toUnit(width, unit)}
                    {...size}
                    onChange={(v) => set({ width: fromUnit(v, unit) })}
                  />
                  <Numeric
                    label="Height"
                    value={toUnit(height, unit)}
                    {...size}
                    onChange={(v) => set({ height: fromUnit(v, unit) })}
                  />
                </div>
                <div class="mounts">
                  <div class="spread">
                    <b>{h.slots} hull positions</b>
                    <span class="muted">{h.slots - thrusters - guns} free</span>
                  </div>
                  <div
                    class="slot-bar"
                    aria-hidden="true"
                    style={h.slots > 0 && h.slots <= 72 ? { "--slots": h.slots } : undefined}
                  >
                    <i style={{ width: percent(thrusters / (h.slots || 1), 3) }} />
                    <i style={{ width: percent(guns / (h.slots || 1), 3) }} />
                  </div>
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
                  Fill remaining positions with cannons
                </label>
                <h2>Propulsion</h2>
                <div class="pair">
                  <Numeric
                    label="Starter thrusters"
                    value={Math.min(starter, thrusters)}
                    max={thrusters}
                    onChange={(starter) => set({ starter })}
                  />
                  <Numeric
                    label="Seconds per fuel"
                    value={seconds}
                    min={1}
                    step={0.1}
                    max={86400}
                    fallback={SECONDS_PER_FUEL}
                    onChange={(seconds) => set({ seconds })}
                  />
                </div>
                <p class="note">
                  Starter thrusters need no fuel. The <a href="https://drednotio.fandom.com/wiki/Thruster">fan wiki</a> gives 120
                  seconds for one Thruster Fuel.
                </p>
                <details class="more">
                  <summary>How hull size affects speed</summary>
                  <p class="note">
                    This hull has a perimeter of {2 * (width + height + 4)} blocks, including its walls. Mass scales with
                    perimeter. Sideways thrust is weaker, so the number of thrusters alone cannot predict top speed. The normal
                    speed limit is 60.
                  </p>
                </details>
              </div>
            )}
            {tab === "shields" && (
              <div class="stack settings">
                <div class="spread">
                  <h2>Shield batteries</h2>
                  <button
                    class="button"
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
                              active === undefined || active === i || batteries.length === 2
                                ? null
                                : active > i
                                  ? active - 1
                                  : active,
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
                      Active puzzles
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
                {validSetup && (
                  <>
                    <Facts
                      rows={[
                        ["Active generation", `${count(s.activeOutput)} HP/s`],
                        ["Passive regeneration", `${count(s.passive)} HP/s`],
                        ["Leak at capacity", `${count(s.leak)} HP/s`],
                        ["Net at capacity", `${count(s.regen)} HP/s`],
                        ...(active === undefined
                          ? []
                          : [["Reserve generation", `${count(s.reserveOutput)} HP/s`] as [string, string]]),
                        [
                          "Active refill estimate",
                          s.banksOn > 1 ? "Depends on distribution" : s.refill === null ? "Cannot stay full" : duration(s.refill),
                        ],
                        ["Fuel per minute", compact(+s.fuelPerMinute.toFixed(2))],
                        ...(s.banksOn === 1 && s.refill !== null
                          ? [["Fuel per minute at idle", compact(+s.idleFuelPerMinute.toFixed(2))] as [string, string]]
                          : []),
                        ["Equipment footprint", percent(s.blocks / (width * height), 1)],
                      ]}
                    />
                    <Meter share={s.blocks / (width * height)} />
                    {s.overCap && <p class="warn">Active shield health is capped at 50,000 HP.</p>}
                    <p class="note">
                      Only active tanks add HP and leak. Each solved puzzle lasts 30 seconds. Refill assumes an intact base shield
                      and constant bonuses.
                    </p>
                  </>
                )}
              </div>
            )}
            {tab === "guns" && (
              <div class="stack settings">
                <div class="pair">
                  <label class="field">
                    <span>Cannon</span>
                    <select value={cannon} onChange={(e) => set({ cannon: e.currentTarget.value as CannonId })}>
                      {Object.entries(CANNONS).map(([id, c]) => (
                        <option key={id} value={id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label class="field">
                    <span>Ammo</span>
                    <select
                      value={ammo}
                      onChange={(e) => set({ ammo: e.currentTarget.value as AmmoId, damage: null, bounces: 0, close: false })}
                    >
                      {Object.entries(AMMO).map(([id, a]) => (
                        <option key={id} value={id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {cannon === "machine" && (
                  <>
                    <Segments
                      label="Machine cannon spin"
                      value={spin}
                      onChange={(spin) => set({ spin })}
                      options={[
                        ["start", "Start"],
                        ["ten", "10 seconds"],
                        ["full", "30 seconds"],
                      ]}
                    />
                    <p class="note">
                      Uses the selected firing rate throughout. A machine cannon takes 20 seconds to spin down and needs cooling
                      cells.
                    </p>
                  </>
                )}
                {cannon === "burst" && (
                  <Numeric
                    label="Measured shots per second including reload"
                    step={0.01}
                    max={1000}
                    value={burstRate}
                    optional
                    onChange={(burstRate) => set({ burstRate })}
                  />
                )}
                {cannon === "acute" && <p class="note">Acute cannons aim up to 30 degrees to either side.</p>}
                {cannon === "obtuse" && (
                  <p class="note">Each shot has a two-thirds chance to save ammo. Supplies show the expected amount.</p>
                )}
                {hasDelay && (
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={close}
                      onChange={(e) => set({ close: e.currentTarget.checked, bounces: 0 })}
                    />
                    Hit within 2 world blocks
                  </label>
                )}
                {(ammo === "sniper" || (ammo === "betaSniper" && !close)) && (
                  <Numeric
                    label="Bounces"
                    value={bounces}
                    max={ammo === "sniper" ? 1 : 2}
                    onChange={(bounces) => set({ bounces })}
                  />
                )}
                {reading !== undefined && (
                  <Numeric
                    key={ammo}
                    label={ammo === "sniper" ? "Damage before bounce" : hasDelay ? "Damage per armed hit" : "Damage per full hit"}
                    max={MAX_DAMAGE}
                    value={setup.damage ?? reading}
                    fallback={reading}
                    onChange={(damage) => set({ damage: damage === reading ? null : damage })}
                  />
                )}
                {(ammoNotes[ammo] || reading !== undefined) && (
                  <p class="note">
                    {ammoNotes[ammo]}
                    {reading !== undefined &&
                      (ammo === "betaScatter" || ammo === "betaFlak"
                        ? ` The game does not publish this damage. ${reading} is for the regular ammo in July 2024.`
                        : ` The game does not publish this damage. ${reading} is from July 2024.`)}
                  </p>
                )}
                <Slide label="Cannons in range" value={aiming} onChange={(aiming) => set({ aiming })} />
                <Slide label="Time spent firing" value={firing} onChange={(firing) => set({ firing })} />
                <Facts
                  rows={[
                    ["Shots per gun per second", w.rate === null ? "Unknown" : compact(w.rate)],
                    ["Average shots per second", w.shots === null ? "Unknown" : compact(w.shots)],
                    ["Loaders per cannon", w.loadersPerCannon ?? "Unknown"],
                    [
                      "Ammo fabricators",
                      recipe && w.roundsPerSecond !== null
                        ? Math.ceil((w.roundsPerSecond * recipe.time) / recipe.count)
                        : "Unknown",
                    ],
                  ]}
                />
                <p class="note">DPS assumes that every aimed shot hits. Rates are averages over the whole fight.</p>
              </div>
            )}
          </section>
          <div class="results">
            <div class="panel summary">
              <dl class="facts across" aria-live="polite">
                <div>
                  <dt>Cannons</dt>
                  <dd>{valid ? guns : "N/A"}</dd>
                </div>
                <div>
                  <dt>Shield HP</dt>
                  <dd>{validSetup ? count(s.health) : "N/A"}</dd>
                </div>
                <div>
                  <dt>{reading === undefined ? "Average DPS" : "Estimated DPS"}</dt>
                  <dd>{dps}</dd>
                </div>
              </dl>
              <a class="button supply-link" href="#supplies">
                Supplies
              </a>
              <label class="check">
                <input type="checkbox" checked={warp} onChange={(e) => set({ warp: e.currentTarget.checked })} />
                Emergency warp
              </label>
            </div>
            {(!validSetup || warp) && (
              <p role="status" class="warn">
                {!valid
                  ? "Enter a positive width and height."
                  : !fit
                    ? "The shield equipment needs more room than this hull has."
                    : s.generators !== s.usableGenerators
                      ? "Add a tank to every battery with a generator."
                      : "Emergency warp halves firing speed and reduces generator output and thrust by 25%."}
              </p>
            )}
            <section class="panel stack" id="supplies">
              <div class="spread">
                <h2>Fight supplies</h2>
                <Numeric label="Minutes" value={minutes} max={600} onChange={(minutes) => set({ minutes })} />
              </div>
              {!validSetup ? (
                <p class="muted">Fix the ship setup to calculate supplies.</p>
              ) : items.failed ? (
                <Failed what="Supply recipes" retry={items.retry} />
              ) : !items.byId ? (
                <BoneRows rows={6} />
              ) : (
                <>
                  <Facts
                    rows={parts.map(
                      ([id, n]) =>
                        [
                          <ItemLabel item={items.byId!.get(id)} id={id} />,
                          n === null ? (
                            <button
                              class="edit-link"
                              onClick={() => {
                                setTab("guns");
                                requestAnimationFrame(() =>
                                  document.querySelector<HTMLInputElement>('.settings input[placeholder="Not set"]')?.focus(),
                                );
                              }}
                            >
                              Set rate
                            </button>
                          ) : (
                            count(n)
                          ),
                        ] as [ComponentChildren, ComponentChildren],
                    )}
                  />
                  <h3>Crafting materials</h3>
                  <Facts
                    rows={[1, 2].map(
                      (id) =>
                        [
                          <ItemLabel item={items.byId!.get(id)} />,
                          w.ammo === null ? `At least ${count(raw?.[id] ?? 0)}` : count(raw?.[id] ?? 0),
                        ] as [ComponentChildren, ComponentChildren],
                    )}
                  />
                  <p class="note">
                    Materials cover ammo, boosters and thruster fuel. Shield fuel assumes constant use
                    {matrix && capacity ? " and renewed puzzles every 30 seconds" : ""}.
                  </p>
                </>
              )}
            </section>
          </div>
        </div>
        <details class="more">
          <summary>Calculation sources</summary>
          <div class="stack">
            <p class="note">
              The <a href="https://drednot.io/c/guides/t/new-shield-system">shield guide</a> gives base health, tank capacity,
              fuel yield and diminishing returns. The <a href="https://drednot.io/changelog.html">game changelog</a> updates
              damage, cannon rates, emergency warp and matrix bonuses. Puzzle bonuses apply shipwide and stack with passive
              batteries up to 150% extra.
            </p>
            <p class="note">
              The <a href="https://pub.drednot.io/prod/econ/item_schema.json">item catalog</a> supplies recipes. Hull positions
              assume three blocks per mount. Equipment footprint excludes walkways and projectors.
            </p>
            <p class="note">
              Damage that the game does not publish comes from the July 2024 version of this tool, after that month's rebalance.
              Replace it with your own hit markers if they differ.
            </p>
          </div>
        </details>
      </div>
    </>
  );
}
function Page() {
  const [revision, resetForm] = useState(0);
  return (
    <Calculator
      key={revision}
      onReset={() => {
        history.replaceState(history.state, "", location.pathname);
        resetForm((n) => n + 1);
      }}
    />
  );
}
mount(<Page />);
