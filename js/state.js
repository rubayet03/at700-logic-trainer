/* ============================================================================
 * AT-700 Central Circuit & Hardware State
 * ============================================================================ */

export const NUM_COLS = 50;
export const IC_SPAN_COLS = 7;

export const state = {
  powerOn: true,
  shortCircuit: false,
  reversedPowerFault: false,

  // Panel Inputs
  dataSwitches: [0, 0, 0, 0, 0, 0, 0, 0],
  levelSwitches: [1, 0],
  pulseA: 0, // Normal LOW (0), HIGH (1) when pressed
  pulseB: 1, // Normal HIGH (1), LOW (0) when pressed
  clockHigh: false,
  clockRates: [1, 2, 5, 0], // 0 = MANUAL
  clockRateIndex: 0,

  // Wiring
  selectedWireColor: '#ef4444',
  pendingSocketEl: null,
  pendingNodeId: null,
  selectedWireId: null,

  // Undoable Circuit Topology
  wires: [], // { id, fromNode, toNode, fromElId, toElId, color, bend: { dx, dy } }
  ics: [],   // { id, type, boardIdx, startCol }

  // IC Selection / Probe
  selectedIcToPlace: null,
  probeMode: false,
  probedNodeId: null,
  probedLabel: 'NO NODE',

  // Simulation Telemetry
  netVoltages: new Map(),   // rootNet -> 'HIGH' | 'LOW' | 'FLOAT' | 'SHORT'
  icPowerStatus: new Map(), // icId -> { vccState, gndState, isActive, isReversed }

  // Fault Pinpointing & Visual Diagnostics
  faults: [],               // Array of active error & warning objects
  focusedFaultId: null      // Fault ID hovered or pinned in the diagnostic bar
};

/**
 * Maps DOM data-uid -> canonical electrical node ID.
 */
export const socketRegistry = new Map();

/**
 * Generates a unique ID with a given prefix.
 */
export function generateId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
