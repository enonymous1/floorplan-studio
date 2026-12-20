# AGENTS.md

floorplan-studio: a browser floor-plan editor (`editor/`, React +
TypeScript + Vite, imperative canvas) and a Python renderer
(`renderer/`, matplotlib) sharing one plan format (v1, feet,
bottom-left origin). The plan file is the only coupling; neither
half imports the other.

## Commands

- Editor install: `cd editor && npm install` (Node 20.19+; `.npmrc`
  sets legacy-peer-deps for an npm arborist bug, lockfile rules)
- Editor dev: `npm run dev` (next free port from 5173, logged)
- Editor gates: `npm run typecheck`, `npm test`,
  `npm run build`, then `npm run browser-check` against the build
- Editor screenshots: `npm run build && npm run screenshots`
  (writes `docs/assets/editor-*.png` plus the manifest)
- Renderer install: `pip install -e "renderer[dev]"` (Python 3.10+)
- Renderer gates: `ruff check renderer/src renderer/tests`,
  `pytest renderer/tests -q`
- Contract: `python scripts/check-schema.py examples/floor_plan.yaml examples/floor_plan.json`
  (needs `jsonschema`), plus the golden-export render in CI

Done means the gates for every half you touched pass and are
reported with real numbers. Canvas behavior is only verified by
`browser-check` or a human in a browser, never by unit tests.

## Boundaries

Always:
- Keep coordinate conversion in `editor/src/plan.ts` only
  (20 px/ft, Y flip, lossless). Never flip in the renderer.
- Keep `editor/public/sample-plan.json` identical to
  `examples/floor_plan.json` (CI diffs them).
- Keep the autosave key `floorplan-autosave-v1`; renaming it
  orphans existing users' saved plans.
- React owns the chrome, `src/drawing.ts` owns the pixels.
  No canvas library (Konva, Fabric) without a deliberate decision.
- Regenerate screenshots after visible editor changes and read
  them before describing them; manifest labels stay honest
  (emulation is not a real device).

Ask first:
- Adding a dependency; changing the plan format or schema
  (version bump and migration together); deploying anywhere.

Never:
- Commit `editor/dist/`, `node_modules/`, or renderer output;
  they are build artifacts.
- Weaken the plan-conversion, reducer, screenshot-guard, or
  contract checks to go green.
- Rewrite one half in the other half's language; the two-stack
  design is the point.

## Further context

- `README.md`: usage, plan format, architecture, deployment.
- `.github/copilot-instructions.md`: plan-format and renderer
  gotchas (door attachment, swing rules, tolerances).
- `docs/workflows.md`: read before touching `.github/workflows/`;
  Pages stays split into validate / build / deploy jobs.
- `CHANGELOG.md`: release notes; editor version in
  `editor/package.json` must match its top entry (CI checks).
