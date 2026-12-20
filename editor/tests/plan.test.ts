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

  // Leaf tip in plan feet, computed the way drawing.ts paints it:
  // hinge plus the hinge-to-latch vector rotated by swingDirection,
  // converted back through the Y flip. This is the room-side check:
  // the tip must land in the room the swing value names.
  const leafTipFt = (door: DoorObject): [number, number] => {
    const hinge = door.hingeAtStart === false ? [door.x2, door.y2] : [door.x1, door.y1];
    const latch = door.hingeAtStart === false ? [door.x1, door.y1] : [door.x2, door.y2];
    const vecX = latch[0]! - hinge[0]!;
    const vecY = latch[1]! - hinge[1]!;
    const tipPx = [
      hinge[0]! - vecY * door.swingDirection,
      hinge[1]! + vecX * door.swingDirection,
    ];
    return [tipPx[0]! / 20, -tipPx[1]! / 20];
  };
  const onlyDoor = (plan: Plan): DoorObject => {
    const doors = planToEditorObjects(plan).objects
      .filter((o): o is DoorObject => o.type === 'door');
    expect(doors).toHaveLength(1);
    return doors[0]!;
  };

  test('swing none imports as a passage and exports back as swing none', () => {
    const plan: Plan = {
      version: 1,
      rooms: [{
        name: 'Garage', rect: [0, 0, 24, 24],
        doors: [{ pos: [[4, 0], [20, 0]], swing: 'none' }],
      }],
    };
    const door = onlyDoor(plan);
    expect(door.swing).toBe('none');
    const back = editorObjectsToPlan(planToEditorObjects(plan).objects);
    expect(back.rooms[0]?.doors?.[0]?.swing).toBe('none');
    expect(back.rooms[0]?.doors?.[0]?.pos).toEqual([[4, 0], [20, 0]]);
  });

  test('horizontal door leaf side derives from swing in/out', () => {
    const roomIn: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[10, 0], [13, 0]], swing: 'in' }] }],
    };
    // Bottom wall, swing in: hinge at the left end, leaf north
    // into the room, matching the renderer.
    expect(leafTipFt(onlyDoor(roomIn))).toEqual([10, 3]);
    const roomOut: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[10, 0], [13, 0]], swing: 'out' }] }],
    };
    expect(leafTipFt(onlyDoor(roomOut))).toEqual([10, -3]);
    // Top wall, endpoints listed right-to-left: hinge is still
    // the minimum-coordinate (left) end, leaf south into the room.
    const topIn: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[13, 15], [10, 15]], swing: 'in' }] }],
    };
    const topDoor = onlyDoor(topIn);
    expect(topDoor.hingeAtStart).toBe(false);
    expect(leafTipFt(topDoor)).toEqual([10, 12]);
    // No swing field defaults to "in", as in the renderer.
    const noSwing: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[10, 0], [13, 0]] }] }],
    };
    expect(leafTipFt(onlyDoor(noSwing))).toEqual([10, 3]);
  });

  test('vertical door leaf side derives from swing in/out', () => {
    const leftIn: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[0, 4], [0, 7]], swing: 'in' }] }],
    };
    // Left wall, swing in: hinge at the bottom end, leaf east.
    expect(leafTipFt(onlyDoor(leftIn))).toEqual([3, 4]);
    const rightIn: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[20, 4], [20, 7]], swing: 'in' }] }],
    };
    expect(leafTipFt(onlyDoor(rightIn))).toEqual([17, 4]);
    // Right wall listed top-to-bottom, swing out: hinge is still
    // the bottom end, leaf east away from the room.
    const rightOut: Plan = {
      version: 1,
      rooms: [{ name: 'R', rect: [0, 0, 20, 15], doors: [{ pos: [[20, 7], [20, 4]], swing: 'out' }] }],
    };
    const door = onlyDoor(rightOut);
    expect(door.hingeAtStart).toBe(false);
    expect(leafTipFt(door)).toEqual([23, 4]);
  });

  test('paired door dedupe keeps one consistent leaf side either order', () => {
    // A (west) lists swing in, B (east) lists swing out: both
    // describe a leaf sweeping into A. Whichever listing wins
    // the dedupe, the physical leaf must be the same.
    const aFirst: Plan = {
      version: 1,
      rooms: [
        { name: 'A', rect: [0, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'in' }] },
        { name: 'B', rect: [10, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'out' }] },
      ],
    };
    const bFirst: Plan = {
      version: 1,
      rooms: [
        { name: 'B', rect: [10, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'out' }] },
        { name: 'A', rect: [0, 0, 10, 10], doors: [{ pos: [[10, 4], [10, 7]], swing: 'in' }] },
      ],
    };
    expect(leafTipFt(onlyDoor(aFirst))).toEqual([7, 4]);
    expect(leafTipFt(onlyDoor(bFirst))).toEqual([7, 4]);
  });

  test('editor metadata stays authoritative over swing derivation', () => {
    // Derivation would put this bottom-wall leaf north (swing
    // in); the stored editor fields say the user flipped it, and
    // the round trip must keep the user's setting.
    const plan: Plan = {
      version: 1,
      rooms: [{
        name: 'R', rect: [0, 0, 20, 15],
        doors: [{
          pos: [[10, 0], [13, 0]], swing: 'in',
          editor: { swingDirection: 1, hingeAtStart: true },
        }],
      }],
    };
    const door = onlyDoor(plan);
    expect(door.swingDirection).toBe(1);
    expect(door.hingeAtStart).toBe(true);
  });

  test('standalone opening leaf side derives from swing in/out', () => {
    const openingIn: Plan = {
      version: 1, rooms: [],
      openings: [{ kind: 'door', pos: [[0, 0], [3, 0]], swing: 'in' }],
    };
    expect(leafTipFt(onlyDoor(openingIn))).toEqual([0, 3]);
    const openingOut: Plan = {
      version: 1, rooms: [],
      openings: [{ kind: 'door', pos: [[0, 0], [3, 0]], swing: 'out' }],
    };
    expect(leafTipFt(onlyDoor(openingOut))).toEqual([0, -3]);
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
