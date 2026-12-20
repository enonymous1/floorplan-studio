# Copilot Instructions for floorplan-studio

Two halves, one plan format. Do not rewrite one half in the other's language.
Repo commands and boundaries live in `AGENTS.md`; this file keeps the
plan-format and renderer gotchas.

## Big picture

- `editor/`: browser editor, React + TypeScript + Vite. React owns the chrome (`src/App.tsx`, `src/components/`); the canvas stays imperative (`src/drawing.ts`). Document state and history in `src/state.ts` (reducer), snapping/hit-testing in `src/utils.ts`, plan conversion in `src/plan.ts`.
- `renderer/`: Python package `floorplan` (matplotlib + PyYAML). Entry: `floorplan.cli:main` (`floorplan render` / `floorplan convert`). Pipeline: `data_loader.load_plan` -> `Plan` (`models.py`, `Room` in `room.py`) -> `drawing.draw_floor_plan` with a resolved style from `style_loader.load_style`.
- `examples/`: sample plan (`floor_plan.yaml` + generated `floor_plan.json`) and style file. The renderer bundles the same style as package data.

## Plan format (version 1): do not break

- Coordinates are feet, origin bottom-left, y up. Rooms: `[x, y, width, height]`. Doors/windows: `pos: [[x1, y1], [x2, y2]]`, horizontal or vertical only, `swing` in/out.
- Optional: `boundary` (list of points), `walls`, `openings` (door/window on no room edge), `labels`, `dimensions`, `objects` (stairs/road). Only `rooms` is required.
- Editor canvas coords are pixels, origin top-left, y down, 20 px/ft. Conversion lives only in `editor/src/plan.ts`: `(x_px, y_px) -> (x_px/20, -y_px/20)`, lossless both ways. Never flip coordinates in the renderer.
- Door/window attachment: a segment on a room edge attaches to the first such room (`findRoomForSegment`, 0.01 ft tolerance); otherwise it stays an `opening`. Editor-only door fields ride under `editor` and the renderer ignores them.
- The editor has no canvas object for `boundary`: it is stored in the reducer state (`boundary`) and re-exported unchanged.

## Patterns and gotchas

- Renderer style: `@key` palette references resolve recursively in `style_loader.py`; unknown keys raise. Do not reintroduce the old one-level resolver. A style must contain `settings`/`line_styles`/`text_styles` (validated in `load_style`); the CLI reports style errors on stderr and exits 1, never with a traceback.
- Wall tolerance is shared: `room.py: WALL_TOLERANCE_FT = 0.01` must match `plan.ts: TOLERANCE_FT`. Do not compare gaps in scaled units against a bare epsilon.
- Doors: hinge is the minimum-coordinate endpoint; draw the open leaf plus a full quarter-circle arc from the wall direction to the leaf (never a truncated arc, never a line along the wall, that fills the wall gap). Boundary labels are bounding-box dimensions, outside the box. The north-arrow label sits above the FancyArrow tip (shaft + head length), not at shaft length.
- Circulation: a door between two rooms must be listed in BOTH rooms with opposite swing flags ("in" for the room it swings into), or one side's wall closes the gap. `swing: "none"` is an open passageway: wall gap, no leaf or arc. The boundary is drawn edge by edge and breaks at exterior doors; gap intervals must be min/max-sorted because the closing edge runs in reverse.
- Plan format contract: `schema/plan-v1.json` owns shape/required keys/types; semantic rules (axis-alignment, positive sizes) stay in the validators. The CI `contract` job validates the examples, renders an editor golden export in Python, and diffs the example JSON twin against a fresh conversion. Keep all three green.
- `drawing.py` must keep exactly one definition of each helper. The north arrow is placed from page size, not from plan offsets. Door gaps in `room.py` must use the passed `scale_factor`/`offset_x`/`offset_y` (a hardcoded 25.0/0 was a real bug).
- Windows draw only on exterior walls (`room.get_window_wall_info`); with no boundary every room wall counts as exterior. Interior windows are skipped by design.
- `draw_floor_plan` creates its output directory; never save to a hardcoded `output/` path from the caller's cwd without creating it.
- Editor build: Vite bundles `src/` and Tailwind; `editor/dist/` is build output, never committed. Asset filenames are content-hashed by Vite.
- Editor persistence is a plan in localStorage (`floorplan-autosave-v1`), restored on boot and autosaved on document change in `src/App.tsx`. Keep import/export and autosave on the same plan shape. The key predates the React port; do not rename it or existing autosaves are orphaned.
- Fonts: style files use DejaVu Sans (present everywhere), not Arial.

## How to run and test

- Renderer: `pip install -e "renderer[dev]"`, then `ruff check renderer/src renderer/tests`, `pytest renderer/tests -q`, `floorplan render examples/floor_plan.yaml --output-dir output`.
- Editor: `cd editor && npm install`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run browser-check` for the headless interaction check against the production build. `npm run dev` serves with hot reload on the next free port from 5173.
