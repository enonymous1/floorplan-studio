import { describe, expect, test } from 'vitest';
import type { EditorObject } from '../src/plan';
import { getObjectAt, getSnappedCoordinates, isPointOnObject, snapToGrid } from '../src/utils';

describe('canvas utils', () => {
  test('snapToGrid rounds to the 20px foot grid', () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(29)).toBe(20);
    expect(snapToGrid(31)).toBe(40);
    expect(snapToGrid(-31)).toBe(-40);
  });

  test('getSnappedCoordinates keeps segments axis-aligned', () => {
    expect(getSnappedCoordinates(100, 10, 0, 0)).toEqual({ x: 100, y: 0 });
    expect(getSnappedCoordinates(10, 100, 0, 0)).toEqual({ x: 0, y: 100 });
  });

  test('getObjectAt returns the topmost object under the point', () => {
    const room: EditorObject = { type: 'rect', x: 0, y: 0, w: 200, h: 200 };
    const label: EditorObject = { type: 'label', text: 'Hall', x: 100, y: 100, rotation: 0 };
    expect(getObjectAt(100, 100, [room, label], 1, null)).toBe(label);
    expect(getObjectAt(20, 20, [room, label], 1, null)).toBe(room);
    expect(getObjectAt(500, 500, [room, label], 1, null)).toBeNull();
  });

  test('door hit test follows the drawn leaf side', () => {
    // Hinge at (0,0), latch east, swingDirection 1: drawing.ts
    // paints the leaf south to (0,60). The clickable leaf must
    // be that segment, not its mirror north of the wall.
    const door: EditorObject = {
      type: 'door', x1: 0, y1: 0, x2: 60, y2: 0,
      swingDirection: 1, hingeAtStart: true, swing: 'in',
    };
    expect(isPointOnObject(0, 30, door, 1, null)).toBe(true);
    expect(isPointOnObject(0, -30, door, 1, null)).toBe(false);
    expect(isPointOnObject(30, 0, door, 1, null)).toBe(true);
  });

  test('swing none door has no clickable leaf', () => {
    const passage: EditorObject = {
      type: 'door', x1: 0, y1: 0, x2: 320, y2: 0,
      swingDirection: 1, hingeAtStart: true, swing: 'none',
    };
    expect(isPointOnObject(160, 0, passage, 1, null)).toBe(true);
    expect(isPointOnObject(0, 30, passage, 1, null)).toBe(false);
  });
});
