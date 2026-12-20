// Guard for the README screenshot set: every shot named in the
// manifest exists on disk, and the set covers desktop and mobile
// in both themes plus a dialog state. Regenerate with
// `npm run build && npm run screenshots`.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'assets');

interface Shot {
  file: string;
  label: string;
  theme: string;
  device: string;
  viewport: string;
}

const manifest = JSON.parse(
  readFileSync(join(assetsDir, 'screenshots-manifest.json'), 'utf8'),
) as { shots: Shot[] };

describe('README screenshot set', () => {
  test('every manifest shot exists and is a real PNG', () => {
    expect(manifest.shots.length).toBeGreaterThanOrEqual(8);
    for (const shot of manifest.shots) {
      const path = join(assetsDir, shot.file);
      expect(existsSync(path), shot.file).toBe(true);
      const header = readFileSync(path).subarray(0, 8);
      expect([...header]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(shot.device).toBeTruthy();
      expect(shot.viewport).toMatch(/^\d+x\d+$/);
    }
  });

  test('covers desktop and mobile in both themes, plus a dialog', () => {
    const files = manifest.shots.map((s) => s.file);
    for (const expected of [
      'editor-desktop-dark.png',
      'editor-desktop-light.png',
      'editor-mobile-dark.png',
      'editor-mobile-light.png',
      'editor-object-library-dark.png',
      'editor-theme-menu-dark.png',
      'editor-tall-dark.png',
      'editor-dimensions-dark.png',
    ]) {
      expect(files).toContain(expected);
    }
  });
});
