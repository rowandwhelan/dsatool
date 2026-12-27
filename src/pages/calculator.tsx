import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import removeIcon from "lucide-static/icons/x.svg?raw";
import { mount, Head, Icon, Segments } from "../ui/parts.tsx";
import { AMMO, CANNONS, HEALTH_CAP, MAX_MATRIX, MAX_SIZE, fromUnit, hull, shields, toUnit, weapons, type Ammo, type AmmoId, type Battery, type Cannon, type CannonId, type Unit } from "../lib/ship.ts";
import { compact, count, duration, percent } from "../lib/format.ts";

const UNITS = [["blocks", "Blocks"], ["cannons", "Cannons"], ["world", "World blocks"]] as const;
const MAX_BATTERIES = 6;

const Field = ({ label, value, children }: { label: string; value?: ComponentChildren; children: ComponentChildren }) => (
  <label class="field">
    <span>{label}{value !== undefined && <b>{value}</b>}</span>
    {children}
  </label>
);
/** Keeps what the user types, so that an empty or half-typed number does not jump. */
function NumberInput({ value, max, step = 1, onChange }: { value: number; max: number; step?: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number" min={0} max={max} step={step} value={text ?? String(value)}
      onInput={(e) => {
        setText(e.currentTarget.value);
        const n = Number(e.currentTarget.value);
        if (e.currentTarget.value !== "" && Number.isFinite(n)) onChange(Math.max(0, Math.min(max, n)));
      }}
      onBlur={() => setText(null)}
    />
  );
}
const Slide = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => (
  <Field label={label} value={percent(value)}>
    <input type="range" min={0} max={100} step={5} value={value * 100} onInput={(e) => onChange(Number(e.currentTarget.value) / 100)} />
  </Field>
);
const Facts = ({ rows, across }: { rows: [string, ComponentChildren, boolean?][]; across?: boolean }) => (
  <dl class={`facts ${across ? "across" : ""}`}>
    {rows.map(([name, value, warn]) => (
      <div key={name}><dt>{name}</dt><dd class={warn ? "warn" : ""}>{value}</dd></div>
    ))}
  </dl>
);

function Calculator() {
  const [unit, setUnit] = useState<Unit>("blocks");
  const [width, setWidth] = useState(30);
  const [height, setHeight] = useState(30);
  const [wanted, setThrusters] = useState(12);
  const [batteries, setBatteries] = useState<Battery[]>([{ generators: 20, tanks: 10 }]);
  const [swap, setSwap] = useState(false);
  const [matrix, setMatrix] = useState(0);
  const [fuel, setFuel] = useState<"cores" | "boosters">("cores");
  const [load, setLoad] = useState(0.5);
  const [cannon, setCannon] = useState<CannonId>("cannon");
  const [ammo, setAmmo] = useState<AmmoId>("standard");
  const [aiming, setAiming] = useState(0.5);
  const [firing, setFiring] = useState(0.5);
  const [minutes, setMinutes] = useState(20);

  // A smaller ship can have fewer places than the thrusters that were entered.
  const thrusters = Math.min(wanted, hull(width, height, 0).slots);
  const h = hull(width, height, thrusters);
  const s = shields({ batteries, swap, matrix, fuel, load });
  const w = weapons({ cannon, ammo, count: h.cannonSlots, aiming, firing, minutes });
  const gun: Cannon = CANNONS[cannon];
  const shot: Ammo = AMMO[ammo];
  const space = width * height ? s.blocks / (width * height) : 0;
  const boosters = fuel === "boosters" ? Math.ceil(s.fuelPerMinute * minutes) : 0;
  const setBattery = (i: number, change: Partial<Battery>) => setBatteries(batteries.map((b, j) => (i === j ? { ...b, ...change } : b)));
  const size = { max: toUnit(MAX_SIZE, unit), step: unit === "blocks" ? 1 : unit === "cannons" ? 0.1 : 0.125 };

  return (
    <>
      <Head title="Ship calculator" />
      <div class="three">
        <section class="panel">
          <h2>Ship</h2>
          <div class="fields">
            <Segments label="Unit" value={unit} onChange={setUnit} options={UNITS} />
            <div class="pair">
              <Field label="Width"><NumberInput value={Number(toUnit(width, unit).toFixed(3))} {...size} onChange={(n) => setWidth(fromUnit(n, unit))} /></Field>
              <Field label="Height"><NumberInput value={Number(toUnit(height, unit).toFixed(3))} {...size} onChange={(n) => setHeight(fromUnit(n, unit))} /></Field>
            </div>
            <Field label="Thrusters"><NumberInput value={thrusters} max={h.slots} onChange={(n) => setThrusters(Math.round(n))} /></Field>
          </div>
          <Facts
            rows={[
              ["Places on the hull", h.slots],
              ["Left for cannons", h.cannonSlots],
              ["Thrusters for top speed", h.thrustersForTopSpeed ?? "Not possible at this size"],
              ["Speed", h.speedShare === 1 ? "Top speed" : `${percent(h.speedShare)} of top speed`, h.speedShare < 1],
            ]}
          />
        </section>
        <section class="panel">
          <h2>Shields</h2>
          <div class="fields">
            {batteries.map((b, i) => (
              <div class="battery" key={i}>
                <Field label={batteries.length > 1 ? `Generators ${i + 1}` : "Generators"}><NumberInput value={b.generators} max={200} onChange={(n) => setBattery(i, { generators: Math.round(n) })} /></Field>
                <Field label={batteries.length > 1 ? `Tanks ${i + 1}` : "Tanks"}><NumberInput value={b.tanks} max={200} onChange={(n) => setBattery(i, { tanks: Math.round(n) })} /></Field>
                <button class="icon-button" aria-label={`Remove battery ${i + 1}`} disabled={batteries.length === 1} onClick={() => setBatteries(batteries.filter((_, j) => j !== i))}><Icon svg={removeIcon} /></button>
              </div>
            ))}
            <div class="bar" style={{ margin: "0px" }}>
              <button class="button" disabled={batteries.length === MAX_BATTERIES} onClick={() => setBatteries([...batteries, { ...batteries.at(-1)! }])}>Add battery</button>
              <label class="check"><input type="checkbox" checked={swap && batteries.length > 1} disabled={batteries.length === 1} onChange={(e) => setSwap(e.currentTarget.checked)} />Use one at a time</label>
            </div>
            <Field label="Matrix puzzles solved" value={`${matrix} of ${MAX_MATRIX}`}>
              <input type="range" min={0} max={MAX_MATRIX} step={1} value={matrix} onInput={(e) => setMatrix(Number(e.currentTarget.value))} />
            </Field>
            <Slide label="Generator use" value={load} onChange={setLoad} />
            <Segments label="Generator fuel" value={fuel} onChange={setFuel} options={[["cores", "Cores"], ["boosters", "Boosters"]]} />
          </div>
          <Facts
            rows={[
              ["Health", s.overCap ? `${count(s.health)}, the limit` : count(s.health), s.overCap],
              ["Regeneration", s.refill === null ? "Tanks leak faster than they fill" : `${count(s.regen)} HP/s`, s.refill === null],
              ["Time to refill the tanks", s.refill === null ? "Never" : duration(s.refill), s.refill === null],
              [fuel === "cores" ? "Cores per minute" : "Boosters per minute", compact(Number(s.fuelPerMinute.toFixed(1)))],
              ...(s.refill === null ? [] : [["To keep tanks full", `${compact(Number(s.idleFuelPerMinute.toFixed(1)))} per minute`] as [string, string]]),
              ["Space on the ship", space > 1 ? "Does not fit" : percent(space), space > 1],
            ]}
          />
        </section>
        <section class="panel">
          <h2>Weapons</h2>
          <div class="fields">
            <Field label="Cannon">
              <select value={cannon} onChange={(e) => setCannon(e.currentTarget.value as CannonId)}>
                {Object.entries(CANNONS).map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Ammo">
              <select value={ammo} onChange={(e) => setAmmo(e.currentTarget.value as AmmoId)}>
                {Object.entries(AMMO).map(([id, a]) => <option key={id} value={id}>{a.name}</option>)}
              </select>
            </Field>
            <Slide label="Cannons that can aim at the target" value={aiming} onChange={setAiming} />
            <Slide label="Time spent firing" value={firing} onChange={setFiring} />
          </div>
          <Facts
            rows={[
              ["Damage per second", w.dps.min === null ? `Up to ${count(w.dps.max)}` : w.dps.min === w.dps.max ? count(w.dps.max) : `${count(w.dps.min)} to ${count(w.dps.max)}`],
              ["Loaders per cannon", w.loadersPerCannon],
              ["Fabricators to keep up", w.fabricators],
            ]}
          />
          <p class="note">{[gun.note, shot.note].filter(Boolean).join(" ")}</p>
        </section>
      </div>
      <section class="panel" style={{ marginTop: "16px" }}>
        <div class="bar" style={{ justifyContent: "space-between" }}>
          <h2>Supplies for a fight</h2>
          <label class="check">Minutes<span style={{ width: "80px" }}><NumberInput value={minutes} max={600} onChange={setMinutes} /></span></label>
        </div>
        <Facts
          across
          rows={[
            ["Ammo", count(w.ammo)],
            ["Iron, if you craft it", count(w.iron + boosters * 2)],
            ["Explosives, if you craft it", count(w.explosives)],
            [fuel === "cores" ? "Shield Cores" : "Shield Boosters", count(Math.ceil(s.fuelPerMinute * minutes))],
            ["Thruster Fuel", count(Math.ceil(thrusters * minutes))],
          ]}
        />
      </section>
      <p class="note" style={{ marginTop: "16px" }}>
        Health stops at {count(HEALTH_CAP)}. The Burst Cannon is not here because the game does not publish its burst size. Thruster speed, fuel use, and the damage of ScatterShot, Flak, Punch and Yank were measured by players in 2024 and can be out of date.
      </p>
    </>
  );
}
mount(<Calculator />);
