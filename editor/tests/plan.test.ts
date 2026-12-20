// Ported from the pre-React node:test suite (tests/plan.test.mjs)
// with assertions unchanged in substance: node assert calls map
// to vitest expect, and object literals gain the union types.
import { describe, expect, test } from 'vitest';
import {
  editorObjectsToPlan,
  parsePlanJson,
  planToEditorObjects,
  serializePlanYaml,
  validatePlan,
} from '../src/plan';
import type { DoorObject, EditorObject, Plan, RoomObject } from '../src/plan';

const room: RoomObject = { type: 'rect', x: 0, y: 0, w: 400, h: 300 };

describe('plan conversion', () => {
  test('rect exports with Y flip: feet, bottom-left origin', () => {
    const plan = editorObjectsToPlan([room]);
    expect(plan.rooms[0]?.rect).toEqual([0, -15, 20, 15]);
    expect(plan.rooms[0]?.name).toBe('Room 1');
  });

  test('named rect keeps its name', () => {
    const plan = editorObjectsToPlan([{ ...room, name: 'Kitchen' }]);
    expect(plan.rooms[0]?.name).toBe('Kitchen');
  });

  test('door on a room edge attaches to the room', () => {
    // Bottom edge of the room in canvas pixels is y=300.
    const door: DoorObject = { type: 'door', x1: 200, y1: 300, x2: 260, y2: 300, swingDirection: -1, hingeAtStart: false };
    const plan = editorObjectsToPlan([room, door]);
    expect(plan.rooms[0]?.doors).toHaveLength(1);
    expect(plan.rooms[0]?.doors?.[0]?.pos).toEqual([[10, -15], [13, -15]]);
    expect(plan.rooms[0]?.doors?.[0]?.editor).toEqual({ swingDirection: -1, hingeAtStart: false });
    expect(plan.openings).toBeUndefined();
  });

  test('window on the top edge attaches; door off any edge becomes an opening', () => {
    const win: EditorObject = { type: 'window', x1: 40, y1: 0, x2: 160, y2: 0 };
    const stray: EditorObject = { type: 'door', x1: 800, y1: 800, x2: 860, y2: 800, swingDirection: 1, hingeAtStart: true };
    const plan = editorObjectsToPlan([room, win, stray]);
    expect(plan.rooms[0]?.windows).toHaveLength(1);
    expect(plan.rooms[0]?.windows?.[0]?.pos).toEqual([[2, 0], [8, 0]]);
    expect(plan.openings).toHaveLength(1);
    expect(plan.openings?.[0]?.kind).toBe('door');
  });

  test('walls, labels, dimensions and objects survive export', () => {
    const objects: EditorObject[] = [
      { type: 'wall', x1: 0, y1: 0, x2: 0, y2: 200 },
      { type: 'label', text: 'Hall', x: 100, y: 100, rotation: 0 },
      { type: 'dim', x1: 0, y1: 0, x2: 400, y2: 0, dist: "20.00'" },
      { type: 'stairs', x: 0, y: 0, w: 60, h: 200 },
      { type: 'road', x: 0, y: 0, w: 240, h: 480, label: 'Main St' },
    ];
    const plan = editorObjectsToPlan(objects);
    expect(plan.walls).toEqual( [{ pos: [[0, 0], [0, -10]] }]);
    expect(plan.labels).toEqual( [{ text: 'Hall', point: [5, -5], rotation: 0 }]);
    expect(plan.dimensions).toEqual( [{ pos: [[0, 0], [20, 0]], label: "20.00'" }]);
    expect(plan.objects).toEqual([
      { kind: 'stairs', rect: [0, -10, 3, 10] },
      { kind: 'road', rect: [0, -24, 12, 24], label: 'Main St' },
    ]);
  });

  test('paired door imports as one door object, not two', () => {
    // A hand-written plan lists a shared door in both rooms
    // (opposite swings). The canvas has one physical door, so
    // import keeps the first listing only; without this, the
    // canvas held two identical door objects, and export then
    // listed the door twice in the first room and not at all
    // in the second.
    const plan: Plan = {
      version: 1,
      rooms: [
        { name: 'A', rect: [0, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'in' }] },
        { name: 'B', rect: [10, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'out' }] },
      ],
    };
    const { objects } = planToEditorObjects(plan);
    const doors = objects.filter((o): o is DoorObject => o.type === 'door');
    expect(doors).toHaveLength(1);
    expect(doors[0]?.swing).toBe('in');
    const back = editorObjectsToPlan(objects);
    expect(back.rooms[0]?.doors).toHaveLength(1);
    expect(back.rooms[1]?.doors).toHaveLength(0);
  });

  test('export -> import -> export round trip is exact', () => {
    const objects: EditorObject[] = [
      { ...room, name: 'Living Room' },
      { type: 'door', x1: 200, y1: 300, x2: 260, y2: 300, swingDirection: -1, hingeAtStart: false },
      { type: 'window', x1: 40, y1: 0, x2: 160, y2: 0 },
      { type: 'wall', x1: 0, y1: 0, x2: 0, y2: 200 },
      { type: 'label', text: 'Hall', x: 100, y: 100, rotation: 90 },
      { type: 'stairs', x: 0, y: 0, w: 60, h: 200 },
    ];
    const plan = editorObjectsToPlan(objects, { boundary: [[0, -15], [20, -15], [20, 0], [0, 0]], title: 'Test' });
    const { objects: back, boundary, meta } = planToEditorObjects(plan);
    expect(boundary).toEqual([[0, -15], [20, -15], [20, 0], [0, 0]]);
    expect(meta.title).toBe('Test');
    expect(editorObjectsToPlan(back, { boundary, title: meta.title ?? undefined })).toEqual(plan);
  });

  test('YAML serializer produces parseable, readable YAML', () => {
    const plan: Plan = {
      version: 1,
      title: 'Residential Floor Plan',
      boundary: [[0, 0], [32, 0], [32, 27], [0, 27]],
      rooms: [{
        name: 'Living Room',
        rect: [0, 0, 20, 15],
        doors: [{ pos: [[10, 0], [13, 0]], swing: 'in' }],
        windows: [{ pos: [[2, 15], [8, 15]] }],
      }],
    };
    const yaml = serializePlanYaml(plan);
    expect(yaml).toMatch(/^version: 1\n/);
    expect(yaml).toMatch(/name: 'Living Room'\n/);
    expect(yaml).toMatch(/rect: \[0, 0, 20, 15\]\n/);
    expect(yaml).toMatch(/- \[10, 0\]/);
    expect(yaml).toMatch(/swing: in\n/);
  });

  test('swing none is a valid open passageway', () => {
    const passage: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[20, 6], [20, 9]], swing: 'none' }], windows: [] }],
    };
    expect(validatePlan(passage)).toEqual([]);
    const sideways = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[20, 6], [20, 9]], swing: 'sideways' }], windows: [] }],
    };
    expect(validatePlan(sideways).some((e) => e.includes('swing'))).toBe(true);
  });

  test('parsePlanJson rejects bad plans', () => {
    expect(() => parsePlanJson('{"version": 2, "rooms": []}')).toThrow(/Unsupported plan version/);
    expect(() => parsePlanJson('{"rooms": "nope"}')).toThrow(/rooms/);
    expect(() => parsePlanJson('{bad json')).toThrow(/Could not parse/);
    const diagonal = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 10, 10], doors: [{ pos: [[0, 0], [3, 3]] }], windows: [] }],
    };
    expect(validatePlan(diagonal).some((e) => e.includes('horizontal or vertical'))).toBe(true);
    expect(validatePlan({ version: 1, rooms: [] })).toEqual([]);
  });

});
