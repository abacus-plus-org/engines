import { type ReactNode, useState } from "react";
import { Dock, StatusPill } from "./components/Controls";
import { DynoPanel } from "./components/DynoPanel";
import { Engine3D, type ViewPreset } from "./components/Engine3D";
import { EnginePanel } from "./components/EnginePanel";
import { FullscreenToggle } from "./components/FullscreenToggle";
import { CylinderStrip, Oscilloscope, Readouts, Tachometer } from "./components/Gauges";
import { GeneratorPanel } from "./components/GeneratorPanel";
import { Header } from "./components/Header";
import { SoundPanel } from "./components/SoundPanel";
import { Icon, Segmented } from "./components/ui";
import { useGamepad } from "./hooks/useGamepad";
import { useKeyboard } from "./hooks/useKeyboard";
import { useApp } from "./store";

type Tab = "sound" | "create" | "engine" | "dyno";

const VIEW_ORDER: ViewPreset[] = ["iso", "front", "side", "top"];

const TABS: [Tab, ReactNode][] = [
  [
    "sound",
    <>
      <Icon name="waveform" size={15} /> Sound
    </>,
  ],
  [
    "create",
    <>
      <Icon name="sparkles" size={15} /> Create
    </>,
  ],
  [
    "engine",
    <>
      <Icon name="sliders" size={15} /> Tune
    </>,
  ],
  [
    "dyno",
    <>
      <Icon name="chart" size={15} /> Dyno
    </>,
  ],
];

function Welcome() {
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);
  const power = useApp((s) => s.power);
  if (status !== "off" && status !== "starting" && status !== "error") return null;
  return (
    <div className="welcome">
      <div className="welcome-card glass">
        <FullscreenToggle />
        <div>
          <h1>Engine Simulator</h1>
          <p>
            Pistons, gases and combustion simulated in real time — the sound comes from the physics.
          </p>
        </div>
        <ol className="steps">
          <li>
            <span className="num">1</span>
            <span>
              Turn on the <b>ignition</b>
            </span>
            <span className="keys-hint">
              <kbd>A</kbd>
            </span>
          </li>
          <li>
            <span className="num">2</span>
            <span>
              Hold the <b>starter</b> until it fires
            </span>
            <span className="keys-hint">
              <kbd>S</kbd>
            </span>
          </li>
          <li>
            <span className="num">3</span>
            <span>
              <b>Accelerate</b> and change gears
            </span>
            <span className="keys-hint">
              <kbd>W</kbd>
              <kbd>R</kbd>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
            </span>
          </li>
        </ol>
        <button
          type="button"
          className="pill primary lg block"
          onClick={() => void power()}
          disabled={status === "starting"}
        >
          {status === "starting" ? "Loading…" : "Start"}
        </button>
        {error && <p className="hint error">Error: {error}</p>}
      </div>
    </div>
  );
}

export function App() {
  useKeyboard();
  const status = useApp((s) => s.status);
  const [tab, setTab] = useState<Tab>("sound");
  const [sheetOpen, setSheetOpen] = useState(() => window.innerWidth > 1100);
  const [view, setView] = useState<ViewPreset>("iso");
  const [autoRotate, setAutoRotate] = useState(false);
  useGamepad({
    onNextView: () => setView((v) => VIEW_ORDER[(VIEW_ORDER.indexOf(v) + 1) % VIEW_ORDER.length]),
  });

  return (
    <div className="app" data-sheet={sheetOpen ? "open" : "closed"}>
      <Engine3D
        view={view}
        autoRotate={autoRotate}
        insets={{ top: 80, left: 320, right: 384, bottom: 80 }}
      />

      <Header
        sheetOpen={sheetOpen}
        onToggleSheet={() => setSheetOpen((o) => !o)}
        view={view}
        onView={setView}
        autoRotate={autoRotate}
        onAutoRotate={setAutoRotate}
      />
      <StatusPill />

      {status === "loading" && <div className="toast glass">Assembling engine…</div>}

      <section className="cluster glass" aria-label="Instruments">
        <div className="tach">
          <Tachometer />
        </div>
        <Readouts />
        <div className="traces">
          <div className="trace">
            <span>Cylinder pressure</span>
            <CylinderStrip />
          </div>
          <div className="trace">
            <span>Waveform</span>
            <Oscilloscope />
          </div>
        </div>
      </section>

      <Dock />

      <aside className="sheet glass" data-open={sheetOpen} aria-label="Settings">
        <div className="sheet-head">
          <Segmented value={tab} options={TABS} onChange={setTab} label="Sections" />
        </div>
        {tab === "sound" && <SoundPanel />}
        {tab === "create" && <GeneratorPanel />}
        {tab === "engine" && <EnginePanel />}
        {tab === "dyno" && <DynoPanel />}
      </aside>

      <Welcome />
    </div>
  );
}
