import { describe, expect, test } from 'vitest';
import type { EditorObject } from '../src/plan';
import { MAX_HISTORY, canRedo, canUndo, editorReducer, initialState } from '../src/state';
import type { EditorState } from '../src/state';

const wall = (x2: number): EditorObject => ({ type: 'wall', x1: 0, y1: 0, x2, y2: 0 });

function commit(state: EditorState, objects: EditorObject[]): EditorState {
  return editorReducer(state, { type: 'setObjects', objects, commit: true });
}

describe('editor reducer history', () => {
  test('commit, undo, and redo walk the object list', () => {
    let s = commit(initialState, [wall(100)]);
    s = commit(s, [wall(100), wall(200)]);
    expect(s.objects).toHaveLength(2);
    expect(canUndo(s)).toBe(true);
    expect(canRedo(s)).toBe(false);

    s = editorReducer(s, { type: 'undo' });
    expect(s.objects).toEqual([wall(100)]);
    expect(canRedo(s)).toBe(true);

    s = editorReducer(s, { type: 'undo' });
    expect(s.objects).toEqual([]);
    expect(canUndo(s)).toBe(false);

    s = editorReducer(s, { type: 'redo' });
    expect(s.objects).toEqual([wall(100)]);
  });

  test('a commit with no change spends no undo step', () => {
    const s = commit(initialState, [wall(100)]);
    const again = editorReducer(s, { type: 'commit' });
    expect(again.history).toHaveLength(s.history.length);
    expect(again.historyIndex).toBe(s.historyIndex);
  });

  test('transient updates do not touch history until committed', () => {
    let s = commit(initialState, [wall(100)]);
    s = editorReducer(s, { type: 'setObjects', objects: [wall(140)], commit: false });
    expect(s.objects).toEqual([wall(140)]);
    expect(s.history).toHaveLength(2);
    s = editorReducer(s, { type: 'commit' });
    expect(s.history).toHaveLength(3);
    s = editorReducer(s, { type: 'undo' });
    expect(s.objects).toEqual([wall(100)]);
  });

  test('committing after undo drops the redo branch', () => {
    let s = commit(initialState, [wall(100)]);
    s = commit(s, [wall(200)]);
    s = editorReducer(s, { type: 'undo' });
    s = commit(s, [wall(300)]);
    expect(canRedo(s)).toBe(false);
    s = editorReducer(s, { type: 'undo' });
    expect(s.objects).toEqual([wall(100)]);
  });

  test('history is bounded', () => {
    let s = initialState;
    for (let i = 1; i <= MAX_HISTORY + 25; i += 1) {
      s = commit(s, [wall(i)]);
    }
    expect(s.history.length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(s.historyIndex).toBe(s.history.length - 1);
    expect(s.objects).toEqual([wall(MAX_HISTORY + 25)]);
  });

  test('load resets history, selection, boundary, and meta', () => {
    let s = commit(initialState, [wall(100)]);
    s = editorReducer(s, { type: 'select', index: 0 });
    s = editorReducer(s, {
      type: 'load',
      objects: [wall(50)],
      boundary: [[0, 0], [10, 0], [10, 10]],
      meta: { title: 'Sample', address: null, date: null },
    });
    expect(s.objects).toEqual([wall(50)]);
    expect(s.history).toHaveLength(1);
    expect(s.selectedIndex).toBeNull();
    expect(s.boundary).toHaveLength(3);
    expect(s.meta.title).toBe('Sample');
    expect(canUndo(s)).toBe(false);
  });

  test('undo and redo clear the selection', () => {
    let s = commit(initialState, [wall(100)]);
    s = editorReducer(s, { type: 'select', index: 0 });
    s = editorReducer(s, { type: 'undo' });
    expect(s.selectedIndex).toBeNull();
    s = editorReducer(s, { type: 'select', index: 0 });
    s = editorReducer(s, { type: 'redo' });
    expect(s.selectedIndex).toBeNull();
  });

  test('history entries are deep copies, not live references', () => {
    const objects = [wall(100)];
    const s = commit(initialState, objects);
    (objects[0] as { x2: number }).x2 = 999;
    expect(s.history[s.historyIndex]).toEqual([wall(100)]);
  });
});
