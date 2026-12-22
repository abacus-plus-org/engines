import { useEffect, useRef } from "react";
import {
  ACTIONS,
  type ActionId,
  amountOf,
  isOn,
  type PadSettings,
  settingsFor,
  stickOf,
  usePadSettings,
} from "../input/actions";
import { useDirect, watchDirect } from "../input/dualshock";
import {
  Btn,
  isDown,
  isTestingVibration,
  type PadInput,
  pollGamepad,
  stopVibration,
  useGamepadInfo,
  vibrate,
} from "../input/gamepad";
import { EngineRumble, motorLevel, type Rumble } from "../input/rumble";
import { catalog } from "../mr/catalog";
import { useApp } from "../store";

/** Fired while the view stick is moved; the 3D view turns with it. */
export const ROTATE_EVENT = "gamepad-rotate";
export type RotateDetail = { x: number; y: number };

const SLOW_MOTION = 0.1;
/** The direct link takes about 30 updates a second, so separate beats and quick revs come through. */
const RUMBLE_EVERY_DIRECT_MS = 33;
/** Browser effects sent closer together than this can cancel out before the motors move. */
const RUMBLE_EVERY_MS = 50;
/** Each command lasts until well after the next refresh, so steady vibration never gaps. */
const RUMBLE_MS = 400;
const RUMBLE_REFRESH_MS = 200;
/** Smaller changes than this can't be felt, so they aren't sent. */
const RUMBLE_CHANGE = 0.03;

/** Actions pressed right now. */
function activeActions({ bindings }: PadSettings, input: PadInput): Set<ActionId> {
  const active = new Set(ACTIONS.filter((a) => isOn(bindings[a.id], input)).map((a) => a.id));
  // The PlayStation touchpad also picks the next engine unless it was given another job.
  const touchpadFree = !Object.values(bindings).some(
    (b) => b?.type === "button" && b.button === Btn.touchpad,
  );
  if (touchpadFree && isDown(input, Btn.touchpad)) active.add("nextEngine");
  return active;
}

/** Drives the engine with a game controller. Reads it every frame. */
export function useGamepad({ onNextView }: { onNextView: () => void }) {
  const nextView = useRef(onNextView);
  nextView.current = onNextView;

  useEffect(() => {
    let frame = 0;
    let held = new Set<ActionId>();
    let throttle = 0;
    let clutch = 0;
    let cranking = false;
    let slow = false;
    let driving = false;
    let lastFrame = 0;
    let lastRumble = 0;
    let sent: Rumble = { low: 0, high: 0 };
    let total: Rumble = { low: 0, high: 0 };
    let frames = 0;
    const engine = new EngineRumble();

    const shift = (by: number) => {
      const { controls, info, setControls } = useApp.getState();
      const top = (info?.gears ?? 1) - 1;
      setControls({ gear: Math.min(top, Math.max(-1, controls.gear + by)) });
    };

    const changeEngine = (by: number) => {
      const { sourceId, selectSource } = useApp.getState();
      const at = catalog.findIndex((e) => e.id === sourceId);
      const from = at < 0 && by < 0 ? 0 : at;
      void selectSource(catalog[(from + by + catalog.length) % catalog.length].id);
    };

    const drive = (input: PadInput, settings: PadSettings) => {
      const app = useApp.getState();
      const { controls, setControls } = app;
      const { bindings } = settings;
      const active = activeActions(settings, input);
      const pressed = (id: ActionId) => active.has(id) && !held.has(id);

      if (pressed("start")) void app.power();

      // Only write what moved, so the slider and keyboard keep working.
      const gas = amountOf(bindings.throttle, input) ** settings.throttleCurve;
      if (gas !== throttle) {
        throttle = gas;
        setControls({ throttle });
      }
      const pedal = amountOf(bindings.clutch, input);
      if (pedal !== clutch) {
        clutch = pedal;
        setControls({ clutch: 1 - clutch });
      }
      if (active.has("starter") !== cranking) {
        cranking = !cranking;
        setControls({ starter: cranking });
      }
      if (active.has("slowMotion") !== slow) {
        slow = !slow;
        setControls({ simulationSpeed: slow ? SLOW_MOTION : 1 });
      }

      if (pressed("ignition")) setControls({ ignition: !controls.ignition });
      if (pressed("shiftUp")) shift(1);
      if (pressed("shiftDown")) shift(-1);
      if (pressed("neutral")) setControls({ gear: -1 });
      if (pressed("dyno")) setControls({ dyno: { enabled: !controls.dyno.enabled } });
      if (pressed("dynoHold")) setControls({ dyno: { hold: !controls.dyno.hold } });
      if (pressed("nextView")) nextView.current();
      if (pressed("previousEngine")) changeEngine(-1);
      if (pressed("nextEngine")) changeEngine(1);
      held = active;

      const { x, y } = stickOf(bindings.view, input, settings.deadZone);
      if (x || y) {
        const detail: RotateDetail = { x, y: settings.invertView ? -y : y };
        window.dispatchEvent(new CustomEvent(ROTATE_EVENT, { detail }));
      }
    };

    /** Unplugging or testing must not leave the starter cranking or the throttle open. */
    const release = () => {
      const { setControls } = useApp.getState();
      if (cranking) setControls({ starter: false });
      if (throttle > 0) setControls({ throttle: 0 });
      if (clutch > 0) setControls({ clutch: 1 });
      if (slow) setControls({ simulationSpeed: 1 });
      throttle = 0;
      clutch = 0;
      cranking = false;
      slow = false;
    };

    /** Passes the engine's own vibration on to the controller. */
    const rumble = (strength: number) => {
      const { client, spec, status, controls } = useApp.getState();
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      const state = status === "running" ? client?.latest : null;
      if (state && strength > 0) {
        const r = engine.step(state, spec, controls.simulationSpeed, dt);
        total.low += r.low;
        total.high += r.high;
      }
      frames++;
      const every = useDirect.getState().connected ? RUMBLE_EVERY_DIRECT_MS : RUMBLE_EVERY_MS;
      // Half a frame early is close enough; waiting for the next would halve the rate.
      if (now - lastRumble < every - 8 || isTestingVibration()) return;
      const next = {
        low: motorLevel((total.low / frames) * strength),
        high: motorLevel((total.high / frames) * strength),
      };
      total = { low: 0, high: 0 };
      frames = 0;
      const resting = next.low === 0 && next.high === 0;
      const wasResting = sent.low === 0 && sent.high === 0;
      const change = Math.max(Math.abs(next.low - sent.low), Math.abs(next.high - sent.high));
      const stale = !resting && now - lastRumble > RUMBLE_REFRESH_MS;
      if (resting ? wasResting : change < RUMBLE_CHANGE && !stale) return;
      lastRumble = now;
      sent = next;
      if (resting) stopVibration();
      else vibrate(next, RUMBLE_MS);
    };

    const loop = () => {
      const input = pollGamepad();
      const { pad, testing } = useGamepadInfo.getState();
      const settings = pad && settingsFor(usePadSettings.getState().saved, pad.key);
      if (settings && (pad.canVibrate || useDirect.getState().connected))
        rumble(settings.vibration);
      if (input && settings && !testing) {
        if (!driving) {
          // Buttons already down when driving (re)starts shouldn't trigger anything.
          held = activeActions(settings, input);
          held.delete("start");
        }
        driving = true;
        drive(input, settings);
      } else {
        if (driving) release();
        driving = false;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const unwatchDirect = watchDirect();
    return () => {
      cancelAnimationFrame(frame);
      release();
      stopVibration();
      unwatchDirect();
    };
  }, []);
}
