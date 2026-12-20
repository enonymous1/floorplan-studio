# Workflows

Every GitHub Actions workflow in this repo, what runs it, and
where each action comes from. All actions are first-party
GitHub actions from the
[actions](https://github.com/actions) organization.

## CI (`.github/workflows/ci.yml`)

Runs on pushes to `main` and on pull requests. Three jobs:

- **python**: renderer lint (`ruff`), tests (`pytest`), and a
  sample render, across Ubuntu/Windows and Python 3.10 to 3.12.
- **editor**: editor typecheck, tests, and production build,
  across Node 20, 22, and 24.
- **contract**: the two halves together. Checks the editor
  version matches the top CHANGELOG entry, validates the
  examples against `schema/plan-v1.json`, renders a golden plan
  exported by the editor's own TypeScript (`npm run
  export-golden`) in the Python renderer, diffs the example
  JSON twin against a fresh conversion, and diffs the editor's
  bundled sample (`editor/public/sample-plan.json`) against the
  example JSON.

Actions used:

| Action | Vendor | Typical usage here |
| --- | --- | --- |
| [actions/checkout@v7](https://github.com/actions/checkout) | GitHub | Check out the repo at the triggering commit. |
| [actions/setup-python@v7](https://github.com/actions/setup-python) | GitHub | Install the matrix Python version for renderer jobs. |
| [actions/setup-node@v7](https://github.com/actions/setup-node) | GitHub | Install the matrix Node version, with npm caching keyed on `editor/package-lock.json`. |

## Pages (`.github/workflows/pages.yml`)

Deploys the built editor to GitHub Pages on pushes to `main`
that touch `editor/**` or the workflow itself, plus manual
dispatch. Renderer-only changes do not redeploy the site.
Validate, build, and deploy are separate jobs: uploading and
deploying in one job can hit the "Found 0 artifact(s)"
transient, and a split deploy job can simply be re-run.

- **validate**: `npm ci`, typecheck, tests.
- **build**: `npm ci`, `npm run build` (Vite), then configure
  Pages and upload `editor/dist` as the Pages artifact.
- **deploy**: publish the artifact to the `github-pages`
  environment.

One-time setup: Settings, Pages, Build and deployment, Source:
GitHub Actions.

Actions used, in addition to checkout and setup-node above:

| Action | Vendor | Typical usage here |
| --- | --- | --- |
| [actions/configure-pages@v6](https://github.com/actions/configure-pages) | GitHub | Read the Pages site configuration before upload. |
| [actions/upload-pages-artifact@v5](https://github.com/actions/upload-pages-artifact) | GitHub | Package `editor/dist` as the Pages deployment artifact. |
| [actions/deploy-pages@v5](https://github.com/actions/deploy-pages) | GitHub | Deploy the uploaded artifact to GitHub Pages. |

## Dependabot (`.github/dependabot.yml`)

Grouped monthly update checks for pip (`renderer/`), npm
(`editor/`), and GitHub Actions (repo root): one combined
pull request per ecosystem per month. Tailwind major
updates are ignored until the Tailwind 4 migration is
chosen deliberately. Dependabot is a GitHub-native service,
not a workflow; it opens pull requests that CI then gates.
