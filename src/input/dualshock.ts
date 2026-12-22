import { create } from "zustand";
import type { Rumble } from "./rumble";

/**
 * Direct link to PS4 controllers, over WebHID: vibration out, buttons and sticks in.
 *
 * Over Bluetooth, the first vibration switches the controller to a fuller kind of button
 * message (report 0x11) until it is turned off. Linux needs its PlayStation driver to read
 * those. Where only the generic driver is present, as on NVIDIA Jetson, the browser stops
 * seeing any buttons, so this reads them from the controller itself.
 */

const SONY = 0x054c;
const PS4_PRODUCTS = [0x05c4, 0x09cc];
const USB_REPORT = 0x05;
const BLUETOOTH_REPORT = 0x11;
/** Buttons and sticks: always on USB, and on Bluetooth until the first vibration. */
const BASIC_INPUT = 0x01;

// The part of WebHID used here; TypeScript doesn't ship these types.
type HidCollection = { outputReports?: { reportId?: number }[]; children?: HidCollection[] };
type HidDevice = EventTarget & {
  vendorId: number;
  productId: number;
  opened: boolean;
  collections: HidCollection[];
  open(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
};
type Hid = EventTarget & {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(options: {
    filters: { vendorId: number; productId: number }[];
  }): Promise<HidDevice[]>;
};
const hid = () => (navigator as Navigator & { hid?: Hid }).hid;

export const directSupported = () => hid() !== undefined;

/** Controllers whose buttons can stop when the browser vibrates them itself. */
export const needsDirect = (key: string) =>
  /^054c-(05c4|09cc)/.test(key) &&
  /Linux/.test(navigator.userAgent) &&
  !/Android/.test(navigator.userAgent);

export const useDirect = create<{ connected: boolean }>(() => ({ connected: false }));

const CHOSEN_KEY = "engine-sim-web:direct-vibration";

function wasChosen(): boolean {
  try {
    return localStorage.getItem(CHOSEN_KEY) === "1";
  } catch {
    return false;
  }
}
let chosen = wasChosen();

/**
 * True once the player has connected directly on an affected controller. From then on the
 * browser's own vibration is never used for it, not even while the direct link reconnects.
 */
export const directOnly = (key: string | undefined) =>
  chosen && key !== undefined && needsDirect(key);

let device: HidDevice | null = null;
let bluetooth = false;

const hasReport = (list: HidCollection[], id: number): boolean =>
  list.some(
    (c) => c.outputReports?.some((r) => r.reportId === id) || hasReport(c.children ?? [], id),
  );

const isPs4 = (d: HidDevice) => d.vendorId === SONY && PS4_PRODUCTS.includes(d.productId);

async function use(candidates: HidDevice[]): Promise<boolean> {
  if (device && candidates.includes(device)) return true;
  // One controller can appear as several devices; only one accepts vibration.
  const found = candidates.find(
    (d) =>
      isPs4(d) &&
      (hasReport(d.collections, BLUETOOTH_REPORT) || hasReport(d.collections, USB_REPORT)),
  );
  if (!found) return false;
  if (!found.opened) await found.open();
  device?.removeEventListener("inputreport", onInput);
  device = found;
  reading = null;
  device.addEventListener("inputreport", onInput);
  bluetooth = hasReport(found.collections, BLUETOOTH_REPORT);
  useDirect.setState({ connected: true });
  return true;
}

/** Asks the player to approve the controller. Must be called from a click. */
export async function connectDirect(): Promise<boolean> {
  try {
    const filters = PS4_PRODUCTS.map((productId) => ({ vendorId: SONY, productId }));
    const connected = await use((await hid()?.requestDevice({ filters })) ?? []);
    if (connected) {
      chosen = true;
      try {
        localStorage.setItem(CHOSEN_KEY, "1");
      } catch {
        // storage unavailable – remembered until the page closes
      }
    }
    return connected;
  } catch {
    return false;
  }
}

/** Reconnects a controller approved earlier, and keeps up with it coming and going. */
export function watchDirect(): () => void {
  const api = hid();
  if (!api) return () => {};
  let retry = 0;
  const reconnect = (tries = 5) => {
    clearTimeout(retry);
    api
      .getDevices()
      .then(use)
      .catch(() => {
        // Linux can take a moment to grant access to a controller that was just turned on.
        if (tries > 1) retry = window.setTimeout(() => reconnect(tries - 1), 500);
      });
  };
  const onConnect = () => reconnect();
  const onDisconnect = (e: Event) => {
    if ((e as Event & { device?: HidDevice }).device !== device) return;
    device?.removeEventListener("inputreport", onInput);
    device = null;
    reading = null;
    useDirect.setState({ connected: false });
  };
  reconnect();
  api.addEventListener("connect", onConnect);
  api.addEventListener("disconnect", onDisconnect);
  // The motors run until told otherwise, so never leave them on with the page gone.
  const onHide = () => rumbleDirect({ low: 0, high: 0 }, 0);
  window.addEventListener("pagehide", onHide);
  return () => {
    clearTimeout(retry);
    api.removeEventListener("connect", onConnect);
    api.removeEventListener("disconnect", onDisconnect);
    window.removeEventListener("pagehide", onHide);
  };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

type Reading = { buttons: number[]; axes: number[] };
let reading: Reading | null = null;

/** Latest buttons and sticks from the direct link; null until the controller sends some. */
export const directReading = () => reading;

/** Settings are kept per model, under the same key the browser's own readings use. */
export const directKey = () => `054c-${device?.productId.toString(16).padStart(4, "0")}`;

function onInput(event: Event) {
  const { reportId, data } = event as Event & { reportId: number; data: DataView };
  reading = parseInput(reportId, data) ?? reading;
}

/** Report contents, without the leading report id, in the browser's standard order. */
export function parseInput(reportId: number, data: DataView): Reading | null {
  if (reportId !== BASIC_INPUT && reportId !== BLUETOOTH_REPORT) return null;
  const at = reportId === BLUETOOTH_REPORT ? 2 : 0;
  if (data.byteLength < at + 9) return null;
  const byte = (i: number) => data.getUint8(at + i);
  const stick = (i: number) => Math.max(-1, (byte(i) - 128) / 127);
  const bit = (i: number, n: number) => (byte(i) >> n) & 1;
  // The D-pad counts clockwise from up; 8 is released.
  const dpad = byte(4) & 0x0f;
  const toward = (...positions: number[]) => (positions.includes(dpad) ? 1 : 0);
  return {
    buttons: [
      bit(4, 5), // cross
      bit(4, 6), // circle
      bit(4, 4), // square
      bit(4, 7), // triangle
      bit(5, 0), // L1
      bit(5, 1), // R1
      byte(7) / 255, // L2
      byte(8) / 255, // R2
      bit(5, 4), // Share
      bit(5, 5), // Options
      bit(5, 6), // L3
      bit(5, 7), // R3
      toward(7, 0, 1), // up
      toward(3, 4, 5), // down
      toward(5, 6, 7), // left
      toward(1, 2, 3), // right
      bit(6, 0), // PS
      bit(6, 1), // touchpad
    ],
    axes: [stick(0), stick(1), stick(2), stick(3)],
  };
}

export function crc32(bytes: Iterable<number>): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

/** Report contents, without the leading report id. */
export function rumbleReport({ low, high }: Rumble, overBluetooth: boolean) {
  const level = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  if (!overBluetooth) {
    const data = new Uint8Array(31);
    data[0] = 0x01; // motors only; leaves the light bar alone
    data[3] = level(high);
    data[4] = level(low);
    return data;
  }
  const data = new Uint8Array(77);
  data[0] = 0xc0; // carries controller data and a checksum
  data[1] = 0x00; // audio off
  data[2] = 0x01; // motors only; leaves the light bar alone
  data[5] = level(high);
  data[6] = level(low);
  const crc = crc32([0xa2, BLUETOOTH_REPORT, ...data.subarray(0, 73)]);
  new DataView(data.buffer).setUint32(73, crc, true);
  return data;
}

let stopTimer = 0;
let sending = false;
let waiting: Rumble | null = null;

/** One message at a time: while one is on its way, only the newest level waits behind it. */
async function send(rumble: Rumble) {
  waiting = rumble;
  if (sending) return;
  sending = true;
  while (device && waiting) {
    const next: Rumble = waiting;
    waiting = null;
    const id = bluetooth ? BLUETOOTH_REPORT : USB_REPORT;
    await device.sendReport(id, rumbleReport(next, bluetooth)).catch(() => {});
  }
  waiting = null;
  sending = false;
}

/** Runs the motors for a moment. Returns false if no controller is connected directly. */
export function rumbleDirect(rumble: Rumble, ms: number): boolean {
  if (!device) return false;
  clearTimeout(stopTimer);
  void send(rumble);
  if (rumble.low || rumble.high) {
    stopTimer = window.setTimeout(() => rumbleDirect({ low: 0, high: 0 }, 0), ms);
  }
  return true;
}
