// Shared plan format (version 1) <-> editor objects.
//
// The plan format is the interchange format with the Python renderer
// (renderer/). Coordinates in a plan are feet, origin bottom-left,
// y increasing upwards. Editor canvas coordinates are pixels,
// origin top-left, y increasing downwards, at PIXELS_PER_FOOT pixels
// per foot. The conversion is a pure scale + Y flip anchored at the
// canvas origin: (x_px, y_px) -> (x_px / 20, -y_px / 20). It is
// lossless in both directions; the renderer centres the plan on the
// page, so the negative y values of an exported canvas plan do not
// matter there.
//
// Room attachment: a door/window segment that lies on a room edge
// (axis-aligned, within tolerance) is attached to the first such
// room, so the renderer can cut a door gap in that wall and draw the
// swing. Segments on no room edge are kept as standalone `openings`
// and rendered as plain segments. Editor-only door fields
// (swingDirection / hingeAtStart) ride along under `editor` so an
// export -> import round trip restores them exactly; the renderer
// ignores them and uses `swing` ("in" by default) instead. When a
// plan carries no `editor` metadata (hand-written plans, the bundled
// sample), import derives hinge and leaf side from `swing` and the
// listing room, mirroring the renderer's convention, so the canvas
// leaf and arc land in the same room the renderer draws them in.

export const PIXELS_PER_FOOT = 20;
export const PLAN_VERSION = 1;

const TOLERANCE_FT = 0.01;

export type Point = [number, number];
export type Segment = [Point, Point];
export type RectTuple = [number, number, number, number];
export type Swing = 'in' | 'out' | 'none';

export interface PlanOpening {
  pos: Segment;
  swing?: Swing;
  editor?: { swingDirection: number; hingeAtStart: boolean };
}

export interface PlanRoom {
  name: string;
  rect: RectTuple;
  doors?: PlanOpening[];
  windows?: PlanOpening[];
}

export interface Plan {
  version: typeof PLAN_VERSION;
  title?: string | undefined;
  address?: string | undefined;
  date?: string | undefined;
  boundary?: Point[];
  rooms: PlanRoom[];
  walls?: { pos: Segment }[];
  openings?: (PlanOpening & { kind: 'door' | 'window' })[];
  labels?: { text: string; point: Point; rotation?: number }[];
  dimensions?: { pos: Segment; label?: string }[];
  objects?: { kind: 'stairs' | 'road'; rect: RectTuple; label?: string }[];
}

export interface PlanMeta {
  title: string | null;
  address: string | null;
  date: string | null;
}

// Editor canvas objects, in pixels. A discriminated union on
// `type`: segment objects carry endpoints, rect objects carry a
// corner plus size, labels carry a point. Nothing outside this
// union exists on the canvas.
interface SegmentObject { x1: number; y1: number; x2: number; y2: number }
export interface WallObject extends SegmentObject { type: 'wall' }
export interface WindowObject extends SegmentObject { type: 'window' }
export interface DoorObject extends SegmentObject {
  type: 'door';
  swingDirection: number;
  hingeAtStart: boolean;
  swing?: Swing;
}
export interface DimObject extends SegmentObject { type: 'dim'; dist: string }
interface RectObject { x: number; y: number; w: number; h: number }
export interface RoomObject extends RectObject { type: 'rect'; name?: string }
export interface StairsObject extends RectObject { type: 'stairs'; label?: string }
export interface RoadObject extends RectObject { type: 'road'; label?: string }
export interface LabelObject { type: 'label'; text: string; x: number; y: number; rotation: number }

export type EditorObject =
  | WallObject | WindowObject | DoorObject | DimObject
  | RoomObject | StairsObject | RoadObject | LabelObject;
export type SegmentLike = WallObject | WindowObject | DoorObject | DimObject;
export type RectLike = RoomObject | StairsObject | RoadObject;
export type PlacedObject = StairsObject | RoadObject;


function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPoint(value: unknown): value is Point {
  return Array.isArray(value) && value.length === 2 && value.every(isNumber);
}

function isSegment(value: unknown): value is Segment {
  return Array.isArray(value) && value.length === 2 && value.every(isPoint);
}

function isAxisAligned(segment: Segment): boolean {
  const [[x1, y1], [x2, y2]] = segment;
  return Math.abs(x1 - x2) < 1e-9 || Math.abs(y1 - y2) < 1e-9;
}

// -0 breaks deepStrictEqual and JSON round trips; normalize it away.
function nz(value: number): number {
  return value === 0 ? 0 : value;
}

function pxToFt(x: number, y: number, pixelsPerFoot: number): Point {
  return [nz(x / pixelsPerFoot), nz(-y / pixelsPerFoot)];
}

function ftToPx(x: number, y: number, pixelsPerFoot: number): Point {
  return [nz(x * pixelsPerFoot), nz(-y * pixelsPerFoot)];
}

function rectPxToFt(rect: RectObject, pixelsPerFoot: number): RectTuple {
  return [
    nz(rect.x / pixelsPerFoot),
    nz(-(rect.y + rect.h) / pixelsPerFoot),
    nz(rect.w / pixelsPerFoot),
    nz(rect.h / pixelsPerFoot),
  ];
}

function rectFtToPx(rect: RectTuple, pixelsPerFoot: number): RectObject {
  return {
    x: nz(rect[0] * pixelsPerFoot),
    y: nz(-(rect[1] + rect[3]) * pixelsPerFoot),
    w: nz(rect[2] * pixelsPerFoot),
    h: nz(rect[3] * pixelsPerFoot),
  };
}

function segmentPxToFt(segment: Segment, pixelsPerFoot: number): Segment {
  return segment.map(([x, y]) => pxToFt(x, y, pixelsPerFoot)) as Segment;
}

function segmentFtToPx(segment: Segment, pixelsPerFoot: number): Segment {
  return segment.map(([x, y]) => ftToPx(x, y, pixelsPerFoot)) as Segment;
}

// Validate a parsed plan object. Returns an array of error strings
// (empty when valid). Used by parsePlanJson and by the tests.
export function validatePlan(plan: unknown): string[] {
  const errors: string[] = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return ['Plan must be an object'];
  }
  const p = plan as Record<string, unknown>;
  if (p.version !== undefined && p.version !== PLAN_VERSION) {
    errors.push(`Unsupported plan version: ${String(p.version)} (expected ${PLAN_VERSION})`);
  }
  if (!Array.isArray(p.rooms)) {
    errors.push("Plan must contain a 'rooms' array");
    return errors;
  }
  const checkOpening = (opening: unknown, where: string) => {
    if (!opening || typeof opening !== 'object') {
      errors.push(`${where} must be an object`);
      return;
    }
    const o = opening as Record<string, unknown>;
    if (!isSegment(o.pos) || !isAxisAligned(o.pos)) {
      errors.push(`${where} pos must be a horizontal or vertical [[x1, y1], [x2, y2]] segment`);
    }
    // 'none' is an open passageway: a wall gap with no leaf or arc.
    if (o.swing !== undefined && o.swing !== 'in' && o.swing !== 'out' && o.swing !== 'none') {
      errors.push(`${where} swing must be 'in', 'out', or 'none'`);
    }
  };
  const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  p.rooms.forEach((room: unknown, i: number) => {
    if (!room || typeof room !== 'object') {
      errors.push(`Room ${i} must be an object`);
      return;
    }
    const r = room as Record<string, unknown>;
    if (typeof r.name !== 'string' || !r.name) {
      errors.push(`Room ${i} must have a non-empty 'name'`);
    }
    if (!Array.isArray(r.rect) || r.rect.length !== 4 || !r.rect.every(isNumber)
      || (r.rect[2] as number) <= 0 || (r.rect[3] as number) <= 0) {
      errors.push(`Room '${String(r.name)}' rect must be [x, y, width, height] with positive size`);
    }
    asArray(r.doors).forEach((door, j) => checkOpening(door, `Room '${String(r.name)}' door ${j}`));
    asArray(r.windows).forEach((win, j) => checkOpening(win, `Room '${String(r.name)}' window ${j}`));
  });
  if (p.boundary !== undefined && p.boundary !== null) {
    if (!Array.isArray(p.boundary) || p.boundary.length < 3
      || !p.boundary.every(isPoint)) {
      errors.push("'boundary' must be a list of at least 3 [x, y] points");
    }
  }
  asArray(p.walls).forEach((wall, i) => {
    const w = wall as Record<string, unknown> | null;
    if (!w || !isSegment(w.pos)) errors.push(`Wall ${i} pos must be [[x1, y1], [x2, y2]]`);
  });
  asArray(p.openings).forEach((opening, i) => {
    const o = opening as Record<string, unknown> | null;
    if (!o || (o.kind !== 'door' && o.kind !== 'window')) {
      errors.push(`Opening ${i} kind must be 'door' or 'window'`);
    }
    checkOpening(opening, `Opening ${i}`);
  });
  asArray(p.labels).forEach((label, i) => {
    const l = label as Record<string, unknown> | null;
    if (!l || typeof l.text !== 'string' || !isPoint(l.point)) {
      errors.push(`Label ${i} must have 'text' and a [x, y] 'point'`);
    }
  });
  asArray(p.dimensions).forEach((dim, i) => {
    const d = dim as Record<string, unknown> | null;
    if (!d || !isSegment(d.pos)) errors.push(`Dimension ${i} pos must be [[x1, y1], [x2, y2]]`);
  });
  asArray(p.objects).forEach((obj, i) => {
    const o = obj as Record<string, unknown> | null;
    if (!o || (o.kind !== 'stairs' && o.kind !== 'road')
      || !Array.isArray(o.rect) || o.rect.length !== 4 || !o.rect.every(isNumber)) {
      errors.push(`Object ${i} must have kind 'stairs'/'road' and a 4-number rect`);
    }
  });
  return errors;
}

function findRoomForSegment(segment: Segment, rooms: PlanRoom[]): number {
  const [[x1, y1], [x2, y2]] = segment;
  const horizontal = Math.abs(y1 - y2) < 1e-9;
  for (let index = 0; index < rooms.length; index += 1) {
    const [rx, ry, rw, rh] = rooms[index]!.rect;
    if (horizontal) {
      const onTop = Math.abs(y1 - (ry + rh)) <= TOLERANCE_FT;
      const onBottom = Math.abs(y1 - ry) <= TOLERANCE_FT;
      if ((onTop || onBottom)
        && Math.min(x1, x2) >= rx - TOLERANCE_FT && Math.max(x1, x2) <= rx + rw + TOLERANCE_FT) {
        return index;
      }
    } else {
      const onLeft = Math.abs(x1 - rx) <= TOLERANCE_FT;
      const onRight = Math.abs(x1 - (rx + rw)) <= TOLERANCE_FT;
      if ((onLeft || onRight)
        && Math.min(y1, y2) >= ry - TOLERANCE_FT && Math.max(y1, y2) <= ry + rh + TOLERANCE_FT) {
        return index;
      }
    }
  }
  return -1;
}

export interface EditorToPlanOptions {
  pixelsPerFoot?: number;
  title?: string | undefined;
  address?: string | undefined;
  date?: string | undefined;
  boundary?: Point[] | null;
}

export function editorObjectsToPlan(
  objects: EditorObject[],
  options: EditorToPlanOptions = {},
): Plan {
  const pixelsPerFoot = options.pixelsPerFoot || PIXELS_PER_FOOT;
  const rooms: PlanRoom[] = [];
  const walls: { pos: Segment }[] = [];
  const openings: (PlanOpening & { kind: 'door' | 'window' })[] = [];
  const labels: { text: string; point: Point; rotation: number }[] = [];
  const dimensions: { pos: Segment; label?: string }[] = [];
  const planObjects: { kind: 'stairs' | 'road'; rect: RectTuple; label?: string }[] = [];
  const pending: (DoorObject | WindowObject)[] = [];

  let roomCount = 0;
  for (const obj of objects) {
    if (obj.type === 'rect') {
      roomCount += 1;
      rooms.push({
        name: obj.name ? obj.name : `Room ${roomCount}`,
        rect: rectPxToFt(obj, pixelsPerFoot),
        doors: [],
        windows: [],
      });
    } else if (obj.type === 'wall') {
      walls.push({ pos: segmentPxToFt([[obj.x1, obj.y1], [obj.x2, obj.y2]], pixelsPerFoot) });
    } else if (obj.type === 'door' || obj.type === 'window') {
      pending.push(obj);
    } else if (obj.type === 'label') {
      const [x, y] = pxToFt(obj.x, obj.y, pixelsPerFoot);
      labels.push({ text: obj.text || '', point: [x, y], rotation: obj.rotation || 0 });
    } else if (obj.type === 'dim') {
      dimensions.push({
        pos: segmentPxToFt([[obj.x1, obj.y1], [obj.x2, obj.y2]], pixelsPerFoot),
        ...(obj.dist ? { label: obj.dist } : {}),
      });
    } else if (obj.type === 'stairs' || obj.type === 'road') {
      const entry: { kind: 'stairs' | 'road'; rect: RectTuple; label?: string } =
        { kind: obj.type, rect: rectPxToFt(obj, pixelsPerFoot) };
      if (obj.label) entry.label = obj.label;
      planObjects.push(entry);
    }
    // Unknown object types are ignored: the plan keeps what the
    // renderer understands, and the canvas keeps the rest.
  }

  for (const obj of pending) {
    const pos = segmentPxToFt([[obj.x1, obj.y1], [obj.x2, obj.y2]], pixelsPerFoot);
    const entry: PlanOpening = { pos };
    if (obj.type === 'door') {
      if (obj.swing !== undefined) entry.swing = obj.swing;
      if (obj.swingDirection !== undefined || obj.hingeAtStart !== undefined) {
        entry.editor = {
          swingDirection: obj.swingDirection === undefined ? 1 : obj.swingDirection,
          hingeAtStart: obj.hingeAtStart !== false,
        };
      }
    }
    const roomIndex = findRoomForSegment(pos, rooms);
    if (roomIndex >= 0) {
      if (obj.type === 'door') rooms[roomIndex]!.doors!.push(entry);
      else rooms[roomIndex]!.windows!.push(entry);
    } else {
      openings.push({ kind: obj.type, ...entry });
    }
  }

  // Key order matches the pre-TypeScript export exactly.
  const plan = { version: PLAN_VERSION } as Plan;
  if (options.title) plan.title = options.title;
  if (options.address) plan.address = options.address;
  if (options.date) plan.date = options.date;
  if (options.boundary) plan.boundary = options.boundary;
  plan.rooms = rooms;
  if (walls.length) plan.walls = walls;
  if (openings.length) plan.openings = openings;
  if (labels.length) plan.labels = labels;
  if (dimensions.length) plan.dimensions = dimensions;
  if (planObjects.length) plan.objects = planObjects;
  return plan;
}

// Derive the editor hinge/swing fields for an imported door that
// carries no `editor` metadata, following the renderer (room.py
// _draw_doors): the hinge is the minimum-coordinate endpoint of the
// segment (left end horizontal, bottom end vertical), and the leaf
// sweeps into the listing room for swing "in" (the default), away
// from it for "out". A standalone opening has no room; there the
// renderer hinges at the first endpoint and swings the arc to the
// left of the segment direction for "in", the right for "out".
// Returns null when there is nothing to derive (swing "none", or a
// room door that lies on no edge of its listing room), leaving the
// caller's defaults in place. All geometry here is plan feet; the
// final sign is resolved in canvas pixels, where drawing.ts draws
// the leaf as (-vecY, vecX) * swingDirection from the hinge.
function deriveDoorSwing(
  room: PlanRoom | null,
  door: PlanOpening,
): { swingDirection: number; hingeAtStart: boolean } | null {
  const swing = door.swing ?? 'in';
  if (swing === 'none') return null;
  const [[x1, y1], [x2, y2]] = door.pos;
  const horizontal = Math.abs(y1 - y2) < 1e-9;
  const vertical = Math.abs(x1 - x2) < 1e-9;
  if (!horizontal && !vertical) return null;
  const lengthFt = Math.hypot(x2 - x1, y2 - y1);
  if (lengthFt === 0) return null;

  let hinge: Point;
  let leafDir: Point; // unit vector in plan feet, hinge -> leaf tip
  if (room === null) {
    hinge = [x1, y1];
    const dir: Point = [(x2 - x1) / lengthFt, (y2 - y1) / lengthFt];
    // Left of the direction in plan coords (y up) is (-dirY, dirX).
    leafDir = swing === 'in' ? [-dir[1], dir[0]] : [dir[1], -dir[0]];
  } else {
    const [rx, ry, rw, rh] = room.rect;
    let interior: Point; // unit vector from the wall into the room
    if (horizontal) {
      if (Math.abs(y1 - ry) <= TOLERANCE_FT) interior = [0, 1];
      else if (Math.abs(y1 - (ry + rh)) <= TOLERANCE_FT) interior = [0, -1];
      else return null;
      hinge = x1 <= x2 ? [x1, y1] : [x2, y2];
    } else {
      if (Math.abs(x1 - rx) <= TOLERANCE_FT) interior = [1, 0];
      else if (Math.abs(x1 - (rx + rw)) <= TOLERANCE_FT) interior = [-1, 0];
      else return null;
      hinge = y1 <= y2 ? [x1, y1] : [x2, y2];
    }
    leafDir = swing === 'in' ? interior : [-interior[0], -interior[1]];
  }

  const latch: Point = hinge[0] === x1 && hinge[1] === y1 ? [x2, y2] : [x1, y1];
  const leafTip: Point = [hinge[0] + leafDir[0] * lengthFt, hinge[1] + leafDir[1] * lengthFt];
  // Resolve the sign in canvas pixels (scale 1, Y flipped), matching
  // the leaf formula in drawing.ts.
  const hingePx = ftToPx(hinge[0], hinge[1], 1);
  const latchPx = ftToPx(latch[0], latch[1], 1);
  const leafPx = ftToPx(leafTip[0], leafTip[1], 1);
  const vecX = latchPx[0] - hingePx[0];
  const vecY = latchPx[1] - hingePx[1];
  const dot = (-vecY) * (leafPx[0] - hingePx[0]) + vecX * (leafPx[1] - hingePx[1]);
  return {
    swingDirection: dot < 0 ? -1 : 1,
    hingeAtStart: hinge[0] === x1 && hinge[1] === y1,
  };
}

function importedDoorObject(
  room: PlanRoom | null,
  door: PlanOpening,
  pixelsPerFoot: number,
): DoorObject {
  const [[x1, y1], [x2, y2]] = segmentFtToPx(door.pos, pixelsPerFoot);
  const doorObj: DoorObject = { type: 'door', x1, y1, x2, y2, swingDirection: 1, hingeAtStart: true };
  if (door.editor) {
    // Editor metadata is authoritative: an export -> import round
    // trip restores the exact hinge and leaf side the user set.
    if (door.editor.swingDirection !== undefined) doorObj.swingDirection = door.editor.swingDirection;
    if (door.editor.hingeAtStart !== undefined) doorObj.hingeAtStart = door.editor.hingeAtStart;
  } else {
    const derived = deriveDoorSwing(room, door);
    if (derived) {
      doorObj.swingDirection = derived.swingDirection;
      doorObj.hingeAtStart = derived.hingeAtStart;
    }
  }
  if (door.swing !== undefined) doorObj.swing = door.swing;
  return doorObj;
}

export interface PlanToEditorResult {
  objects: EditorObject[];
  boundary: Point[] | null;
  meta: PlanMeta;
}

export function planToEditorObjects(
  plan: Plan,
  options: { pixelsPerFoot?: number } = {},
): PlanToEditorResult {
  const errors = validatePlan(plan);
  if (errors.length) {
    throw new Error(`Invalid plan: ${errors.join('; ')}`);
  }
  const pixelsPerFoot = options.pixelsPerFoot || PIXELS_PER_FOOT;
  const objects: EditorObject[] = [];
  // A shared door/window is one physical opening, even though a
  // hand-written plan lists it in both rooms (paired, with
  // opposite swings). Without dedupe, importing such a plan
  // put two identical objects on the canvas at the same spot,
  // and exporting then listed the door twice in the first
  // room and not at all in the second. The first listing
  // wins; its swing is the one the canvas object carries, and
  // the leaf side is derived from that listing. The paired
  // listing's opposite swing describes the same physical leaf
  // side from the other room, so the choice is consistent.
  const seenSegments = new Set<string>();
  const isNewSegment = (type: string, x1: number, y1: number, x2: number, y2: number) => {
    const key = `${type}:${x1},${y1},${x2},${y2}`;
    if (seenSegments.has(key)) return false;
    seenSegments.add(key);
    return true;
  };

  for (const room of plan.rooms) {
    const rect = rectFtToPx(room.rect, pixelsPerFoot);
    const rectObj: RoomObject = { type: 'rect', name: room.name, ...rect };
    objects.push(rectObj);
    for (const door of room.doors || []) {
      const [[x1, y1], [x2, y2]] = segmentFtToPx(door.pos, pixelsPerFoot);
      if (!isNewSegment('door', x1, y1, x2, y2)) continue;
      objects.push(importedDoorObject(room, door, pixelsPerFoot));
    }
    for (const win of room.windows || []) {
      const [[x1, y1], [x2, y2]] = segmentFtToPx(win.pos, pixelsPerFoot);
      if (!isNewSegment('window', x1, y1, x2, y2)) continue;
      objects.push({ type: 'window', x1, y1, x2, y2 });
    }
  }
  for (const wall of plan.walls || []) {
    const [[x1, y1], [x2, y2]] = segmentFtToPx(wall.pos, pixelsPerFoot);
    objects.push({ type: 'wall', x1, y1, x2, y2 });
  }
  for (const opening of plan.openings || []) {
    const [[x1, y1], [x2, y2]] = segmentFtToPx(opening.pos, pixelsPerFoot);
    if (opening.kind === 'door') {
      if (!isNewSegment('door', x1, y1, x2, y2)) continue;
      objects.push(importedDoorObject(null, opening, pixelsPerFoot));
    } else {
      if (!isNewSegment('window', x1, y1, x2, y2)) continue;
      objects.push({ type: 'window', x1, y1, x2, y2 });
    }
  }
  for (const label of plan.labels || []) {
    const [x, y] = ftToPx(label.point[0], label.point[1], pixelsPerFoot);
    objects.push({ type: 'label', text: label.text, x, y, rotation: label.rotation || 0 });
  }
  for (const dim of plan.dimensions || []) {
    const [[x1, y1], [x2, y2]] = segmentFtToPx(dim.pos, pixelsPerFoot);
    const lengthFt = Math.hypot(x2 - x1, y2 - y1) / pixelsPerFoot;
    objects.push({
      type: 'dim', x1, y1, x2, y2,
      dist: dim.label || `${lengthFt.toFixed(2)}'`,
    });
  }
  for (const obj of plan.objects || []) {
    const rect = rectFtToPx(obj.rect, pixelsPerFoot);
    const entry: PlacedObject = { type: obj.kind, ...rect };
    if (obj.label) entry.label = obj.label;
    objects.push(entry);
  }

  return {
    objects,
    boundary: plan.boundary ? plan.boundary.map(([x, y]): Point => [x, y]) : null,
    meta: {
      title: plan.title || null,
      address: plan.address || null,
      date: plan.date || null,
    },
  };
}

export function planToJson(plan: Plan): string {
  return `${JSON.stringify(plan, null, 2)}\n`;
}

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  // Bare scalars: plain words/numbers/paths. Anything else is
  // single-quoted (single quotes doubled) so PyYAML reads it back.
  if (/^[A-Za-z0-9_][A-Za-z0-9_.\-/]*$/.test(text)
    && !/^(true|false|null|~|yes|no|on|off)$/i.test(text)
    && Number.isNaN(Number(text))) {
    return text;
  }
  return `'${text.replace(/'/g, "''")}'`;
}

function isScalarArray(value: unknown): value is (string | number | boolean | null)[] {
  return Array.isArray(value)
    && value.every((v) => v === null || ['string', 'number', 'boolean'].includes(typeof v));
}

function yamlLines(value: unknown, indent: number, lines: string[]): void {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push(`${pad}[]`);
      return;
    }
    for (const item of value) {
      if (isScalarArray(item)) {
        lines.push(`${pad}- [${item.map(yamlScalar).join(', ')}]`);
      } else if (item !== null && typeof item === 'object') {
        const sub: string[] = [];
        yamlLines(item, indent + 1, sub);
        lines.push(`${pad}- ${sub[0]!.slice((indent + 1) * 2)}`);
        lines.push(...sub.slice(1));
      } else {
        lines.push(`${pad}- ${yamlScalar(item)}`);
      }
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    if (Object.keys(value).length === 0) {
      lines.push(`${pad}{}`);
      return;
    }
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      if (Array.isArray(val) && val.length === 0) {
        lines.push(`${pad}${key}: []`);
      } else if (isScalarArray(val)) {
        lines.push(`${pad}${key}: [${val.map(yamlScalar).join(', ')}]`);
      } else if (val !== null && typeof val === 'object' && !Array.isArray(val)
        && Object.keys(val).length === 0) {
        lines.push(`${pad}${key}: {}`);
      } else if (Array.isArray(val) || (val !== null && typeof val === 'object')) {
        lines.push(`${pad}${key}:`);
        yamlLines(val, indent + 1, lines);
      } else {
        lines.push(`${pad}${key}: ${yamlScalar(val)}`);
      }
    }
    return;
  }
  lines.push(`${pad}${yamlScalar(value)}`);
}

export function serializePlanYaml(plan: Plan): string {
  const lines: string[] = [];
  yamlLines(plan, 0, lines);
  return `${lines.join('\n')}\n`;
}

export function parsePlanJson(text: string): Plan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Could not parse plan JSON: ${(err as Error).message}`);
  }
  const errors = validatePlan(parsed);
  if (errors.length) {
    throw new Error(`Invalid plan: ${errors.join('; ')}`);
  }
  return parsed as Plan;
}
