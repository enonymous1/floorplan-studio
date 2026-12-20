// Canvas rendering. This stays imperative on purpose: React owns
// the chrome (toolbar, modals, footer), and this module owns the
// pixels. drawScene is a pure function of the scene it is handed
// (objects, selection, view, palette, in-progress preview) and
// returns the dimension hit boxes it painted, which the caller
// keeps for double-click dimension editing.
import { PIXELS_PER_FOOT } from './plan';
import type { EditorObject, RectLike, RoomObject, SegmentLike } from './plan';
import {
  HANDLE_SIZE, getLabelHandlesPos, getRotationHandlePos, getSnappedCoordinates, snapToGrid,
} from './utils';

export interface ViewTransform {
  panX: number;
  panY: number;
  scale: number;
}

export interface CanvasPalette {
  background: string;
  grid: string;
  wall: string;
  window: string;
  room: string;
  door: string;
  doorLeaf: string;
  doorArc: string;
  label: string;
  dimension: string;
  selection: string;
  preview: string;
  roadFill: string;
  roadLine: string;
  roadSign: string;
  roadSignText: string;
  handleFill: string;
}

// The dark palette is the pre-React editor's palette, unchanged.
export const DARK_PALETTE: CanvasPalette = {
  background: '#374151',
  grid: 'rgba(255, 255, 255, 0.12)',
  wall: 'white',
  window: '#67e8f9',
  room: '#a5b4fc',
  door: 'rgba(252, 165, 165, 0.8)',
  doorLeaf: '#fca5a5',
  doorArc: 'rgba(252, 165, 165, 0.7)',
  label: 'white',
  dimension: '#fcd34d',
  selection: '#34d399',
  preview: '#6366f1',
  roadFill: '#4b5563',
  roadLine: '#facc15',
  roadSign: '#166534',
  roadSignText: 'white',
  handleFill: 'white',
};

export const LIGHT_PALETTE: CanvasPalette = {
  background: '#e5e7eb',
  grid: 'rgba(17, 24, 39, 0.14)',
  wall: '#111827',
  window: '#0891b2',
  room: '#4f46e5',
  door: 'rgba(220, 38, 38, 0.65)',
  doorLeaf: '#dc2626',
  doorArc: 'rgba(220, 38, 38, 0.55)',
  label: '#111827',
  dimension: '#b45309',
  selection: '#059669',
  preview: '#4f46e5',
  roadFill: '#9ca3af',
  roadLine: '#eab308',
  roadSign: '#166534',
  roadSignText: 'white',
  handleFill: 'white',
};

export type DrawTool = 'wall' | 'rect' | 'dim' | 'door' | 'window';

export interface DrawPreview {
  tool: DrawTool;
  startX: number;
  startY: number;
  mouseX: number;
  mouseY: number;
}

export interface DimensionHitBox {
  object: EditorObject;
  type: 'length' | 'width' | 'height';
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

export interface Scene {
  objects: EditorObject[];
  selected: EditorObject | null;
  showAllDimensions: boolean;
  view: ViewTransform;
  palette: CanvasPalette;
  preview: DrawPreview | null;
}

type Ctx = CanvasRenderingContext2D;

function drawGrid(ctx: Ctx, scene: Scene): void {
  // Grid in world coordinates. The context has already been
  // translated by the pan offset and scaled in drawScene, so
  // compute world-space bounds and iterate by unscaled grid size.
  // Use the real scale, not Math.max(1, scale): the old clamp made
  // the bounds math wrong below 100% zoom, so grid lines stopped
  // short of the viewport edges when zoomed out. The wheel handler
  // clamps scale to [0.1, 5], so it is always positive.
  const s = scene.view.scale || 1;
  ctx.strokeStyle = scene.palette.grid;
  ctx.lineWidth = 1 / s;
  const gridSize = PIXELS_PER_FOOT;
  const canvasWidthWorld = ctx.canvas.width / s;
  const canvasHeightWorld = ctx.canvas.height / s;
  const worldLeft = -scene.view.panX / s;
  const worldTop = -scene.view.panY / s;
  const startGridX = Math.floor((worldLeft - gridSize) / gridSize) * gridSize;
  const startGridY = Math.floor((worldTop - gridSize) / gridSize) * gridSize;
  const endX = Math.ceil((worldLeft + canvasWidthWorld + gridSize) / gridSize) * gridSize;
  const endY = Math.ceil((worldTop + canvasHeightWorld + gridSize) / gridSize) * gridSize;
  for (let x = startGridX; x <= endX; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, worldTop);
    ctx.lineTo(x, worldTop + canvasHeightWorld);
    ctx.stroke();
  }
  for (let y = startGridY; y <= endY; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(worldLeft, y);
    ctx.lineTo(worldLeft + canvasWidthWorld, y);
    ctx.stroke();
  }
}

export function drawScene(ctx: Ctx, scene: Scene): DimensionHitBox[] {
  const hitBoxes: DimensionHitBox[] = [];
  ctx.save();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = scene.palette.background;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.translate(scene.view.panX, scene.view.panY);
  ctx.scale(scene.view.scale, scene.view.scale);
  drawGrid(ctx, scene);

  for (const obj of scene.objects) drawObject(ctx, obj, scene);

  if (scene.showAllDimensions) {
    for (const obj of scene.objects) {
      if (obj.type === 'wall' || obj.type === 'door' || obj.type === 'window' || obj.type === 'dim') {
        ctx.save();
        drawDimensionText(ctx, scene, hitBoxes, obj.x1, obj.y1, obj.x2, obj.y2,
          scene.palette.dimension, obj, 'length');
        ctx.restore();
      } else if (obj.type === 'rect' || obj.type === 'stairs') {
        drawDimensionText(ctx, scene, hitBoxes, obj.x, obj.y + obj.h / 2,
          obj.x + obj.w, obj.y + obj.h / 2, scene.palette.dimension, obj, 'width');
        drawDimensionText(ctx, scene, hitBoxes, obj.x + obj.w / 2, obj.y,
          obj.x + obj.w / 2, obj.y + obj.h, scene.palette.dimension, obj, 'height');
      }
    }
  }

  if (scene.selected) {
    highlightObject(ctx, scene.selected, scene);
    if (!scene.showAllDimensions) {
      drawSelectionDetails(ctx, scene.selected, scene, hitBoxes);
    } else if (['wall', 'door', 'dim', 'window'].includes(scene.selected.type)) {
      drawResizeHandles(ctx, scene.selected as SegmentLike, scene);
    } else if (scene.selected.type === 'stairs' || scene.selected.type === 'road') {
      drawRectHandles(ctx, scene.selected, scene);
    } else if (scene.selected.type === 'label') {
      drawLabelHandles(ctx, scene.selected, scene);
    }
  }

  if (scene.preview) drawPreview(ctx, scene.preview, scene);

  ctx.restore();
  return hitBoxes;
}

function drawPreview(ctx: Ctx, preview: DrawPreview, scene: Scene): void {
  const { scale } = scene.view;
  ctx.strokeStyle = scene.palette.preview;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  let currentX = snapToGrid(preview.mouseX);
  let currentY = snapToGrid(preview.mouseY);
  if (preview.tool !== 'rect') {
    const snapped = getSnappedCoordinates(currentX, currentY, preview.startX, preview.startY);
    currentX = snapped.x;
    currentY = snapped.y;
  }
  if (preview.tool === 'rect') {
    const rectW = currentX - preview.startX;
    const rectH = currentY - preview.startY;
    ctx.strokeRect(preview.startX, preview.startY, rectW, rectH);
    const width = Math.abs(rectW);
    const height = Math.abs(rectH);
    if (width > 0 || height > 0) {
      const text = `${(width / PIXELS_PER_FOOT).toFixed(2)}' x ${(height / PIXELS_PER_FOOT).toFixed(2)}'`;
      ctx.save();
      ctx.setLineDash([]);
      ctx.fillStyle = scene.palette.preview;
      ctx.font = `${14 / scale}px Inter`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(text, preview.mouseX + 10 / scale, preview.mouseY + 10 / scale);
      ctx.restore();
    }
  } else if (preview.tool === 'dim') {
    drawDimensionPreview(ctx, scene, preview.startX, preview.startY, currentX, currentY);
  } else {
    ctx.beginPath();
    ctx.moveTo(preview.startX, preview.startY);
    ctx.lineTo(currentX, currentY);
    ctx.stroke();
    ctx.save();
    ctx.setLineDash([]);
    drawDimensionText(ctx, scene, [], preview.startX, preview.startY, currentX, currentY,
      scene.palette.preview, null, null);
    ctx.restore();
  }
  ctx.setLineDash([]);
}

export function drawObject(ctx: Ctx, obj: EditorObject, scene: Scene): void {
  const { palette, view } = scene;
  switch (obj.type) {
    case 'wall':
      ctx.strokeStyle = palette.wall;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      break;
    case 'window':
      ctx.strokeStyle = palette.window;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      break;
    case 'rect':
      ctx.strokeStyle = palette.room;
      ctx.lineWidth = 3;
      ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
      if (obj.name) drawRoomName(ctx, obj, scene);
      break;
    case 'door': {
      const hingeX = obj.hingeAtStart === false ? obj.x2 : obj.x1;
      const hingeY = obj.hingeAtStart === false ? obj.y2 : obj.y1;
      const latchX = obj.hingeAtStart === false ? obj.x1 : obj.x2;
      const latchY = obj.hingeAtStart === false ? obj.y1 : obj.y2;
      const len = Math.hypot(latchX - hingeX, latchY - hingeY);
      ctx.strokeStyle = palette.door;
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Swing "none" is an open passageway (or a garage door):
      // the dashed segment marking the opening is the whole
      // drawing, exactly as the renderer treats it. Drawing a
      // leaf and arc here gave the sample's 14 ft passage and
      // 16 ft garage opening a leaf as long as the opening.
      if (len === 0 || obj.swing === 'none') break;
      const vecX = latchX - hingeX;
      const vecY = latchY - hingeY;
      const endPointX = hingeX - vecY * (obj.swingDirection || 1);
      const endPointY = hingeY + vecX * (obj.swingDirection || 1);
      ctx.strokeStyle = palette.doorLeaf;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hingeX, hingeY);
      ctx.lineTo(endPointX, endPointY);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.doorArc;
      const startAngle = Math.atan2(latchY - hingeY, latchX - hingeX);
      const endAngle = Math.atan2(endPointY - hingeY, endPointX - hingeX);
      ctx.beginPath();
      const counterClockwise = (obj.swingDirection || 1) === -1;
      ctx.arc(hingeX, hingeY, len, startAngle, endAngle, counterClockwise);
      ctx.stroke();
      break;
    }
    case 'stairs':
      drawStairs(ctx, obj, scene);
      break;
    case 'road':
      drawRoad(ctx, obj, scene);
      break;
    case 'label':
      ctx.save();
      ctx.font = `${16 / view.scale}px Inter`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(obj.x, obj.y);
      ctx.rotate((obj.rotation * Math.PI) / 180);
      ctx.fillStyle = palette.label;
      ctx.fillText(obj.text, 0, 0);
      ctx.restore();
      break;
    case 'dim':
      drawDimensionLine(ctx, scene, obj.x1, obj.y1, obj.x2, obj.y2, obj.dist);
      break;
  }
}

// Room name, centred in the rect. The dimension pair (Show
// Dimensions, or the selection details) is painted at the rect
// centre, width above the centre line and height below it, so
// when either is showing the name sits one line above the pair
// instead of on top of it. The font shrinks to fit narrow rooms
// (the sample Hall is 4 ft wide) and tiny user-drawn rects get
// no name rather than a spill.
function drawRoomName(ctx: Ctx, obj: RoomObject, scene: Scene): void {
  const { palette, view } = scene;
  const name = obj.name ?? '';
  if (!name || obj.w < 2 * PIXELS_PER_FOOT || obj.h < 1.5 * PIXELS_PER_FOOT) return;
  const dimsShowing = scene.showAllDimensions || scene.selected === obj;
  // Screen-constant up to a cap in world units: at fit-to-phone
  // zoom (15%) an uncapped name is wider than its room and
  // spills across walls, so past the cap the name scales with
  // the plan and drops out when it would render under 8px.
  let fontSize = Math.min(15 / view.scale, 18);
  if (fontSize * view.scale < 8) return;
  ctx.save();
  ctx.font = `600 ${fontSize}px Inter`;
  const maxWidth = obj.w - 8;
  const textWidth = ctx.measureText(name).width;
  if (textWidth > maxWidth) {
    fontSize *= maxWidth / textWidth;
    if (fontSize * view.scale < 8) {
      ctx.restore();
      return;
    }
    ctx.font = `600 ${fontSize}px Inter`;
  }
  ctx.fillStyle = palette.label;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const centreY = obj.y + obj.h / 2;
  // Dimension text is 14/scale tall with its width line ending
  // just above the centre; clear it by one name line, but never
  // push the name out of a short rect.
  const nameY = dimsShowing
    ? Math.max(obj.y + fontSize / 2 + 2, centreY - 27 / view.scale)
    : centreY;
  ctx.fillText(name, obj.x + obj.w / 2, nameY);
  ctx.restore();
}

function drawStairs(ctx: Ctx, obj: RectLike, scene: Scene): void {
  ctx.strokeStyle = scene.palette.room;
  ctx.lineWidth = 2;
  ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
  const numSteps = Math.max(2, Math.round(Math.max(obj.w, obj.h) / PIXELS_PER_FOOT));
  const isVertical = obj.h > obj.w;
  if (isVertical) {
    const stepHeight = obj.h / numSteps;
    for (let i = 1; i < numSteps; i += 1) {
      ctx.beginPath();
      ctx.moveTo(obj.x, obj.y + i * stepHeight);
      ctx.lineTo(obj.x + obj.w, obj.y + i * stepHeight);
      ctx.stroke();
    }
  } else {
    const stepWidth = obj.w / numSteps;
    for (let i = 1; i < numSteps; i += 1) {
      ctx.beginPath();
      ctx.moveTo(obj.x + i * stepWidth, obj.y);
      ctx.lineTo(obj.x + i * stepWidth, obj.y + obj.h);
      ctx.stroke();
    }
  }
}

function drawRoad(ctx: Ctx, obj: RectLike & { label?: string }, scene: Scene): void {
  const { palette, view } = scene;
  ctx.save();
  ctx.fillStyle = palette.roadFill;
  ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
  ctx.strokeStyle = palette.roadLine;
  ctx.lineWidth = 3 / view.scale;
  ctx.setLineDash([15 / view.scale, 15 / view.scale]);
  ctx.beginPath();
  if (obj.w < obj.h) {
    ctx.moveTo(obj.x + obj.w / 2, obj.y);
    ctx.lineTo(obj.x + obj.w / 2, obj.y + obj.h);
  } else {
    ctx.moveTo(obj.x, obj.y + obj.h / 2);
    ctx.lineTo(obj.x + obj.w, obj.y + obj.h / 2);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  if (obj.label) {
    ctx.font = `bold ${16 / view.scale}px Inter`;
    const textWidth = ctx.measureText(obj.label).width;
    const padding = 10 / view.scale;
    const signWidth = textWidth + padding * 2;
    const signHeight = 16 / view.scale + padding * 2;
    const signX = obj.x + obj.w / 2 - signWidth / 2;
    const signY = obj.y + obj.h / 2 - signHeight / 2;
    ctx.fillStyle = palette.roadSign;
    ctx.fillRect(signX, signY, signWidth, signHeight);
    ctx.fillStyle = palette.roadSignText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(obj.label, signX + signWidth / 2, signY + signHeight / 2);
  }
  ctx.restore();
}

function highlightObject(ctx: Ctx, obj: EditorObject, scene: Scene): void {
  ctx.save();
  ctx.strokeStyle = scene.palette.selection;
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 4]);
  switch (obj.type) {
    case 'wall':
    case 'door':
    case 'dim':
    case 'window':
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      break;
    case 'stairs':
    case 'road':
    case 'rect':
      ctx.strokeRect(obj.x - 5, obj.y - 5, obj.w + 10, obj.h + 10);
      break;
    case 'label': {
      ctx.font = `${16 / scene.view.scale}px Inter`;
      const textWidth = ctx.measureText(obj.text).width;
      const textHeight = 16 / scene.view.scale;
      ctx.translate(obj.x, obj.y);
      ctx.rotate((obj.rotation * Math.PI) / 180);
      ctx.strokeRect(-textWidth / 2 - 5, -textHeight / 2 - 5, textWidth + 10, textHeight + 10);
      break;
    }
  }
  ctx.restore();
}

function drawResizeHandles(ctx: Ctx, obj: SegmentLike, scene: Scene): void {
  ctx.fillStyle = scene.palette.selection;
  const scaledHandleSize = HANDLE_SIZE / scene.view.scale;
  ctx.beginPath();
  ctx.arc(obj.x1, obj.y1, scaledHandleSize, 0, 2 * Math.PI);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(obj.x2, obj.y2, scaledHandleSize, 0, 2 * Math.PI);
  ctx.fill();
}

function drawRectHandles(ctx: Ctx, obj: RectLike, scene: Scene): void {
  const scaledHandleSize = HANDLE_SIZE / scene.view.scale;
  const corners = [
    { x: obj.x, y: obj.y },
    { x: obj.x + obj.w, y: obj.y },
    { x: obj.x, y: obj.y + obj.h },
    { x: obj.x + obj.w, y: obj.y + obj.h },
  ];
  ctx.fillStyle = scene.palette.selection;
  for (const pos of corners) {
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, scaledHandleSize * 1.2, 0, 2 * Math.PI);
    ctx.fill();
  }
  const rotationHandlePos = getRotationHandlePos(obj, scene.view.scale);
  ctx.strokeStyle = scene.palette.selection;
  ctx.lineWidth = 2 / scene.view.scale;
  ctx.beginPath();
  ctx.moveTo(obj.x + obj.w / 2, obj.y + obj.h / 2);
  ctx.lineTo(rotationHandlePos.x, rotationHandlePos.y);
  ctx.stroke();
  ctx.fillStyle = scene.palette.handleFill;
  ctx.beginPath();
  ctx.arc(rotationHandlePos.x, rotationHandlePos.y, scaledHandleSize, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
}

function drawLabelHandles(
  ctx: Ctx, obj: Extract<EditorObject, { type: 'label' }>, scene: Scene,
): void {
  const handles = getLabelHandlesPos(obj, scene.view.scale, ctx);
  const scaledHandleSize = HANDLE_SIZE / scene.view.scale;
  ctx.save();
  ctx.strokeStyle = scene.palette.selection;
  ctx.lineWidth = 2 / scene.view.scale;
  ctx.fillStyle = scene.palette.handleFill;
  ctx.translate(handles.rotation.x, handles.rotation.y);
  ctx.beginPath();
  ctx.arc(0, 0, scaledHandleSize, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = scene.palette.selection;
  ctx.beginPath();
  ctx.arc(0, -scaledHandleSize * 0.6, scaledHandleSize * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSelectionDetails(
  ctx: Ctx, obj: EditorObject, scene: Scene, hitBoxes: DimensionHitBox[],
): void {
  if (obj.type === 'wall' || obj.type === 'door' || obj.type === 'dim' || obj.type === 'window') {
    ctx.save();
    drawDimensionText(ctx, scene, hitBoxes, obj.x1, obj.y1, obj.x2, obj.y2,
      scene.palette.selection, obj, 'length');
    ctx.restore();
    drawResizeHandles(ctx, obj, scene);
  } else if (obj.type === 'rect' || obj.type === 'stairs' || obj.type === 'road') {
    if (obj.type !== 'road') {
      drawDimensionText(ctx, scene, hitBoxes, obj.x, obj.y + obj.h / 2,
        obj.x + obj.w, obj.y + obj.h / 2, scene.palette.selection, obj, 'width');
      drawDimensionText(ctx, scene, hitBoxes, obj.x + obj.w / 2, obj.y,
        obj.x + obj.w / 2, obj.y + obj.h, scene.palette.selection, obj, 'height');
    }
    if (obj.type === 'stairs' || obj.type === 'road') {
      drawRectHandles(ctx, obj, scene);
    }
  } else if (obj.type === 'label') {
    drawLabelHandles(ctx, obj, scene);
  }
}

function drawDimensionLine(
  ctx: Ctx, scene: Scene, x1: number, y1: number, x2: number, y2: number, text: string,
): void {
  const { scale } = scene.view;
  ctx.strokeStyle = scene.palette.dimension;
  ctx.fillStyle = scene.palette.dimension;
  ctx.lineWidth = 1;
  ctx.font = `${12 / scale}px Inter`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const tickLength = 8;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + tickLength * Math.cos(angle + Math.PI / 2),
    y1 + tickLength * Math.sin(angle + Math.PI / 2));
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + tickLength * Math.cos(angle - Math.PI / 2),
    y1 + tickLength * Math.sin(angle - Math.PI / 2));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 + tickLength * Math.cos(angle + Math.PI / 2),
    y2 + tickLength * Math.sin(angle + Math.PI / 2));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 + tickLength * Math.cos(angle - Math.PI / 2),
    y2 + tickLength * Math.sin(angle - Math.PI / 2));
  ctx.stroke();
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  ctx.save();
  ctx.translate(midX, midY);
  ctx.rotate(angle > Math.PI / 2 || angle < -Math.PI / 2 ? angle + Math.PI : angle);
  ctx.fillText(text, 0, -5 / scale);
  ctx.restore();
}

function drawDimensionPreview(
  ctx: Ctx, scene: Scene, x1: number, y1: number, x2: number, y2: number,
): void {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const text = `${(dist / PIXELS_PER_FOOT).toFixed(2)}'`;
  drawDimensionLine(ctx, scene, x1, y1, x2, y2, text);
}

function drawDimensionText(
  ctx: Ctx, scene: Scene, hitBoxes: DimensionHitBox[],
  x1: number, y1: number, x2: number, y2: number,
  color: string, object: EditorObject | null,
  type: 'length' | 'width' | 'height' | null,
): void {
  const { scale } = scene.view;
  let dist: number;
  if (type === 'width' && object && 'w' in object) {
    dist = object.w;
  } else if (type === 'height' && object && 'h' in object) {
    dist = object.h;
  } else {
    dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist === 0 && !object) return;
  }
  const text = `${(dist / PIXELS_PER_FOOT).toFixed(2)}'`;
  ctx.fillStyle = color;
  ctx.font = `${14 / scale}px Inter`;
  ctx.textAlign = 'center';

  let finalMidX = (x1 + x2) / 2;
  let finalMidY = (y1 + y2) / 2;
  let finalAngle = Math.atan2(y2 - y1, x2 - x1);
  let finalBaseline: CanvasTextBaseline = 'bottom';
  let finalYOffset = -8 / scale;
  let hitboxY = finalMidY + finalYOffset - 14 / scale / 2;

  if ((type === 'width' || type === 'height') && object && 'w' in object) {
    finalAngle = 0;
    finalMidX = object.x + object.w / 2;
    finalMidY = object.y + object.h / 2;
    if (type === 'width') {
      finalBaseline = 'bottom';
      finalYOffset = -2 / scale;
      hitboxY = finalMidY + finalYOffset - 14 / scale / 2;
    } else {
      finalBaseline = 'top';
      finalYOffset = 2 / scale;
      hitboxY = finalMidY + finalYOffset + 14 / scale / 2;
    }
  }

  ctx.textBaseline = finalBaseline;
  ctx.save();
  ctx.translate(finalMidX, finalMidY);
  ctx.rotate(finalAngle > Math.PI / 2 || finalAngle < -Math.PI / 2
    ? finalAngle + Math.PI : finalAngle);
  ctx.fillText(text, 0, finalYOffset);

  if (object && type && (scene.showAllDimensions || scene.selected === object)) {
    hitBoxes.push({
      object,
      type,
      x: finalMidX,
      y: hitboxY,
      width: ctx.measureText(text).width,
      height: 14 / scale,
      angle: finalAngle,
    });
  }
  ctx.restore();
}
