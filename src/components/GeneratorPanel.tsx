import { useState } from "react";
import {
  configOf,
  configs,
  defaultParams,
  displacementCc,
  firingOrderText,
  type GeneratorParams,
  generateEngine,
  type Layout,
  type VehicleKind,
  vehicles,
} from "../sim/generator";
import { builtinImpulseResponses } from "../sim/sounds";
import { useApp } from "../store";
import { dimension, engineSize, fmt, mass, pipeLength, useUnits } from "../units";
import { ChoiceList, Icon, Section, Segmented, Select, Slider, TextField } from "./ui";

const LAYOUTS: [Layout, string][] = [
  ["inline", "Inline"],
  ["v", "V"],
  ["boxer", "Boxer"],
];

const STORAGE_KEY = "engine-sim-web:generator";

function loadParams(): GeneratorParams {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...defaultParams, ...JSON.parse(raw) } : defaultParams;
  } catch {
    return defaultParams;
  }
}

/** Builds an engine from a handful of intuitive parameters. */
export function GeneratorPanel() {
  const loadSpec = useApp((s) => s.loadSpec);
  const status = useApp((s) => s.status);
  const metric = useUnits((u) => u.metric);
  const [p, setP] = useState<GeneratorParams>(loadParams);
  const config = configOf(p.configId);
  const layout = config.layout;

  const update = (patch: Partial<GeneratorParams>) => setP((x) => ({ ...x, ...patch }));
  const pickConfig = (id: string) => {
    const c = configOf(id);
    update({
      configId: id,
      vAngle: c.vAngle ?? p.vAngle,
      exhaust: c.layout === "inline" ? "single" : "per-bank",
    });
  };

  const generate = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // ignore
    }
    void loadSpec(generateEngine(p), `generated:${Date.now()}`);
  };

  const disp = displacementCc(p);

  return (
    <div className="panel">
      <div className="actions">
        <button
          type="button"
          className="pill primary"
          onClick={generate}
          disabled={status === "off"}
        >
          <Icon name="play" size={16} />
          Generate and start this engine
        </button>
      </div>

      <Section title="Layout" icon="boxes">
        <Segmented
          value={layout}
          options={LAYOUTS}
          label="Layout"
          onChange={(l) => pickConfig(configs.find((c) => c.layout === l)?.id ?? p.configId)}
        />
        <ChoiceList
          label="Configuration"
          value={p.configId}
          options={configs
            .filter((c) => c.layout === layout)
            .map((c) => ({ value: c.id, title: c.label, description: c.note }))}
          onChange={pickConfig}
        />
        {layout === "v" && (
          <Slider
            icon="compass"
            label="Angle between banks"
            value={p.vAngle}
            min={15}
            max={120}
            step={1}
            unit="°"
            onChange={(vAngle) => update({ vAngle })}
          />
        )}
        <p className="hint">
          Firing order: <b>{firingOrderText(config)}</b>
          {layout !== "inline" && ` (cylinders 1–${config.cylinders / 2} on the left bank)`}
        </p>
      </Section>

      <Section title="Cylinders and pistons" icon="cylinder">
        <Slider
          icon="crosshair"
          label="Bore"
          {...dimension(
            {
              value: p.boreMm,
              min: 40,
              max: 140,
              step: 0.5,
              decimals: 1,
              unit: "mm",
              onChange: (boreMm) => update({ boreMm }),
            },
            null,
            metric,
            true,
          )}
        />
        <Slider
          icon="ruler"
          label="Stroke"
          {...dimension(
            {
              value: p.strokeMm,
              min: 30,
              max: 160,
              step: 0.5,
              decimals: 1,
              unit: "mm",
              onChange: (strokeMm) => update({ strokeMm }),
            },
            null,
            metric,
            true,
          )}
        />
        <Slider
          icon="spline"
          label="Rod / stroke ratio"
          value={p.rodRatio}
          min={1.4}
          max={2.2}
          step={0.01}
          decimals={2}
          onChange={(rodRatio) => update({ rodRatio })}
        />
        <Slider
          icon="layers"
          label="Compression ratio"
          value={p.compressionRatio}
          min={6}
          max={15}
          step={0.1}
          decimals={1}
          unit=":1"
          onChange={(compressionRatio) => update({ compressionRatio })}
        />
        <p className="hint">
          {config.cylinders} cylinders · <b>{fmt(disp / 1000, 2)} L</b> ({engineSize(disp, null)},{" "}
          {fmt(disp / config.cylinders, 0)} cc per cylinder)
        </p>
      </Section>

      <Section title="Cam and RPM" icon="gauge">
        <Slider
          icon="siren"
          label="Rev limiter"
          value={p.redlineRpm}
          min={2500}
          max={16000}
          step={100}
          unit="rpm"
          onChange={(redlineRpm) => update({ redlineRpm })}
        />
        <Slider
          icon="timer"
          label="Cam duration"
          value={p.camDurationDeg}
          min={180}
          max={290}
          step={1}
          unit="°"
          onChange={(camDurationDeg) => update({ camDurationDeg })}
        />
        <Slider
          icon="trendingUp"
          label="Valve lift"
          {...dimension(
            {
              value: p.camLiftMm,
              min: 5,
              max: 16,
              step: 0.1,
              decimals: 1,
              unit: "mm",
              onChange: (camLiftMm) => update({ camLiftMm }),
            },
            null,
            metric,
          )}
        />
        <Slider
          icon="orbit"
          label="Lobe separation"
          value={p.lobeSeparationDeg}
          min={100}
          max={120}
          step={0.5}
          decimals={1}
          unit="°"
          onChange={(lobeSeparationDeg) => update({ lobeSeparationDeg })}
        />
        <Slider
          icon="weight"
          label="Flywheel weight"
          {...mass(
            {
              value: p.flywheelKg,
              min: 1,
              max: 30,
              step: 0.5,
              decimals: 1,
              unit: "kg",
              onChange: (flywheelKg) => update({ flywheelKg }),
            },
            metric,
            { step: 0.5 },
          )}
        />
        <Slider
          icon="hourglass"
          label="Idle RPM"
          value={p.idle * 100}
          min={0}
          max={100}
          unit="%"
          onChange={(v) => update({ idle: v / 100 })}
        />
      </Section>

      <Section title="Exhaust and sound" icon="speaker">
        {layout !== "inline" && (
          <Segmented
            value={p.exhaust}
            options={[
              ["per-bank", "One per bank"],
              ["single", "Merged"],
            ]}
            onChange={(exhaust) => update({ exhaust })}
          />
        )}
        <Segmented
          value={p.header}
          options={[
            ["equal", "Equal headers"],
            ["unequal", "Unequal headers"],
          ]}
          onChange={(header) => update({ header })}
        />
        <Slider
          icon="ruler"
          label="Exhaust length"
          {...pipeLength(
            {
              value: p.exhaustLengthM,
              min: 0.3,
              max: 6,
              step: 0.05,
              decimals: 2,
              unit: "m",
              onChange: (exhaustLengthM) => update({ exhaustLengthM }),
            },
            metric,
          )}
        />
        <Select
          label="Timbre"
          value={p.impulseResponse}
          options={builtinImpulseResponses.map((ir) => ({
            value: ir.id,
            label: ir.name,
            description: ir.description,
          }))}
          onChange={(impulseResponse) => update({ impulseResponse })}
        />
      </Section>

      <Section title="Vehicle and name" icon="car">
        <Segmented
          value={p.vehicle}
          options={(Object.keys(vehicles) as VehicleKind[]).map((v) => [v, vehicles[v].label])}
          onChange={(vehicle) => update({ vehicle })}
        />
        <TextField label="Name" value={p.name} onChange={(name) => update({ name })} />
        <div className="row">
          <button type="button" className="pill" onClick={() => setP(defaultParams)}>
            <Icon name="reset" size={16} />
            Reset to defaults
          </button>
        </div>
      </Section>
    </div>
  );
}
