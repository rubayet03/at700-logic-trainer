/* ============================================================================
 * AT-700 Electrical Netlist Solver (Union-Find) & 3-State Logic Engine
 * ============================================================================ */

import { state } from './state.js';
import { IC_LIBRARY, GATE_EVALUATORS, getIcPinNode } from './ic-library.js';

export class UnionFind {
  constructor() {
    this.parent = new Map();
  }

  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root);
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent.get(curr);
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

const evaluateListeners = new Set();

/**
 * Registers a callback invoked after every circuit evaluation tick.
 */
export function onEvaluate(fn) {
  evaluateListeners.add(fn);
  return () => evaluateListeners.delete(fn);
}

/**
 * Solves all electrical nets, enforces DIP-14 Pin 7/14 power rules,
 * propagates 74xx gate outputs, detects shorts/reversed-power faults,
 * and broadcasts telemetry to registered UI listeners.
 */
export function evaluateCircuit() {
  const uf = new UnionFind();

  // 1. Merge all electrically connected nodes from active jumper wires
  state.wires.forEach(w => {
    uf.union(w.fromNode, w.toNode);
  });

  // 2. Gather driven source states per net root
  const netDrivers = new Map();
  const addDriver = (nodeId, level, sourceName) => {
    const root = uf.find(nodeId);
    if (!netDrivers.has(root)) {
      netDrivers.set(root, { highs: new Set(), lows: new Set() });
    }
    if (level === 'HIGH') netDrivers.get(root).highs.add(sourceName);
    if (level === 'LOW') netDrivers.get(root).lows.add(sourceName);
  };

  if (state.powerOn) {
    addDriver('VCC', 'HIGH', '+5V Supply');
    addDriver('GND', 'LOW', 'GND');

    for (let i = 0; i < 8; i++) {
      addDriver(`SW_${i}`, state.dataSwitches[i] ? 'HIGH' : 'LOW', `SW_${i}`);
    }

    for (let i = 0; i < 2; i++) {
      addDriver(`LVL_${i}`, state.levelSwitches[i] ? 'HIGH' : 'LOW', `LVL_${i}`);
    }

    addDriver('PULSE_A', state.pulseA ? 'HIGH' : 'LOW', 'PULSE_A');
    addDriver('PULSE_B', state.pulseB ? 'HIGH' : 'LOW', 'PULSE_B');

    addDriver('CLK_OUT', state.clockHigh ? 'HIGH' : 'LOW', 'CLK_OUT');
    addDriver('CLK_INV', state.clockHigh ? 'LOW' : 'HIGH', 'CLK_INV');
  }

  const resolveNet = (root) => {
    const drv = netDrivers.get(root);
    if (!drv) return 'FLOAT';
    if (drv.highs.size > 0 && drv.lows.size > 0) return 'SHORT';
    if (drv.highs.size > 0) return 'HIGH';
    if (drv.lows.size > 0) return 'LOW';
    return 'FLOAT';
  };

  // 3. Enforce DIP-14 power pinouts & propagate gate logic (up to 12 passes)
  state.icPowerStatus.clear();
  let activePoweredICs = 0;
  let reversedPowerFault = false;

  if (state.powerOn) {
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      activePoweredICs = 0;
      reversedPowerFault = false;

      state.ics.forEach(ic => {
        const spec = IC_LIBRARY[ic.type];
        if (!spec) return;

        const gndState = resolveNet(uf.find(getIcPinNode(ic, 7)));
        const vccState = resolveNet(uf.find(getIcPinNode(ic, 14)));
        const isReversed = (vccState === 'LOW' && gndState === 'HIGH');
        const isActive = (vccState === 'HIGH' && gndState === 'LOW') && !isReversed;

        state.icPowerStatus.set(ic.id, {
          vccState,
          gndState,
          isActive,
          isReversed
        });

        if (isReversed) {
          reversedPowerFault = true;
          return;
        }
        if (!isActive) return;

        activePoweredICs++;

        spec.gates.forEach((gate, gIdx) => {
          // 74LS TTL floating inputs default to HIGH (1)
          const inVals = gate.inputs.map(p => {
            const st = resolveNet(uf.find(getIcPinNode(ic, p)));
            return st === 'LOW' ? 0 : 1;
          });

          const evaluator = GATE_EVALUATORS[gate.type];
          const outBit = evaluator(...inVals);

          const outNode = getIcPinNode(ic, gate.output);
          const outRoot = uf.find(outNode);
          const prev = resolveNet(outRoot);
          addDriver(outNode, outBit ? 'HIGH' : 'LOW', `${ic.id}_G${gIdx}`);
          const next = resolveNet(outRoot);
          if (prev !== next) changed = true;
        });
      });

      if (!changed) break;
    }
  } else {
    state.ics.forEach(ic => {
      state.icPowerStatus.set(ic.id, {
        vccState: 'FLOAT',
        gndState: 'FLOAT',
        isActive: false,
        isReversed: false
      });
    });
  }

  // 4. Cache resolved net voltages & detect shorts / reversed power faults
  state.netVoltages.clear();
  let hasContentionShort = false;
  netDrivers.forEach((drv, root) => {
    const resolved = resolveNet(root);
    state.netVoltages.set(root, resolved);
    if (resolved === 'SHORT') {
      hasContentionShort = true;
    }
  });

  state.reversedPowerFault = state.powerOn && reversedPowerFault;
  state.shortCircuit = state.powerOn && (hasContentionShort || reversedPowerFault);

  // 5. Compute Peripheral Telemetry (LEDs, Probe, DVM, Supply Current)
  const ledStates = [];
  let litLeds = 0;
  for (let i = 0; i < 8; i++) {
    const st = (!state.powerOn || state.shortCircuit) ? 'FLOAT' : resolveNet(uf.find(`LED_${i}`));
    const isOn = st === 'HIGH';
    if (isOn) litLeds++;
    ledStates.push(isOn);
  }

  let targetNode = state.probedNodeId;
  if (resolveNet(uf.find('PROBE_IN')) !== 'FLOAT') {
    targetNode = 'PROBE_IN';
  }
  let probeState = 'FLOAT';
  if (state.powerOn && !state.shortCircuit && targetNode) {
    probeState = resolveNet(uf.find(targetNode));
  }

  let dvmNode = targetNode;
  if (resolveNet(uf.find('DVM_POS')) !== 'FLOAT') {
    dvmNode = 'DVM_POS';
  }
  let dvmState = 'FLOAT';
  if (state.powerOn && !state.shortCircuit && dvmNode) {
    dvmState = resolveNet(uf.find(dvmNode));
  }

  const currentMa = (!state.powerOn)
    ? 0
    : state.shortCircuit
      ? 100
      : Math.min(95, 8 + activePoweredICs * 12 + litLeds * 5);

  const result = {
    powerOn: state.powerOn,
    shortCircuit: state.shortCircuit,
    hasContentionShort,
    reversedPowerFault: state.reversedPowerFault,
    ledStates,
    probeState,
    dvmState,
    currentMa,
    activePoweredICs
  };

  evaluateListeners.forEach(fn => fn(result));
  return result;
}
