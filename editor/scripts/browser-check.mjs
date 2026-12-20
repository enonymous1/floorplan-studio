#!/usr/bin/env node
/**
 * Real interaction check for the built editor, plus screenshots.
 *
 * Serves dist/ on the next available port, drives headless
 * Chromium via playwright-core (no browser download: uses
 * CHROME_PATH, a Playwright-cache Chromium, or a system Chrome),
 * and exercises the editor the way a user does:
 *   draw a wall and a room by dragging, Export JSON and parse the
 *   download, Undo/Redo, Load sample, theme Light/Dark, open the
 *   object library and place stairs, draw dimension lines over
 *   the sample with Show Dimensions on and edit dimension labels
 *   by double-clicking them.
 * Any failed assertion exits nonzero. Page errors fail the run;
 * console errors are reported.
 *
 * With --screenshots, also writes the README set to
 * docs/assets/ (desktop dark/light, object-library dialog,
 * mobile dark/light as Pixel 7 emulation) and a manifest with
 * device/viewport/DPR/touch/UA per shot. Without the flag,
 * screenshots go to a temp directory and nothing in the repo
 * changes.
 *
 * Prerequisite: npm run build
 * Usage (single line, PowerShell-safe):
 *   npm run browser-check
 *   npm run screenshots
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SHOTS = process.argv.includes('--screenshots')
  ? join(ROOT, '..', 'docs', 'assets')
  : join(tmpdir(), 'floorplan-browser-check');
const PREFERRED_PORT = 8791;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html missing, run npm run build first.');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function serveDist() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
      const file = join(DIST, path);
      if (!file.startsWith(DIST) || !existsSync(file)) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    const tryPort = (port, attemptsLeft) => {
      server.once('error', () => {
        if (attemptsLeft <= 0) throw new Error('No free port for browser check');
        tryPort(port + 1, attemptsLeft - 1);
      });
      server.listen(port, '127.0.0.1', () => resolve({ server, port }));
    };
    tryPort(PREFERRED_PORT, 20);
  });
}

function findChromium() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache).sort().reverse()) {
      const candidates = [
        join(cache, entry, 'chrome-linux64', 'chrome'),
        join(cache, entry, 'chrome-linux', 'chrome'),
        join(cache, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const candidate of [
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

let failures = 0;
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL - ${name}${detail ? `: ${detail}` : ''}`);
  }
}

const executablePath = findChromium();
if (!executablePath) {
  console.error('No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary.');
  process.exit(1);
}
const { server, port } = await serveDist();
const base = `http://127.0.0.1:${port}/`;
console.log(`Serving dist at ${base} (browser: ${executablePath})`);
const launchArgs = process.env.BROWSER_CHECK_PROXY
  ? [`--proxy-server=${process.env.BROWSER_CHECK_PROXY}`, '--ignore-certificate-errors']
  : [];
const browser = await chromium.launch({ executablePath, args: launchArgs });
const manifest = { generated: new Date().toISOString(), shots: [] };

async function shot(page, file, label, theme, deviceInfo) {
  await page.screenshot({ path: join(SHOTS, file), scale: 'css' });
  manifest.shots.push({ file, label, theme, ...deviceInfo });
  console.log(`shot - ${file}`);
}


// Regression guard for the v3.0.1 clipped theme menu: the menu
// used to render inside the sidebar scroll box and was cut to a
// sliver at its right edge. Assert the open menu is fully inside
// the viewport and actually hit-testable at its corners (not
// clipped or covered by the sidebar), with all options readable.
async function checkThemeMenu(page, label) {
  await page.click('#theme-menu-btn');
  await page.waitForSelector('#theme-menu');
  await page.waitForTimeout(100);
  const result = await page.evaluate(() => {
    const menu = document.getElementById('theme-menu');
    const r = menu.getBoundingClientRect();
    const points = [
      [r.left + 4, r.top + 4],
      [r.right - 4, r.top + 4],
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + 4, r.bottom - 4],
      [r.right - 4, r.bottom - 4],
    ];
    const hit = points.every(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return el && menu.contains(el);
    });
    return {
      withinViewport: r.left >= 0 && r.top >= 0
        && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      hit,
      options: [...menu.querySelectorAll('[role="menuitemradio"]')]
        .map((el) => el.textContent.trim()),
      rect: [r.left, r.top, r.right, r.bottom].map(Math.round),
    };
  });
  check(`theme menu fully visible (${label})`,
    result.withinViewport && result.hit
      && result.options.length === 3
      && result.options.some((t) => t.includes('Light'))
      && result.options.some((t) => t.includes('Dark'))
      && result.options.some((t) => t.includes('Auto')),
    JSON.stringify(result));
}

// Regression guard for the v3.0.2 sidebar/scrollbar defects:
// the canvas was container + 1000px inside an overflow-auto box
// (permanent scrollbars, dead slack, a gutter strip right of
// the scrollbar) and the global scrollbar-gutter ate 20px of
// sidebar width so Plan labels wrapped. Assert exact-fit
// canvas flush to the viewport edges, no phantom scroll area,
// no page overflow, sidebar width equals canvas left offset,
// and Plan labels on one line.
async function checkLayout(page, label) {
  const r = await page.evaluate(() => {
    const c = document.getElementById('canvas-container');
    const cv = document.getElementById('floorPlanCanvas');
    const tb = document.getElementById('toolbar');
    const cr = cv.getBoundingClientRect();
    const buttons = ['export-json-btn', 'export-yaml-btn', 'import-btn', 'load-sample-btn']
      .map((id) => {
        const b = document.getElementById(id);
        const range = document.createRange();
        range.selectNodeContents(b);
        return {
          id,
          lines: Math.round(range.getBoundingClientRect().height
            / parseFloat(getComputedStyle(b).lineHeight)),
        };
      });
    return {
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      containerClient: [c.clientWidth, c.clientHeight],
      containerScroll: [c.scrollWidth, c.scrollHeight],
      canvasSize: [cv.width, cv.height],
      canvasRect: [cr.left, cr.right, cr.bottom].map(Math.round),
      toolbarRight: Math.round(tb.getBoundingClientRect().right),
      buttons,
    };
  });
  const ok = r.docScrollW <= r.innerW
    && r.containerScroll[0] <= r.containerClient[0] + 1
    && r.containerScroll[1] <= r.containerClient[1] + 1
    && r.canvasSize[0] === r.containerClient[0]
    && r.canvasSize[1] === r.containerClient[1]
    && r.canvasRect[0] === r.toolbarRight
    && r.canvasRect[1] === r.innerW
    && r.canvasRect[2] === r.innerH
    && r.buttons.every((b) => b.lines === 1);
  check(`layout exact-fit, no phantom scroll (${label})`, ok, JSON.stringify(r));
}

async function autosavePlan(page) {
  const raw = await page.evaluate(() => localStorage.getItem('floorplan-autosave-v1'));
  return raw ? JSON.parse(raw) : null;
}

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(`console error: ${msg.text()}`);
  });
  await page.goto(base);
  await page.waitForSelector('#floorPlanCanvas');
  await page.waitForTimeout(450); // modal-open guard delay
  check('editor loads with toolbar', await page.locator('#wall-tool').isVisible());
  check('Auto theme follows dark system',
    await page.evaluate(() => document.documentElement.classList.contains('dark')));

  const box = await page.locator('#floorPlanCanvas').boundingBox();
  check('canvas has a bounding box', Boolean(box));
  const drag = async (x1, y1, x2, y2) => {
    await page.mouse.move(box.x + x1, box.y + y1);
    await page.mouse.down();
    await page.mouse.move(box.x + x2, box.y + y2, { steps: 12 });
    await page.mouse.up();
  };

  // Draw a wall (default tool), then a room.
  await drag(300, 250, 700, 250);
  await page.click('#rect-tool');
  await drag(350, 350, 650, 550);
  await page.waitForTimeout(150);
  let plan = await autosavePlan(page);
  check('autosave holds the drawn wall', plan?.walls?.length === 1,
    JSON.stringify(plan?.walls));
  check('autosave holds the drawn room', plan?.rooms?.length === 1);
  check('room size is 15 x 10 ft',
    plan?.rooms?.[0]?.rect?.[2] === 15 && plan?.rooms?.[0]?.rect?.[3] === 10,
    JSON.stringify(plan?.rooms?.[0]?.rect));

  // Export JSON and parse the actual download.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#export-json-btn'),
  ]);
  const downloadPath = await download.path();
  const exported = JSON.parse(readFileSync(downloadPath, 'utf8'));
  check('exported JSON has the wall and room',
    exported.walls?.length === 1 && exported.rooms?.length === 1);
  check('exported plan is version 1', exported.version === 1);

  // Undo removes the room, Redo restores it.
  await page.click('#undo-btn');
  await page.waitForTimeout(150);
  plan = await autosavePlan(page);
  check('undo removes the room', plan?.rooms?.length === 0 && plan?.walls?.length === 1);
  await page.click('#redo-btn');
  await page.waitForTimeout(150);
  plan = await autosavePlan(page);
  check('redo restores the room', plan?.rooms?.length === 1);

  // Load sample, show dimensions, desktop dark shot.
  await page.click('#load-sample-btn');
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('floorplan-autosave-v1');
    return raw && JSON.parse(raw).rooms.length > 5;
  });
  plan = await autosavePlan(page);
  check('sample plan loaded', plan.rooms.length > 5, `${plan.rooms.length} rooms`);
  await checkLayout(page, 'desktop 1440x900');
  await page.check('#show-dims-toggle');
  await page.waitForTimeout(250);
  const desktopInfo = {
    device: 'Desktop Chrome (headless Chromium, emulated viewport)',
    viewport: '1440x900', deviceScaleFactor: 1, touch: false,
    userAgent: await page.evaluate(() => navigator.userAgent),
  };
  await shot(page, 'editor-desktop-dark.png',
    'Sample plan loaded, Show Dimensions on', 'dark', desktopInfo);

  // Theme menu open over the canvas: regression shot + check
  // that it is not clipped by the sidebar (v3.0.1 bug).
  await checkThemeMenu(page, 'desktop 1440x900');
  await shot(page, 'editor-theme-menu-dark.png',
    'Theme menu open beside the frozen sidebar header', 'dark', desktopInfo);

  // Light theme via the theme menu, same seeded data as the
  // dark shot, then back to Dark for the dialog shot.
  await page.getByRole('menuitemradio', { name: /Light/ }).click();
  await page.waitForTimeout(200);
  check('Light theme removes the dark class',
    await page.evaluate(() => !document.documentElement.classList.contains('dark')));
  check('theme mode is stored, not the resolved theme',
    await page.evaluate(() => localStorage.getItem('floorplan-theme')) === 'light');
  await shot(page, 'editor-desktop-light.png',
    'Sample plan loaded, Show Dimensions on', 'light', desktopInfo);
  await page.click('#theme-menu-btn');
  await page.getByRole('menuitemradio', { name: /Dark/ }).click();
  await page.waitForTimeout(200);

  // Object library dialog shot, then place stairs.
  await page.click('#objects-tool');
  await page.waitForSelector('#object-library-modal');
  await shot(page, 'editor-object-library-dark.png',
    'Object library dialog over the sample plan', 'dark', desktopInfo);
  await page.click('[data-object-type="stairs"]');
  await page.mouse.click(box.x + 720, box.y + 450);
  await page.waitForTimeout(200);
  plan = await autosavePlan(page);
  check('stairs placed from the object library',
    plan.objects?.some((o) => o.kind === 'stairs') === true);

  await context.close();

  // Mobile pair: Pixel 7 emulation, sample plan, both themes.
  for (const scheme of ['dark', 'light']) {
    const mobile = await browser.newContext({
      ...devices['Pixel 7'],
      colorScheme: scheme,
      acceptDownloads: true,
    });
    const mpage = await mobile.newPage();
    mpage.on('pageerror', (err) => pageErrors.push(String(err)));
    await mpage.goto(base);
    await mpage.waitForSelector('#floorPlanCanvas');
    await mpage.waitForTimeout(450);
    await mpage.click('#load-sample-btn');
    await mpage.waitForFunction(() => {
      const raw = localStorage.getItem('floorplan-autosave-v1');
      return raw && JSON.parse(raw).rooms.length > 5;
    });
    await mpage.waitForTimeout(250);
    await shot(mpage, `editor-mobile-${scheme}.png`,
      'Sample plan loaded', scheme, {
        device: 'Pixel 7 (Playwright device emulation, not a real device)',
        viewport: `${devices['Pixel 7'].viewport.width}x${devices['Pixel 7'].viewport.height}`,
        deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
        touch: devices['Pixel 7'].hasTouch,
        userAgent: devices['Pixel 7'].userAgent,
      });
    await mobile.close();
  }


  // Dimension lines over the sample with Show Dimensions on:
  // the v3.0.3 bug painted each dimension label twice (its own
  // label plus the Show Dimensions overlay). Draw three lines
  // above the plan like the bug report, shoot it, then prove
  // label editing still works for a dimension, a room pair
  // value, and a wall.
  {
    const dctx = await browser.newContext({
      viewport: { width: 938, height: 982 }, colorScheme: 'dark',
    });
    const dpage = await dctx.newPage();
    dpage.on('pageerror', (err) => pageErrors.push(String(err)));
    await dpage.goto(base);
    await dpage.waitForSelector('#floorPlanCanvas');
    await dpage.waitForTimeout(450);
    await dpage.click('#load-sample-btn');
    await dpage.waitForFunction(() => {
      const raw = localStorage.getItem('floorplan-autosave-v1');
      return raw && JSON.parse(raw).rooms.length > 5;
    });
    await dpage.check('#show-dims-toggle');
    const dbox = await dpage.locator('#floorPlanCanvas').boundingBox();
    const ddrag = async (x1, y1, x2, y2) => {
      await dpage.mouse.move(dbox.x + x1, dbox.y + y1);
      await dpage.mouse.down();
      await dpage.mouse.move(dbox.x + x2, dbox.y + y2, { steps: 12 });
      await dpage.mouse.up();
    };
    await dpage.click('#dim-tool');
    await ddrag(250, 110, 550, 110);
    await ddrag(300, 165, 600, 165);
    await ddrag(150, 220, 650, 220);
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    check('three dimension lines drawn over the sample',
      plan.dimensions?.length === 3, JSON.stringify(plan.dimensions));
    await shot(dpage, 'editor-dimensions-dark.png',
      'Dimension lines over the sample, Show Dimensions on', 'dark', {
        device: 'Desktop Chrome (headless Chromium, emulated viewport)',
        viewport: '938x982', deviceScaleFactor: 1, touch: false,
        userAgent: await dpage.evaluate(() => navigator.userAgent),
      });

    // Double-click the first dimension label (midpoint of the
    // line, label sits just above it) and change its length.
    await dpage.click('#select-tool');
    await dpage.mouse.dblclick(dbox.x + 400, dbox.y + 99);
    await dpage.waitForSelector('#dimension-editor');
    await dpage.fill('#dimension-editor', '10');
    await dpage.keyboard.press('Enter');
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    const edited = plan.dimensions?.[0];
    check('dimension label double-click edit applies',
      edited?.label === "10.00'"
        && Math.abs(Math.abs(edited.pos[1][0] - edited.pos[0][0]) - 10) < 0.01,
      JSON.stringify(edited));

    // Room pair editing: double-click the Garage width value
    // (left half of the centred "24.00' x 24.00'" pair).
    await dpage.mouse.dblclick(dbox.x + 600, dbox.y + 436);
    await dpage.waitForSelector('#dimension-editor');
    const pairValue = await dpage.inputValue('#dimension-editor');
    await dpage.fill('#dimension-editor', '25');
    await dpage.keyboard.press('Enter');
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    const garage = plan.rooms.find((r) => r.name === 'Garage');
    check('room pair width double-click edit applies',
      pairValue === '24.00' && garage?.rect?.[2] === 25,
      `${pairValue} ${JSON.stringify(garage?.rect)}`);

    // Wall length editing still works with Show Dimensions on.
    await dpage.click('#wall-tool');
    await ddrag(250, 60, 550, 60);
    await dpage.waitForTimeout(150);
    await dpage.click('#select-tool');
    await dpage.mouse.dblclick(dbox.x + 400, dbox.y + 45);
    await dpage.waitForSelector('#dimension-editor');
    await dpage.fill('#dimension-editor', '20');
    await dpage.keyboard.press('Enter');
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    const wall = plan.walls?.[plan.walls.length - 1];
    check('wall label double-click edit applies',
      wall && Math.abs(Math.abs(wall.pos[1][0] - wall.pos[0][0]) - 20) < 0.01,
      JSON.stringify(wall));

    // Door/window tags are smaller and object-coloured since
    // v3.0.5; their edit hit boxes must still sit on the
    // painted labels. Window tag on the Bedroom 3 north wall,
    // then a vertical door tag (Great Room to Master Bedroom).
    await dpage.mouse.dblclick(dbox.x + 101, dbox.y + 295);
    await dpage.waitForSelector('#dimension-editor');
    const windowValue = await dpage.inputValue('#dimension-editor');
    await dpage.fill('#dimension-editor', '5');
    await dpage.keyboard.press('Enter');
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    const windowLengths = plan.rooms.flatMap((r) => (r.windows ?? []).map(
      (w) => Math.hypot(w.pos[1][0] - w.pos[0][0], w.pos[1][1] - w.pos[0][1])));
    check('window tag double-click edit applies',
      windowValue === '4.00' && windowLengths.some((l) => Math.abs(l - 5) < 0.01),
      `${windowValue} ${JSON.stringify(windowLengths)}`);

    await dpage.mouse.dblclick(dbox.x + 341, dbox.y + 566);
    await dpage.waitForSelector('#dimension-editor');
    const doorValue = await dpage.inputValue('#dimension-editor');
    await dpage.fill('#dimension-editor', '3.5');
    await dpage.keyboard.press('Enter');
    await dpage.waitForTimeout(200);
    plan = await autosavePlan(dpage);
    const doorLengths = plan.rooms.flatMap((r) => (r.doors ?? []).map(
      (d) => Math.hypot(d.pos[1][0] - d.pos[0][0], d.pos[1][1] - d.pos[0][1])));
    check('vertical door tag double-click edit applies',
      doorValue === '3.00' && doorLengths.some((l) => Math.abs(l - 3.5) < 0.01),
      `${doorValue} ${JSON.stringify(doorLengths)}`);
    await dctx.close();
  }

  // Short viewport: the tool list scrolls, the frozen header
  // (Tools + theme button) must stay pinned and unclipped, and
  // the menu must still open whole. Plus Justin's viewport
  // shape (1876x1963 device px, about 938x982 CSS px).
  for (const vp of [{ width: 1000, height: 480 }, { width: 938, height: 982 }, { width: 1876, height: 1963 }]) {
    const ctx = await browser.newContext({ viewport: vp, colorScheme: 'dark' });
    const vpage = await ctx.newPage();
    vpage.on('pageerror', (err) => pageErrors.push(String(err)));
    await vpage.goto(base);
    await vpage.waitForSelector('#floorPlanCanvas');
    await vpage.waitForTimeout(450);
    await checkLayout(vpage, `${vp.width}x${vp.height}`);
    if (vp.width === 938) {
      await vpage.click('#load-sample-btn');
      await vpage.waitForFunction(() => {
        const raw = localStorage.getItem('floorplan-autosave-v1');
        return raw && JSON.parse(raw).rooms.length > 5;
      });
      await vpage.check('#show-dims-toggle');
      await vpage.waitForTimeout(250);
      await shot(vpage, 'editor-tall-dark.png',
        'Sample plan loaded, Show Dimensions on, tall viewport', 'dark', {
          device: 'Desktop Chrome (headless Chromium, emulated viewport)',
          viewport: '938x982', deviceScaleFactor: 1, touch: false,
          userAgent: await vpage.evaluate(() => navigator.userAgent),
        });
    }
    await vpage.evaluate(() => {
      const scroller = document.getElementById('toolbar-scroll');
      scroller.scrollTop = scroller.scrollHeight;
    });
    await vpage.waitForTimeout(100);
    const header = await vpage.evaluate(() => {
      const h = document.getElementById('toolbar-header').getBoundingClientRect();
      const b = document.getElementById('theme-menu-btn').getBoundingClientRect();
      const bar = document.getElementById('toolbar').getBoundingClientRect();
      return {
        headerTop: Math.round(h.top),
        headerVisible: h.bottom > 0 && h.top >= 0,
        buttonInsideSidebar: b.left >= bar.left && b.right <= bar.right,
        scrolled: document.getElementById('toolbar-scroll').scrollTop > 0,
      };
    });
    check(`frozen header pinned at ${vp.width}x${vp.height}`,
      header.headerTop === 0 && header.headerVisible && header.buttonInsideSidebar,
      JSON.stringify(header));
    await checkThemeMenu(vpage, `${vp.width}x${vp.height}`);
    await vpage.keyboard.press('Escape');
    await vpage.waitForTimeout(100);
    check(`theme menu closes on Escape at ${vp.width}x${vp.height}`,
      await vpage.locator('#theme-menu').count() === 0);
    await ctx.close();
  }

  check('no page errors', pageErrors.length === 0, pageErrors.join('; '));
} finally {
  await browser.close();
  server.close();
}

if (process.argv.includes('--screenshots')) {
  writeFileSync(join(SHOTS, 'screenshots-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`manifest - ${join(SHOTS, 'screenshots-manifest.json')}`);
}

if (failures > 0) {
  console.error(`browser-check: ${failures} failure(s)`);
  process.exit(1);
}
console.log('browser-check: all checks passed');
