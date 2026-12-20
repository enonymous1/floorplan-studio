import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ClearModal, LabelModal, ObjectLibraryModal } from './components/Modals';
import type { LabelRequest } from './components/Modals';
import { Toolbar } from './components/Toolbar';
import type { Tool } from './components/Toolbar';
import { DARK_PALETTE, LIGHT_PALETTE, drawScene } from './drawing';
import type { DimensionHitBox, DrawPreview, ViewTransform } from './drawing';
import {
  PIXELS_PER_FOOT, editorObjectsToPlan, parsePlanJson, planToEditorObjects,
  planToJson, serializePlanYaml,
} from './plan';
import type { EditorObject, PlacedObject, Plan, Point } from './plan';
import { canRedo, canUndo, editorReducer, initialState } from './state';
import type { EditorState } from './state';
import {
  applyThemeClass, loadThemeMode, resolveTheme, storeThemeMode, systemPrefersDark,
} from './theme';
import type { ResolvedTheme, ThemeMode } from './theme';
import {
  HANDLE_SIZE, getAnchorForHandle, getHandleAt, getLabelHandlesPos, getObjectAt,
  getRectCornerHandleAt, getRotationHandlePos, getSnappedCoordinates, snapToGrid,
} from './utils';
import type { CornerHandle, SegmentHandle } from './utils';

// The autosaved value is a shared-format plan, the same shape the
// renderer reads, so a saved canvas can be rendered directly.
// The key is unchanged from the pre-React editor: existing
// autosaves restore into this build.
const AUTOSAVE_KEY = 'floorplan-autosave-v1';

type ModalState =
  | { kind: 'clear' }
  | { kind: 'library' }
  | { kind: 'label'; request: LabelRequest }
  | null;

interface DimensionEditorState {
  hitBox: DimensionHitBox;
  value: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
}

interface Interaction {
  isDragging: boolean;
  isDrawing: boolean;
  isResizing: boolean;
  resizingHandle: SegmentHandle | CornerHandle | null;
  originalOnResize: EditorObject | null;
  startX: number;
  startY: number;
  mouseX: number;
  mouseY: number;
  lastLabelCoords: { x: number; y: number };
  pendingIndex: number | null;
  editing: { index: number; prop: 'text' | 'label' } | null;
}

const freshInteraction = (): Interaction => ({
  isDragging: false,
  isDrawing: false,
  isResizing: false,
  resizingHandle: null,
  originalOnResize: null,
  startX: 0,
  startY: 0,
  mouseX: 0,
  mouseY: 0,
  lastLabelCoords: { x: 0, y: 0 },
  pendingIndex: null,
  editing: null,
});

function restoreInitialState(): { state: EditorState; restored: boolean; problem: string } {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return { state: initialState, restored: false, problem: '' };
    const { objects, boundary, meta } = planToEditorObjects(parsePlanJson(raw));
    if (objects.length === 0) return { state: initialState, restored: false, problem: '' };
    return {
      state: {
        objects,
        history: [JSON.parse(JSON.stringify(objects)) as EditorObject[]],
        historyIndex: 0,
        selectedIndex: null,
        boundary,
        meta,
      },
      restored: true,
      problem: '',
    };
  } catch (e) {
    // Corrupt or old save: start empty, but say so instead of
    // silently presenting an empty canvas.
    console.warn('floorplan-studio: saved plan could not be restored:', e);
    return {
      state: initialState,
      restored: false,
      problem: 'Saved plan could not be restored, starting empty',
    };
  }
}

function downloadFile(filename: string, text: string, type: string): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [boot] = useState(restoreInitialState);
  const [state, dispatch] = useReducer(editorReducer, boot.state);
  const [tool, setTool] = useState<Tool>('wall');
  const [placeKind, setPlaceKind] = useState<PlacedObject['type'] | null>(null);
  const [showDimensions, setShowDimensions] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [coords, setCoords] = useState('X: 0, Y: 0');
  const [zoomPct, setZoomPct] = useState(100);
  const [autosaveMsg, setAutosaveMsg] = useState(boot.problem);
  const [themeMode, setThemeMode] = useState<ThemeMode>(loadThemeMode);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(
    () => resolveTheme(loadThemeMode(), systemPrefersDark()),
  );
  const [dimEditor, setDimEditor] = useState<DimensionEditorState | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<ViewTransform>({ panX: -500, panY: -500, scale: 1 });
  const interactionRef = useRef<Interaction>(freshInteraction());
  const hitBoxesRef = useRef<DimensionHitBox[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const showDimsRef = useRef(showDimensions);
  showDimsRef.current = showDimensions;
  const paletteRef = useRef(resolvedTheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE);
  paletteRef.current = resolvedTheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  // Prevent accidental modal openings during initial page load.
  const modalAllowedAtRef = useRef(Date.now() + 300);

  const draw = useCallback((preview: DrawPreview | null = null) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const s = stateRef.current;
    hitBoxesRef.current = drawScene(ctx, {
      objects: s.objects,
      selected: s.selectedIndex !== null ? (s.objects[s.selectedIndex] ?? null) : null,
      showAllDimensions: showDimsRef.current,
      view: viewRef.current,
      palette: paletteRef.current,
      preview,
    });
  }, []);

  // Redraw whenever the document, selection, toggle, or theme changes.
  useEffect(() => {
    draw();
  }, [draw, state.objects, state.selectedIndex, showDimensions, resolvedTheme]);

  const currentPlan = useCallback((): Plan => {
    const s = stateRef.current;
    return editorObjectsToPlan(s.objects, {
      boundary: s.boundary,
      title: s.meta.title || undefined,
      address: s.meta.address || undefined,
      date: s.meta.date || undefined,
    });
  }, []);

  // Autosave on every document change after boot. Never alert()
  // on this path (it fires during ordinary editing); a footer
  // note plus console warning do.
  const autosaveArmedRef = useRef(false);
  useEffect(() => {
    if (!autosaveArmedRef.current) {
      autosaveArmedRef.current = true;
      return;
    }
    try {
      localStorage.setItem(AUTOSAVE_KEY, planToJson(currentPlan()));
    } catch (e) {
      console.warn('floorplan-studio: autosave failed:', e);
      setAutosaveMsg('Autosave unavailable, exports still work');
    }
  }, [currentPlan, state.objects, state.boundary, state.meta]);

  // Theme: stored value is the mode; Auto follows the system live.
  useEffect(() => {
    storeThemeMode(themeMode);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      const resolved = resolveTheme(themeMode, media.matches);
      setResolvedTheme(resolved);
      applyThemeClass(resolved);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [themeMode]);

  // Centre the view on a set of canvas objects, zooming out (never
  // in) if they do not fit. Loaded plans need this: plan
  // coordinates are feet, y up, so a plan becomes canvas pixels
  // with y from -height to 0, while the editor's initial view
  // shows world x/y from 500 onwards. Without centring, a loaded
  // plan sits entirely above the viewport.
  const centerViewOnPlan = useCallback((objects: EditorObject[], boundary: Point[] | null) => {
    const container = containerRef.current;
    if (!container) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const include = (x1: number, y1: number, x2: number, y2: number) => {
      minX = Math.min(minX, x1, x2);
      maxX = Math.max(maxX, x1, x2);
      minY = Math.min(minY, y1, y2);
      maxY = Math.max(maxY, y1, y2);
    };
    for (const obj of objects) {
      if ('x1' in obj) {
        include(obj.x1, obj.y1, obj.x2, obj.y2);
      } else if ('w' in obj) {
        include(obj.x, obj.y, obj.x + obj.w, obj.y + obj.h);
      } else {
        include(obj.x, obj.y, obj.x, obj.y);
      }
    }
    if (minX === Infinity && boundary && boundary.length) {
      for (const [bx, by] of boundary) {
        include(bx * PIXELS_PER_FOOT, -by * PIXELS_PER_FOOT,
          bx * PIXELS_PER_FOOT, -by * PIXELS_PER_FOOT);
      }
    }
    if (minX === Infinity) return;
    const vw = container.clientWidth;
    const vh = container.clientHeight;
    if (!vw || !vh) return;
    const margin = 40;
    const bw = Math.max(maxX - minX, 1);
    const bh = Math.max(maxY - minY, 1);
    const fitScale = Math.min((vw - 2 * margin) / bw, (vh - 2 * margin) / bh);
    const newScale = Math.max(0.1, Math.min(5, Math.min(viewRef.current.scale, fitScale)));
    viewRef.current = {
      scale: newScale,
      panX: vw / 2 - ((minX + maxX) / 2) * newScale,
      panY: vh / 2 - ((minY + maxY) / 2) * newScale,
    };
    setZoomPct(Math.round(newScale * 100));
  }, []);

  // Canvas sizing plus first paint. A restored autosave is
  // centred like a fresh load; with nothing restored, keep the
  // default view for drawing from scratch.
  useEffect(() => {
    // The canvas exactly fills its container. It used to be
    // sized container + 1000px in both axes inside an
    // overflow-auto box, which forced permanent scrollbars and
    // 1000px of dead scroll slack; pan/zoom are view-transform
    // state, so no scroll headroom is needed (v3.0.2 bug,
    // Justin's screenshot 2026-12-20).
    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
      draw();
    };
    resizeCanvas();
    if (boot.restored) {
      centerViewOnPlan(boot.state.objects, boot.state.boundary);
      draw();
    }
    window.addEventListener('resize', resizeCanvas);
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(resizeCanvas)
      : null;
    if (observer && containerRef.current) observer.observe(containerRef.current);
    return () => {
      window.removeEventListener('resize', resizeCanvas);
      observer?.disconnect();
    };
    // Boot values are fixed for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw, centerViewOnPlan]);

  const setActiveTool = useCallback((next: Tool) => {
    if (next === 'objects') {
      if (Date.now() >= modalAllowedAtRef.current) setModal({ kind: 'library' });
      return;
    }
    setTool(next);
    if (next !== 'select') dispatch({ type: 'select', index: null });
    if (next !== 'placeObject') setPlaceKind(null);
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.classList.toggle('custom-cursor-eraser', next === 'eraser');
      canvas.style.cursor = next === 'select' ? 'move' : next === 'label' ? 'text' : 'crosshair';
    }
  }, []);

  const openLabelModal = useCallback((title: string, subtitle: string, initialValue: string) => {
    setModal({ kind: 'label', request: { title, subtitle, initialValue } });
  }, []);

  const setObjects = useCallback((objects: EditorObject[], commit: boolean) => {
    dispatch({ type: 'setObjects', objects, commit });
  }, []);

  const updateObject = useCallback((
    index: number, update: (obj: EditorObject) => EditorObject, commit: boolean,
  ) => {
    const objects = stateRef.current.objects.slice();
    const current = objects[index];
    if (!current) return;
    objects[index] = update(current);
    setObjects(objects, commit);
  }, [setObjects]);

  const getMousePos = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const view = viewRef.current;
    return {
      x: (clientX - (rect?.left ?? 0) - view.panX) / view.scale,
      y: (clientY - (rect?.top ?? 0) - view.panY) / view.scale,
    };
  }, []);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const it = interactionRef.current;
    const s = stateRef.current;
    const pos = getMousePos(e.clientX, e.clientY);
    it.mouseX = pos.x;
    it.mouseY = pos.y;
    it.startX = snapToGrid(pos.x);
    it.startY = snapToGrid(pos.y);

    if (e.button === 1 || e.ctrlKey) {
      it.isDragging = true;
      return;
    }

    const ctx = canvasRef.current?.getContext('2d') ?? null;
    const { scale } = viewRef.current;

    switch (tool) {
      case 'select': {
        it.isResizing = false;
        it.resizingHandle = null;
        const selected = s.selectedIndex !== null ? s.objects[s.selectedIndex] : undefined;
        if (selected && s.selectedIndex !== null) {
          if (selected.type === 'wall' || selected.type === 'door'
            || selected.type === 'dim' || selected.type === 'window') {
            it.resizingHandle = getHandleAt(pos.x, pos.y, selected, scale);
          } else if (selected.type === 'stairs' || selected.type === 'road') {
            const rot = getRotationHandlePos(selected, scale);
            if (Math.hypot(pos.x - rot.x, pos.y - rot.y) < (HANDLE_SIZE * 1.5) / scale) {
              updateObject(s.selectedIndex,
                (o) => ({ ...o, w: selected.h, h: selected.w } as EditorObject), true);
              return;
            }
            it.resizingHandle = getRectCornerHandleAt(pos.x, pos.y, selected, scale);
          } else if (selected.type === 'label') {
            const handles = getLabelHandlesPos(selected, scale, ctx);
            if (Math.hypot(pos.x - handles.rotation.x, pos.y - handles.rotation.y)
              < (HANDLE_SIZE * 1.5) / scale) {
              updateObject(s.selectedIndex,
                (o) => ({ ...o, rotation: (selected.rotation + 90) % 360 } as EditorObject), true);
              return;
            }
          }
          if (it.resizingHandle) {
            it.isResizing = true;
            it.isDrawing = true;
            it.originalOnResize = JSON.parse(JSON.stringify(selected)) as EditorObject;
            return;
          }
        }
        const under = getObjectAt(pos.x, pos.y, s.objects, scale, ctx);
        const underIndex = under ? s.objects.indexOf(under) : null;
        if (selected && under === selected && selected.type === 'door'
          && s.selectedIndex !== null) {
          const hinge = selected.hingeAtStart !== false
            ? { x: selected.x1, y: selected.y1 } : { x: selected.x2, y: selected.y2 };
          const latch = selected.hingeAtStart !== false
            ? { x: selected.x2, y: selected.y2 } : { x: selected.x1, y: selected.y1 };
          const distToHinge = Math.hypot(pos.x - hinge.x, pos.y - hinge.y);
          const distToLatch = Math.hypot(pos.x - latch.x, pos.y - latch.y);
          updateObject(s.selectedIndex, (o) => {
            const door = o as Extract<EditorObject, { type: 'door' }>;
            return distToHinge < distToLatch
              ? { ...door, hingeAtStart: !door.hingeAtStart }
              : { ...door, swingDirection: door.swingDirection * -1 };
          }, true);
        }
        dispatch({ type: 'select', index: underIndex });
        it.isDrawing = under !== null;
        break;
      }
      case 'placeObject': {
        if (placeKind === 'stairs') {
          const w = 3 * PIXELS_PER_FOOT;
          const h = 10 * PIXELS_PER_FOOT;
          const obj: EditorObject = {
            type: 'stairs', w, h,
            x: snapToGrid(pos.x) - w / 2, y: snapToGrid(pos.y) - h / 2,
          };
          setObjects([...s.objects, obj], true);
        } else if (placeKind === 'road') {
          const w = 12 * PIXELS_PER_FOOT;
          const h = 24 * PIXELS_PER_FOOT;
          const obj: EditorObject = {
            type: 'road', w, h,
            x: snapToGrid(pos.x) - w / 2, y: snapToGrid(pos.y) - h / 2,
          };
          it.pendingIndex = s.objects.length;
          setObjects([...s.objects, obj], false);
          openLabelModal('Enter Road Name', 'Provide a name for the road (e.g., Main St).', 'Road Name');
        }
        break;
      }
      case 'eraser': {
        const target = getObjectAt(pos.x, pos.y, s.objects, scale, ctx);
        if (target) setObjects(s.objects.filter((o) => o !== target), true);
        break;
      }
      case 'label':
        it.lastLabelCoords = { x: pos.x, y: pos.y };
        openLabelModal('Enter Label Text', 'Type the desired text for your label below.', '');
        break;
      default:
        it.isDrawing = true;
    }
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const it = interactionRef.current;
    const s = stateRef.current;
    const pos = getMousePos(e.clientX, e.clientY);
    setCoords(
      `X: ${(snapToGrid(pos.x) / PIXELS_PER_FOOT).toFixed(1)}', `
      + `Y: ${(snapToGrid(pos.y) / PIXELS_PER_FOOT).toFixed(1)}'`,
    );
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d') ?? null;
    const { scale } = viewRef.current;

    if (tool === 'select' && canvas) {
      let cursorSet = false;
      const selected = s.selectedIndex !== null ? s.objects[s.selectedIndex] : undefined;
      if (selected) {
        if (selected.type === 'stairs' || selected.type === 'road') {
          const rot = getRotationHandlePos(selected, scale);
          if (Math.hypot(pos.x - rot.x, pos.y - rot.y) < (HANDLE_SIZE * 1.5) / scale) {
            canvas.style.cursor = 'pointer';
            cursorSet = true;
          } else {
            const corner = getRectCornerHandleAt(pos.x, pos.y, selected, scale);
            if (corner) {
              const cursors: Record<CornerHandle, string> = {
                tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize',
              };
              canvas.style.cursor = cursors[corner];
              cursorSet = true;
            }
          }
        } else if (selected.type === 'label') {
          const handles = getLabelHandlesPos(selected, scale, ctx);
          if (Math.hypot(pos.x - handles.rotation.x, pos.y - handles.rotation.y)
            < (HANDLE_SIZE * 1.5) / scale) {
            canvas.style.cursor = 'pointer';
            cursorSet = true;
          }
        }
      }
      if (!cursorSet) {
        canvas.style.cursor = getObjectAt(pos.x, pos.y, s.objects, scale, ctx)
          ? 'pointer' : 'move';
      }
    }

    if (it.isDragging) {
      viewRef.current = {
        ...viewRef.current,
        panX: viewRef.current.panX + e.movementX,
        panY: viewRef.current.panY + e.movementY,
      };
      draw();
      return;
    }
    if (!it.isDrawing) return;

    it.mouseX = pos.x;
    it.mouseY = pos.y;

    if (tool === 'select' && s.selectedIndex !== null) {
      const selected = s.objects[s.selectedIndex];
      if (!selected) return;
      if (it.isResizing) {
        const currentX = snapToGrid(pos.x);
        const currentY = snapToGrid(pos.y);
        if (selected.type === 'wall' || selected.type === 'door'
          || selected.type === 'dim' || selected.type === 'window') {
          updateObject(s.selectedIndex, (o) => {
            const seg = { ...(o as Extract<EditorObject, { x1: number }>) };
            if (it.resizingHandle === 'start') {
              const snapped = getSnappedCoordinates(currentX, currentY, seg.x2, seg.y2);
              seg.x1 = snapped.x;
              seg.y1 = snapped.y;
            } else {
              const snapped = getSnappedCoordinates(currentX, currentY, seg.x1, seg.y1);
              seg.x2 = snapped.x;
              seg.y2 = snapped.y;
            }
            if (seg.type === 'dim') {
              const dist = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
              seg.dist = `${(dist / PIXELS_PER_FOOT).toFixed(2)}'`;
            }
            return seg as EditorObject;
          }, false);
        } else if ((selected.type === 'stairs' || selected.type === 'road')
          && it.originalOnResize && 'w' in it.originalOnResize
          && it.resizingHandle && it.resizingHandle !== 'start' && it.resizingHandle !== 'end') {
          const anchor = getAnchorForHandle(it.resizingHandle, it.originalOnResize);
          updateObject(s.selectedIndex, (o) => ({
            ...o,
            x: Math.min(anchor.x, currentX),
            y: Math.min(anchor.y, currentY),
            w: Math.abs(currentX - anchor.x),
            h: Math.abs(currentY - anchor.y),
          } as EditorObject), false);
        }
      } else {
        const dx = pos.x - it.startX;
        const dy = pos.y - it.startY;
        updateObject(s.selectedIndex, (o) => {
          if ('x1' in o) {
            return { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
          }
          return { ...o, x: o.x + dx, y: o.y + dy };
        }, false);
        it.startX = pos.x;
        it.startY = pos.y;
      }
      return;
    }

    if (tool === 'wall' || tool === 'rect' || tool === 'dim'
      || tool === 'door' || tool === 'window') {
      draw({
        tool, startX: it.startX, startY: it.startY, mouseX: pos.x, mouseY: pos.y,
      });
    }
  };

  const onMouseUp = () => {
    const it = interactionRef.current;
    const s = stateRef.current;
    it.isDragging = false;
    if (it.isResizing) {
      it.isResizing = false;
      it.originalOnResize = null;
    }
    if (!it.isDrawing) return;
    it.isDrawing = false;
    const endX = snapToGrid(it.mouseX);
    const endY = snapToGrid(it.mouseY);
    const { startX, startY } = it;

    if (tool === 'select') {
      // Commit a move/resize; the reducer skips the history entry
      // when nothing actually changed.
      dispatch({ type: 'commit' });
      return;
    }
    if (tool === 'wall' || tool === 'window' || tool === 'door'
      || tool === 'rect' || tool === 'dim') {
      const snapped = getSnappedCoordinates(endX, endY, startX, startY);
      if (snapped.x === startX && snapped.y === startY) {
        draw();
        return;
      }
      let obj: EditorObject;
      switch (tool) {
        case 'wall':
          obj = { type: 'wall', x1: startX, y1: startY, x2: snapped.x, y2: snapped.y };
          break;
        case 'window':
          obj = { type: 'window', x1: startX, y1: startY, x2: snapped.x, y2: snapped.y };
          break;
        case 'door':
          obj = {
            type: 'door', x1: startX, y1: startY, x2: snapped.x, y2: snapped.y,
            swingDirection: 1, hingeAtStart: true,
          };
          break;
        case 'rect':
          obj = {
            type: 'rect',
            x: Math.min(startX, endX), y: Math.min(startY, endY),
            w: Math.abs(endX - startX), h: Math.abs(endY - startY),
          };
          break;
        default: {
          const dist = Math.hypot(snapped.x - startX, snapped.y - startY);
          obj = {
            type: 'dim', x1: startX, y1: startY, x2: snapped.x, y2: snapped.y,
            dist: `${(dist / PIXELS_PER_FOOT).toFixed(2)}'`,
          };
        }
      }
      setObjects([...s.objects, obj], true);
    }
  };

  const openDimensionEditor = useCallback((hitBox: DimensionHitBox) => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const canvasRect = canvas.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();
    const { scale, panX, panY } = viewRef.current;
    const screenX = hitBox.x * scale + panX + (canvasRect.left - wrapperRect.left);
    const screenY = hitBox.y * scale + panY + (canvasRect.top - wrapperRect.top);
    const obj = hitBox.object;
    let currentValue: number;
    if (hitBox.type === 'width' && 'w' in obj) currentValue = obj.w / PIXELS_PER_FOOT;
    else if (hitBox.type === 'height' && 'h' in obj) currentValue = obj.h / PIXELS_PER_FOOT;
    else if ('x1' in obj) {
      currentValue = Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1) / PIXELS_PER_FOOT;
    } else return;
    // Clamp inside the canvas wrapper (which starts right of the
    // sidebar) so the input can never slide under the sidebar or
    // off the viewport edge when the dimension sits near a border.
    const width = Math.max(56, hitBox.width * scale + 10);
    const height = hitBox.height * scale + 10;
    const clamp = (v: number, max: number) => Math.max(4, Math.min(v, Math.max(4, max)));
    setDimEditor({
      hitBox,
      value: currentValue.toFixed(2),
      left: clamp(screenX - width / 2, wrapperRect.width - width - 4),
      top: clamp(screenY - height - 5, wrapperRect.height - height - 4),
      width,
      height,
      fontSize: 14 * scale,
    });
  }, []);

  const applyDimensionEditor = useCallback(() => {
    setDimEditor((current) => {
      if (!current) return null;
      const newValue = parseFloat(current.value);
      if (!Number.isNaN(newValue) && newValue > 0) {
        const newPixelValue = newValue * PIXELS_PER_FOOT;
        const index = stateRef.current.objects.indexOf(current.hitBox.object);
        if (index >= 0) {
          updateObject(index, (o) => {
            if (current.hitBox.type === 'length' && 'x1' in o) {
              const dx = o.x2 - o.x1;
              const dy = o.y2 - o.y1;
              const currentLength = Math.hypot(dx, dy);
              if (currentLength === 0) return o;
              const ratio = newPixelValue / currentLength;
              const next = { ...o, x2: o.x1 + dx * ratio, y2: o.y1 + dy * ratio };
              if (next.type === 'dim') next.dist = `${newValue.toFixed(2)}'`;
              return next;
            }
            if (current.hitBox.type === 'width' && 'w' in o) return { ...o, w: newPixelValue };
            if (current.hitBox.type === 'height' && 'h' in o) return { ...o, h: newPixelValue };
            return o;
          }, true);
        }
      }
      return null;
    });
  }, [updateObject]);

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const s = stateRef.current;
    const pos = getMousePos(e.clientX, e.clientY);
    // Hit boxes exist exactly where a dimension label is
    // painted (Show Dimensions overlay, selection details, and
    // dimension objects, which always show their label), so
    // editing follows the label instead of the checkbox state.
    {
      for (const hitBox of hitBoxesRef.current) {
        const dx = pos.x - hitBox.x;
        const dy = pos.y - hitBox.y;
        const angle = -hitBox.angle;
        const rotatedX = dx * Math.cos(angle) - dy * Math.sin(angle);
        const rotatedY = dx * Math.sin(angle) + dy * Math.cos(angle);
        if (Math.abs(rotatedX) < hitBox.width / 2 && Math.abs(rotatedY) < hitBox.height / 2) {
          openDimensionEditor(hitBox);
          return;
        }
      }
    }
    const ctx = canvasRef.current?.getContext('2d') ?? null;
    const target = getObjectAt(pos.x, pos.y, s.objects, viewRef.current.scale, ctx);
    if (!target) return;
    const index = s.objects.indexOf(target);
    const it = interactionRef.current;
    if (target.type === 'label') {
      it.editing = { index, prop: 'text' };
      openLabelModal('Edit Label Text', 'Update the text for your label.', target.text);
    } else if (target.type === 'road') {
      it.editing = { index, prop: 'label' };
      openLabelModal('Edit Road Name', 'Update the name for the road.', target.label || '');
    }
  };

  // Wheel zoom toward the cursor. Native listener: React wheel
  // handlers are passive at the root, so preventDefault needs this.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const view = viewRef.current;
      const zoomIntensity = 0.1;
      const wheel = e.deltaY < 0 ? 1 : -1;
      const zoom = Math.exp(wheel * zoomIntensity);
      const newScale = Math.max(0.1, Math.min(5, view.scale * zoom));
      const mousePos = getMousePos(e.clientX, e.clientY);
      viewRef.current = {
        scale: newScale,
        panX: view.panX - mousePos.x * view.scale * (zoom - 1),
        panY: view.panY - mousePos.y * view.scale * (zoom - 1),
      };
      setZoomPct(Math.round(newScale * 100));
      draw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [draw, getMousePos]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      const keyMap: Record<string, Tool> = {
        v: 'select', w: 'wall', r: 'rect', d: 'door', i: 'window',
        o: 'objects', t: 'label', m: 'dim', e: 'eraser',
      };
      const mapped = keyMap[e.key];
      if (mapped) setActiveTool(mapped);
      const s = stateRef.current;
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selectedIndex !== null) {
        setObjects(s.objects.filter((_, i) => i !== s.selectedIndex), true);
        dispatch({ type: 'select', index: null });
      }
      if (e.ctrlKey && e.key === 'Backspace') setModal({ kind: 'clear' });
      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        dispatch({ type: 'undo' });
      } else if (e.ctrlKey && e.key === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveTool, setObjects]);

  const loadPlanFromJson = useCallback((text: string) => {
    const { objects, boundary, meta } = planToEditorObjects(parsePlanJson(text));
    dispatch({ type: 'load', objects, boundary, meta });
    centerViewOnPlan(objects, boundary);
  }, [centerViewOnPlan]);

  const onImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (/\.ya?ml$/i.test(file.name)) {
      // The editor exports YAML but imports JSON only. Say so with
      // a path forward instead of a dead-end parse error.
      window.alert('That file is YAML. Convert it first, then import the JSON:\n'
        + 'floorplan convert plan.yaml plan.json');
      return;
    }
    file.text().then(loadPlanFromJson).catch((err: Error) => {
      window.alert(`Could not import that plan: ${err.message}`);
    });
  };

  const onLoadSample = () => {
    // The bundled sample is public/sample-plan.json, a copy of
    // examples/floor_plan.json kept identical by a CI contract
    // check, so it ships inside the Pages artifact. A relative
    // fetch resolves under a Pages subpath too.
    fetch('sample-plan.json')
      .then((res) => {
        if (!res.ok) throw new Error(`sample plan not found (${res.status})`);
        return res.text();
      })
      .then(loadPlanFromJson)
      .catch((err: Error) => {
        window.alert(`Could not load the sample plan: ${err.message}\n\n`
          + 'If you opened the editor from a file, run a local server instead, '
          + 'or use Import JSON with examples/floor_plan.json from the repo.');
      });
  };

  const onLabelCancel = () => {
    const it = interactionRef.current;
    if (it.pendingIndex !== null) {
      setObjects(stateRef.current.objects.filter((_, i) => i !== it.pendingIndex), false);
      it.pendingIndex = null;
    }
    it.editing = null;
    setModal(null);
  };

  const onLabelConfirm = (text: string) => {
    const it = interactionRef.current;
    const s = stateRef.current;
    if (it.pendingIndex !== null) {
      const index = it.pendingIndex;
      if (text) {
        updateObject(index, (o) => ({ ...o, label: text } as EditorObject), false);
      }
      dispatch({ type: 'commit' });
      it.pendingIndex = null;
    } else if (it.editing) {
      const { index, prop } = it.editing;
      const target = s.objects[index];
      if (target && (text || target.type !== 'label')) {
        updateObject(index, (o) => ({ ...o, [prop]: text } as EditorObject), true);
      } else if (target) {
        setObjects(s.objects.filter((_, i) => i !== index), true);
      }
      it.editing = null;
    } else if (text) {
      const obj: EditorObject = {
        type: 'label', text, x: it.lastLabelCoords.x, y: it.lastLabelCoords.y, rotation: 0,
      };
      setObjects([...s.objects, obj], true);
    }
    setModal(null);
  };

  return (
    <div className="bg-gray-200 text-gray-900 dark:bg-gray-800 dark:text-white min-h-screen">
      <Toolbar
        tool={tool}
        onTool={setActiveTool}
        themeMode={themeMode}
        onThemeMode={setThemeMode}
        showDimensions={showDimensions}
        onShowDimensions={setShowDimensions}
        canUndo={canUndo(state)}
        canRedo={canRedo(state)}
        onUndo={() => dispatch({ type: 'undo' })}
        onRedo={() => dispatch({ type: 'redo' })}
        onExportJson={() => downloadFile('floor-plan.json', planToJson(currentPlan()), 'application/json')}
        onExportYaml={() => downloadFile('floor-plan.yaml', serializePlanYaml(currentPlan()), 'text/yaml')}
        onImport={() => fileInputRef.current?.click()}
        onLoadSample={onLoadSample}
        onClear={() => setModal({ kind: 'clear' })}
      />
      <input
        ref={fileInputRef}
        type="file"
        id="import-file"
        accept=".json,application/json"
        className="hidden"
        onChange={onImportFile}
      />
      <div className="ml-[var(--sidebar-w)]">
        <div ref={wrapperRef} className="flex flex-col relative">
          <div
            ref={containerRef}
            id="canvas-container"
            className="w-full h-screen shrink-0 bg-gray-200 dark:bg-gray-700 overflow-hidden"
          >
            <canvas
              ref={canvasRef}
              id="floorPlanCanvas"
              onMouseDown={onMouseDown}
              onMouseMove={onMouseMove}
              onMouseUp={onMouseUp}
              onDoubleClick={onDoubleClick}
            />
          </div>
          <div className="absolute bottom-0 left-0 max-w-full bg-white/80 text-gray-900 dark:bg-gray-900/80 dark:text-white p-2 rounded-tr text-sm flex flex-wrap gap-x-4 gap-y-1">
            <div id="coords">{coords}</div>
            <div id="zoom-level">Zoom: {zoomPct}%</div>
            <div id="scale-info">Scale: {PIXELS_PER_FOOT}px = 1ft</div>
            <div id="autosave-status">{autosaveMsg}</div>
          </div>
          {dimEditor && (
            <input
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              type="text"
              id="dimension-editor"
              aria-label="Dimension in feet"
              style={{
                left: dimEditor.left,
                top: dimEditor.top,
                width: dimEditor.width,
                height: dimEditor.height,
                fontSize: dimEditor.fontSize,
              }}
              value={dimEditor.value}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setDimEditor({ ...dimEditor, value: e.target.value })}
              onBlur={applyDimensionEditor}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyDimensionEditor();
                } else if (e.key === 'Escape') {
                  setDimEditor(null);
                }
              }}
            />
          )}
        </div>
      </div>
      {modal?.kind === 'clear' && (
        <ClearModal
          onCancel={() => setModal(null)}
          onConfirm={() => {
            if (stateRef.current.objects.length > 0) {
              setObjects([], true);
              dispatch({ type: 'select', index: null });
            }
            setModal(null);
          }}
        />
      )}
      {modal?.kind === 'label' && (
        <LabelModal
          request={modal.request}
          onCancel={onLabelCancel}
          onConfirm={onLabelConfirm}
        />
      )}
      {modal?.kind === 'library' && (
        <ObjectLibraryModal
          onClose={() => setModal(null)}
          onPick={(kind) => {
            setPlaceKind(kind);
            setModal(null);
            setTool('placeObject');
            dispatch({ type: 'select', index: null });
          }}
        />
      )}
    </div>
  );
}
