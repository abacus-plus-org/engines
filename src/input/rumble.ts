import { CYLINDER_STRIDE, Cyl, type EngineState } from "../sim/protocol";
import type { EngineSpec } from "../sim/spec";

/** Motor strengths, 0–1: `low` is the heavy motor, `high` the light one. */
export type Rumble = { low: number; high: number };

/** Below this the motors rest. */
const RUMBLE_MIN = 0.01;
/** Controller motors don't start turning below roughly this level. */
const MOTOR_START = 0.2;

/** Turns a wanted strength into one the motors can actually play. */
export const motorLevel = (v: number) => (v < RUMBLE_MIN ? 0 : MOTOR_START + (1 - MOTOR_START) * v);

const ATM = 101325;
/** How long one firing pulse lingers, in seconds. About what a controller motor can follow. */
const PULSE_S = 0.045;
/** How quickly "is it burning?" follows ignition cuts, so the rev limiter can be felt. */
const BURN_S = 0.05;

/** Firings a second that can still be felt one by one, and where they have fully blended. */
const SEPARATE_BEATS = 14;
const BLENDED_BEATS = 30;

/** Gas this hot (K) means a cylinder has just fired. */
const BURNING_K = 1500;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Many small cylinders cancel each other's shake; a few big ones don't. */
function roughness(spec: EngineSpec): number {
  const bore = spec.banks[0].boreMm / 10;
  const stroke = (spec.crankshafts[0].throwMm * 2) / 10;
  const cylinderCc = (Math.PI / 4) * bore * bore * stroke;
  const count = spec.banks.reduce((n, b) => n + b.cylinders.length, 0);
  const size = Math.min(1.3, Math.max(0.6, Math.sqrt(cylinderCc / 500)));
  return size * Math.min(1.2, Math.max(0.6, 1.25 - count * 0.055));
}

/**
 * Turns the running engine into controller vibration. Each cylinder adds a pulse
 * when it fires: at low rpm they are felt one by one (a V-twin limps, a big single
 * thumps), and at high rpm they blend into a buzz that grows with load.
 */
export class EngineRumble {
  private phase = 0;
  private pulse = 0;
  private burning = 0;
  /** Height of recent pulses. */
  private peak = 0;
  /** 1 when beats are slow enough to feel one by one, 0 once they blend. */
  private beats = 0;

  step(state: EngineState, spec: EngineSpec, speed: number, dt: number): Rumble {
    const fired = this.anyHot(state) ? 1 : 0;
    // Attack at once, fade over BURN_S: brief gaps between firings don't count as a cut.
    const gap = Math.max(BURN_S, 60 / Math.max(300, state.rpm) / Math.max(0.05, speed));
    this.burning = Math.max(fired, this.burning * Math.exp(-dt / gap));
    this.pulse *= Math.exp(-dt / PULSE_S);
    this.peak *= Math.exp(-dt / 0.4);

    if (state.rpm < 30) return this.output(state, spec);

    const load = clamp01(state.manifoldPressure / ATM);
    const firing = this.burning * (0.18 + 0.82 * load);
    const cranking = state.starter ? 0.45 : 0.06;
    const strength = Math.max(firing, cranking * (1 - this.burning)) * roughness(spec);

    // One pulse per cylinder over the 720° cycle, at the engine's real firing angles.
    const turned = state.rpm * 6 * speed * dt;
    const order = spec.ignition.firingOrder;
    const perSecond = (order.length * state.rpm * speed) / 120;
    const each = strength / Math.max(1, perSecond * PULSE_S);
    for (const { angleDeg } of order) {
      const ahead = (((angleDeg - this.phase) % 720) + 720) % 720;
      if (ahead < turned) this.pulse += each * (1 + Math.floor((turned - ahead) / 720));
    }
    this.phase = (this.phase + turned) % 720;
    this.peak = Math.max(this.peak, this.pulse);
    this.beats = 1 - ease(SEPARATE_BEATS, BLENDED_BEATS, perSecond);
    return this.output(state, spec);
  }

  private anyHot(state: EngineState) {
    for (let i = Cyl.temperature; i < state.cylinders.length; i += CYLINDER_STRIDE) {
      if (state.cylinders[i] > BURNING_K) return true;
    }
    return false;
  }

  /** Low revs shake the heavy motor; the light one takes over towards the redline. */
  private output({ rpm }: EngineState, spec: EngineSpec): Rumble {
    const buzz = ease(1500, spec.redlineRpm, rpm);
    // Kick harder at each slow beat and rest between them, so the motors have time to stop.
    const thump = this.peak > 0 ? 1.4 * this.peak * ease(0.3, 0.9, this.pulse / this.peak) : 0;
    const shake = this.pulse + (thump - this.pulse) * this.beats;
    return {
      low: clamp01(shake * (1 - 0.55 * buzz)),
      high: clamp01(shake * (0.1 + 0.9 * buzz)),
    };
  }
}
