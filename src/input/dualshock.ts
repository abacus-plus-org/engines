import { create } from "zustand";
import type { Rumble } from "./rumble";

/**
 * Direct vibration for PS4 controllers, over WebHID.
 *
 * Chromium's own PS4 Bluetooth vibration message also sets an audio byte that Linux's
 * driver leaves at zero, and on Linux the controller then stops sending buttons until it
 * is switched off and on. This sends the message the way Linux's hid-playstation does.
 */

const SONY = 0x054c;
const PS4_PRODUCTS = [0x05c4, 0x09cc];
const USB_REPORT = 0x05;
const BLUETOOTH_REPORT = 0x11;

// The part of WebHID used here; TypeScript doesn't ship these types.
type HidCollection = { outputReports?: { reportId?: number }[]; children?: HidCollection[] };
type HidDevice = {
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
  // One controller can appear as several devices; only one accepts vibration.
  const found = candidates.find(
    (d) =>
      isPs4(d) &&
      (hasReport(d.collections, BLUETOOTH_REPORT) || hasReport(d.collections, USB_REPORT)),
  );
  if (!found) return false;
  if (!found.opened) await found.open();
  device = found;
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
  const reconnect = () => void api.getDevices().then(use, () => {});
  const onDisconnect = (e: Event) => {
    if ((e as Event & { device?: HidDevice }).device !== device) return;
    device = null;
    useDirect.setState({ connected: false });
  };
  reconnect();
  api.addEventListener("connect", reconnect);
  api.addEventListener("disconnect", onDisconnect);
  // The motors run until told otherwise, so never leave them on with the page gone.
  const onHide = () => rumbleDirect({ low: 0, high: 0 }, 0);
  window.addEventListener("pagehide", onHide);
  return () => {
    api.removeEventListener("connect", reconnect);
    api.removeEventListener("disconnect", onDisconnect);
    window.removeEventListener("pagehide", onHide);
  };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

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
  data[1] = 0x00; // audio: must stay off, or the buttons stop
  data[2] = 0x01; // motors only; leaves the light bar alone
  data[5] = level(high);
  data[6] = level(low);
  const crc = crc32([0xa2, BLUETOOTH_REPORT, ...data.subarray(0, 73)]);
  new DataView(data.buffer).setUint32(73, crc, true);
  return data;
}

let stopTimer = 0;

/** Runs the motors for a moment. Returns false if no controller is connected directly. */
export function rumbleDirect(rumble: Rumble, ms: number): boolean {
  if (!device) return false;
  clearTimeout(stopTimer);
  const id = bluetooth ? BLUETOOTH_REPORT : USB_REPORT;
  void device.sendReport(id, rumbleReport(rumble, bluetooth)).catch(() => {});
  if (rumble.low || rumble.high) {
    stopTimer = window.setTimeout(() => rumbleDirect({ low: 0, high: 0 }, 0), ms);
  }
  return true;
}
