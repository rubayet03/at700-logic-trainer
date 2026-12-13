/* ============================================================================
 * AT-700 Application Bootstrap, Presets & Keyboard Shortcuts (Ctrl+Z / Ctrl+Y)
 * ============================================================================ */

import { state, generateId, syncIdCounters } from './state.js';
import { pushSnapshot, undo, redo } from './history.js';
import { evaluateCircuit, onEvaluate } from './engine.js';
import {
  exportCircuitToFile,
  parseCircuitJson,
  hasRestorableState,
  loadAutosave,
  saveAutosave,
  scheduleAutosave,
  flushAutosave
} from './storage.js';
import { initBreadboards, renderPlacedICs, updateFaultVisuals } from './ui-breadboard.js';
import {
  bindTerminalListeners,
  cancelEndpointDrag,
  cancelPendingWire,
  clearSelectedWire,
  consumeIgnoredBoardClick,
  deleteWire,
  renderWires
} from './ui-wires.js';
import { initDragDrop, placeIcAtSlot, clearSelectedIc } from './ui-dragdrop.js';
import {
  initDataSwitches,
  initLedDisplay,
  bindPanelControls,
  applyEvaluationTelemetry,
  restartClockTimer,
  syncPowerSwitchUI,
  syncDataSwitchesUI,
  syncLevelSwitchesUI,
  syncWireColorUI,
  resetDataSwitches,
  populatePresetSelect,
  resetPresetSelect,
  setStatus,
  clearFaultFocus
} from './ui-panel.js';
import { LAB_PRESETS, getPresetById } from './presets.js';

function performUndo() {
  if (!undo()) return;
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  resetPresetSelect();
  renderPlacedICs();
  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus('Undid last circuit action.');
  }
}

function performRedo() {
  if (!redo()) return;
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  resetPresetSelect();
  renderPlacedICs();
  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus('Redid circuit action.');
  }
}

function clearAllWires() {
  if (state.wires.length === 0) {
    cancelPendingWire();
    clearSelectedWire();
    setStatus('No jumper wires to clear.');
    return;
  }
  pushSnapshot();
  state.wires = [];
  cancelPendingWire();
  clearSelectedWire();
  resetPresetSelect();
  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus('All jumper wires cleared.');
  }
}

function resetEntireBoard() {
  if (state.wires.length > 0 || state.ics.length > 0) {
    pushSnapshot();
  }
  state.wires = [];
  state.ics = [];
  state.probedNodeId = null;
  state.probedLabel = 'NO NODE';
  document.getElementById('probed-node-tag').textContent = 'NO NODE';
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  resetPresetSelect();
  renderPlacedICs();
  renderWires();
  evaluateCircuit();
  scheduleAutosave(state);
  setStatus('Trainer board reset.');
}

function resolveTerminalElement(nodeId, preferredCol, isPowerLead, stripCursors, socketCursors) {
  const matches = document.querySelectorAll(`[data-node="${nodeId}"]`);
  if (matches.length === 0) return null;

  if (preferredCol !== null && nodeId.includes('_RAIL_')) {
    const idx = preferredCol <= 25 ? preferredCol - 1 : preferredCol - 26;
    return matches[idx] || matches[0];
  }

  if (nodeId.includes('_STRIP_TOP_')) {
    // DOM order: [0]=J, [1]=I, [2]=H, [3]=G, [4]=F (F is adjacent to IC pin)
    if (isPowerLead) return matches[0];
    const order = [3, 2, 1, 0, 4];
    const count = stripCursors.get(nodeId) || 0;
    stripCursors.set(nodeId, count + 1);
    return matches[order[count % order.length]] || matches[0];
  }

  if (nodeId.includes('_STRIP_BOT_')) {
    // DOM order: [0]=E, [1]=D, [2]=C, [3]=B, [4]=A (E is adjacent to IC pin)
    if (isPowerLead) return matches[4];
    const order = [1, 2, 3, 4, 0];
    const count = stripCursors.get(nodeId) || 0;
    stripCursors.set(nodeId, count + 1);
    return matches[order[count % order.length]] || matches[0];
  }

  const count = socketCursors.get(nodeId) || 0;
  socketCursors.set(nodeId, count + 1);
  return matches[count % matches.length];
}

function loadLabPreset(presetId) {
  const preset = getPresetById(presetId);
  if (!preset) return;

  pushSnapshot();
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();

  state.wires = [];
  state.ics = preset.ics.map(ic => ({ ...ic }));
  state.powerOn = true;
  syncPowerSwitchUI();
  resetDataSwitches();

  renderPlacedICs();

  const stripCursors = new Map();
  const socketCursors = new Map();

  preset.wires.forEach(w => {
    const isPowerLead = (w.color === '#ef4444' || w.color === '#18181b') && w.fromNode.includes('_RAIL_');
    const elA = resolveTerminalElement(w.fromNode, w.fromCol, isPowerLead, stripCursors, socketCursors);
    const elB = resolveTerminalElement(w.toNode, w.toCol, isPowerLead, stripCursors, socketCursors);
    if (!elA || !elB) return;

    state.wires.push({
      id: generateId('w'),
      fromNode: w.fromNode,
      toNode: w.toNode,
      fromElId: elA.dataset.uid,
      toElId: elB.dataset.uid,
      color: w.color,
      bend: w.bend ? { dx: w.bend.dx, dy: w.bend.dy } : { dx: 0, dy: 0 }
    });
  });

  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus(preset.legend, preset.hint);
  }
}

function resolveImportedTerminalId(nodeId, preferredElId) {
  if (preferredElId) {
    const exact = document.querySelector(`[data-uid="${preferredElId}"]`);
    if (exact && exact.dataset.node === nodeId) {
      return exact.dataset.uid;
    }
  }
  const fallback = document.querySelector(`[data-node="${nodeId}"]`);
  return fallback ? fallback.dataset.uid : null;
}

function applyCircuitPayload(payload) {
  cancelEndpointDrag();
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  clearFaultFocus();
  resetPresetSelect();

  state.ics = payload.ics.map(ic => ({ ...ic }));
  state.wires = [];

  for (const w of payload.wires) {
    const fromElId = resolveImportedTerminalId(w.fromNode, w.fromElId);
    const toElId = resolveImportedTerminalId(w.toNode, w.toElId);
    if (!fromElId || !toElId) continue;

    state.wires.push({
      id: w.id,
      fromNode: w.fromNode,
      toNode: w.toNode,
      fromElId,
      toElId,
      color: w.color,
      bend: w.bend ? { dx: w.bend.dx, dy: w.bend.dy } : { dx: 0, dy: 0 }
    });
  }

  syncIdCounters(state.ics, state.wires);

  state.powerOn = payload.panel.powerOn;
  for (let i = 0; i < 8; i++) {
    state.dataSwitches[i] = payload.panel.switches[i] ? 1 : 0;
  }
  if (payload.panel.levelSwitches) {
    state.levelSwitches[0] = payload.panel.levelSwitches[0] ? 1 : 0;
    state.levelSwitches[1] = payload.panel.levelSwitches[1] ? 1 : 0;
  }
  state.selectedWireColor = payload.panel.selectedColor;

  syncPowerSwitchUI();
  syncDataSwitchesUI();
  syncLevelSwitchesUI();
  syncWireColorUI();

  renderPlacedICs();
  renderWires();
  return evaluateCircuit();
}

function handleExportCircuit() {
  const filename = exportCircuitToFile(state);
  const hasErrors = (state.faults || []).some(f => f.severity === 'error');
  if (!state.shortCircuit && !hasErrors) {
    setStatus(`Exported circuit to ${filename} (${state.ics.length} ICs, ${state.wires.length} wires).`);
  }
}

async function handleImportCircuitFile(file) {
  try {
    const rawText = await file.text();
    const parsed = parseCircuitJson(rawText);
    if (!parsed.ok) {
      setStatus(`Import failed: ${parsed.error}`, '', true);
      return;
    }

    pushSnapshot();
    const result = applyCircuitPayload(parsed.payload);
    saveAutosave(state);

    const hasErrors = (state.faults || []).some(f => f.severity === 'error');
    if (!result.shortCircuit && !hasErrors) {
      setStatus(`Loaded circuit: ${file.name} (${state.ics.length} ICs, ${state.wires.length} wires).`);
    }
  } catch {
    setStatus('Import failed: could not read the selected file.', '', true);
  }
}

function bindKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const key = e.key.toLowerCase();

    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        performRedo();
        return;
      }
      // Action Guard: cancel active endpoint drag or pending wire before popping undo stack
      if (cancelEndpointDrag()) {
        setStatus('Wire endpoint move cancelled.');
        return;
      }
      if (cancelPendingWire()) {
        setStatus('Pending wire cancelled.');
        return;
      }
      performUndo();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selectedWireId) {
        e.preventDefault();
        deleteWire(state.selectedWireId);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (cancelEndpointDrag()) {
        setStatus('Wire endpoint move cancelled.');
        return;
      }
      if (cancelPendingWire()) {
        setStatus('Wire cancelled.');
      }
      if (clearSelectedWire()) {
        setStatus('Wire selection cleared.');
      }
      if (clearSelectedIc()) {
        setStatus('IC placement cancelled.');
      }
      clearFaultFocus();
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  initDataSwitches();
  initLedDisplay();
  initBreadboards();
  populatePresetSelect(LAB_PRESETS);

  bindTerminalListeners({
    onPlaceSelectedIc: (icType, boardIdx, col) => placeIcAtSlot(icType, boardIdx, col, true)
  });

  initDragDrop();
  onEvaluate(applyEvaluationTelemetry);

  bindPanelControls({
    onBeforeProbeToggle: () => {
      cancelPendingWire();
      clearSelectedWire();
      clearSelectedIc();
    },
    onClearWires: clearAllWires,
    onResetBoard: resetEntireBoard,
    onLoadPreset: loadLabPreset,
    onExport: handleExportCircuit,
    onImportFile: handleImportCircuitFile,
    onUndo: performUndo,
    onRedo: performRedo
  });

  bindKeyboardShortcuts();

  document.addEventListener('click', () => {
    if (consumeIgnoredBoardClick()) return;
    clearSelectedWire();
    clearFaultFocus();
  });

  window.addEventListener('resize', () => {
    renderPlacedICs();
    renderWires();
    updateFaultVisuals();
  });

  restartClockTimer();

  const savedSession = loadAutosave();
  if (savedSession && hasRestorableState(savedSession)) {
    const restored = applyCircuitPayload(savedSession);
    if (!restored.shortCircuit && !restored.hasOscillation) {
      setStatus('Restored previous session from autosave.');
    }
  } else {
    evaluateCircuit();
  }

  window.addEventListener('beforeunload', () => flushAutosave(state));
});
