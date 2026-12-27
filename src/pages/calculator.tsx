import { useId, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import reset from "lucide-static/icons/rotate-ccw.svg?raw";
import remove from "lucide-static/icons/x.svg?raw";
import minus from "lucide-static/icons/minus.svg?raw";
import plus from "lucide-static/icons/plus.svg?raw";
import { BoneRows, Failed, Head, Icon, ItemLabel, Meter, Segments, mount } from "../ui/parts.tsx";
import { useItems } from "../ui/data.ts";
import {
  AMMO,
  CANNONS,
  MAX_MATRIX,
  MAX_SIZE,
  fromUnit,
  hull,
  shields,
  thrusterFuel,
  toUnit,
  weapons,
  type AmmoId,
  type Battery,
  type CannonId,
  type SPIN,
  type Unit,
} from "../lib/ship.ts";
import { compact, count, duration, percent } from "../lib/format.ts";
import { materials } from "../lib/blueprint.ts";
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
  betaSniper: "Damage rises with flight time. Each of up to two bounces adds 50. Unarmed hits deal half damage and cannot bounce.",
  betaSlug: "Deals 250 damage once armed and 125 before that.",
  betaFlak: "Unarmed hits deal half damage. Use an armed hit with the same pellet count as your reference.",
  betaScatter: "Slows the target. No close-range penalty.",
  scatter: "Each pellet deals flat damage. Use the combined hit marker.",
  flak: "A shell can split in flight. Use the combined hit marker for the hit you want to model.",
};

function Numeric({
  label,
  value,
  max = 200,
  step = 1,
  optional = false,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  step?: number;
  optional?: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (optional && !value ? "" : String(+value.toFixed(3)));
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
          placeholder={optional ? "Unknown" : undefined}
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
      {invalid && (
        <small class="warn">
          Using {+value.toFixed(3)}. Limit {max}.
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

function Calculator({ onReset }: { onReset: () => void }) {
  const items = useItems();
  const [tab, setTab] = useState("hull");
  const [unit, setUnit] = useState<Unit>("blocks");
  const [width, setWidth] = useState(30),
    [height, setHeight] = useState(30);
  const [wanted, setWanted] = useState(12),
    [starter, setStarter] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [batteries, setBatteries] = useState<Battery[]>([{ generators: 20, tanks: 10 }]);
  const [active, setActive] = useState<number | undefined>(undefined);
  const [matrix, setMatrix] = useState(0);
  const [fuel, setFuel] = useState<"cores" | "boosters">("cores");
  const [load, setLoad] = useState(0.5),
    [safe, setSafe] = useState(false),
    [warp, setWarp] = useState(false);
  const [cannon, setCannon] = useState<CannonId>("cannon");
  const [ammo, setAmmo] = useState<AmmoId>("standard");
  const [aiming, setAiming] = useState(0.5),
    [firing, setFiring] = useState(0.5);
  const [minutes, setMinutes] = useState(20);
  const [spin, setSpin] = useState<keyof typeof SPIN>("full");
  const [burstRate, setBurstRate] = useState(0);
  const [close, setClose] = useState(false),
    [bounces, setBounces] = useState(0),
    [measured, setMeasured] = useState(0);
  const [limit, setLimit] = useState<number | null>(null);

  const h = hull(width, height, wanted);
  const thrusters = Math.min(h.slots, wanted);
  const guns = Math.min(h.cannonSlots, limit ?? h.cannonSlots);
  const valid = width > 0 && height > 0;
  const s = shields({ batteries, active, matrix, fuel, load, safe, warp });
  const capacity = Math.min(MAX_MATRIX, s.usableGenerators);
  const w = weapons({ cannon, ammo, count: guns, aiming, firing, minutes, warp, spin, burstRate, measured, close, bounces });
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
  const measuredHit = !(["standard", "slug", "betaSniper", "betaSlug"] as AmmoId[]).includes(ammo);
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
    setBatteries(batteries.map((b, i) => (i === index ? { ...b, ...change } : b)));
  const fit = width * height >= s.blocks;
  const validSetup = valid && fit && s.generators === s.usableGenerators;

  return (
    <>
      <Head
        title="Ship calculator"
        actions={
          <button class="button" onClick={onReset}>
            <Icon svg={reset} />
            Reset
          </button>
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
                  <Numeric label="Width" value={toUnit(width, unit)} {...size} onChange={(v) => setWidth(fromUnit(v, unit))} />
                  <Numeric label="Height" value={toUnit(height, unit)} {...size} onChange={(v) => setHeight(fromUnit(v, unit))} />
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
                  <Numeric label="Thrusters" value={thrusters} max={h.slots} onChange={setWanted} />
                  <Numeric
                    label="Cannons"
                    value={guns}
                    max={h.cannonSlots}
                    onChange={(v) => setLimit(v === h.cannonSlots ? null : v)}
                  />
                </div>
                <label class="check">
                  <input
                    type="checkbox"
                    checked={limit === null}
                    onChange={(e) => setLimit(e.currentTarget.checked ? null : guns)}
                  />
                  Fill remaining positions with cannons
                </label>
                <h2>Propulsion</h2>
                <div class="pair">
                  <Numeric label="Starter thrusters" value={Math.min(starter, thrusters)} max={thrusters} onChange={setStarter} />
                  <Numeric label="Seconds per fuel" value={seconds} step={0.1} max={86400} optional onChange={setSeconds} />
                </div>
                <p class="note">Starter thrusters need no fuel. For powered thrusters, use the duration at your usual throttle.</p>
                <details class="more">
                  <summary>How hull size affects speed</summary>
                  <p class="note">
                    This hull has a perimeter of {2 * (width + height + 4)} blocks, including its walls. Mass scales with perimeter.
                    Sideways thrust is weaker, so the number of thrusters alone cannot predict top speed. The normal speed limit is
                    60.
                  </p>
                </details>
              </div>
            )}
            {tab === "shields" && (
              <div class="stack settings">
                <div class="spread">
                  <h2>Shield banks</h2>
                  <button
                    class="button"
                    disabled={batteries.length >= 6}
                    onClick={() => setBatteries([...batteries, { ...batteries.at(-1)! }])}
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
                        onClick={() => {
                          setActive(
                            active === undefined || active === i || batteries.length === 2
                              ? undefined
                              : active > i
                                ? active - 1
                                : active,
                          );
                          setBatteries(batteries.filter((_, j) => j !== i));
                        }}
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
                      onChange={(e) => setActive(e.currentTarget.value === "all" ? undefined : +e.currentTarget.value)}
                    >
                      <option value="all">All banks</option>
                      {batteries.map((_, i) => (
                        <option key={i} value={i}>
                          Bank {i + 1} only
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div class="pair">
                  <Slide label="Generator use" value={load} onChange={setLoad} />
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
                      onInput={(e) => setMatrix(+e.currentTarget.value)}
                    />
                  </label>
                </div>
                <div class="spread">
                  <Segments
                    label="Generator fuel"
                    value={fuel}
                    onChange={setFuel}
                    options={[
                      ["cores", "Cores"],
                      ["boosters", "Boosters"],
                    ]}
                  />
                  <label class="check">
                    <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.currentTarget.checked)} />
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
                    <select value={cannon} onChange={(e) => setCannon(e.currentTarget.value as CannonId)}>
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
                      onChange={(e) => {
                        setAmmo(e.currentTarget.value as AmmoId);
                        setMeasured(0);
                        setBounces(0);
                        setClose(false);
                      }}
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
                      onChange={setSpin}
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
                    onChange={setBurstRate}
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
                      onChange={(e) => {
                        setClose(e.currentTarget.checked);
                        setBounces(0);
                      }}
                    />
                    Hit within 2 world blocks
                  </label>
                )}
                {(ammo === "sniper" || (ammo === "betaSniper" && !close)) && (
                  <Numeric label="Bounces" value={bounces} max={ammo === "sniper" ? 1 : 2} onChange={setBounces} />
                )}
                {measuredHit && (
                  <Numeric
                    key={ammo}
                    label={ammo === "sniper" ? "Measured damage before bounce" : "Measured damage per armed hit"}
                    max={100000}
                    value={measured}
                    optional
                    onChange={setMeasured}
                  />
                )}
                {ammoNotes[ammo] && <p class="note">{ammoNotes[ammo]}</p>}
                <Slide label="Cannons in range" value={aiming} onChange={setAiming} />
                <Slide label="Time spent firing" value={firing} onChange={setFiring} />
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
                <p class="note">
                  DPS assumes aimed shots hit. Supply rates average over the selected firing time. Enter a hit marker reading when
                  base damage is unpublished.
                </p>
              </div>
            )}
          </section>
          <div class="results">
            {" "}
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
                  <dt>Average DPS</dt>
                  <dd>{dps}</dd>
                </div>
              </dl>
              <a class="button supply-link" href="#supplies">
                Supplies
              </a>
              <label class="check">
                <input type="checkbox" checked={warp} onChange={(e) => setWarp(e.currentTarget.checked)} />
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
                      ? "Add a tank to every bank with a generator."
                      : "Emergency warp halves firing speed and reduces generator output and thrust by 25%."}
              </p>
            )}
            <section class="panel stack" id="supplies">
              <div class="spread">
                <h2>Fight supplies</h2>
                <Numeric label="Minutes" value={minutes} max={600} onChange={setMinutes} />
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
                                setTab(id === 6 ? "hull" : "guns");
                                requestAnimationFrame(() =>
                                  document.querySelector<HTMLInputElement>('.settings input[placeholder="Unknown"]')?.focus(),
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
                          w.ammo === null || (id === 2 && power === null)
                            ? `At least ${count(raw?.[id] ?? 0)}`
                            : count(raw?.[id] ?? 0),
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
              The <a href="https://drednot.io/c/guides/t/new-shield-system">shield guide</a> gives base health, tank capacity, fuel
              yield and diminishing returns. The <a href="https://drednot.io/changelog.html">game changelog</a> updates damage,
              cannon rates, emergency warp and matrix bonuses. Puzzle bonuses apply shipwide and stack with passive banks up to 150%
              extra.
            </p>
            <p class="note">
              The <a href="https://pub.drednot.io/prod/econ/item_schema.json">item catalog</a> supplies recipes. Hull positions
              assume three blocks per mount. Equipment footprint excludes walkways and projectors.
            </p>
          </div>
        </details>
      </div>
    </>
  );
}
function Page() {
  const [revision, resetForm] = useState(0);
  return <Calculator key={revision} onReset={() => resetForm((n) => n + 1)} />;
}
mount(<Page />);
