# AGENTS.md — EVA Terminal RTS Architecture & Rules

This repository implements **EVA Terminal RTS**, a Command & Conquer–inspired real-time-with-pause (RTwP) military bunker terminal strategy game.

## Architectural Invariants

### 1. Strict Simulation Decoupling (`src/sim/*`)
- Every module under `src/sim/` (`types.ts`, `config.ts`, `engine.ts`) MUST remain **100% pure TypeScript**.
- **ZERO** imports of `three` or any browser/DOM globals (`window`, `document`, `HTMLCanvasElement`, `WebGLRenderer`, `AudioContext`, `requestAnimationFrame`).
- All simulation logic must be deterministic, serializable, and executable headless in Node.js without a browser environment.
- Communication from simulation to rendering/audio happens strictly via state inspection and the `state.visualEvents` / `state.log` queues.

### 2. Fixed-Timestep Architecture
- The simulation advances on **discrete 1-second ticks** via `tick(state)` in `src/sim/engine.ts`.
- Match speed (`GameSpeed`: `0` = Pause, `1` = 1x, `2` = 2x) controls the accumulator rate in `src/main.ts` (`0`, `1`, or `2` simulation ticks per real-world second).
- Visual rendering (`src/render/tacticalCanvas.ts` and `src/render/holoPreview.ts`) runs smoothly at 60fps via `requestAnimationFrame`, interpolating animations and particle effects independently of simulation pause state.

### 3. Zero External Assets
- No external image files, sprite sheets, 3D `.glb/.obj` meshes, `.mp3/.wav` audio clips, or remote font dependencies are required at runtime.
- All tactical map visuals, CRT effects, combat particles, 3D wireframe holograms (`EdgesGeometry` / `LineSegments`), and Web Audio API sound effects are **100% procedurally generated** in code.

## Directory Layout
- `src/sim/` — Pure TypeScript data model, balance config, economy, production queues, squad movement, RPS combat, AI commander, and win/loss state machine.
- `src/render/` — HTML5 2D tactical map viewport (`tacticalCanvas.ts`) and Three.js procedural wireframe hologram viewer (`holoPreview.ts`).
- `src/ui/` — Fixed-viewport 4-zone dark bunker HUD (`hud.ts`) and keyboard bindings.
- `src/audio/` — Procedural Web Audio API synthesizer (`synth.ts`).
- `src/main.ts` — Application bootstrap, fixed-timestep loop, input wiring, and render/audio synchronization.
