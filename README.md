# engines

Combustion engine simulator in the browser, with sound generated from real-time physics.
A web port of [engine-sim](https://github.com/ange-yaghi/engine-sim) by Ange Yaghi (MIT).

This is the Abacus Plus version of [gugeldev/engine-sim-web](https://github.com/gugeldev/engine-sim-web).
It adds an English interface, US units with a metric switch, a phone layout, game controller
support and a fullscreen button.

## How it works

- The original C++ core (physics + audio synthesizer) is compiled to WebAssembly and runs in a Web Worker.
- An AudioWorklet plays the generated audio; a React + three.js UI renders the engine and telemetry.
- Engines are the original Piranha (`.mr`) scripts, interpreted in the browser (`src/mr/`). You can also import your own `.mr` files or build one with the parametric generator (inline, V, boxer; 1–12 cylinders).

## Development

```bash
bun install
bun run dev      # http://localhost:5173
bun run build    # production build to dist/
bun run check    # Biome lint + format
```

The prebuilt `.wasm` lives in `src/sim/wasm/`. To rebuild the C++ core you need [Emscripten](https://emscripten.org) (expected at `~/emsdk`):

```bash
bun run build:wasm
```

Headless checks:

```bash
bun scripts/headless.ts engines/atg-video-2/07_gm_ls.mr out.wav
bun scripts/check-mr.ts
bun scripts/check-generator.ts
```

## Controls

| Key           | Action                          |
| ------------- | ------------------------------- |
| A             | Ignition                        |
| S (hold)      | Starter motor                   |
| Q / W / E / R | Throttle 1/10/20/100% while held |
| Space + wheel | Fine throttle                   |
| ↑ / ↓         | Gears                           |
| Shift         | Clutch                          |
| D / H         | Dyno / hold RPM                 |
| 1…5           | Slow motion                     |

### Game controller

| PlayStation / Xbox  | Action                 |
| ------------------- | ---------------------- |
| R2 / RT             | Throttle               |
| L2 / LT             | Clutch                 |
| L1 / LB             | Ignition               |
| R1 / RB (hold)      | Starter motor          |
| Right stick up/down | Gears                  |
| Right stick click   | Neutral                |
| Left stick          | Turn the view          |
| Triangle / Y        | Next camera            |
| Square / X (hold)   | Slow motion            |
| Cross / A           | Dyno on / off          |
| Circle / B          | Dyno: hold RPM         |
| D-pad up/down       | Previous / next engine |
| Options / Menu      | Start the app          |

These are the defaults. The Controls menu in the top bar tests the controller and changes any button;
settings are kept per controller model in the browser.
Controllers with motors vibrate with the engine, following each cylinder as it fires.

PS4 controllers over Bluetooth on Linux need two extra steps, because the browser's own vibration
makes them stop sending buttons: your user needs write access to the controller's `/dev/hidraw*`
device, and vibration has to be connected directly from the Controls menu (this uses WebHID, which
Brave keeps behind a flag).

## Deploy

Every merge to `main` is built and published to GitHub Pages by `.github/workflows/deploy.yml`.
This needs Settings > Pages > Source set to "GitHub Actions".

## License

MIT. Includes code from engine-sim and simple-2d-constraint-solver © Ange Yaghi, under MIT
(see `core/engine-sim/LICENSE`). Impulse response files in `public/ir` come from engine-sim.
The notices are published with the app in `public/LICENSES.txt`.
