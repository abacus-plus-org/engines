import type { EngineSpec } from "../sim/spec";
import { Interpreter } from "./interpreter";
import { toSpec } from "./to-spec";

/** Every .mr file from engine-sim's library (es/) and example engines, bundled as text. */
const files: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("./library/**/*.mr", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, source]) => [path.replace("./library/", ""), source]),
);

export type CatalogEntry = {
  id: string;
  name: string;
  description: string;
  group: string;
  file: string;
  /** The maker quotes dimensions in inches (otherwise mm). */
  inches?: true;
};

export const catalog: CatalogEntry[] = [
  // Small
  {
    id: "honda-trx520",
    name: "Honda TRX520",
    description: "Single-cylinder ATV, 518 cc",
    group: "Small",
    file: "engines/atg-video-1/01_honda_trx520.mr",
  },
  {
    id: "kohler-ch750",
    name: "Kohler CH750",
    description: "Lawnmower V-twin with governor",
    group: "Small",
    file: "engines/atg-video-1/02_kohler_ch750.mr",
    inches: true,
  },
  {
    id: "harley-shovelhead",
    name: "Harley-Davidson Shovelhead",
    description: "45° V-twin — the potato-potato",
    group: "Small",
    file: "engines/atg-video-1/03_harley_davidson_shovelhead.mr",
    inches: true,
  },
  {
    id: "suzuki-hayabusa",
    name: "Suzuki Hayabusa",
    description: "Inline-4 motorcycle, revs over 10k",
    group: "Small",
    file: "engines/atg-video-1/04_hayabusa.mr",
  },
  // 4, 5 and 6 cylinders
  {
    id: "honda-b18c5",
    name: "Honda B18C5 VTEC",
    description: "Inline-4 with VTEC: cam switches above ~5,800 rpm",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-1/05_honda_vtec.mr",
  },
  {
    id: "subaru-ej25-eh",
    name: "Subaru EJ25 (equal headers)",
    description: "2.5 boxer with equal-length headers",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/01_subaru_ej25_eh.mr",
  },
  {
    id: "subaru-ej25-uh",
    name: "Subaru EJ25 (unequal headers)",
    description: "The classic boxer rumble",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/02_subaru_ej25_uh.mr",
  },
  {
    id: "audi-i5",
    name: "Audi 2.3 5-cylinder",
    description: "The 80s rally sound",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-1/07_audi_i5.mr",
  },
  {
    id: "toyota-2jz",
    name: "Toyota 2JZ",
    description: "3.0 inline-6 from the Supra",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/03_2jz.mr",
  },
  {
    id: "bmw-m52",
    name: "BMW M52",
    description: "2.8 inline-6 from the 90s",
    group: "4 to 6 cylinders",
    file: "engines/bmw/M52B28.mr",
  },
  {
    id: "generic-v6",
    name: "Generic V6",
    description: "Generic 60° V6, even firing",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/04_60_degree_v6.mr",
    inches: true,
  },
  {
    id: "odd-fire-v6",
    name: "Odd-fire V6",
    description: "Shared journals: odd firing",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/05_odd_fire_v6.mr",
    inches: true,
  },
  {
    id: "even-fire-v6",
    name: "Even-fire V6",
    description: "Offset journals: even firing",
    group: "4 to 6 cylinders",
    file: "engines/atg-video-2/06_even_fire_v6.mr",
    inches: true,
  },
  // V8+
  {
    id: "gm-ls",
    name: "GM LS V8",
    description: "5.3 cross-plane V8",
    group: "V8 and larger",
    file: "engines/atg-video-2/07_gm_ls.mr",
    inches: true,
  },
  {
    id: "chevy-454",
    name: "Chevrolet 454 V8",
    description: "Big block 7.4 carbureted",
    group: "V8 and larger",
    file: "engines/chevrolet/chev_truck_454.mr",
    inches: true,
  },
  {
    id: "audi-rs6-v8",
    name: "Audi RS6 4.0 V8",
    description: "4.0 cross-plane V8 from the RS6 (C8), 8-speed — no turbo",
    group: "V8 and larger",
    file: "engines/audi/rs6_v8.mr",
  },
  {
    id: "ferrari-f136",
    name: "Ferrari F136 V8",
    description: "4.5 flat-plane V8, redlines at 9,300 rpm",
    group: "V8 and larger",
    file: "engines/atg-video-2/08_ferrari_f136_v8.mr",
  },
  {
    id: "lexus-lfa",
    name: "Lexus LFA V10",
    description: "4.8 72° V10, screams to 9,500 rpm",
    group: "V8 and larger",
    file: "engines/atg-video-2/10_lfa_v10.mr",
  },
  {
    id: "ferrari-412-t2",
    name: "Ferrari 412 T2 V12",
    description: "Formula 1 V12 (1995), revs past 15,000 rpm",
    group: "V8 and larger",
    file: "engines/atg-video-2/12_ferrari_412_t2.mr",
  },
  // Aviation
  {
    id: "radial-5",
    name: "Radial 5-cylinder",
    description: "Radial engine with master rod",
    group: "Aviation",
    file: "engines/atg-video-1/08_radial_5.mr",
    inches: true,
  },
  {
    id: "radial-9",
    name: "Radial 9-cylinder",
    description: "9-cylinder radial, low RPM",
    group: "Aviation",
    file: "engines/atg-video-2/09_radial_9.mr",
    inches: true,
  },
  {
    id: "merlin-v12",
    name: "Rolls-Royce Merlin V12",
    description: "27 L from the Spitfire/Mustang — hold the starter ~6 s",
    group: "Aviation",
    file: "engines/atg-video-2/11_merlin_v12.mr",
    inches: true,
  },
];

const cache = new Map<string, EngineSpec>();

/** Runs a .mr file (plus optional extra user files) and converts the result. */
export function specFromMr(entry: string, extraFiles: Record<string, string> = {}): EngineSpec {
  const interp = new Interpreter((path) => extraFiles[path] ?? files[path] ?? null);
  interp.run(entry);
  return toSpec(interp.result);
}

export function catalogSpec(id: string): EngineSpec | null {
  const entry = catalog.find((e) => e.id === id);
  if (!entry) return null;
  let spec = cache.get(id);
  if (!spec) {
    spec = specFromMr(entry.file);
    spec.name = entry.name;
    spec.lengthUnits = entry.inches ? "in" : "mm";
    cache.set(id, spec);
  }
  return spec;
}
