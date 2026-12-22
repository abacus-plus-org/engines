import { create } from "zustand";
import type { EngineSpec } from "./sim/spec";

// ---------------------------------------------------------------------------
// US / metric preference
// ---------------------------------------------------------------------------

const UNITS_KEY = "engine-sim-web:units";

function savedMetric(): boolean {
  try {
    return JSON.parse(localStorage.getItem(UNITS_KEY) ?? '"us"') === "metric";
  } catch {
    return false;
  }
}

/** Defaults to US units. Engine data is always metric; only display and input change. */
export const useUnits = create<{ metric: boolean; setMetric: (metric: boolean) => void }>(
  (set) => ({
    metric: savedMetric(),
    setMetric: (metric) => {
      try {
        localStorage.setItem(UNITS_KEY, JSON.stringify(metric ? "metric" : "us"));
      } catch {
        // storage unavailable – the choice just won't persist
      }
      set({ metric });
    },
  }),
);

// ---------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------

const LB_FT_PER_NM = 0.7375621493;
const LB_PER_KG = 2.2046226218;
const MM_PER_IN = 25.4;
const IN_PER_M = 39.3700787402;
const LB_FT2_PER_KG_M2 = 23.7303604;
const CC_PER_CU_IN = 16.387064;
const ATM_PA = 101325;

/** Watts to PS (metric horsepower) or mechanical hp. */
export const power = (watts: number, metric: boolean) => watts / (metric ? 735.49875 : 745.699872);
export const powerUnit = (metric: boolean) => (metric ? "PS" : "hp");

export const torque = (nm: number, metric: boolean) => (metric ? nm : nm * LB_FT_PER_NM);
export const torqueUnit = (metric: boolean) => (metric ? "N·m" : "lb-ft");

/** Metres per second to km/h or mph. */
export const speed = (ms: number, metric: boolean) => ms * (metric ? 3.6 : 2.2369362921);
export const speedUnit = (metric: boolean) => (metric ? "km/h" : "mph");

/** Absolute manifold pressure (Pa) to vacuum below atmosphere, formatted. */
export function vacuum(absolutePa: number, metric: boolean): string {
  const pa = Math.max(0, ATM_PA - absolutePa);
  return metric ? fmt(pa / 1000, 0) : fmt(pa / 3386.389, 1);
}
export const vacuumUnit = (metric: boolean) => (metric ? "kPa" : "inHg");

// ---------------------------------------------------------------------------
// Editable fields
// ---------------------------------------------------------------------------

type Spec = Pick<EngineSpec, "lengthUnits"> | null;

type FieldProps = {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  log?: boolean;
  unit?: string;
  decimals?: number;
  /** The same value in the other system, shown beside or below the field. */
  alt?: string;
  onChange: (value: number) => void;
};

type Bounds = { min: number; max: number };
/** Sliders always have limits; number boxes may not. */
type Result<P> = FieldProps & (P extends Bounds ? Bounds : unknown);

type Overrides = Partial<Omit<FieldProps, "value" | "onChange">>;

/** Shows a metric field in another unit; edits are converted back to metric. */
function convert<P extends FieldProps>(p: P, factor: number, o: Overrides): Result<P> {
  const bound = (v: number | undefined) => {
    if (v === undefined) return v;
    return o.log || !o.step ? v * factor : Math.round((v * factor) / o.step) * o.step;
  };
  return {
    ...p,
    value: p.value * factor,
    min: bound(p.min),
    max: bound(p.max),
    ...o,
    onChange: (v: number) => p.onChange(v / factor),
  } as Result<P>;
}

/** Engines without a known maker (generated, imported) are shown in inches. */
const usesInches = (spec: Spec) => spec?.lengthUnits !== "mm";

/**
 * Bore, stroke, rod and valve lift follow the engine maker's own units.
 * `both` adds the other unit, for sizes that makers publish in both.
 */
export function dimension<P extends FieldProps>(
  p: P,
  spec: Spec,
  metric: boolean,
  both = false,
): Result<P> {
  const inches = usesInches(spec);
  if (inches && !metric) {
    return convert(p, 1 / MM_PER_IN, {
      unit: "in",
      step: 0.005,
      decimals: 3,
      alt: both ? `${fmt(p.value, 1)} mm` : undefined,
    });
  }
  return {
    ...p,
    alt: inches && both ? `${fmt(p.value / MM_PER_IN, 3)} in` : undefined,
  } as unknown as Result<P>;
}

export const mass = <P extends FieldProps>(p: P, metric: boolean, o: Overrides): Result<P> =>
  metric ? (p as unknown as Result<P>) : convert(p, LB_PER_KG, { unit: "lb", ...o });

export const torqueField = <P extends FieldProps>(p: P, metric: boolean): Result<P> =>
  metric ? (p as unknown as Result<P>) : convert(p, LB_FT_PER_NM, { unit: "lb-ft", step: 1 });

export const inertia = <P extends FieldProps>(p: P, metric: boolean): Result<P> =>
  metric
    ? (p as unknown as Result<P>)
    : convert(p, LB_FT2_PER_KG_M2, { unit: "lb-ft²", log: true, decimals: 2 });

export const pipeLength = <P extends FieldProps>(p: P, metric: boolean): Result<P> =>
  metric ? (p as unknown as Result<P>) : convert(p, IN_PER_M, { unit: "in", step: 1, decimals: 0 });

export const tireRadius = <P extends FieldProps>(p: P, metric: boolean): Result<P> =>
  metric
    ? (p as unknown as Result<P>)
    : convert(p, 1 / MM_PER_IN, { unit: "in", step: 0.1, decimals: 1 });

/** Engine size as its maker would quote it next to litres: cc or cubic inches. */
export const engineSize = (cc: number, spec: Spec) =>
  usesInches(spec) ? `${fmt(cc / CC_PER_CU_IN, 0)} cu in` : `${fmt(cc, 0)} cc`;

/** Short size for the engine picker, e.g. "8 cyl · 5.3 L (325 cu in)". */
export const engineSummary = (cylinders: number, cc: number, spec: Spec) =>
  usesInches(spec)
    ? `${cylinders} cyl · ${fmt(cc / 1000, 1)} L (${engineSize(cc, spec)})`
    : `${cylinders} cylinders · ${fmt(cc / 1000, 1)} L`;

// ---------------------------------------------------------------------------
// Number formatting
// ---------------------------------------------------------------------------

const formatters = new Map<number, Intl.NumberFormat>();

/** Number formatting with a fixed number of decimals. */
export function fmt(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "–";
  let f = formatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(decimals, f);
  }
  return f.format(value);
}
