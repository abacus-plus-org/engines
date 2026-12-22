import { create } from "zustand";
import { directKey, directOnly, directReading, needsDirect, rumbleDirect } from "./dualshock";

/** Standard button order; browsers use it for controllers they recognise. */
export const Btn = {
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  select: 8,
  start: 9,
  l3: 10,
  r3: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
  home: 16,
  touchpad: 17,
} as const;

export type PadInput = {
  /** 0–1 per button, in the standard order. */
  buttons: number[];
  /** -1 to 1 per axis: left X, left Y, right X, right Y, then any extras. */
  axes: number[];
};

type Family = "playstation" | "xbox" | "nintendo" | "generic";

export type PadInfo = {
  /** Identifies the controller model, so each keeps its own settings. */
  key: string;
  name: string;
  family: Family;
  /** False when the browser doesn't know the layout, so buttons may be swapped. */
  recognised: boolean;
  canVibrate: boolean;
};

type GamepadState = {
  pad: PadInfo | null;
  /** While testing, the controller lights up the menu but doesn't drive the engine. */
  testing: boolean;
  setTesting: (testing: boolean) => void;
};

export const useGamepadInfo = create<GamepadState>((set) => ({
  pad: null,
  testing: false,
  setTesting: (testing) => set({ testing }),
}));

export const gamepadsSupported = () => typeof navigator.getGamepads === "function";

// ---------------------------------------------------------------------------
// Names and button labels
// ---------------------------------------------------------------------------

function describe(pad: Gamepad): PadInfo {
  const id = pad.id;
  const family: Family = /054c|playstation|dualsense|dualshock|^wireless controller/i.test(id)
    ? "playstation"
    : /045e|xbox|xinput/i.test(id)
      ? "xbox"
      : /057e|nintendo|joy-con|pro controller/i.test(id)
        ? "nintendo"
        : "generic";
  // Chrome: "Name (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)"; Firefox: "054c-0ce6-Name".
  const ids =
    /Vendor: (\w+) Product: (\w+)/i.exec(id) ?? /^([0-9a-f]{3,4})-([0-9a-f]{3,4})-/i.exec(id);
  const model = ids ? `${ids[1]}-${ids[2]}`.toLowerCase().padStart(9, "0") : id;
  const name =
    KNOWN_NAMES[model] ??
    id
      .replace(/\s*\((?:STANDARD GAMEPAD|Vendor:).*$/i, "")
      .replace(/^[0-9a-f]{3,4}-[0-9a-f]{3,4}-/i, "")
      .trim();
  const recognised = pad.mapping === "standard";
  return {
    key: recognised ? model : `${model}:raw`,
    name: name || "Controller",
    family,
    recognised,
    canVibrate: typeof pad.vibrationActuator?.playEffect === "function",
  };
}

/** Sony pads just call themselves "Wireless Controller". */
const KNOWN_NAMES: Record<string, string> = {
  "054c-05c4": "PS4 controller",
  "054c-09cc": "PS4 controller",
  "054c-0ce6": "PS5 controller",
  "054c-0df2": "PS5 Edge controller",
};

type Labels = Partial<Record<keyof typeof Btn, string>>;

const SHARED_LABELS: Labels = {
  up: "D-pad ↑",
  down: "D-pad ↓",
  left: "D-pad ←",
  right: "D-pad →",
  home: "Home",
  touchpad: "Touchpad",
};

const LABELS: Record<Family, Labels> = {
  playstation: {
    south: "✕",
    east: "○",
    west: "□",
    north: "△",
    l1: "L1",
    r1: "R1",
    l2: "L2",
    r2: "R2",
    select: "Share",
    start: "Options",
    l3: "L3",
    r3: "R3",
    home: "PS",
  },
  xbox: {
    south: "A",
    east: "B",
    west: "X",
    north: "Y",
    l1: "LB",
    r1: "RB",
    l2: "LT",
    r2: "RT",
    select: "View",
    start: "Menu",
    l3: "LS",
    r3: "RS",
    home: "Xbox",
  },
  nintendo: {
    south: "B",
    east: "A",
    west: "Y",
    north: "X",
    l1: "L",
    r1: "R",
    l2: "ZL",
    r2: "ZR",
    select: "−",
    start: "+",
    l3: "L stick",
    r3: "R stick",
  },
  generic: {
    south: "A",
    east: "B",
    west: "X",
    north: "Y",
    l1: "L1",
    r1: "R1",
    l2: "L2",
    r2: "R2",
    select: "Select",
    start: "Start",
    l3: "L3",
    r3: "R3",
  },
};

const BUTTON_NAMES = Object.fromEntries(
  Object.entries(Btn).map(([name, index]) => [index, name as keyof typeof Btn]),
);

export function buttonLabel(button: number, family: Family): string {
  const name = BUTTON_NAMES[button];
  return (name && (LABELS[family][name] ?? SHARED_LABELS[name])) ?? `Button ${button + 1}`;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const PRESSED = 0.5;
/** Frames an axis must rest at -1 before it counts as a trigger (about a second). */
const REST_FRAMES = 60;

let activeIndex = -1;
let activeId = "";
/** Reading a PS4 controller over its direct link rather than through the browser. */
let direct = false;
let latest: PadInput | null = null;
/** Unrecognised pads may report triggers as axes that rest at -1. */
const restFrames = new Map<number, number>();

/** Most recent reading, for display. */
export const latestInput = () => latest;

export const isDown = (input: PadInput, button: number) => (input.buttons[button] ?? 0) > PRESSED;

const anyPressed = (input: PadInput) => input.buttons.some((b) => b > PRESSED);

function pickPad(linked: PadInput | null): Gamepad | null {
  const pads = (navigator.getGamepads?.() ?? []).filter(
    // The browser's copy of a directly linked controller may be stuck, so ignore it.
    (p): p is Gamepad => !!p?.connected && !(linked && needsDirect(describe(p).key)),
  );
  const current = pads.find((p) => p.index === activeIndex);
  // The controller used last wins, so idle devices never block a real one.
  const pressed = pads.find((p) => p !== current && p.buttons.some((b) => b.pressed));
  const idle = !current?.buttons.some((b) => b.pressed);
  return (idle ? pressed : null) ?? current ?? pads[0] ?? null;
}

/** Reads the controller in use. Call once per frame. */
export function pollGamepad(): PadInput | null {
  const linked = directReading();
  const pad = pickPad(linked);
  if (linked) {
    const otherPressed = !!pad?.buttons.some((b) => b.pressed);
    const useLinked = !pad || anyPressed(linked) || (direct && !otherPressed);
    if (useLinked || (activeIndex === -1 && !otherPressed)) {
      const key = directKey();
      if (!direct || useGamepadInfo.getState().pad?.key !== key) {
        useGamepadInfo.setState({
          pad: {
            key,
            name: KNOWN_NAMES[key],
            family: "playstation",
            recognised: true,
            canVibrate: true,
          },
        });
      }
      direct = true;
      activeIndex = -1;
      latest = linked;
      return latest;
    }
  }
  if (!pad) {
    if (activeIndex !== -1 || direct) useGamepadInfo.setState({ pad: null });
    direct = false;
    activeIndex = -1;
    latest = null;
    restFrames.clear();
    return null;
  }
  if (pad.index !== activeIndex || pad.id !== activeId || !useGamepadInfo.getState().pad) {
    direct = false;
    activeIndex = pad.index;
    activeId = pad.id;
    restFrames.clear();
    useGamepadInfo.setState({ pad: describe(pad) });
  }

  const buttons = pad.buttons.map((b) => Math.max(b.value, b.pressed ? 1 : 0));
  // Analog triggers can report "pressed" early; trust their position instead.
  for (const i of [Btn.l2, Btn.r2]) buttons[i] = pad.buttons[i]?.value ?? 0;
  if (pad.mapping !== "standard") {
    for (const axis of [4, 5]) {
      const v = pad.axes[axis];
      if (v === undefined) continue;
      const rested = restFrames.get(axis) ?? 0;
      if (rested < REST_FRAMES) restFrames.set(axis, v < -0.9 ? rested + 1 : 0);
      else buttons[Btn.r2] = Math.max(buttons[Btn.r2], (v + 1) / 2);
    }
  }
  latest = { buttons, axes: [...pad.axes] };
  return latest;
}

const activePad = () =>
  (navigator.getGamepads?.() ?? []).find((p) => p?.index === activeIndex) ?? null;

/** Vibrates over the direct link, if that is the controller in use. */
function rumbleLinked(rumble: { low: number; high: number }, ms: number): boolean {
  const key = useGamepadInfo.getState().pad?.key;
  return key !== undefined && needsDirect(key) && rumbleDirect(rumble, ms);
}

/** Sets the controller's two motors (0–1) for a moment, where supported. */
export function vibrate({ low, high }: { low: number; high: number }, ms: number) {
  if (rumbleLinked({ low, high }, ms)) return;
  if (directOnly(useGamepadInfo.getState().pad?.key)) return;
  void activePad()
    ?.vibrationActuator?.playEffect("dual-rumble", {
      duration: ms,
      strongMagnitude: low,
      weakMagnitude: high,
    })
    .catch(() => {});
}

/** A silent effect replaces the one playing; reset() can hold up the next command. */
export const stopVibration = () => vibrate({ low: 0, high: 0 }, 1);

const TEST_MS = 1000;
let testingUntil = 0;

/** True while the test buzz plays, so the engine doesn't cut it short. */
export const isTestingVibration = () => performance.now() < testingUntil;

/** One long buzz at the given level (0–1). Resolves to whether the browser says it played. */
export async function testVibration(level: number): Promise<boolean> {
  testingUntil = performance.now() + TEST_MS + 100;
  if (rumbleLinked({ low: level, high: level }, TEST_MS)) {
    await new Promise((done) => setTimeout(done, TEST_MS));
    return true;
  }
  if (directOnly(useGamepadInfo.getState().pad?.key)) return false;
  const actuator = activePad()?.vibrationActuator;
  if (!actuator) return false;
  try {
    const result = await actuator.playEffect("dual-rumble", {
      duration: TEST_MS,
      strongMagnitude: level,
      weakMagnitude: level,
    });
    return result === "complete";
  } catch {
    return false;
  }
}
