/* ============================================================================
 * AT-700 Circuit Persistence: JSON Export/Import & Debounced localStorage Autosave
 * ============================================================================ */

import { NUM_COLS, IC_SPAN_COLS, generateId, syncIdCounters } from './state.js';
import { IC_LIBRARY } from './ic-library.js';

export const CIRCUIT_FILE_FORMAT = 'at700-circuit';
export const CIRCUIT_FILE_VERSION = 1;
export const AUTOSAVE_STORAGE_KEY = 'at700_trainer_autosave_v1';
const DEFAULT_WIRE_COLOR = '#ef4444';
const AUTOSAVE_DEBOUNCE_MS = 250;

let autosaveTimer = null;

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function sanitizeBend(bend) {
  if (!isPlainObject(bend)) return { dx: 0, dy: 0 };
  const dx = Number(bend.dx);
  const dy = Number(bend.dy);
  return {
    dx: Number.isFinite(dx) ? dx : 0,
    dy: Number.isFinite(dy) ? dy : 0
  };
}

function sanitizeWireColor(color) {
  if (typeof color !== 'string') return DEFAULT_WIRE_COLOR;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_WIRE_COLOR;
}

/**
 * Serializes persistent circuit topology and panel inputs into a portable payload.
 * Transient derived telemetry (faults, shortCircuit, icPowerStatus, history) is excluded.
 */
export function serializeCircuitPayload(appState) {
  return {
    format: CIRCUIT_FILE_FORMAT,
    version: CIRCUIT_FILE_VERSION,
    savedAt: new Date().toISOString(),
    ics: (appState.ics || []).map(ic => ({
      id: ic.id,
      type: ic.type,
      boardIdx: ic.boardIdx,
      startCol: ic.startCol
    })),
    wires: (appState.wires || []).map(w => ({
      id: w.id,
      fromNode: w.fromNode,
      toNode: w.toNode,
      fromElId: w.fromElId || null,
      toElId: w.toElId || null,
      color: w.color || DEFAULT_WIRE_COLOR,
      bend: sanitizeBend(w.bend)
    })),
    panel: {
      powerOn: Boolean(appState.powerOn),
      switches: Array.from({ length: 8 }, (_, i) => (appState.dataSwitches?.[i] ? 1 : 0)),
      levelSwitches: Array.from({ length: 2 }, (_, i) => (appState.levelSwitches?.[i] ? 1 : 0)),
      selectedColor: sanitizeWireColor(appState.selectedWireColor)
    }
  };
}

/**
 * Validates and sanitizes an untrusted JSON circuit payload.
 * Returns { ok: true, payload } or { ok: false, error }.
 */
export function validateCircuitPayload(data) {
  if (!isPlainObject(data)) {
    return { ok: false, error: 'Invalid circuit file: root JSON value must be an object.' };
  }
  if (data.format !== CIRCUIT_FILE_FORMAT) {
    return { ok: false, error: `Invalid circuit file format (expected "${CIRCUIT_FILE_FORMAT}").` };
  }
  if (data.version !== CIRCUIT_FILE_VERSION) {
    return { ok: false, error: `Unsupported circuit file version: ${String(data.version)}.` };
  }
  if (!Array.isArray(data.ics) || !Array.isArray(data.wires)) {
    return { ok: false, error: 'Invalid circuit file: "ics" and "wires" must be arrays.' };
  }

  const maxStartCol = NUM_COLS - IC_SPAN_COLS + 1;
  const sanitizedIcs = [];
  const usedIcIds = new Set();

  for (let i = 0; i < data.ics.length; i++) {
    const rawIc = data.ics[i];
    if (!isPlainObject(rawIc)) {
      return { ok: false, error: `Invalid IC entry at index ${i}.` };
    }
    if (typeof rawIc.type !== 'string' || !Object.hasOwn(IC_LIBRARY, rawIc.type)) {
      return { ok: false, error: `Unknown IC type "${String(rawIc.type)}" at index ${i}.` };
    }
    if (!Number.isInteger(rawIc.boardIdx) || (rawIc.boardIdx !== 0 && rawIc.boardIdx !== 1)) {
      return { ok: false, error: `Invalid boardIdx for IC ${rawIc.type} at index ${i}.` };
    }
    if (!Number.isInteger(rawIc.startCol) || rawIc.startCol < 1 || rawIc.startCol > maxStartCol) {
      return { ok: false, error: `Invalid startCol (${String(rawIc.startCol)}) for IC ${rawIc.type}.` };
    }

    const overlaps = sanitizedIcs.some(other =>
      other.boardIdx === rawIc.boardIdx &&
      !(rawIc.startCol + IC_SPAN_COLS - 1 < other.startCol || rawIc.startCol > other.startCol + IC_SPAN_COLS - 1)
    );
    if (overlaps) {
      return {
        ok: false,
        error: `Overlapping IC placement for ${rawIc.type} on Board ${rawIc.boardIdx === 0 ? 'A' : 'B'} (Col ${rawIc.startCol}).`
      };
    }

    let id = typeof rawIc.id === 'string' && rawIc.id.trim() ? rawIc.id.trim() : generateId('ic');
    if (usedIcIds.has(id)) {
      id = generateId('ic');
    }
    usedIcIds.add(id);

    sanitizedIcs.push({
      id,
      type: rawIc.type,
      boardIdx: rawIc.boardIdx,
      startCol: rawIc.startCol
    });
  }

  const sanitizedWires = [];
  const usedWireIds = new Set();

  for (let i = 0; i < data.wires.length; i++) {
    const rawWire = data.wires[i];
    if (!isPlainObject(rawWire)) {
      return { ok: false, error: `Invalid wire entry at index ${i}.` };
    }

    const fromNode = typeof rawWire.fromNode === 'string'
      ? rawWire.fromNode.trim()
      : (typeof rawWire.from === 'string' ? rawWire.from.trim() : '');
    const toNode = typeof rawWire.toNode === 'string'
      ? rawWire.toNode.trim()
      : (typeof rawWire.to === 'string' ? rawWire.to.trim() : '');

    if (!fromNode || !toNode) {
      return { ok: false, error: `Wire at index ${i} is missing valid "from"/"to" endpoints.` };
    }
    if (fromNode === toNode) {
      return { ok: false, error: `Wire at index ${i} connects endpoint "${fromNode}" to itself.` };
    }

    const fromElId = typeof rawWire.fromElId === 'string' && rawWire.fromElId.trim()
      ? rawWire.fromElId.trim()
      : null;
    const toElId = typeof rawWire.toElId === 'string' && rawWire.toElId.trim()
      ? rawWire.toElId.trim()
      : null;

    if (fromElId && toElId && fromElId === toElId) {
      return { ok: false, error: `Wire at index ${i} references the same physical socket twice.` };
    }

    let id = typeof rawWire.id === 'string' && rawWire.id.trim() ? rawWire.id.trim() : generateId('wire');
    if (usedWireIds.has(id)) {
      id = generateId('wire');
    }
    usedWireIds.add(id);

    sanitizedWires.push({
      id,
      fromNode,
      toNode,
      fromElId,
      toElId,
      color: sanitizeWireColor(rawWire.color),
      bend: sanitizeBend(rawWire.bend)
    });
  }

  const rawPanel = isPlainObject(data.panel) ? data.panel : {};
  const switches = Array.isArray(rawPanel.switches)
    ? Array.from({ length: 8 }, (_, idx) => (rawPanel.switches[idx] ? 1 : 0))
    : [0, 0, 0, 0, 0, 0, 0, 0];
  const levelSwitches = Array.isArray(rawPanel.levelSwitches)
    ? [rawPanel.levelSwitches[0] ? 1 : 0, rawPanel.levelSwitches[1] ? 1 : 0]
    : [1, 0];

  const payload = {
    format: CIRCUIT_FILE_FORMAT,
    version: CIRCUIT_FILE_VERSION,
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : new Date().toISOString(),
    ics: sanitizedIcs,
    wires: sanitizedWires,
    panel: {
      powerOn: typeof rawPanel.powerOn === 'boolean' ? rawPanel.powerOn : true,
      switches,
      levelSwitches,
      selectedColor: sanitizeWireColor(rawPanel.selectedColor)
    }
  };

  syncIdCounters(payload.ics, payload.wires);
  return { ok: true, payload };
}

/**
 * Parses a raw JSON string and validates it as an AT-700 circuit payload.
 */
export function parseCircuitJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Selected file is empty.' };
  }
  try {
    const parsed = JSON.parse(rawText);
    return validateCircuitPayload(parsed);
  } catch {
    return { ok: false, error: 'Malformed JSON file — unable to parse circuit.' };
  }
}

/**
 * Returns true if the circuit payload contains any placed ICs, wires, or non-default panel state.
 */
export function hasRestorableState(payload) {
  if (!payload) return false;
  if (payload.ics.length > 0 || payload.wires.length > 0) return true;
  if (payload.panel.powerOn === false) return true;
  if (payload.panel.switches.some(v => v !== 0)) return true;
  if (payload.panel.levelSwitches && (payload.panel.levelSwitches[0] !== 1 || payload.panel.levelSwitches[1] !== 0)) {
    return true;
  }
  return false;
}

function buildTimestampFilename(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `at700-circuit-${datePart}-${timePart}.json`;
}

/**
 * Triggers a browser download of the current circuit as a timestamped .json file.
 */
export function exportCircuitToFile(appState) {
  const payload = serializeCircuitPayload(appState);
  const json = JSON.stringify(payload, null, 2);
  const filename = buildTimestampFilename();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/**
 * Saves the current circuit state immediately to localStorage (safely catching storage errors).
 */
export function saveAutosave(appState) {
  try {
    if (typeof localStorage === 'undefined') return false;
    const payload = serializeCircuitPayload(appState);
    localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Schedules a debounced autosave (~250ms) so rapid interactions don't thrash localStorage.
 */
export function scheduleAutosave(appState) {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
  }
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    saveAutosave(appState);
  }, AUTOSAVE_DEBOUNCE_MS);
}

/**
 * Immediately flushes any pending debounced autosave (e.g. on beforeunload).
 */
export function flushAutosave(appState) {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
  return saveAutosave(appState);
}

/**
 * Loads and validates the saved circuit session from localStorage, or returns null.
 */
export function loadAutosave() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return null;
    const res = parseCircuitJson(raw);
    return res.ok ? res.payload : null;
  } catch {
    return null;
  }
}

/**
 * Clears the stored autosave session from localStorage.
 */
export function clearAutosave() {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
