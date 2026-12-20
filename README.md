# floorplan-studio

[![CI](https://github.com/enonymous1/floorplan-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/enonymous1/floorplan-studio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Draw a floor plan in the browser, then render it as a print-ready
page. One repo, two halves, one shared plan format: the editor is
for drawing, the renderer is for printing, and the plan file is the
only coupling between them.

![floorplan-studio editor with the sample plan loaded, dark theme](docs/assets/editor-desktop-dark.png)

The editor with the bundled sample plan loaded and "Show
Dimensions" on (dark theme, desktop). The full screenshot set
(light theme, object library, mobile emulation) is under
[Screenshots](#screenshots).

## Description

`floorplan-studio` pairs two tools that were originally separate
projects:

- **`editor/`**: an interactive editor (walls, rooms, doors,
  windows, labels, dimensions, stairs, roads) with undo/redo,
  pan/zoom, and 20 px/ft grid snapping. It is React +
  TypeScript built with Vite: React owns the chrome (toolbar,
  modals, footer), and the plan itself is drawn imperatively on
  a canvas behind a ref, with no canvas library. It exports the
  shared plan format as JSON or YAML.
- **`renderer/`**: a Python CLI that turns a plan (YAML or
  JSON) into a scaled SVG, PNG, or PDF page with a title block,
  dimensions, and a north arrow.

The workflow the project exists for: draw in the editor,
**Export JSON/YAML**, then render:

```powershell
floorplan render floor-plan.json --output-dir output
```

That produces `floor_plan.<format>` plus a settings page and a
page-section diagram in the same directory.

The plan format (version 1) is feet, origin bottom-left, y
increasing upwards. Rooms are `[x, y, width, height]`; doors and
windows are axis-aligned `pos: [[x1, y1], [x2, y2]]` segments
with an optional `swing` of `"in"`, `"out"`, or `"none"` (an
open passageway with no leaf or arc, honoured by both the
editor canvas and the renderer). See
[Plan format](#plan-format) for the full shape.

## Prerequisites

- **Renderer:** Python 3.10 or newer, plus `pip`. The renderer
  depends on `matplotlib >= 3.8` and `PyYAML >= 6.0`; both are
  installed automatically by the install step below.
- **Editor (to run the deployed site):** any modern browser.
  The GitHub Pages deployment is the built editor; nothing to
  install.
- **Editor (to develop or self-host it):** Node.js 20.19 or
  newer and `npm`, to install dependencies and run the Vite
  build. The build output in `editor/dist/` is plain static
  files any web server can host.
- **To contribute:** Git, and the test commands in
  [Local Development](#local-development).

## Installation

### Renderer

From the repo root:

```powershell
pip install -e renderer
```

This installs the distribution `floorplan-studio` and provides
the `floorplan` command (the import package is also named
`floorplan`, so `python -m floorplan` works the same way).
Verify it:

```powershell
floorplan --version
floorplan render examples/floor_plan.yaml --output-dir output
```

For development, install with the dev extras instead:

```powershell
pip install -e "renderer[dev]"
```

### Editor

Install dependencies and start the Vite dev server (it picks
the next free port from 5173 and prints the URL):

```powershell
cd editor
npm install
npm run dev
```

For a production build to self-host, `npm run build` writes
static files to `editor/dist/`; serve that folder with any
static file server. Asset filenames are content-hashed by
Vite, so returning browsers never run a stale module graph.

## Usage

### Drawing a plan

Open the editor and pick a tool from the left toolbar: Select
(V), Wall (W), Room (R), Door (D), Window (I), Object library
(O, stairs and roads), Label (T), Dimension (M), Eraser (E).
Drag on the canvas to draw; the footer shows the cursor
position in feet and the zoom level. Middle-drag (or Ctrl-drag)
pans; the mouse wheel zooms toward the cursor.

- **Select** moves and resizes objects. Clicking a selected
  door toggles its hinge end or swing direction. Double-click
  a label or road to rename it; double-click a dimension
  label to edit its value.
- **Plan section** (bottom of the toolbar): **Export JSON**,
  **Export YAML**, **Import JSON**, and **Load sample**.
  Load sample loads the bundled sample house
  (`editor/public/sample-plan.json`, a copy of
  `examples/floor_plan.json`) straight into the canvas,
  no file needed: the way to try the editor on the
  Pages site. Loading a plan (Load sample, Import, or
  a restored autosave) also centres the view on it,
  zooming out to fit if needed, so a large plan does
  not land off-screen. Like Import, it replaces the canvas and
  resets Undo history, so export first if you want to
  keep your current work. Work is also autosaved
  to the browser's local storage as a plan, so a refresh
  restores the canvas. **Clear** empties the canvas and is
  undoable with Undo (Ctrl+Z) / Redo (Ctrl+Y).

The editor has Light, Dark, and Auto themes (the icon at the
top of the toolbar; Auto follows your system and is the
default). Both the chrome and the canvas palette follow the
theme.

### Rendering a plan

```powershell
floorplan render examples/floor_plan.yaml --output-dir output
floorplan render examples/floor_plan.json --format png --output-dir output
floorplan convert examples/floor_plan.yaml floor-plan.json
```

`floorplan render` writes three files to the output directory
(created when missing): `floor_plan.<format>`,
`floor_plan_settings.<format>`, and
`floor_plan_page_sections.<format>`. Options: `--style` (a
style YAML; otherwise the bundled style is used),
`--format svg|png|pdf`, `--title`, `--address`, `--date`.
Precedence is CLI flags, then plan metadata, then the style
file.

Convert between formats with `floorplan convert`; the output
format is chosen by the file suffix (`.yaml`/`.yml`/`.json`).

### Example output

The image below is the real output of the renderer on
`examples/floor_plan.yaml`, not a mockup:

![Rendered sample plan](docs/demo.svg)

### Plan format

Plans are JSON or YAML with the same shape. Only `rooms` is
required (it may be empty). All coordinates are feet, origin
bottom-left, y increasing upwards, the opposite vertical
direction from the editor canvas, which is flipped at the
editor boundary in `editor/src/plan.ts` (20 px/ft, lossless
both ways; the renderer centres the plan on the page, so
exported y values being negative is fine).

```json
{
  "version": 1,
  "title": "Residential Floor Plan",
  "address": "123 Main Street",
  "date": "2025-09-19",
  "boundary": [[0, 0], [32, 0], [32, 27], [0, 27]],
  "rooms": [
    {
      "name": "Living Room",
      "rect": [0, 0, 20, 15],
      "doors": [{ "pos": [[10, 0], [13, 0]], "swing": "in" }],
      "windows": [{ "pos": [[2, 15], [8, 15]] }]
    }
  ]
}
```

Optional sections: `walls` (standalone segments), `openings`
(door/window segments that lie on no room edge),
`labels` (`text`, `point`, `rotation`), `dimensions`
(`pos`, `label`), and `objects` (`kind: stairs|road`,
`rect`, `label`). A door/window segment lying on a room edge
attaches to the first such room (within 0.01 ft), so the
renderer cuts a door gap in that wall; segments on no room
edge stay as `openings`. Editor-only door fields
(`swingDirection`, `hingeAtStart`) ride along under an
`editor` key and are restored on import; the renderer ignores
them. A plan's `boundary` has no canvas object in the editor:
it is preserved on import and re-exported unchanged, and the
renderer uses it for exterior-wall checks.

The sample in `examples/floor_plan.yaml` and its JSON twin
`examples/floor_plan.json` show every section in use except
`objects`. Style lives separately in
`examples/floor_plan_style.yaml` (also bundled with the
renderer): paper size, scale, palette with `@key` references,
line/text styles, and dimension/window/door settings. The
address and date in the sample style are fictional example
data.

## Architecture

![Architecture: editor and renderer sharing the plan format](docs/assets/architecture.svg)

The data flow is one-directional and deliberately boring:
canvas objects, then `editor/src/plan.ts`, then plan v1
(JSON/YAML), then the `renderer` loader, then `Plan`/`Room`, then the
matplotlib page. The style file is a second, independent
input to the renderer only; the editor never reads it.
Neither half imports or calls the other, so either half can
be replaced (a new editor, a second renderer backend) as long
as it speaks plan v1. The format's validation lives in both
halves today (`data_loader.py` and `plan.ts: validatePlan`);
a JSON Schema contract is the recommended single source of
truth for the format's shape, with the hand-written validators
keeping only the semantic rules (axis-alignment, positive
sizes). Inside the editor, canvas objects are a TypeScript
discriminated union (`wall`, `rect`, `door`, `window`, `label`,
`dim`, `stairs`, `road`), document state and undo history live
in a reducer (`src/state.ts`), and `src/drawing.ts` paints the
canvas imperatively from that state. React never renders the
plan itself; it renders everything around it.

```text
editor/                 Browser editor (React 19, TypeScript, Vite, Tailwind 4)
  index.html            Page shell, theme bootstrap, font
  src/main.tsx          React entry point
  src/App.tsx           Canvas interaction, persistence, import/export
  src/components/       Toolbar (with theme menu) and modals
  src/state.ts          Document state + undo/redo reducer
  src/drawing.ts        Imperative canvas rendering, both palettes
  src/utils.ts          Snapping, hit-testing, handles
  src/plan.ts           Shared-format conversion + YAML serializer (pure, tested)
  src/theme.ts          Light/Dark/Auto mode handling
  public/sample-plan.json  Bundled sample (copy of examples/floor_plan.json)
  tests/                Plan conversion, reducer, utils, screenshot guard
renderer/               Python package (matplotlib + PyYAML)
  src/floorplan/        cli, data_loader, style_loader, drawing, room, models
  tests/                Loader, rendering, CLI tests
examples/               Sample plan (YAML + JSON) and style file
docs/demo.svg           Real renderer output on the sample plan
```

## Local Development

### Renderer

```powershell
cd renderer
pip install -e ".[dev]"
ruff check src tests
pytest
```

Run the sample render from the repo root to check your
changes end to end:

```powershell
floorplan render examples/floor_plan.yaml --output-dir output
floorplan render examples/floor_plan.json --format png --output-dir output
```

To validate a plan against the format contract
(`schema/plan-v1.json`, enforced in CI; needs the
`jsonschema` package, which is not a renderer runtime
dependency):

```powershell
python scripts/check-schema.py examples/floor_plan.yaml examples/floor_plan.json
```

To check the JSON twin still matches the YAML (it is
described as generated, so keep it honest):

```powershell
floorplan convert examples/floor_plan.yaml /tmp/check.json
diff /tmp/check.json examples/floor_plan.json
```

### Editor

```powershell
cd editor
npm install
npm run typecheck
npm test
npm run build
npm run browser-check
```

`npm test` runs the vitest suites: plan conversion (attachment,
round-trip, YAML), the undo/redo reducer, canvas utils, and a
guard that the README screenshot set exists. `npm run build`
typechecks and writes the production bundle to `editor/dist/`.
`npm run browser-check` then serves that build and drives it in
headless Chromium (draw a wall and a room, export and parse the
JSON, undo/redo, Load sample, theme switch, place stairs); it
needs a local Chrome/Chromium or `CHROME_PATH` set, and it is
not part of CI. `npm run dev` serves the editor with hot reload
for manual canvas checks.

### Before submitting a change

Run the full gates from a fresh extraction, not just
in-place: `pytest`, `ruff check renderer/src
renderer/tests`, `npm run typecheck`, `npm test`,
`npm run build`, `npm run browser-check`, and a CLI render of
both example files.
Keep the export's existing habit: a gate that only passes
in your working tree has not passed.

## Deployment

No release automation exists yet; the steps below are the
manual process, and a tag-triggered workflow (tests → build →
publish/deploy) is the recommended next automation.

### Editor to GitHub Pages (static site)

The editor deploys to GitHub Pages from
`.github/workflows/pages.yml`: on push to `main` touching
`editor/**` (or the workflow itself), or on manual dispatch,
it validates (typecheck and tests), builds with Vite, and
deploys `editor/dist/` as three separate jobs. The build uses
a relative base path, so it works under the project subpath
(`https://enonymous1.github.io/floorplan-studio/`) and at a
domain root, and Load sample fetches `sample-plan.json`
relative to the page. The one external dependency is the Inter
font from Google Fonts; the page falls back to the system
sans-serif font offline. See
[docs/workflows.md](docs/workflows.md) for every workflow and
action.

One-time setup in the repo: Settings, Pages, Build and
deployment, Source: GitHub Actions. Open the published URL,
draw a room, and Export JSON to smoke-test the deployment: the
editor has no server component, so a successful page load plus
one export is the whole check. Keep the workflow's path filter
scoped to `editor/**` (plus the workflow file itself, so its
first push deploys) so renderer-only changes do not redeploy
the site.

### Renderer to PyPI

The distribution name is `floorplan-studio`; the installed
command and import package remain `floorplan`.

```powershell
cd renderer
python -m pip install --upgrade build twine
python -m build
python -m twine upload dist/*
```

Verify the published package in a clean environment before
announcing it:

```powershell
pip install floorplan-studio
floorplan --version
floorplan render examples/floor_plan.yaml --output-dir output
```

Note: `examples/floor_plan.yaml` is not shipped in the
package, so the verify step above needs a checkout (or any
plan file) alongside the install. A release checklist that
includes the clean-environment install, the sample render,
and a GitHub Release with the changelog entry is worth more
than the publish command itself.

### Versioning

The editor version lives in `editor/package.json` and must
match the top entry in `CHANGELOG.md` (CI checks this). The
renderer version in `renderer/pyproject.toml` moves only when
the renderer changes: 3.0.0 rewrote the editor and left the
renderer at 2.2.5, so the two numbers are deliberately not in
lockstep. Tag a release as `vX.Y.Z` after merging, and keep
`CHANGELOG.md` updated in the same change; the changelog is
the release notes' source of truth.

## Screenshots

Captured from the production build with the bundled sample
plan loaded (`npm run screenshots`; device, viewport, and
theme per shot are recorded in
`docs/assets/screenshots-manifest.json`). Desktop shots are a
1440x900 headless-Chromium viewport; mobile shots are Pixel 7
device emulation, not a real device.

![Editor, desktop, dark theme](docs/assets/editor-desktop-dark.png)

![Editor, desktop, light theme](docs/assets/editor-desktop-light.png)

![Object library dialog, dark theme](docs/assets/editor-object-library-dark.png)

![Theme menu open beside the frozen sidebar header, dark theme](docs/assets/editor-theme-menu-dark.png)

![Editor, tall 938x982 viewport, dark theme](docs/assets/editor-tall-dark.png)

![Dimension lines over the sample plan, Show Dimensions on, dark theme](docs/assets/editor-dimensions-dark.png)

| Mobile, dark (emulated) | Mobile, light (emulated) |
| --- | --- |
| ![Editor, mobile, dark theme](docs/assets/editor-mobile-dark.png) | ![Editor, mobile, light theme](docs/assets/editor-mobile-light.png) |

## Known limits

- Windows are only drawn when they lie on an exterior wall
  (or, with no boundary, on a room wall). Interior windows
  in the data are skipped by design, matching the original
  renderer.
- Diagonal door/window segments are rejected by the loader;
  walls may be diagonal.
- Stairs and roads render as labelled rectangles, not as
  the editor's stepped/road drawing.
- The editor imports JSON only. A YAML export can be
  converted back to JSON with
  `floorplan convert plan.yaml plan.json` and then imported.
- A plan larger than the page at the style's scale is
  centred and clipped, not fitted to the page; there is no
  fit-to-page option yet.
- The editor is desktop-first. It loads and the sample plan
  fits on a phone-width viewport, but the fixed toolbar takes a
  quarter of the width and drawing is mouse-driven: touch
  drawing is not implemented, and no real-device testing has
  been done (the mobile screenshots are device emulation).
- Canvas interaction is covered by the headless
  `browser-check` script (draw, export, undo/redo, sample,
  theme, object placement), not by CI; resize/rotate handles,
  dimension editing, and modal cancel paths are exercised by
  hand, not by that script.

## Contributing

Issues and pull requests are welcome. Please run the gates
in [Local Development](#local-development) before submitting,
keep the plan format backward-compatible (or propose the
version bump and migration together), and do not rewrite one
half in the other's language: the two-stack design is
intentional. If you change how the editor looks, regenerate
the screenshots (`npm run build && npm run screenshots`) and
look at them before committing.

## License

MIT. See [LICENSE](LICENSE).

## History

Version 2.0.0 merges two February 2026 projects: the Python
renderer (`ss-floorplan`) and the browser editor
(`ss-floor_plan_creator`), into this single repo,
`floorplan-studio`, under a shared plan format, keeping both
stacks. This is a squashed export: the earlier single-commit
histories under a student identity are intentionally not
included. Version 2.1.0 applies the staff-review fixes:
style validation with clean CLI errors, a shared
editor/renderer wall tolerance, a bounded undo history,
the plan-format JSON Schema with a CI contract job, and the
version single-sourced from `pyproject.toml`. Version
2.1.1 fixes the sample render: doors draw as a leaf plus a
full quarter-circle arc, the north-arrow "N" sits above the
arrow tip, and the sample plan no longer has a Hallway
duplicating the Bathroom or a Garage outside the boundary.
Version 2.2.0 rebuilds the sample's circulation (a real
Hallway, a front door, an open Living-Kitchen passage)
and adds `swing: "none"` for passageways. Version 2.2.1
replaces that full-width hallway with the typical
small-house pattern: open living/kitchen south, a short
central hall in the bedroom wing north. Version 2.2.2
rebuilds the sample again, after a published
split-bedroom ranch (Houseplans 430-10) rather than an
invented tiling: a 22 x 20 ft garage with a 16 ft double
door, mudroom garage entry, great room with a street-side
front door, kitchen/dining open at the rear, a primary
suite (bedroom, closet, bath) in the west wing, and a
single-loaded hall serving the east bedrooms, drawn at
1/8" on a landscape sheet so the 74 ft house fits its
page. Version 2.2.3 rebuilds the sample again, after
the reference plan supplied with it (68 x 34.5 ft):
a small hall junction instead of a long dead-end
hallway, a master bedroom with separate doors to its
closet and its bath instead of a closet-to-bath
series, and a 14 ft open passage between the Great
Room and Kitchen/Dining. See [CHANGELOG.md](CHANGELOG.md)
for what changed and what was removed. Version 2.2.4
adds the GitHub Pages workflow for the editor and a
Load sample button that loads the bundled sample house
into the canvas, so the Pages site is usable without
hunting down an example file first. Version 3.0.0 rewrites
the editor in React and TypeScript (Vite build, reducer
state, typed plan conversion, Light/Dark/Auto themes) with
the canvas still imperative and the plan format and Python
renderer unchanged. Version 3.0.1 fixes the editor drawing
found in the 3.0.0 screenshot review: `swing: "none"`
passages draw as openings with no leaf or arc, imported
door leaves land in the room their `swing` names, room
names are painted in their rects, and the toolbar is wide
enough for its button labels. Version 3.0.2 fixes the theme
menu being clipped by the sidebar: the dropdown portals out
of the scrolling sidebar, the Tools/theme header is frozen
at the top, and the dimension editor is clamped on-canvas.
