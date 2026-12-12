/* ============================================================================
 * AT-700 Application Bootstrap, Presets & Keyboard Shortcuts (Ctrl+Z / Ctrl+Y)
 * ============================================================================ */

import { state, generateId } from './state.js';
import { pushSnapshot, undo, redo } from './history.js';
import { evaluateCircuit, onEvaluate } from './engine.js';
import { initBreadboards, renderPlacedICs } from './ui-breadboard.js';
import {
  bindTerminalListeners,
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
  setStatus
} from './ui-panel.js';

function performUndo() {
  if (!undo()) return;
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  renderPlacedICs();
  renderWires();
  const result = evaluateCircuit();
  if (!result.shortCircuit) {
    setStatus('Undid last circuit action.');
  }
}

function performRedo() {
  if (!redo()) return;
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();
  renderPlacedICs();
  renderWires();
  const result = evaluateCircuit();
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
  renderWires();
  const result = evaluateCircuit();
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
  renderPlacedICs();
  renderWires();
  evaluateCircuit();
  setStatus('Trainer board reset.');
}

function loadHalfAdderPreset() {
  pushSnapshot();
  cancelPendingWire();
  clearSelectedWire();
  clearSelectedIc();

  state.wires = [];
  state.ics = [
    { id: 'ic_xor_preset', type: '7486', boardIdx: 0, startCol: 8 },
    { id: 'ic_and_preset', type: '7408', boardIdx: 0, startCol: 20 }
  ];
  state.powerOn = true;
  syncPowerSwitchUI();

  renderPlacedICs();

  const connectNodes = (nodeA, nodeB, color) => {
    const elA = document.querySelector(`[data-node="${nodeA}"]`);
    const elB = document.querySelector(`[data-node="${nodeB}"]`);
    if (!elA || !elB) return;
    state.wires.push({
      id: generateId('w'),
      fromNode: nodeA,
      toNode: nodeB,
      fromElId: elA.dataset.uid,
      toElId: elB.dataset.uid,
      color,
      bend: { dx: 0, dy: 0 }
    });
  };

  // Power rails on Board A Top (+5V and GND)
  connectNodes('VCC', 'BB0_RAIL_TOP_+_L', '#ef4444');
  connectNodes('GND', 'BB0_RAIL_TOP_-_L', '#18181b');

  // Power 7486 (Cols 8..14 -> Pin 14 = Col 8 TOP, Pin 7 = Col 14 BOT)
  connectNodes('BB0_RAIL_TOP_+_L', 'BB0_STRIP_TOP_C8', '#ef4444');
  connectNodes('BB0_RAIL_TOP_-_L', 'BB0_STRIP_BOT_C14', '#18181b');

  // Power 7408 (Cols 20..26 -> Pin 14 = Col 20 TOP, Pin 7 = Col 26 BOT)
  connectNodes('BB0_RAIL_TOP_+_L', 'BB0_STRIP_TOP_C20', '#ef4444');
  connectNodes('BB0_RAIL_TOP_-_L', 'BB0_STRIP_BOT_C26', '#18181b');

  // Data Switch 0 (Input A) -> 7486 Pin 1 (Col 8 BOT) & 7408 Pin 1 (Col 20 BOT)
  connectNodes('SW_0', 'BB0_STRIP_BOT_C8', '#3b82f6');
  connectNodes('BB0_STRIP_BOT_C8', 'BB0_STRIP_BOT_C20', '#3b82f6');

  // Data Switch 1 (Input B) -> 7486 Pin 2 (Col 9 BOT) & 7408 Pin 2 (Col 21 BOT)
  connectNodes('SW_1', 'BB0_STRIP_BOT_C9', '#22c55e');
  connectNodes('BB0_STRIP_BOT_C9', 'BB0_STRIP_BOT_C21', '#22c55e');

  // Outputs: 7486 Pin 3 (Col 10 BOT -> SUM) to LED 0; 7408 Pin 3 (Col 22 BOT -> CARRY) to LED 1
  connectNodes('BB0_STRIP_BOT_C10', 'LED_0', '#f97316');
  connectNodes('BB0_STRIP_BOT_C22', 'LED_1', '#eab308');

  renderWires();
  evaluateCircuit();
  setStatus(
    'Loaded Half Adder (7486 XOR + 7408 AND): Toggle Data Switches 0 & 1 to observe SUM on LED 0 and CARRY on LED 1!',
    'SUM = SW0 XOR SW1 (LED 0) | CARRY = SW0 AND SW1 (LED 1)'
  );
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
      // Action Guard: cancel pending wire before popping undo stack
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
      if (cancelPendingWire()) {
        setStatus('Wire cancelled.');
      }
      if (clearSelectedWire()) {
        setStatus('Wire selection cleared.');
      }
      if (clearSelectedIc()) {
        setStatus('IC placement cancelled.');
      }
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  initDataSwitches();
  initLedDisplay();
  initBreadboards();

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
    onLoadHalfAdder: loadHalfAdderPreset,
    onUndo: performUndo,
    onRedo: performRedo
  });

  bindKeyboardShortcuts();

  document.addEventListener('click', () => {
    if (consumeIgnoredBoardClick()) return;
    clearSelectedWire();
  });

  window.addEventListener('resize', () => {
    renderPlacedICs();
    renderWires();
  });

  restartClockTimer();
  evaluateCircuit();
});
