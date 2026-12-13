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

let idSequence = 0;

/**
 * Synchronizes the monotonic ID counter past any numeric suffixes found in
 * imported or restored IC/wire IDs so newly generated IDs never collide.
 */
export function syncIdCounters(ics = [], wires = []) {
  const bumpFromId = (id) => {
    if (typeof id !== 'string') return;
    const matches = id.match(/\d+/g);
    if (!matches) return;
    for (const seg of matches) {
      const n = Number(seg);
      if (Number.isSafeInteger(n) && n < 1e9 && n >= idSequence) {
        idSequence = n;
      }
    }
  };

  ics.forEach(ic => bumpFromId(ic?.id));
  wires.forEach(w => bumpFromId(w?.id));
}

/**
 * Generates a unique ID with a given prefix, guaranteed not to collide with
 * existing circuit elements.
 */
export function generateId(prefix) {
  let candidate;
  do {
    idSequence += 1;
    candidate = `${prefix}_${idSequence}`;
  } while (
    state.wires.some(w => w.id === candidate) ||
    state.ics.some(ic => ic.id === candidate)
  );
  return candidate;
}
