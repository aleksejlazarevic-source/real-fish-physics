# Contributors & Repo Agents (`real-fish-physics`)

If you are **integrating** this library into another project, read [`llms.txt`](llms.txt), [`types/`](types/), and [`examples/`](examples/) instead — those hold the complete API, gotchas, and copy-paste starters.

This file is strictly for working **inside a clone of this repository**:

## Commands

```sh
npm test        # Runs all node:test physics, koi, and contract tests (no browser required)
npm run build   # Rebuilds standalone.html from index.html + src/ + assets/
```

## Rules & invariants

- **Zero runtime dependencies:** Do not add npm runtime dependencies. (`npm run build` uses `esbuild` via `npx` at build time only.)
- **Do not hand-edit `standalone.html`:** Edit `index.html`, `src/`, or `assets/` and run `npm run build`. Keep `standalone.html linguist-generated` in `.gitattributes` so GitHub classifies the repo as JavaScript.
- **Keep tune defaults in sync:** If you change `KOI_DEFAULT` (`src/koi.js`) or `SHARK_DEFAULT` (`src/sharks.js`), update `README.md`, `llms.txt`, `types/world.d.ts`, and their tests, then run `npm test` (the contract suite enforces doc/type parity).
- **Fixed 6-swimmer cast in renderer:** `src/engine.js` and `src/water.js` expect all six entries in `CAST` (`src/world.js`).
- **Package exports:** `package.json` intentionally exports only `.`, `./world`, and `./assets/*`; update `types/` and `test/aeo.test.mjs` if public exports change.
