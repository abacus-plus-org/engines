import { useEffect, useRef, useState } from "react";
import { KEY_HELP } from "../hooks/useKeyboard";
import { useAnimationFrame } from "../hooks/useTelemetry";
import {
  ACTIONS,
  type ActionId,
  actionLabel,
  amountOf,
  assign,
  type Binding,
  bindingLabel,
  capture,
  DEFAULT_VIBRATION,
  isOn,
  settingsFor,
  stickOf,
  usePadSettings,
} from "../input/actions";
import { connectDirect, directSupported, needsDirect, useDirect } from "../input/dualshock";
import {
  Btn,
  buttonLabel,
  gamepadsSupported,
  isDown,
  latestInput,
  type PadInfo,
  type PadInput,
  testVibration,
  useGamepadInfo,
} from "../input/gamepad";
import { motorLevel } from "../input/rumble";
import { Icon, Segmented, Slider, SwitchRow, usePopover } from "./ui";

type Tab = "controller" | "keyboard";

/** Controller and keyboard help. The controller tab doubles as a live button test. */
export function ControlsMenu() {
  const { open, setOpen, ref } = usePopover();
  const pad = useGamepadInfo((s) => s.pad);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked ?? (pad ? "controller" : "keyboard");

  return (
    <div className="anchor controls-menu" data-connected={!!pad} ref={ref}>
      <button
        type="button"
        className="round"
        aria-label="Controls"
        title={pad ? `Controls: ${pad.name}` : "Controls"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name={pad ? "gamepad" : "keyboard"} />
        {pad && <span className="connected-dot" />}
      </button>
      {open && (
        <div className="popover menu controls">
          <Segmented
            size="sm"
            label="Controls"
            value={tab}
            options={[
              ["controller", "Controller"],
              ["keyboard", "Keyboard"],
            ]}
            onChange={setPicked}
          />
          {tab === "controller" ? <ControllerTab pad={pad} /> : <KeyboardTab />}
        </div>
      )}
    </div>
  );
}

function KeyboardTab() {
  return (
    <table className="keys">
      <tbody>
        {KEY_HELP.map(([key, what]) => (
          <tr key={key}>
            <td>
              <kbd>{key}</kbd>
            </td>
            <td>{what}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const IDLE: PadInput = { buttons: [], axes: [] };

function ControllerTab({ pad }: { pad: PadInfo | null }) {
  const setTesting = useGamepadInfo((s) => s.setTesting);
  const [input, setInput] = useState<PadInput>(IDLE);
  useAnimationFrame(() => setInput(latestInput() ?? IDLE));

  // Pressing buttons to test them shouldn't rev the engine or change gear.
  useEffect(() => {
    setTesting(true);
    return () => setTesting(false);
  }, [setTesting]);

  if (!gamepadsSupported()) {
    return <p className="hint">This browser doesn't support game controllers.</p>;
  }
  if (!pad) {
    return (
      <div className="pad-empty">
        <Icon name="gamepad" size={32} />
        <b>Press any button to connect</b>
        <p className="hint">
          Plug your controller in, or pair it in your device's Bluetooth settings first.
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="pad-status" role="status">
        <span className="connected-dot" />
        <span className="pad-name">{pad.name}</span>
      </div>
      <PadDiagram input={input} pad={pad} />
      {!pad.recognised && (
        <p className="hint error">
          Your browser doesn't recognize this controller, so some buttons may be swapped. You can
          set each one below.
        </p>
      )}
      <Mapping key={pad.key} pad={pad} input={input} />
    </>
  );
}

/** Every function with its button; tap one, then press the button it should use. */
function Mapping({ pad, input }: { pad: PadInfo; input: PadInput }) {
  const saved = usePadSettings((s) => s.saved);
  const update = usePadSettings((s) => s.update);
  const reset = usePadSettings((s) => s.reset);
  const settings = settingsFor(saved, pad.key);
  const { bindings } = settings;
  const [waiting, setWaiting] = useState<ActionId | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const rest = useRef<PadInput | null>(null);

  const set = (id: ActionId, binding: Binding | null) => {
    const result = assign(bindings, id, binding);
    update(pad.key, { bindings: result.bindings });
    setNote(
      result.swapped
        ? `Swapped: ${actionLabel(result.swapped)} is now ${bindingLabel(result.bindings[result.swapped], pad)}.`
        : null,
    );
    setWaiting(null);
  };

  useAnimationFrame(() => {
    const now = latestInput();
    if (!waiting || !now) return;
    if (!rest.current) {
      rest.current = now;
      return;
    }
    const found = capture(waiting, rest.current, now);
    if (found) set(waiting, found);
  });

  // Escape cancels the change instead of closing the menu.
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setWaiting(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [waiting]);

  const isActive = (id: ActionId) => {
    const binding = bindings[id];
    if (binding?.type === "stick") {
      const { x, y } = stickOf(binding, input, settings.deadZone);
      return x !== 0 || y !== 0;
    }
    return id === "throttle" || id === "clutch"
      ? amountOf(binding, input) > 0
      : isOn(binding, input);
  };

  return (
    <>
      <p className="hint">
        Press buttons to test them; the engine ignores the controller while this is open. To change
        one, choose it below, then press the button you want.
      </p>
      {note && (
        <p className="hint pad-note" role="status">
          {note}
        </p>
      )}
      <ul className="pad-actions">
        {ACTIONS.map(({ id, label }) => (
          <li key={id} data-on={!waiting && isActive(id)} data-waiting={waiting === id}>
            <button
              type="button"
              aria-label={`Change ${label}`}
              onClick={() => {
                rest.current = null;
                setNote(null);
                setWaiting(waiting === id ? null : id);
              }}
            >
              <span>{label}</span>
              <kbd>
                {waiting === id
                  ? id === "view"
                    ? "Move a stick…"
                    : "Press a button…"
                  : bindingLabel(bindings[id], pad)}
              </kbd>
            </button>
            {waiting === id && (
              <button
                type="button"
                className="pad-clear"
                aria-label={`Clear ${label}`}
                onClick={() => set(id, null)}
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="pad-feel">
        <Slider
          label="Stick dead zone"
          value={settings.deadZone * 100}
          min={5}
          max={40}
          step={1}
          unit="%"
          onChange={(v) => update(pad.key, { deadZone: v / 100 })}
        />
        <h4>Throttle response</h4>
        <Segmented
          size="sm"
          label="Throttle response"
          value={settings.throttleCurve}
          options={[
            [1.8, "Gentle"],
            [1, "Normal"],
            [0.6, "Quick"],
          ]}
          onChange={(throttleCurve) => update(pad.key, { throttleCurve })}
        />
        <SwitchRow
          label="Invert view up / down"
          checked={settings.invertView}
          onChange={(invertView) => update(pad.key, { invertView })}
        />
        <Vibration
          pad={pad}
          strength={settings.vibration}
          onChange={(vibration) => update(pad.key, { vibration })}
        />
        <button
          type="button"
          className="pill block"
          disabled={!saved[pad.key]}
          onClick={() => {
            reset(pad.key);
            setWaiting(null);
            setNote(null);
          }}
        >
          <Icon name="reset" size={16} />
          Reset this controller
        </button>
      </div>
    </>
  );
}

/** PS4 controllers on Linux: after Bluetooth vibration, the browser may stop seeing buttons. */
function DirectVibration({ onConnected }: { onConnected: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="pad-direct">
      <p className="hint">
        <b>On Bluetooth?</b> Vibration can make PS4 controllers stop responding on Linux.{" "}
        {directSupported()
          ? "Connect directly first to keep the buttons working, or use a USB cable."
          : "This browser can't connect to the controller directly, so use a USB cable for vibration."}
      </p>
      {directSupported() && (
        <button
          type="button"
          className="pill primary block"
          onClick={async () => {
            const connected = await connectDirect();
            setFailed(!connected);
            if (connected) onConnected();
          }}
        >
          Connect vibration directly
        </button>
      )}
      {failed && (
        <p className="hint error" role="status">
          Not connected. Choose the wireless controller in the pop-up, then press Connect.
        </p>
      )}
    </div>
  );
}

/** Engine vibration strength, with a test that shows where a silent controller goes wrong. */
function Vibration({
  pad,
  strength,
  onChange,
}: {
  pad: PadInfo;
  strength: number;
  onChange: (strength: number) => void;
}) {
  const [result, setResult] = useState<"playing" | "played" | "failed" | null>(null);

  const direct = useDirect((s) => s.connected);
  const risky = needsDirect(pad.key) && !direct;

  if (!pad.canVibrate && !direct && !risky) {
    return <p className="hint">This browser can't make this controller vibrate.</p>;
  }
  return (
    <div>
      {risky && <DirectVibration onConnected={() => onChange(strength || DEFAULT_VIBRATION)} />}
      {direct && needsDirect(pad.key) && (
        <p className="hint pad-linked">
          <b>Connected directly.</b> Buttons keep working while it vibrates.
        </p>
      )}
      <Slider
        label="Engine vibration"
        value={strength * 100}
        min={0}
        max={100}
        step={5}
        unit="%"
        onChange={(v) => onChange(v / 100)}
      />
      <p className="hint">Follows the engine as it runs. Set to 0 to turn it off.</p>
      <button
        type="button"
        className="pill block pad-test"
        disabled={result === "playing" || strength === 0}
        onClick={async () => {
          setResult("playing");
          setResult((await testVibration(motorLevel(strength))) ? "played" : "failed");
        }}
      >
        <Icon name="activity" size={16} />
        {result === "playing" ? "Vibrating…" : `Test vibration at ${Math.round(strength * 100)}%`}
      </button>
      {result === "played" && (
        <p className="hint" role="status">
          Sent to the controller. If you felt nothing, try a USB cable and close other apps that use
          the controller, such as Steam.
        </p>
      )}
      {result === "failed" && (
        <p className="hint error" role="status">
          The browser couldn't make the controller vibrate. Try a USB cable or another browser.
        </p>
      )}
    </div>
  );
}

/** Simple controller drawing whose parts light up as they are used. */
function PadDiagram({ input, pad }: { input: PadInput; pad: PadInfo }) {
  const on = (button: number) => isDown(input, button);
  const label = (button: keyof typeof Btn) => buttonLabel(Btn[button], pad.family);
  const face = [
    ["north", 208, 52],
    ["west", 190, 70],
    ["east", 226, 70],
    ["south", 208, 88],
  ] as const;
  const dpad = [
    [Btn.up, 46, 48],
    [Btn.down, 46, 78],
    [Btn.left, 31, 63],
    [Btn.right, 61, 63],
  ] as const;
  const triggers = [
    ["l2", 30],
    ["r2", 186],
  ] as const;
  const shoulders = [
    ["l1", 30],
    ["r1", 186],
  ] as const;
  const sticks = [
    [92, 108, input.axes[0] ?? 0, input.axes[1] ?? 0, Btn.l3],
    [164, 108, input.axes[2] ?? 0, input.axes[3] ?? 0, Btn.r3],
  ] as const;

  return (
    <svg className="pad" viewBox="0 0 256 160" role="img" aria-label="Live controller view">
      {triggers.map(([name, x]) => {
        const value = Math.min(1, Math.max(0, input.buttons[Btn[name]] ?? 0));
        return (
          <g key={name}>
            <rect className="part" x={x} y={2} width={40} height={12} rx={4} />
            <rect className="fill" x={x} y={2} width={40 * value} height={12} rx={4} />
            <text x={x + 20} y={11.5}>
              {label(name)}
            </text>
          </g>
        );
      })}
      {shoulders.map(([name, x]) => (
        <g key={name} data-on={on(Btn[name])}>
          <rect className="part" x={x} y={18} width={40} height={10} rx={4} />
          <text x={x + 20} y={26.5}>
            {label(name)}
          </text>
        </g>
      ))}
      <path
        className="body"
        d="M52 34H204C234 34 246 62 250 104C253 138 244 156 230 156C214 156 206 134 192 134H64C50 134 42 156 26 156C12 156 3 138 6 104C10 62 22 34 52 34Z"
      />
      {dpad.map(([button, x, y]) => (
        <g key={button} data-on={on(button)}>
          <rect className="part" x={x} y={y} width={14} height={14} rx={3} />
        </g>
      ))}
      {face.map(([name, cx, cy]) => (
        <g key={name} data-on={on(Btn[name])}>
          <circle className="part" cx={cx} cy={cy} r={9} />
          <text x={cx} y={cy + 3.2}>
            {label(name)}
          </text>
        </g>
      ))}
      {([Btn.select, Btn.start] as const).map((button, i) => (
        <g key={button} data-on={on(button)}>
          <rect className="part" x={102 + i * 34} y={58} width={18} height={8} rx={4} />
        </g>
      ))}
      {sticks.map(([cx, cy, x, y, button]) => (
        <g key={button} data-on={on(button) || Math.hypot(x, y) > 0.2}>
          <circle className="well" cx={cx} cy={cy} r={18} />
          <circle className="part" cx={cx + x * 8} cy={cy + y * 8} r={11} />
        </g>
      ))}
    </svg>
  );
}
