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
const MAX_RELAX_PASSES = 12;
const OSCILLATION_WINDOW_START = 8;

/**
 * Registers a callback invoked after every circuit evaluation tick.
 */
export function onEvaluate(fn) {
  evaluateListeners.add(fn);
  return () => evaluateListeners.delete(fn);
}

/**
 * Builds an undirected adjacency list of jumper wires keyed by canonical nodeId.
 */
function buildWireGraph(wires) {
  const adj = new Map();
  const addEdge = (u, v, wire) => {
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u).push({ neighbor: v, wire });
  };
  for (const w of wires) {
    addEdge(w.fromNode, w.toNode, w);
    addEdge(w.toNode, w.fromNode, w);
  }
  return adj;
}

/**
 * Runs multi-source BFS from startNodes to the closest node in targetNodes.
 * Returns { startNode, targetNode, wires } or null if no path exists.
 */
function findShortestWirePath(adj, startNodes, targetNodes) {
  const targetSet = new Set(targetNodes);
  const queue = [];
  const visited = new Set();
  const parent = new Map();

  for (const s of startNodes) {
    if (targetSet.has(s)) {
      return { startNode: s, targetNode: s, wires: [] };
    }
    if (!visited.has(s)) {
      visited.add(s);
      parent.set(s, { prevNode: null, wire: null, originNode: s });
      queue.push(s);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    const originNode = parent.get(curr).originNode;
    const edges = adj.get(curr) || [];

    for (const { neighbor, wire } of edges) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      parent.set(neighbor, { prevNode: curr, wire, originNode });

      if (targetSet.has(neighbor)) {
        const pathWires = [];
        let trace = neighbor;
        while (trace !== null) {
          const info = parent.get(trace);
          if (info.wire) pathWires.push(info.wire);
          trace = info.prevNode;
        }
        pathWires.reverse();
        return {
          startNode: originNode,
          targetNode: neighbor,
          wires: pathWires
        };
      }
      queue.push(neighbor);
    }
  }

  return null;
}

function collectWireEndpointMeta(wires) {
  const wireIds = [];
  const elIds = [];
  const seenWires = new Set();
  const seenEls = new Set();

  for (const w of wires) {
    if (!seenWires.has(w.id)) {
      seenWires.add(w.id);
      wireIds.push(w.id);
    }
    if (w.fromElId && !seenEls.has(w.fromElId)) {
      seenEls.add(w.fromElId);
      elIds.push(w.fromElId);
    }
    if (w.toElId && !seenEls.has(w.toElId)) {
      seenEls.add(w.toElId);
      elIds.push(w.toElId);
    }
  }

  return { wireIds, elIds };
}

function dedupePinRefs(pinRefs) {
  const seen = new Set();
  const out = [];
  for (const ref of pinRefs) {
    const key = `${ref.icId}:${ref.pin}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(ref);
    }
  }
  return out;
}

/**
 * Solves all electrical nets, enforces DIP-14 Pin 7/14 power rules,
 * propagates 74xx gate outputs, pinpoints faults & warnings via BFS,
 * and broadcasts telemetry to registered UI listeners.
 */
export function evaluateCircuit() {
  const uf = new UnionFind();

  // 1. Merge all electrically connected nodes from active jumper wires
  state.wires.forEach(w => {
    uf.union(w.fromNode, w.toNode);
  });

  // 2. Gather driven source states per net root (with driver metadata for BFS pinpointing)
  const netDrivers = new Map();
  const setDriver = (nodeId, level, driverKey, meta) => {
    const root = uf.find(nodeId);
    if (!netDrivers.has(root)) {
      netDrivers.set(root, new Map());
    }
    netDrivers.get(root).set(driverKey, {
      driverKey,
      nodeId,
      level,
      ...meta
    });
  };

  if (state.powerOn) {
    setDriver('VCC', 'HIGH', 'VCC', { label: '+5V', kind: 'rail' });
    setDriver('GND', 'LOW', 'GND', { label: 'GND', kind: 'rail' });

    for (let i = 0; i < 8; i++) {
      setDriver(`SW_${i}`, state.dataSwitches[i] ? 'HIGH' : 'LOW', `SW_${i}`, {
        label: `SW${i}`,
        kind: 'panel'
      });
    }

    for (let i = 0; i < 2; i++) {
      setDriver(`LVL_${i}`, state.levelSwitches[i] ? 'HIGH' : 'LOW', `LVL_${i}`, {
        label: `LVL${i + 1}`,
        kind: 'panel'
      });
    }

    setDriver('PULSE_A', state.pulseA ? 'HIGH' : 'LOW', 'PULSE_A', {
      label: 'Pulse A',
      kind: 'panel'
    });
    setDriver('PULSE_B', state.pulseB ? 'HIGH' : 'LOW', 'PULSE_B', {
      label: 'Pulse B',
      kind: 'panel'
    });

    setDriver('CLK_OUT', state.clockHigh ? 'HIGH' : 'LOW', 'CLK_OUT', {
      label: 'CLK',
      kind: 'panel'
    });
    setDriver('CLK_INV', state.clockHigh ? 'LOW' : 'HIGH', 'CLK_INV', {
      label: 'INV CLK',
      kind: 'panel'
    });
  }

  const resolveNet = (root) => {
    const drivers = netDrivers.get(root);
    if (!drivers || drivers.size === 0) return 'FLOAT';
    let hasHigh = false;
    let hasLow = false;
    for (const d of drivers.values()) {
      if (d.level === 'HIGH') hasHigh = true;
      else if (d.level === 'LOW') hasLow = true;
      if (hasHigh && hasLow) return 'SHORT';
    }
    if (hasHigh) return 'HIGH';
    if (hasLow) return 'LOW';
    return 'FLOAT';
  };

  // 3. Enforce DIP-14 power pinouts & propagate gate logic (up to 12 passes)
  state.icPowerStatus.clear();
  let activePoweredICs = 0;
  let reversedPowerFault = false;
  let didConverge = true;
  const prevGateLevels = new Map();
  const oscillatingGateMap = new Map();

  if (state.powerOn) {
    didConverge = false;
    for (let pass = 0; pass < MAX_RELAX_PASSES; pass++) {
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
          const nextLevel = outBit ? 'HIGH' : 'LOW';
          const driverKey = `${ic.id}_G${gIdx}`;
          const outNode = getIcPinNode(ic, gate.output);

          if (prevGateLevels.get(driverKey) !== nextLevel) {
            changed = true;
            prevGateLevels.set(driverKey, nextLevel);
            if (pass >= OSCILLATION_WINDOW_START) {
              oscillatingGateMap.set(driverKey, { ic, spec, gIdx, gate, outNode });
            }
          }

          setDriver(outNode, nextLevel, driverKey, {
            label: `${ic.type} Pin ${gate.output}`,
            kind: 'gate',
            icId: ic.id,
            pin: gate.output
          });
        });
      });

      if (!changed) {
        didConverge = true;
        break;
      }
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

  // Identify oscillating net roots when relaxation did not stabilize
  const oscillatingRoots = new Set();
  if (state.powerOn && !didConverge) {
    for (const entry of oscillatingGateMap.values()) {
      oscillatingRoots.add(uf.find(entry.outNode));
    }
  }

  const resolveEffectiveNet = (root) => {
    const raw = resolveNet(root);
    if (oscillatingRoots.has(root) && raw !== 'SHORT') {
      return 'FLOAT';
    }
    return raw;
  };

  // 4. Cache resolved net voltages & run BFS fault/warning pinpointing
  state.netVoltages.clear();
  let hasPowerShort = false;
  let hasContentionShort = false;
  let hasOscillation = false;
  const faults = [];

  netDrivers.forEach((drivers, root) => {
    const rawResolved = resolveNet(root);
    const effective = (oscillatingRoots.has(root) && rawResolved !== 'SHORT') ? 'FLOAT' : rawResolved;
    state.netVoltages.set(root, effective);
  });

  if (state.powerOn) {
    const wireAdj = buildWireGraph(state.wires);
    const errorFaults = [];
    const warningFaults = [];

    // 4a. POWER_SHORT & CONTENTION via Multi-Source BFS
    netDrivers.forEach((drivers, root) => {
      if (resolveNet(root) !== 'SHORT') return;

      const driverList = Array.from(drivers.values());
      const highDrivers = driverList.filter(d => d.level === 'HIGH');
      const lowDrivers = driverList.filter(d => d.level === 'LOW');
      const vccDriver = highDrivers.find(d => d.driverKey === 'VCC');
      const gndDriver = lowDrivers.find(d => d.driverKey === 'GND');

      if (vccDriver && gndDriver) {
        hasPowerShort = true;
        const path = findShortestWirePath(wireAdj, ['VCC'], ['GND']);
        const wires = path ? path.wires : [];
        const { wireIds, elIds } = collectWireEndpointMeta(wires);
        const anchorWire = wires[wires.length - 1] || wires[0] || null;

        errorFaults.push({
          id: `POWER_SHORT_${root}`,
          severity: 'error',
          type: 'POWER_SHORT',
          shortLabel: 'Short: +5V ↔ GND',
          message: 'Power short circuit: +5V supply is bridged directly to GND.',
          wireIds,
          icIds: [],
          elIds,
          nodeIds: ['VCC', 'GND'],
          pinRefs: [],
          anchorElId: anchorWire ? (anchorWire.fromElId || anchorWire.toElId) : null,
          anchorNodeId: 'GND',
          anchorPinRef: null,
          anchorIcId: null
        });
        return;
      }

      if (vccDriver || gndDriver) {
        hasPowerShort = true;
        const startNodes = vccDriver ? ['VCC'] : highDrivers.map(d => d.nodeId);
        const targetNodes = vccDriver ? lowDrivers.map(d => d.nodeId) : ['GND'];
        const path = findShortestWirePath(wireAdj, startNodes, targetNodes);
        const wires = path ? path.wires : [];
        const { wireIds, elIds } = collectWireEndpointMeta(wires);

        const highD = vccDriver || highDrivers.find(d => path && d.nodeId === path.startNode) || highDrivers[0];
        const lowD = gndDriver || lowDrivers.find(d => path && d.nodeId === path.targetNode) || lowDrivers[0];
        const otherD = vccDriver ? lowD : highD;

        const icIds = otherD?.icId ? [otherD.icId] : [];
        const pinRefs = otherD?.icId ? [{ icId: otherD.icId, pin: otherD.pin }] : [];
        const anchorWire = wires[wires.length - 1] || wires[0] || null;

        errorFaults.push({
          id: `POWER_SHORT_${root}`,
          severity: 'error',
          type: 'POWER_SHORT',
          shortLabel: vccDriver ? `Short: +5V ↔ ${lowD.label} (0)` : `Short: ${highD.label} (1) ↔ GND`,
          message: vccDriver
            ? `Power short circuit: +5V is shorted to ${lowD.label} (LOW).`
            : `Power short circuit: ${highD.label} (HIGH) is shorted to GND.`,
          wireIds,
          icIds,
          elIds,
          nodeIds: [highD.nodeId, lowD.nodeId],
          pinRefs,
          anchorElId: anchorWire ? (anchorWire.toElId || anchorWire.fromElId) : null,
          anchorNodeId: otherD?.nodeId || 'GND',
          anchorPinRef: pinRefs[0] || null,
          anchorIcId: null
        });
        return;
      }

      // Output Contention between active drivers (IC outputs / switches)
      hasContentionShort = true;
      const path = findShortestWirePath(
        wireAdj,
        highDrivers.map(d => d.nodeId),
        lowDrivers.map(d => d.nodeId)
      );
      const wires = path ? path.wires : [];
      const { wireIds, elIds } = collectWireEndpointMeta(wires);

      const highD = highDrivers.find(d => path && d.nodeId === path.startNode) || highDrivers[0];
      const lowD = lowDrivers.find(d => path && d.nodeId === path.targetNode) || lowDrivers[0];

      const icIds = [];
      const pinRefs = [];
      if (highD?.icId) {
        icIds.push(highD.icId);
        pinRefs.push({ icId: highD.icId, pin: highD.pin });
      }
      if (lowD?.icId) {
        if (!icIds.includes(lowD.icId)) icIds.push(lowD.icId);
        pinRefs.push({ icId: lowD.icId, pin: lowD.pin });
      }
      const anchorWire = wires[0] || null;

      errorFaults.push({
        id: `CONTENTION_${root}`,
        severity: 'error',
        type: 'CONTENTION',
        shortLabel: `Clash: ${highD.label} (1) ↔ ${lowD.label} (0)`,
        message: `Output contention: ${highD.label} (HIGH) is fighting ${lowD.label} (LOW).`,
        wireIds,
        icIds,
        elIds,
        nodeIds: [highD.nodeId, lowD.nodeId],
        pinRefs,
        anchorElId: anchorWire ? (anchorWire.fromElId || anchorWire.toElId) : null,
        anchorNodeId: highD.nodeId,
        anchorPinRef: pinRefs[0] || null,
        anchorIcId: null
      });
    });

    // 4b. REVERSED_POWER
    state.ics.forEach(ic => {
      const spec = IC_LIBRARY[ic.type];
      const pwr = state.icPowerStatus.get(ic.id);
      if (!spec || !pwr || !pwr.isReversed) return;

      const pin14Node = getIcPinNode(ic, 14);
      const pin7Node = getIcPinNode(ic, 7);

      const drivers14 = Array.from((netDrivers.get(uf.find(pin14Node)) || new Map()).values())
        .filter(d => d.level === 'LOW')
        .map(d => d.nodeId);
      const drivers7 = Array.from((netDrivers.get(uf.find(pin7Node)) || new Map()).values())
        .filter(d => d.level === 'HIGH')
        .map(d => d.nodeId);

      const path14 = findShortestWirePath(wireAdj, [pin14Node], drivers14);
      const path7 = findShortestWirePath(wireAdj, [pin7Node], drivers7);
      const combinedWires = [
        ...(path14 ? path14.wires : []),
        ...(path7 ? path7.wires : [])
      ];
      const { wireIds, elIds } = collectWireEndpointMeta(combinedWires);

      errorFaults.push({
        id: `REVERSED_POWER_${ic.id}`,
        severity: 'error',
        type: 'REVERSED_POWER',
        shortLabel: `Reversed Power: ${spec.name}`,
        message: `Reversed IC power on ${spec.name}: Pin 14 is tied to GND (LOW) and Pin 7 is tied to +5V (HIGH).`,
        wireIds,
        icIds: [ic.id],
        elIds,
        nodeIds: [pin14Node, pin7Node],
        pinRefs: [
          { icId: ic.id, pin: 14 },
          { icId: ic.id, pin: 7 }
        ],
        anchorElId: null,
        anchorNodeId: pin14Node,
        anchorPinRef: null,
        anchorIcId: ic.id
      });
    });

    // 4c. OSCILLATION (connected components of non-converging gates)
    if (!didConverge && oscillatingGateMap.size > 0) {
      hasOscillation = true;
      const oscGates = Array.from(oscillatingGateMap.entries()).map(([key, val]) => ({
        key,
        ...val,
        outRoot: uf.find(val.outNode),
        inNodes: val.gate.inputs.map(p => ({ pin: p, node: getIcPinNode(val.ic, p), root: uf.find(getIcPinNode(val.ic, p)) }))
      }));

      const visitedGates = new Set();
      for (const seed of oscGates) {
        if (visitedGates.has(seed.key)) continue;
        const comp = [];
        const q = [seed];
        visitedGates.add(seed.key);

        while (q.length > 0) {
          const cur = q.shift();
          comp.push(cur);
          for (const other of oscGates) {
            if (visitedGates.has(other.key)) continue;
            const sharesNet =
              other.inNodes.some(inp => inp.root === cur.outRoot) ||
              cur.inNodes.some(inp => inp.root === other.outRoot);
            if (sharesNet) {
              visitedGates.add(other.key);
              q.push(other);
            }
          }
        }

        const loopWires = [];
        const pinRefs = [];
        const icIds = [];
        const seenIcs = new Set();

        for (const g of comp) {
          if (!seenIcs.has(g.ic.id)) {
            seenIcs.add(g.ic.id);
            icIds.push(g.ic.id);
          }
          pinRefs.push({ icId: g.ic.id, pin: g.gate.output });

          for (const targetGate of comp) {
            for (const inp of targetGate.inNodes) {
              if (inp.root === g.outRoot) {
                pinRefs.push({ icId: targetGate.ic.id, pin: inp.pin });
                const path = findShortestWirePath(wireAdj, [g.outNode], [inp.node]);
                if (path && path.wires.length > 0) {
                  loopWires.push(...path.wires);
                }
              }
            }
          }
        }

        const { wireIds, elIds } = collectWireEndpointMeta(loopWires);
        const dedupedPins = dedupePinRefs(pinRefs);
        const first = comp[0];
        const outPinsText = comp.map(g => `Pin ${g.gate.output}`).join(', ');
        const icNames = [...new Set(comp.map(g => g.spec.name))].join(' / ');

        errorFaults.push({
          id: `OSCILLATION_${first.ic.id}_P${first.gate.output}`,
          severity: 'error',
          type: 'OSCILLATION',
          shortLabel: `Unstable loop: ${first.spec.name} (Pin ${first.gate.output})`,
          message: `Oscillation loop on ${icNames}: combinational feedback fails to stabilize (${outPinsText}).`,
          wireIds,
          icIds,
          elIds,
          nodeIds: [first.outNode],
          pinRefs: dedupedPins,
          anchorElId: null,
          anchorNodeId: first.outNode,
          anchorPinRef: { icId: first.ic.id, pin: first.gate.output },
          anchorIcId: null
        });
      }
    }

    // 4d. Soft Warning: UNPOWERED_IC (Power ON, missing Pin 14 and/or Pin 7)
    state.ics.forEach(ic => {
      const spec = IC_LIBRARY[ic.type];
      const pwr = state.icPowerStatus.get(ic.id);
      if (!spec || !pwr || pwr.isReversed) return;

      const missingVcc = pwr.vccState === 'FLOAT';
      const missingGnd = pwr.gndState === 'FLOAT';
      if (!missingVcc && !missingGnd) return;

      const pinRefs = [];
      const nodeIds = [];
      if (missingVcc) {
        pinRefs.push({ icId: ic.id, pin: 14 });
        nodeIds.push(getIcPinNode(ic, 14));
      }
      if (missingGnd) {
        pinRefs.push({ icId: ic.id, pin: 7 });
        nodeIds.push(getIcPinNode(ic, 7));
      }

      let shortLabel;
      let message;
      if (missingVcc && missingGnd) {
        shortLabel = `${spec.name}: Missing +5V & GND`;
        message = `${spec.name} is unpowered: connect Pin 14 to +5V and Pin 7 to GND.`;
      } else if (missingVcc) {
        shortLabel = `${spec.name}: Missing Pin 14 (+5V)`;
        message = `${spec.name} is missing Pin 14 (+5V) power connection.`;
      } else {
        shortLabel = `${spec.name}: Missing Pin 7 (GND)`;
        message = `${spec.name} is missing Pin 7 (GND) ground connection.`;
      }

      warningFaults.push({
        id: `UNPOWERED_IC_${ic.id}`,
        severity: 'warning',
        type: 'UNPOWERED_IC',
        shortLabel,
        message,
        wireIds: [],
        icIds: [ic.id],
        elIds: [],
        nodeIds,
        pinRefs,
        anchorElId: null,
        anchorNodeId: nodeIds[0],
        anchorPinRef: pinRefs[0],
        anchorIcId: null
      });
    });

    // 4e. Soft Warning: FLOATING_INPUT (only on active ICs, only on gates whose output pin is wired)
    const wiredNodes = new Set();
    state.wires.forEach(w => {
      wiredNodes.add(w.fromNode);
      wiredNodes.add(w.toNode);
    });

    state.ics.forEach(ic => {
      const spec = IC_LIBRARY[ic.type];
      const pwr = state.icPowerStatus.get(ic.id);
      if (!spec || !pwr || !pwr.isActive) return;

      spec.gates.forEach((gate, gIdx) => {
        const outNode = getIcPinNode(ic, gate.output);
        if (!wiredNodes.has(outNode)) return;

        const floatingPins = gate.inputs.filter(p => {
          const inNode = getIcPinNode(ic, p);
          return resolveNet(uf.find(inNode)) === 'FLOAT';
        });
        if (floatingPins.length === 0) return;

        const pinRefs = floatingPins.map(p => ({ icId: ic.id, pin: p }));
        const nodeIds = floatingPins.map(p => getIcPinNode(ic, p));
        const pinList = floatingPins.join(', ');
        const isPlural = floatingPins.length > 1;

        warningFaults.push({
          id: `FLOATING_INPUT_${ic.id}_G${gIdx}`,
          severity: 'warning',
          type: 'FLOATING_INPUT',
          shortLabel: isPlural
            ? `${spec.name} Pins ${pinList} floating`
            : `${spec.name} Pin ${pinList} floating`,
          message: isPlural
            ? `Floating inputs on ${spec.name}: Pins ${pinList} are unconnected (default to HIGH in 74LS TTL).`
            : `Floating input on ${spec.name}: Pin ${pinList} is unconnected (defaults to HIGH in 74LS TTL).`,
          wireIds: [],
          icIds: [ic.id],
          elIds: [],
          nodeIds,
          pinRefs,
          anchorElId: null,
          anchorNodeId: nodeIds[0],
          anchorPinRef: pinRefs[0],
          anchorIcId: null
        });
      });
    });

    // Errors always precede warnings
    faults.push(...errorFaults, ...warningFaults);
  }

  state.faults = faults;
  if (state.focusedFaultId && !faults.some(f => f.id === state.focusedFaultId)) {
    state.focusedFaultId = null;
  }

  state.reversedPowerFault = state.powerOn && reversedPowerFault;
  state.shortCircuit = state.powerOn && (hasPowerShort || hasContentionShort || reversedPowerFault);

  // 5. Compute Peripheral Telemetry (LEDs, Probe, DVM, Supply Current)
  const ledStates = [];
  let litLeds = 0;
  for (let i = 0; i < 8; i++) {
    const st = (!state.powerOn || state.shortCircuit) ? 'FLOAT' : resolveEffectiveNet(uf.find(`LED_${i}`));
    const isOn = st === 'HIGH';
    if (isOn) litLeds++;
    ledStates.push(isOn);
  }

  let targetNode = state.probedNodeId;
  if (resolveEffectiveNet(uf.find('PROBE_IN')) !== 'FLOAT') {
    targetNode = 'PROBE_IN';
  }
  let probeState = 'FLOAT';
  if (state.powerOn && !state.shortCircuit && targetNode) {
    probeState = resolveEffectiveNet(uf.find(targetNode));
  }

  let dvmNode = targetNode;
  if (resolveEffectiveNet(uf.find('DVM_POS')) !== 'FLOAT') {
    dvmNode = 'DVM_POS';
  }
  let dvmState = 'FLOAT';
  if (state.powerOn && !state.shortCircuit && dvmNode) {
    dvmState = resolveEffectiveNet(uf.find(dvmNode));
  }

  const currentMa = (!state.powerOn)
    ? 0
    : state.shortCircuit
      ? 100
      : Math.min(95, 8 + activePoweredICs * 12 + litLeds * 5);

  const result = {
    powerOn: state.powerOn,
    shortCircuit: state.shortCircuit,
    hasPowerShort,
    hasContentionShort,
    hasOscillation,
    reversedPowerFault: state.reversedPowerFault,
    faults,
    ledStates,
    probeState,
    dvmState,
    currentMa,
    activePoweredICs
  };

  evaluateListeners.forEach(fn => fn(result));
  return result;
}
