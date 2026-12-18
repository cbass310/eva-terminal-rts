# EVA Terminal RTS

A Command & Conquer–inspired, real-time-with-pause (RTwP) military bunker terminal strategy game built with **Vite**, **TypeScript**, **HTML5 2D Canvas**, **Three.js**, and the **Web Audio API** — featuring zero external art or audio assets.

## Gameplay Overview

Command your tactical theatre across five linked sectors from a phosphor-green bunker terminal:

- **Objective:** Capture Hostile Command HQ (**`SEC-05`**) while defending Player HQ (**`SEC-01`**).
- **Economy & Power:** Secure neutral Ore Fields (`SEC-02`, `SEC-04`) to boost per-tick credit income. Construction and training smoothly drain credits per tick (classic C&C style) and can be right-click canceled for a prorated refund. Exceeding power capacity triggers **`LOW POWER`**, halving production speed and degrading radar telemetry on unscouted sectors.
- **RPS Tactical Combat:**
  - **Infantry Squad** ($100, 4s, 100 HP) — `1.5x` vs Rocket Squad, `0.5x` vs Light Tank
  - **Rocket Squad** ($250, 6s, 110 HP) — `1.8x` vs Light Tank, `0.6x` vs Infantry
  - **Light Tank** ($600, 9s, 260 HP) — `1.6x` vs Infantry, `0.7x` vs Rocket Squad
- **Support Operations:** Arm and call in **Tactical Airstrikes** ($400, 45s cooldown) on any sector for heavy burst ordnance.

## Controls & Hotkeys

| Input | Action |
| --- | --- |
| `Space` | Pause / Resume simulation |
| `1` – `5` | Select Sector (`SEC-01` through `SEC-05`) |
| `Q` / `W` / `E` | Switch EVA Command Deck tabs (`BUILD` / `TRAIN` / `OPS`) |
| `Esc` | Cancel active Airstrike targeting |
| **Left-Click Node** | Select sector (or execute Airstrike when armed) |
| **Right-Click Connected Node** | Deploy stationed player squads from selected sector |
| **Left-Click Blueprint** | Queue building/unit or arm Tactical Airstrike |
| **Right-Click Blueprint** | Cancel queued item with prorated credit refund |
| **Click Squad Row** | Cycle individual squad stance (`ENGAGE` / `HOLD` / `RETREAT`) |

## Architecture

- **`src/sim/` (`types.ts`, `config.ts`, `engine.ts`)** — 100% pure TypeScript simulation core with zero `window`, `document`, `HTMLCanvasElement`, or `three` dependencies. Advances on discrete 1-second ticks (`tick(state)`) scaled by speed (`0`, `1x`, `2x`).
- **`src/render/tacticalCanvas.ts`** — 60fps HTML5 2D Canvas tactical radar map with sweep cone, animated transit pips, faction halos, laser streaks, bomber runs, shockwaves, and explosion particles.
- **`src/render/holoPreview.ts`** — 60fps Three.js procedural wireframe hologram (`EdgesGeometry` / `LineSegments`) swapping 3D schematics dynamically on hover.
- **`src/audio/synth.ts`** — Procedural Web Audio API sound effects (radar sonar ping, UI clicks, EVA chimes, low-power alarm, laser bursts, airstrike flyover & filtered noise explosions).
- **`src/ui/hud.ts`** — Fixed-viewport, zero-scroll 4-zone dark bunker terminal HUD.

See [`AGENTS.md`](./AGENTS.md) for strict architectural invariants.

## Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```
