import { create } from "zustand";
import { needsDirect } from "./dualshock";
import { Btn, buttonLabel, type PadInfo, type PadInput } from "./gamepad";

// ---------------------------------------------------------------------------
// Actions and what triggers them
// ---------------------------------------------------------------------------

export type ActionId =
  | "throttle"
  | "clutch"
  | "ignition"
  | "starter"
  | "shiftUp"
  | "shiftDown"
  | "neutral"
  | "view"
  | "nextView"
  | "slowMotion"
  | "dyno"
  | "dynoHold"
  | "previousEngine"
  | "nextEngine"
  | "start";

export const ACTIONS: { id: ActionId; label: string }[] = [
  { id: "throttle", label: "Throttle" },
  { id: "clutch", label: "Clutch" },
  { id: "ignition", label: "Ignition" },
  { id: "starter", label: "Starter (hold)" },
  { id: "shiftUp", label: "Shift up" },
  { id: "shiftDown", label: "Shift down" },
  { id: "neutral", label: "Neutral" },
  { id: "view", label: "Turn the view" },
  { id: "nextView", label: "Next camera" },
  { id: "slowMotion", label: "Slow motion (hold)" },
  { id: "dyno", label: "Dyno on / off" },
  { id: "dynoHold", label: "Dyno: hold RPM" },
  { id: "previousEngine", label: "Previous engine" },
  { id: "nextEngine", label: "Next engine" },
  { id: "start", label: "Start the app" },
];

export const actionLabel = (id: ActionId) => ACTIONS.find((a) => a.id === id)?.label ?? id;

export type Binding =
  | { type: "button"; button: number }
  /** One direction of an axis. `rest` is where it sits untouched: 0 for sticks, ±1 for triggers. */
  | { type: "axis"; axis: number; direction: 1 | -1; rest: number }
  /** A whole stick, for turning the view. */
  | { type: "stick"; side: "left" | "right" };

export type Bindings = Record<ActionId, Binding | null>;

const button = (b: number): Binding => ({ type: "button", button: b });

const DEFAULT_BINDINGS: Bindings = {
  throttle: button(Btn.r2),
  clutch: button(Btn.l2),
  ignition: button(Btn.l1),
  starter: button(Btn.r1),
  shiftUp: { type: "axis", axis: 3, direction: -1, rest: 0 },
  shiftDown: { type: "axis", axis: 3, direction: 1, rest: 0 },
  neutral: button(Btn.r3),
  view: { type: "stick", side: "left" },
  nextView: button(Btn.north),
  slowMotion: button(Btn.west),
  dyno: button(Btn.south),
  dynoHold: button(Btn.east),
  previousEngine: button(Btn.up),
  nextEngine: button(Btn.down),
  start: button(Btn.start),
};

// ---------------------------------------------------------------------------
// Per-controller settings
// ---------------------------------------------------------------------------

export type PadSettings = {
  bindings: Bindings;
  /** Stick movement ignored around the centre, 0–1. */
  deadZone: number;
  /** Throttle curve exponent: above 1 is gentler at the start, below 1 is sharper. */
  throttleCurve: number;
  invertView: boolean;
  /** Engine vibration felt in the controller, 0 (off) to 1. */
  vibration: number;
};

export const DEFAULT_VIBRATION = 0.7;

const DEFAULTS: PadSettings = {
  bindings: DEFAULT_BINDINGS,
  deadZone: 0.1,
  throttleCurve: 1,
  invertView: false,
  vibration: DEFAULT_VIBRATION,
};

const STORAGE_KEY = "engine-sim-web:controllers";
type Saved = Record<string, Partial<PadSettings>>;

function load(): Saved {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Saved | null) ?? {};
  } catch {
    return {};
  }
}

type SettingsState = {
  saved: Saved;
  update: (key: string, patch: Partial<PadSettings>) => void;
  reset: (key: string) => void;
};

export const usePadSettings = create<SettingsState>((set, get) => {
  const store = (saved: Saved) => {
    set({ saved });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // storage unavailable – settings just won't persist
    }
  };
  return {
    saved: load(),
    update: (key, patch) => {
      const { saved } = get();
      store({ ...saved, [key]: { ...saved[key], ...patch } });
    },
    reset: (key) => {
      const { [key]: _, ...rest } = get().saved;
      store(rest);
    },
  };
});

/** Saved settings with any gaps filled from the defaults. */
export function settingsFor(saved: Saved, key: string): PadSettings {
  const own = saved[key];
  // Off until chosen where the browser's own vibration can cut out the buttons.
  const defaults = needsDirect(key) ? { ...DEFAULTS, vibration: 0 } : DEFAULTS;
  if (!own) return defaults;
  return { ...defaults, ...own, bindings: { ...DEFAULT_BINDINGS, ...own.bindings } };
}

const sameBinding = (a: Binding | null, b: Binding | null) => {
  if (a?.type === "button") return b?.type === "button" && a.button === b.button;
  if (a?.type === "stick") return b?.type === "stick" && a.side === b.side;
  if (a?.type === "axis")
    return b?.type === "axis" && a.axis === b.axis && a.direction === b.direction;
  return false;
};

/** Assigns a control. If another action had it, the two swap so neither is lost. */
export function assign(
  bindings: Bindings,
  id: ActionId,
  binding: Binding | null,
): { bindings: Bindings; swapped: ActionId | null } {
  const next = { ...bindings, [id]: binding };
  const other = ACTIONS.find((a) => a.id !== id && sameBinding(bindings[a.id], binding));
  if (!other) return { bindings: next, swapped: null };
  next[other.id] = bindings[id];
  return { bindings: next, swapped: other.id };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const PRESSED = 0.5;
const STICK_PRESSED = 0.6;
/** Ignores resting noise so a connected controller never fights the on-screen controls. */
const settle = (v: number) => (v < 0.02 ? 0 : v > 0.98 ? 1 : v);

/** How far a control is pressed, 0–1. */
export function amountOf(binding: Binding | null, input: PadInput): number {
  if (binding?.type === "button") return settle(input.buttons[binding.button] ?? 0);
  if (binding?.type === "axis") {
    const { axis, direction, rest } = binding;
    const travel = ((input.axes[axis] ?? rest) - rest) * direction;
    return settle(travel / (1 - rest * direction));
  }
  return 0;
}

export const isOn = (binding: Binding | null, input: PadInput) =>
  amountOf(binding, input) > (binding?.type === "axis" ? STICK_PRESSED : PRESSED);

/** Stick position with the dead zone removed, so movement starts smoothly at its edge. */
export function stickOf(binding: Binding | null, input: PadInput, deadZone: number) {
  if (binding?.type !== "stick") return { x: 0, y: 0 };
  const at = binding.side === "left" ? 0 : 2;
  const x = input.axes[at] ?? 0;
  const y = input.axes[at + 1] ?? 0;
  const length = Math.hypot(x, y);
  if (length <= deadZone) return { x: 0, y: 0 };
  const scale = (Math.min(1, length) - deadZone) / (1 - deadZone) / length;
  return { x: x * scale, y: y * scale };
}

/** Finds the control the user just used, compared with how the controller was resting. */
export function capture(id: ActionId, rest: PadInput, now: PadInput): Binding | null {
  if (id !== "view") {
    const pressed = now.buttons.findIndex((v, i) => v > PRESSED && (rest.buttons[i] ?? 0) < 0.3);
    if (pressed >= 0) return button(pressed);
  }
  for (let axis = 0; axis < now.axes.length; axis++) {
    const from = rest.axes[axis] ?? 0;
    const moved = now.axes[axis] - from;
    if (Math.abs(moved) < STICK_PRESSED) continue;
    if (id === "view") {
      if (axis < 4) return { type: "stick", side: axis < 2 ? "left" : "right" };
      continue;
    }
    const resting = Math.abs(from) > 0.8 ? Math.sign(from) : 0;
    return { type: "axis", axis, direction: moved > 0 ? 1 : -1, rest: resting };
  }
  return null;
}

export function bindingLabel(binding: Binding | null, pad: PadInfo): string {
  if (!binding) return "Not set";
  if (binding.type === "button") return buttonLabel(binding.button, pad.family);
  if (binding.type === "stick") return binding.side === "left" ? "Left stick" : "Right stick";
  const { axis, direction } = binding;
  if (axis > 3 || !pad.recognised) return `Axis ${axis + 1} ${direction > 0 ? "+" : "−"}`;
  const arrow = axis % 2 === 0 ? (direction > 0 ? "→" : "←") : direction > 0 ? "↓" : "↑";
  return `${axis < 2 ? "Left" : "Right"} stick ${arrow}`;
}
