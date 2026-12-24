# Agent Guide (`real-fish-physics`)

This file is for AI coding agents integrating, adapting, or modifying `real-fish-physics`.
For the API summary, see [`llms.txt`](llms.txt). For full TypeScript contracts, see [`types/world.d.ts`](types/world.d.ts) and [`types/index.d.ts`](types/index.d.ts).

## 1. Pick the right entry point

| Goal | Use | Notes |
|---|---|---|
| Full sunlit top-down lagoon in a web app (HTML, React, Vue, Vite, Electron) | `createLagoon` from `src/engine.js` (package root `.`) | Zero-dep WebGL2 renderer + 120 Hz physics loop. Copy `assets/*.webp` when using a bundler. |
| Realistic swimming motion under your own renderer (Canvas 2D, SVG, PixiJS, Three.js, Node, Worker) | `createWorld` from `src/world.js` (subpath `./world`) | Zero DOM, zero WebGL. Fixed 120 Hz step + arbitrary refresh-rate interpolation. |
| Zero-server offline demo or iframe embed (repo clone only) | `standalone.html` | Built from `index.html` + `src/` + inlined sprites by `npm run build`. |

## 2. Install & package exports

`real-fish-physics` is **not published on npm**. Install from GitHub or clone directly:

```sh
npm install github:aleksejlazarevic-source/real-fish-physics
```

Only three package export paths are exposed in `package.json` (`src/math.js` and other internal files are **not** exported):
- Full renderer: `import { createLagoon } from 'real-fish-physics';`
- Headless physics: `import { createWorld, ACTIVITIES } from 'real-fish-physics/world';`
- Static sprites: `real-fish-physics/assets/*.webp`

Without a bundler, clone the repo and import `./src/engine.js` or `./src/world.js` over HTTP(S).

## 3. Gotchas that break integrations

Read these before writing integration code — they prevent the most common bugs:

1. **Bundler sprite 404s (Vite, webpack, esbuild, Next.js):** `src/engine.js` resolves sprites dynamically with `new URL(file, new URL('../assets/', import.meta.url))`, which bundlers cannot statically trace (Vite also prints a harmless warning about that expression during builds). A missing sprite path fails with `EncodingError: The source image cannot be decoded.` Copy `assets/*.webp` into your public static directory (e.g. `public/fish/`) and pass `{ assets: '/fish/' }` (**trailing slash required** — `/fish` resolves to `/eagle-ray.webp`), or pass `resolve: (filename) => urlMap[filename]`.
2. **Stage must be 16:9:** `createLagoon(stage)` appends two `position: absolute; inset: 0` canvases and expects a **16:9** stage (`position: relative; aspect-ratio: 16/9`). Non-16:9 boxes stretch the fish and misalign the `showSpines` overlay. To fill a full-screen hero or other aspect ratio, place a 16:9 stage inside an `overflow: hidden` wrapper and cover-crop it.
3. **React StrictMode, async prop races & load errors:** `createLagoon()` is async and rejects if WebGL2 is unavailable (`This lagoon needs WebGL2.`) or sprites fail to load. In `useEffect`, track a `cancelled` boolean, call `lagoon.destroy()` if unmounted before resolution, attach `.catch(...)`, and keep latest `activity`/`follow`/`koi` props in a ref to apply once resolved. See [`examples/react-lagoon.tsx`](examples/react-lagoon.tsx).
4. **Always call `world.interpolate()` and read `f.view.*`:** Step physics at fixed `1/120` s (`world.step()`), call `world.interpolate(alpha)` (`alpha` in `0..1`), then read **`f.view.points`** and **`f.view.ribs`**. Note: `f.view.ribs` starts all zeros until the first `world.interpolate()` call, and `f.view.h` is **not** interpolated (derive smoothed display heading from `f.view.points[0]` → `f.view.points[1]`). Reading raw `f.points`, `f.ribs`, or `f.mesh.verts` causes visible stutter on 60/120/144/240 Hz displays.
5. **Ray mesh valid vertices & absolute heights:** On `species === 'ray'`, `f.view.ribs` has `9848` floats (`1231` vertices × `[x, y, height, flex, u, v, nx, ny]`), but only the `593` vertices referenced by `f.mesh.index` are valid — ignore any vertex not referenced by `f.mesh.index`. Both vertex `height` and `f.mesh.at(s).z` are **absolute heights above the seabed** (they already include `f.z`; do **not** add `f.z` twice).
6. **Species-specific channels:**
   - `f.h` is **unwrapped continuous radians** (may exceed `±2π` over time).
   - `f.view.bank` is a signed bank amount (`+` = right turn), scaled differently per species — not raw roll radians.
   - `f.view.flare` is **blacktip caudal tail-blade load only** (`0` on `leopard`, `undefined` on `ray` and koi). Do not use it for pectoral fins.
   - **Koi pectoral fins** live in `f.view.ribs[188..195]` (`[sweep, pitch, bend, open]` for left and right fins).
7. **Fixed cast in WebGL renderer:** `createLagoon()` and `src/water.js` assume all six swimmers exist (`ray`, `leopard`, `sanke`, `kohaku`, `yamabuki`, `blacktip`). In headless mode (`src/world.js`), render any subset by filtering `world.swimmers`.
8. **Auto-pause & deterministic `frame(t)`:** `createLagoon()` uses `IntersectionObserver` and `visibilitychange` to run `0` physics steps and `0` draw calls while scrolled out of view or hidden. For deterministic headless tests or video capture, pass `{ seed: '...' }` and call `lagoon.frame(t)` — note `frame(t)` only advances **forward** and snaps to the nearest `1/120` s step (calling `frame(1)` after `frame(3)` stays at `3` s).

## 4. World & buffer reference

- **World bounds:** `X = 2400`, `Y = 1350` world units. Fixed timestep `dt = 1 / 120` s.
- **Swimmers (`world.swimmers` sorted by `id`, `world.layers` sorted deepest-first by `z`):**
  - `ray` (`z = 112`, `L = 479`): `points` (33), `mesh` (`verts` 9848 floats, `index`, `disc` = 2892 disc indices, `B`, `at(s)` → `{ x, y, a, z }`), blended vertices in `view.ribs` (9848 floats).
  - `leopard` (`z = 205`, `L = 402`), `blacktip` (`z = 285`, `L = 398`): `points` (33), `view.ribs` (132 floats = 33 × `[x, y, backTanX, backTanY]`), `view.flare` (nonzero on `blacktip`).
  - `sanke` (`z = 350`, `L = 232`), `kohaku` (`z = 400`, `L = 212`), `yamabuki` (`z = 450`, `L = 216`): `points` (33), `view.ribs` (200 floats = 33 spine + 7+7 tail lobes + 2 pectoral fins at `[188..195]` + 1 tail scalar pack at `[196..199]`), `hz`, `view.effort`.
- **Koi tuning (`world.tuneKoi(partial)`):** defaults `{ headFlex: 1.05, tailWave: 1.15, speed: 1.3, curiosity: 2 }` (clamped to `KOI_RANGE`, rounded to `0.05`).

## 5. Runnable examples

- [`examples/node-headless.mjs`](examples/node-headless.mjs) — Minimal Node.js 120 Hz simulation loop reading blended poses & telemetry.
- [`examples/canvas2d-headless.html`](examples/canvas2d-headless.html) — Custom HTML5 Canvas 2D renderer driven purely by `src/world.js` (no WebGL).
- [`examples/react-lagoon.tsx`](examples/react-lagoon.tsx) — Type-safe React + Vite component with StrictMode cleanup, async prop sync, error handling, and bundler asset config.

## 6. Verification commands (repo clone only)

The installed GitHub package omits `standalone.html`, `index.html`, `test/`, and `tools/`. Inside a cloned repository:

```sh
npm test        # Runs all node:test physics, koi, and contract tests (no browser required)
npm run build   # Rebuilds standalone.html from index.html + src/ + assets/
```

Do not edit `standalone.html` by hand; edit `index.html` or `src/` and run `npm run build`.
