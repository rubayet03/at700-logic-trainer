/* ============================================================================
 * AT-700 Immutable State Snapshot Undo/Redo Manager (Max Depth: 50)
 * ============================================================================ */

import { state } from './state.js';

const MAX_HISTORY_DEPTH = 50;

const undoStack = [];
const redoStack = [];
const listeners = new Set();

function cloneWire(w) {
  return {
    ...w,
    bend: w.bend ? { dx: w.bend.dx, dy: w.bend.dy } : { dx: 0, dy: 0 }
  };
}

/**
 * Captures an immutable circuit snapshot without pushing it to the undo stack.
 * Useful for multi-step pointer drags that commit only if a drag threshold is exceeded.
 */
export function captureCircuitSnapshot() {
  return {
    wires: state.wires.map(cloneWire),
    ics: state.ics.map(ic => ({ ...ic }))
  };
}

function applySnapshot(snapshot) {
  state.wires = snapshot.wires.map(cloneWire);
  state.ics = snapshot.ics.map(ic => ({ ...ic }));
}

function notifyChange() {
  const info = {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoCount: undoStack.length,
    redoCount: redoStack.length
  };
  listeners.forEach(fn => fn(info));
}

/**
 * Registers a callback invoked whenever undo/redo stack availability changes.
 */
export function onHistoryChange(fn) {
  listeners.add(fn);
  notifyChange();
  return () => listeners.delete(fn);
}

export function canUndo() {
  return undoStack.length > 0;
}

export function canRedo() {
  return redoStack.length > 0;
}

/**
 * Captures the current circuit snapshot immediately before a state mutation.
 * Switch positions and master power are intentionally excluded.
 */
export function pushSnapshot(preCapturedSnapshot = null) {
  undoStack.push(preCapturedSnapshot || captureCircuitSnapshot());
  if (undoStack.length > MAX_HISTORY_DEPTH) {
    undoStack.shift();
  }
  redoStack.length = 0;
  notifyChange();
}

/**
 * Restores the most recent snapshot from undoStack.
 * Returns true if state was restored, false if stack was empty.
 */
export function undo() {
  if (undoStack.length === 0) return false;
  redoStack.push(captureCircuitSnapshot());
  const prev = undoStack.pop();
  applySnapshot(prev);
  notifyChange();
  return true;
}

/**
 * Re-applies the most recently undone snapshot from redoStack.
 * Returns true if state was restored, false if stack was empty.
 */
export function redo() {
  if (redoStack.length === 0) return false;
  undoStack.push(captureCircuitSnapshot());
  const next = redoStack.pop();
  applySnapshot(next);
  notifyChange();
  return true;
}
