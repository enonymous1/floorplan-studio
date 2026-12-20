// Editor document state: canvas objects, undo/redo history, the
// selection, and the imported plan data that has no canvas object
// (exterior boundary and metadata, kept so an imported plan
// re-exports with its boundary intact).
//
// History is a full deep copy per committed action, bounded at
// MAX_HISTORY: a long session otherwise grows memory linearly
// with no ceiling. Transient actions (dragging, resizing, a road
// awaiting its name) update the objects without touching history;
// a commit pushes the current objects only when they differ from
// the last history entry, so a plain click-select does not spend
// an undo step.
import type { EditorObject, PlanMeta, Point } from './plan';

export const MAX_HISTORY = 100;

export interface EditorState {
  objects: EditorObject[];
  history: EditorObject[][];
  historyIndex: number;
  selectedIndex: number | null;
  boundary: Point[] | null;
  meta: PlanMeta;
}

export const initialState: EditorState = {
  objects: [],
  history: [[]],
  historyIndex: 0,
  selectedIndex: null,
  boundary: null,
  meta: { title: null, address: null, date: null },
};

export type EditorAction =
  | { type: 'load'; objects: EditorObject[]; boundary: Point[] | null; meta: PlanMeta }
  | { type: 'setObjects'; objects: EditorObject[]; commit: boolean }
  | { type: 'commit' }
  | { type: 'select'; index: number | null }
  | { type: 'undo' }
  | { type: 'redo' };

function clone(objects: EditorObject[]): EditorObject[] {
  return JSON.parse(JSON.stringify(objects)) as EditorObject[];
}

function sameObjects(a: EditorObject[], b: EditorObject[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function committed(state: EditorState, objects: EditorObject[]): EditorState {
  const last = state.history[state.historyIndex] ?? [];
  if (sameObjects(objects, last)) return { ...state, objects };
  let history = state.history.slice(0, state.historyIndex + 1);
  history.push(clone(objects));
  if (history.length > MAX_HISTORY) history = history.slice(history.length - MAX_HISTORY);
  return { ...state, objects, history, historyIndex: history.length - 1 };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'load':
      return {
        objects: action.objects,
        history: [clone(action.objects)],
        historyIndex: 0,
        selectedIndex: null,
        boundary: action.boundary,
        meta: action.meta,
      };
    case 'setObjects':
      return action.commit
        ? committed(state, action.objects)
        : { ...state, objects: action.objects };
    case 'commit':
      return committed(state, state.objects);
    case 'select':
      return { ...state, selectedIndex: action.index };
    case 'undo': {
      if (state.historyIndex <= 0) return state;
      const historyIndex = state.historyIndex - 1;
      return {
        ...state,
        historyIndex,
        objects: clone(state.history[historyIndex] ?? []),
        selectedIndex: null,
      };
    }
    case 'redo': {
      if (state.historyIndex >= state.history.length - 1) return state;
      const historyIndex = state.historyIndex + 1;
      return {
        ...state,
        historyIndex,
        objects: clone(state.history[historyIndex] ?? []),
        selectedIndex: null,
      };
    }
    default:
      return state;
  }
}

export function canUndo(state: EditorState): boolean {
  return state.historyIndex > 0;
}

export function canRedo(state: EditorState): boolean {
  return state.historyIndex < state.history.length - 1;
}
