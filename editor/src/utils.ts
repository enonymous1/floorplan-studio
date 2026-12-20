// Snapping, hit-testing, and handle geometry. Pure functions:
// the view scale and canvas context are parameters, not globals,
// so every function here is testable without a browser.
import { PIXELS_PER_FOOT } from './plan';
import type { EditorObject, LabelObject, RectLike, SegmentLike } from './plan';

export const HANDLE_SIZE = 8; // pixels, before view scaling

export interface XY { x: number; y: number }
export type SegmentHandle = 'start' | 'end';
export type CornerHandle = 'tl' | 'tr' | 'bl' | 'br';

export function getSnappedCoordinates(
  currentX: number, currentY: number, startX: number, startY: number,
): XY {
  const dx = Math.abs(currentX - startX);
  const dy = Math.abs(currentY - startY);
  return dx > dy ? { x: currentX, y: startY } : { x: startX, y: currentY };
}

export function pointToSegmentDistance(
  px: number, py: number, x1: number, y1: number, x2: number, y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function snapToGrid(value: number, gridSize: number = PIXELS_PER_FOOT): number {
  return Math.round(value / gridSize) * gridSize;
}

export function getHandleAt(
  x: number, y: number, obj: EditorObject, scale: number,
): SegmentHandle | null {
  if (!['wall', 'door', 'dim', 'window'].includes(obj.type)) return null;
  const seg = obj as SegmentLike;
  const tolerance = HANDLE_SIZE / scale;
  if (Math.hypot(x - seg.x1, y - seg.y1) < tolerance) return 'start';
  if (Math.hypot(x - seg.x2, y - seg.y2) < tolerance) return 'end';
  return null;
}

export function getRectCornerHandleAt(
  x: number, y: number, obj: RectLike, scale: number,
): CornerHandle | null {
  const tolerance = (HANDLE_SIZE * 1.5) / scale;
  const corners: Record<CornerHandle, XY> = {
    tl: { x: obj.x, y: obj.y },
    tr: { x: obj.x + obj.w, y: obj.y },
    bl: { x: obj.x, y: obj.y + obj.h },
    br: { x: obj.x + obj.w, y: obj.y + obj.h },
  };
  for (const [name, pos] of Object.entries(corners) as [CornerHandle, XY][]) {
    if (Math.hypot(x - pos.x, y - pos.y) < tolerance) return name;
  }
  return null;
}

export function getRotationHandlePos(obj: RectLike, scale: number): XY {
  return { x: obj.x + obj.w / 2, y: obj.y - 30 / scale };
}

export function getLabelHandlesPos(
  obj: LabelObject, scale: number, ctx: CanvasRenderingContext2D | null,
): { rotation: XY } {
  if (ctx) ctx.font = `${16 / scale}px Inter`;
  const textWidth = ctx ? ctx.measureText(obj.text).width : obj.text.length * 8;
  const textHeight = 16 / scale;
  void textWidth;
  const halfH = textHeight / 2;
  const rotationHandleDist = 20 / scale;
  const rotHandleLocal = { x: 0, y: -halfH - rotationHandleDist };
  const angleRad = (obj.rotation * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const rotHandleRotated = {
    x: rotHandleLocal.x * cosA - rotHandleLocal.y * sinA,
    y: rotHandleLocal.x * sinA + rotHandleLocal.y * cosA,
  };
  return {
    rotation: { x: obj.x + rotHandleRotated.x, y: obj.y + rotHandleRotated.y },
  };
}

export function getAnchorForHandle(handle: CornerHandle, rect: RectLike): XY {
  const anchors: Record<CornerHandle, XY> = {
    br: { x: rect.x, y: rect.y },
    tl: { x: rect.x + rect.w, y: rect.y + rect.h },
    bl: { x: rect.x + rect.w, y: rect.y },
    tr: { x: rect.x, y: rect.y + rect.h },
  };
  return anchors[handle];
}

export function getObjectAt(
  x: number, y: number, objects: EditorObject[], scale: number,
  ctx: CanvasRenderingContext2D | null,
): EditorObject | null {
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    if (isPointOnObject(x, y, objects[i]!, scale, ctx)) return objects[i]!;
  }
  return null;
}

export function isPointOnObject(
  x: number, y: number, obj: EditorObject, scale: number,
  ctx: CanvasRenderingContext2D | null,
): boolean {
  const tolerance = 10 / (scale || 1);
  switch (obj.type) {
    case 'wall':
    case 'dim':
    case 'window':
      return pointToSegmentDistance(x, y, obj.x1, obj.y1, obj.x2, obj.y2) < tolerance;
    case 'door': {
      if (pointToSegmentDistance(x, y, obj.x1, obj.y1, obj.x2, obj.y2) < tolerance) {
        return true;
      }
      // Swing "none" draws no leaf, so there is no leaf to click.
      if (obj.swing === 'none') return false;
      const hingeX = obj.hingeAtStart === false ? obj.x2 : obj.x1;
      const hingeY = obj.hingeAtStart === false ? obj.y2 : obj.y1;
      const latchX = obj.hingeAtStart === false ? obj.x1 : obj.x2;
      const latchY = obj.hingeAtStart === false ? obj.y1 : obj.y2;
      // Same leaf endpoint drawing.ts paints: the hinge-to-latch
      // vector rotated a quarter turn by swingDirection. The old
      // angle arithmetic put the clickable leaf on the opposite
      // side from the drawn one.
      const vecX = latchX - hingeX;
      const vecY = latchY - hingeY;
      const endPointX = hingeX - vecY * (obj.swingDirection || 1);
      const endPointY = hingeY + vecX * (obj.swingDirection || 1);
      return pointToSegmentDistance(x, y, hingeX, hingeY, endPointX, endPointY) < tolerance;
    }
    case 'stairs':
    case 'road':
    case 'rect':
      return x >= obj.x - tolerance && x <= obj.x + obj.w + tolerance
        && y >= obj.y - tolerance && y <= obj.y + obj.h + tolerance;
    case 'label': {
      if (ctx) ctx.font = `${16 / scale}px Inter`;
      const textWidth = ctx ? ctx.measureText(obj.text).width : obj.text.length * 8;
      const textHeight = 16 / scale;
      const halfW = textWidth / 2;
      const halfH = textHeight / 2;
      const localX = x - obj.x;
      const localY = y - obj.y;
      const angleRad = (-obj.rotation * Math.PI) / 180;
      const cosA = Math.cos(angleRad);
      const sinA = Math.sin(angleRad);
      const rotatedX = localX * cosA - localY * sinA;
      const rotatedY = localX * sinA + localY * cosA;
      return rotatedX >= -halfW - tolerance && rotatedX <= halfW + tolerance
        && rotatedY >= -halfH - tolerance && rotatedY <= halfH + tolerance;
    }
    default:
      return false;
  }
}
