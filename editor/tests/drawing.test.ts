// Canvas drawing behavior that unit tests can pin down with a
// recording stub context: swing "none" paints no leaf or arc, a
// swinging door paints both, and room names are drawn (offset
// clear of the dimension pair, skipped for tiny rects). Pixel
// appearance itself is verified by browser-check screenshots.
import { describe, expect, test } from 'vitest';
import { DARK_PALETTE, drawObject } from '../src/drawing';
import type { Scene } from '../src/drawing';
import type { DoorObject, RoomObject } from '../src/plan';

interface Recorded {
  arcs: number;
  lineTos: [number, number][];
  fillTexts: { text: string; x: number; y: number }[];
}

function stubCtx(): { ctx: CanvasRenderingContext2D; recorded: Recorded } {
  const recorded: Recorded = { arcs: 0, lineTos: [], fillTexts: [] };
  const stub = {
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo(x: number, y: number) { recorded.lineTos.push([x, y]); },
    stroke() {},
    strokeRect() {},
    fillRect() {},
    arc() { recorded.arcs += 1; },
    fill() {},
    setLineDash() {},
    translate() {},
    rotate() {},
    measureText(text: string) { return { width: text.length * 8 }; },
    fillText(text: string, x: number, y: number) {
      recorded.fillTexts.push({ text, x, y });
    },
  };
  return { ctx: stub as unknown as CanvasRenderingContext2D, recorded };
}

function scene(overrides: Partial<Scene> = {}): Scene {
  return {
    objects: [],
    selected: null,
    showAllDimensions: false,
    view: { panX: 0, panY: 0, scale: 1 },
    palette: DARK_PALETTE,
    preview: null,
    ...overrides,
  };
}

const passage: DoorObject = {
  type: 'door', x1: 0, y1: 0, x2: 320, y2: 0,
  swingDirection: 1, hingeAtStart: true, swing: 'none',
};
const swinging: DoorObject = { ...passage, x2: 60, swing: 'in' };

describe('door drawing', () => {
  test('swing none draws the opening segment only, no leaf or arc', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, passage, scene());
    expect(recorded.arcs).toBe(0);
    // One lineTo: the dashed opening segment itself. A leaf
    // would add a second.
    expect(recorded.lineTos).toEqual([[320, 0]]);
  });

  test('a swinging door draws leaf and arc', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, swinging, scene());
    expect(recorded.arcs).toBe(1);
    expect(recorded.lineTos).toHaveLength(2);
  });
});

describe('room name drawing', () => {
  const hall: RoomObject = { type: 'rect', name: 'Hall', x: 0, y: 0, w: 80, h: 230 };

  test('name is drawn centred in the rect', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, hall, scene());
    expect(recorded.fillTexts).toEqual([{ text: 'Hall', x: 40, y: 115 }]);
  });

  test('name moves above the dimension pair when dimensions show', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, hall, scene({ showAllDimensions: true }));
    expect(recorded.fillTexts).toHaveLength(1);
    // Dimension width text ends just above the centre (115);
    // the name centre must clear it.
    expect(recorded.fillTexts[0]!.y).toBeLessThan(115 - 14);
  });

  test('tiny rects get no name instead of a spill', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, { type: 'rect', name: 'Closet', x: 0, y: 0, w: 30, h: 30 }, scene());
    expect(recorded.fillTexts).toEqual([]);
  });

  test('names drop out at fit-to-phone zoom instead of spilling', () => {
    const { ctx, recorded } = stubCtx();
    const garage: RoomObject = { type: 'rect', name: 'Garage', x: 0, y: 0, w: 480, h: 480 };
    drawObject(ctx, garage, scene({ view: { panX: 0, panY: 0, scale: 0.15 } }));
    expect(recorded.fillTexts).toEqual([]);
  });

  test('unnamed rects draw no text', () => {
    const { ctx, recorded } = stubCtx();
    drawObject(ctx, { type: 'rect', x: 0, y: 0, w: 200, h: 200 }, scene());
    expect(recorded.fillTexts).toEqual([]);
  });
});
