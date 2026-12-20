// Canvas drawing behavior that unit tests can pin down with a
// recording stub context: swing "none" paints no leaf or arc, a
// swinging door paints both, room names are drawn (offset clear
// of the dimension pair, skipped for tiny rects), dimension
// objects paint exactly one label in every state, and the
// room-centred pair renders as width x height. Pixel appearance
// itself is verified by browser-check screenshots.
import { describe, expect, test } from 'vitest';
import {
  DARK_PALETTE, LIGHT_PALETTE, PRIMARY_DIMENSION_FONT_PX,
  SECONDARY_DIMENSION_FONT_PX, drawObject, drawScene,
} from '../src/drawing';
import type { Scene } from '../src/drawing';
import type {
  DimObject, DoorObject, RoomObject, WallObject, WindowObject,
} from '../src/plan';

interface Recorded {
  arcs: number;
  lineTos: [number, number][];
  fillTexts: { text: string; x: number; y: number }[];
  textStyles: { text: string; fillStyle: unknown; font: string }[];
}

function stubCtx(): { ctx: CanvasRenderingContext2D; recorded: Recorded } {
  const recorded: Recorded = { arcs: 0, lineTos: [], fillTexts: [], textStyles: [] };
  const stub = {
    canvas: { width: 800, height: 600 },
    clearRect() {},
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
    scale() {},
    rotate() {},
    measureText(text: string) { return { width: text.length * 8 }; },
    fillText(text: string, x: number, y: number) {
      recorded.fillTexts.push({ text, x, y });
      recorded.textStyles.push({
        text,
        fillStyle: (stub as { fillStyle?: unknown }).fillStyle,
        font: (stub as { font?: string }).font ?? '',
      });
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

describe('dimension object labels', () => {
  // 14 ft horizontal dimension, as drawn above the sample plan
  // in the bug report: with Show Dimensions on, the overlay
  // used to paint a second copy of this label over the first.
  const dim: DimObject = { type: 'dim', x1: 0, y1: 0, x2: 280, y2: 0, dist: "14.00'" };

  for (const showAllDimensions of [false, true]) {
    for (const selected of [false, true]) {
      test(`exactly one label, showAll=${showAllDimensions} selected=${selected}`, () => {
        const { ctx, recorded } = stubCtx();
        const hitBoxes = drawScene(ctx, scene({
          objects: [dim],
          selected: selected ? dim : null,
          showAllDimensions,
        }));
        expect(recorded.fillTexts.filter((f) => f.text === "14.00'")).toHaveLength(1);
        // The edit hit box survives in every state, centred on
        // the painted label (midpoint, one line above the line).
        expect(hitBoxes).toHaveLength(1);
        expect(hitBoxes[0]).toMatchObject({ object: dim, type: 'length', x: 140, y: -11 });
      });
    }
  }

  test('vertical dimension hit box centres on the rotated label', () => {
    const { ctx, recorded } = stubCtx();
    const vertical: DimObject = { type: 'dim', x1: 0, y1: 0, x2: 0, y2: 200, dist: "10.00'" };
    const hitBoxes = drawScene(ctx, scene({ objects: [vertical], showAllDimensions: true }));
    expect(recorded.fillTexts.filter((f) => f.text === "10.00'")).toHaveLength(1);
    expect(hitBoxes).toHaveLength(1);
    // Label sits beside the line, not above its midpoint.
    expect(hitBoxes[0]!.x).toBeCloseTo(11);
    expect(hitBoxes[0]!.y).toBeCloseTo(100);
  });
});

describe('room dimension pair', () => {
  const bedroom: RoomObject = {
    type: 'rect', name: 'Bedroom 3', x: 0, y: 0, w: 240, h: 230,
  };

  test('wide room: single line with multiplication sign, two hit boxes', () => {
    const { ctx, recorded } = stubCtx();
    const hitBoxes = drawScene(ctx, scene({
      objects: [bedroom], showAllDimensions: true,
    }));
    const pair = recorded.fillTexts.filter((f) => f.text.includes('×'));
    expect(pair).toEqual([{ text: "12.00' × 11.50'", x: 120, y: 115 }]);
    expect(hitBoxes.map((b) => b.type)).toEqual(['width', 'height']);
    // Each hit box centres on its own value, width left of
    // height, both on the pair line.
    expect(hitBoxes[0]!.x).toBeLessThan(120);
    expect(hitBoxes[1]!.x).toBeGreaterThan(120);
    expect(hitBoxes[0]!.y).toBe(115);
    expect(hitBoxes[1]!.y).toBe(115);
  });

  test('narrow room: stacked, sign joins the lines, name clear above', () => {
    const { ctx, recorded } = stubCtx();
    const hall: RoomObject = { type: 'rect', name: 'Hall', x: 0, y: 0, w: 80, h: 230 };
    const hitBoxes = drawScene(ctx, scene({
      objects: [hall], showAllDimensions: true,
    }));
    const texts = recorded.fillTexts.map((f) => f.text);
    expect(texts).toContain("4.00' ×");
    expect(texts).toContain("11.50'");
    expect(hitBoxes.map((b) => b.type)).toEqual(['width', 'height']);
    expect(hitBoxes[0]!.y).toBeLessThan(115);
    expect(hitBoxes[1]!.y).toBeGreaterThan(115);
    const name = recorded.fillTexts.find((f) => f.text === 'Hall');
    expect(name!.y).toBeLessThan(115 - 14);
  });

  test('selected with Show Dimensions off: pair painted once', () => {
    const { ctx, recorded } = stubCtx();
    const hitBoxes = drawScene(ctx, scene({
      objects: [bedroom], selected: bedroom, showAllDimensions: false,
    }));
    expect(recorded.fillTexts.filter((f) => f.text.includes('×'))).toHaveLength(1);
    expect(hitBoxes.map((b) => b.type)).toEqual(['width', 'height']);
  });

  test('selected with Show Dimensions on: pair still painted once', () => {
    const { ctx, recorded } = stubCtx();
    drawScene(ctx, scene({
      objects: [bedroom], selected: bedroom, showAllDimensions: true,
    }));
    expect(recorded.fillTexts.filter((f) => f.text.includes('×'))).toHaveLength(1);
  });
});

describe('door/window dimension tags', () => {
  const door: DoorObject = {
    type: 'door', x1: 0, y1: 0, x2: 60, y2: 0,
    swingDirection: 1, hingeAtStart: true, swing: 'in',
  };
  const win: WindowObject = { type: 'window', x1: 0, y1: 100, x2: 80, y2: 100 };
  const wall: WallObject = { type: 'wall', x1: 0, y1: 200, x2: 200, y2: 200 };

  for (const [name, palette] of [['dark', DARK_PALETTE], ['light', LIGHT_PALETTE]] as const) {
    test(`${name}: door/window tags smaller and object-coloured, wall primary`, () => {
      const { ctx, recorded } = stubCtx();
      drawScene(ctx, scene({
        objects: [door, win, wall], showAllDimensions: true, palette,
      }));
      const styleOf = (text: string) => recorded.textStyles.find((s) => s.text === text);
      expect(styleOf("3.00'")).toMatchObject({
        fillStyle: palette.doorDimension,
        font: `${SECONDARY_DIMENSION_FONT_PX}px Inter`,
      });
      expect(styleOf("4.00'")).toMatchObject({
        fillStyle: palette.windowDimension,
        font: `${SECONDARY_DIMENSION_FONT_PX}px Inter`,
      });
      expect(styleOf("10.00'")).toMatchObject({
        fillStyle: palette.dimension,
        font: `${PRIMARY_DIMENSION_FONT_PX}px Inter`,
      });
      expect(SECONDARY_DIMENSION_FONT_PX).toBeLessThan(PRIMARY_DIMENSION_FONT_PX);
    });
  }

  test('selected door tag takes selection colour, stays secondary size, painted once', () => {
    for (const showAllDimensions of [false, true]) {
      const { ctx, recorded } = stubCtx();
      const hitBoxes = drawScene(ctx, scene({
        objects: [door], selected: door, showAllDimensions,
      }));
      const tags = recorded.textStyles.filter((s) => s.text === "3.00'");
      expect(tags).toHaveLength(1);
      expect(tags[0]).toMatchObject({
        fillStyle: DARK_PALETTE.selection,
        font: `${SECONDARY_DIMENSION_FONT_PX}px Inter`,
      });
      expect(hitBoxes).toHaveLength(1);
      expect(hitBoxes[0]!.height).toBe(SECONDARY_DIMENSION_FONT_PX + 2);
    }
  });

  test('vertical window tag hit box centres on the rotated label', () => {
    const vertical: WindowObject = { type: 'window', x1: 0, y1: 0, x2: 0, y2: 80 };
    const { ctx } = stubCtx();
    const hitBoxes = drawScene(ctx, scene({
      objects: [vertical], showAllDimensions: true,
    }));
    expect(hitBoxes).toHaveLength(1);
    // Label baseline 5px beside the segment, centre half a
    // secondary font further: x = 5 + 11/2, y at the midpoint.
    expect(hitBoxes[0]!.x).toBeCloseTo(10.5);
    expect(hitBoxes[0]!.y).toBeCloseTo(40);
    expect(hitBoxes[0]!.angle).toBeCloseTo(Math.PI / 2);
  });
});
