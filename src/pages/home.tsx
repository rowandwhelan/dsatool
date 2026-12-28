import { useEffect, useState } from "preact/hooks";
import type { ComponentType } from "preact";
import { mount } from "../ui/parts.tsx";
import { Calculator } from "./calculator.tsx";

/** The charts and rankings are below the calculator, so their code loads after it. */
function Below() {
  const [Stats, setStats] = useState<ComponentType | null>(null);
  useEffect(() => {
    import("./stats.tsx").then((m) => setStats(() => m.Stats));
  }, []);
  return <div class="below">{Stats && <Stats />}</div>;
}
mount(
  <>
    <Calculator />
    <Below />
  </>,
);
