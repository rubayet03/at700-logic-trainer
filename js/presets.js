/* ============================================================================
 * AT-700 Lab Manual Presets Registry (Experiments 02–09)
 *
 * Pure circuit definitions (IC placements + logical node connections) so both
 * the browser UI and Node.js truth-table verification can share one source of truth.
 * ============================================================================ */

import { getIcPinNode } from './ic-library.js';

export const WIRE_PALETTE = {
  VCC: '#ef4444',
  GND: '#18181b',
  BLUE: '#3b82f6',
  GREEN: '#22c55e',
  ORANGE: '#f97316',
  WHITE: '#f8fafc',
  YELLOW: '#eab308'
};

function wire(fromNode, toNode, color, opts = {}) {
  return {
    fromNode,
    toNode,
    color,
    bend: opts.bend || { dx: 0, dy: 0 },
    fromCol: opts.fromCol ?? null,
    toCol: opts.toCol ?? null
  };
}

function pin(icMap, key, pinNumber) {
  const ic = icMap[key];
  if (!ic) {
    throw new Error(`Unknown IC key "${key}" in preset definition`);
  }
  return getIcPinNode(ic, pinNumber);
}

/**
 * Generates power rail distribution and Pin 14 (+5V) / Pin 7 (GND) wires
 * for every IC in a preset, bridging left/right rail halves and Board A/B as needed.
 */
function buildPowerWires(ics) {
  const wires = [
    wire('VCC', 'BB0_RAIL_TOP_+_L', WIRE_PALETTE.VCC, { toCol: 2, bend: { dx: -10, dy: -8 } }),
    wire('GND', 'BB0_RAIL_BOT_-_L', WIRE_PALETTE.GND, { toCol: 2, bend: { dx: -16, dy: 10 } })
  ];

  const needed = {
    '0_TOP_+_L': true,
    '0_TOP_+_R': false,
    '0_BOT_-_L': true,
    '0_BOT_-_R': false,
    '1_TOP_+_L': false,
    '1_TOP_+_R': false,
    '1_BOT_-_L': false,
    '1_BOT_-_R': false
  };

  ics.forEach(ic => {
    const half14 = ic.startCol <= 25 ? 'L' : 'R';
    const half7 = (ic.startCol + 6) <= 25 ? 'L' : 'R';
    needed[`${ic.boardIdx}_TOP_+_${half14}`] = true;
    needed[`${ic.boardIdx}_BOT_-_${half7}`] = true;
  });

  if (needed['0_TOP_+_R']) {
    wires.push(wire('BB0_RAIL_TOP_+_L', 'BB0_RAIL_TOP_+_R', WIRE_PALETTE.VCC, {
      fromCol: 25,
      toCol: 26,
      bend: { dx: 0, dy: -6 }
    }));
  }
  if (needed['0_BOT_-_R']) {
    wires.push(wire('BB0_RAIL_BOT_-_L', 'BB0_RAIL_BOT_-_R', WIRE_PALETTE.GND, {
      fromCol: 25,
      toCol: 26,
      bend: { dx: 0, dy: 8 }
    }));
  }

  if (needed['1_TOP_+_L'] || needed['1_TOP_+_R']) {
    wires.push(wire('BB0_RAIL_TOP_+_L', 'BB1_RAIL_TOP_+_L', WIRE_PALETTE.VCC, {
      fromCol: 2,
      toCol: 2,
      bend: { dx: -14, dy: 0 }
    }));
  }
  if (needed['1_BOT_-_L'] || needed['1_BOT_-_R']) {
    wires.push(wire('BB0_RAIL_BOT_-_L', 'BB1_RAIL_BOT_-_L', WIRE_PALETTE.GND, {
      fromCol: 2,
      toCol: 2,
      bend: { dx: -10, dy: 0 }
    }));
  }

  if (needed['1_TOP_+_R']) {
    wires.push(wire('BB1_RAIL_TOP_+_L', 'BB1_RAIL_TOP_+_R', WIRE_PALETTE.VCC, {
      fromCol: 25,
      toCol: 26,
      bend: { dx: 0, dy: -6 }
    }));
  }
  if (needed['1_BOT_-_R']) {
    wires.push(wire('BB1_RAIL_BOT_-_L', 'BB1_RAIL_BOT_-_R', WIRE_PALETTE.GND, {
      fromCol: 25,
      toCol: 26,
      bend: { dx: 0, dy: 8 }
    }));
  }

  ics.forEach(ic => {
    const col14 = ic.startCol;
    const half14 = col14 <= 25 ? 'L' : 'R';
    wires.push(wire(
      `BB${ic.boardIdx}_RAIL_TOP_+_${half14}`,
      getIcPinNode(ic, 14),
      WIRE_PALETTE.VCC,
      { fromCol: col14, bend: { dx: 4, dy: 0 } }
    ));

    const col7 = ic.startCol + 6;
    const half7 = col7 <= 25 ? 'L' : 'R';
    wires.push(wire(
      `BB${ic.boardIdx}_RAIL_BOT_-_${half7}`,
      getIcPinNode(ic, 7),
      WIRE_PALETTE.GND,
      { fromCol: col7, bend: { dx: 4, dy: 2 } }
    ));
  });

  return wires;
}

function createPreset({ id, label, legend, hint, icSpecs, buildSignalWires }) {
  const ics = icSpecs.map((spec, idx) => ({
    id: `preset_${id}_ic${idx}_${spec.key}`,
    key: spec.key,
    type: spec.type,
    boardIdx: spec.boardIdx,
    startCol: spec.startCol
  }));

  const icMap = Object.fromEntries(ics.map(ic => [ic.key, ic]));
  const wires = [
    ...buildPowerWires(ics),
    ...buildSignalWires(icMap)
  ];

  return {
    id,
    label,
    legend,
    hint,
    ics: ics.map(({ id: icId, type, boardIdx, startCol }) => ({
      id: icId,
      type,
      boardIdx,
      startCol
    })),
    wires
  };
}

export const LAB_PRESETS = [
  // 1. Exp 02: De-Morgan's Law (Both Laws)
  createPreset({
    id: 'exp02',
    label: "Exp 02: De-Morgan's Law (Both Laws)",
    legend: "Exp 02: De-Morgan's Law | SW0=A, SW1=B | LED0=(A+B)', LED1=A'·B', LED2=(A·B)', LED3=A'+B'",
    hint: 'Verify LED0 == LED1 and LED2 == LED3 across all 4 switch states',
    icSpecs: [
      { key: 'nor', type: '7402', boardIdx: 0, startCol: 4 },
      { key: 'not', type: '7404', boardIdx: 0, startCol: 17 },
      { key: 'and', type: '7408', boardIdx: 0, startCol: 30 },
      { key: 'nand', type: '7400', boardIdx: 1, startCol: 10 },
      { key: 'or', type: '7432', boardIdx: 1, startCol: 29 }
    ],
    buildSignalWires: (m) => [
      // Inputs A (SW_0) & B (SW_1)
      wire('SW_0', pin(m, 'nor', 2), WIRE_PALETTE.BLUE),
      wire(pin(m, 'nor', 2), pin(m, 'not', 1), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'not', 1), pin(m, 'nand', 1), WIRE_PALETTE.BLUE, { bend: { dx: -12, dy: 0 } }),

      wire('SW_1', pin(m, 'nor', 3), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'nor', 3), pin(m, 'not', 3), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 14 } }),
      wire(pin(m, 'not', 3), pin(m, 'nand', 2), WIRE_PALETTE.GREEN, { bend: { dx: -6, dy: 0 } }),

      // Law 1: (A + B)' -> LED0
      wire(pin(m, 'nor', 1), 'LED_0', WIRE_PALETTE.ORANGE, { bend: { dx: -8, dy: 0 } }),

      // Law 1 RHS: A' . B' -> LED1
      wire(pin(m, 'not', 2), pin(m, 'and', 1), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'not', 4), pin(m, 'and', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'and', 3), 'LED_1', WIRE_PALETTE.YELLOW, { bend: { dx: 12, dy: 0 } }),

      // Law 2: (A . B)' -> LED2
      wire(pin(m, 'nand', 3), 'LED_2', WIRE_PALETTE.GREEN),

      // Law 2 RHS: A' + B' -> LED3
      wire(pin(m, 'not', 2), pin(m, 'or', 1), WIRE_PALETTE.YELLOW, { bend: { dx: 6, dy: 0 } }),
      wire(pin(m, 'not', 4), pin(m, 'or', 2), WIRE_PALETTE.WHITE, { bend: { dx: 12, dy: 0 } }),
      wire(pin(m, 'or', 3), 'LED_3', WIRE_PALETTE.BLUE)
    ]
  }),

  // 2. Exp 03a: Basic Gates via NAND (7400)
  createPreset({
    id: 'exp03a',
    label: 'Exp 03a: Basic Gates via NAND (7400)',
    legend: "Exp 03a: Basic Gates via NAND (7400) | SW0=A, SW1=B | LED0=NOT(A'), LED1=AND(A·B), LED2=OR(A+B)",
    hint: 'Two 7400 Quad NAND ICs implementing NOT, AND, and OR',
    icSpecs: [
      { key: 'u1', type: '7400', boardIdx: 0, startCol: 14 },
      { key: 'u2', type: '7400', boardIdx: 1, startCol: 14 }
    ],
    buildSignalWires: (m) => [
      // NOT (A') via u1 Gate 1 (1,2 -> 3) -> LED0
      wire('SW_0', pin(m, 'u1', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'u1', 1), pin(m, 'u1', 2), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u1', 3), 'LED_0', WIRE_PALETTE.ORANGE),

      // AND (A.B) via u1 Gate 2 (4,5 -> 6) + Gate 3 (9,10 -> 8) -> LED1
      wire('SW_0', pin(m, 'u1', 4), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),
      wire('SW_1', pin(m, 'u1', 5), WIRE_PALETTE.GREEN),
      wire(pin(m, 'u1', 6), pin(m, 'u1', 9), WIRE_PALETTE.YELLOW, { bend: { dx: 16, dy: 0 } }),
      wire(pin(m, 'u1', 9), pin(m, 'u1', 10), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'u1', 8), 'LED_1', WIRE_PALETTE.YELLOW),

      // OR (A+B) via u2 Gate 1 (A'), Gate 2 (B'), Gate 3 (NAND) -> LED2
      wire('SW_0', pin(m, 'u2', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'u2', 1), pin(m, 'u2', 2), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 6 } }),
      wire('SW_1', pin(m, 'u2', 4), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 10 } }),
      wire(pin(m, 'u2', 4), pin(m, 'u2', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u2', 3), pin(m, 'u2', 9), WIRE_PALETTE.WHITE, { bend: { dx: 16, dy: 0 } }),
      wire(pin(m, 'u2', 6), pin(m, 'u2', 10), WIRE_PALETTE.WHITE, { bend: { dx: 24, dy: 0 } }),
      wire(pin(m, 'u2', 8), 'LED_2', WIRE_PALETTE.GREEN)
    ]
  }),

  // 3. Exp 03b: Basic Gates via NOR (7402)
  createPreset({
    id: 'exp03b',
    label: 'Exp 03b: Basic Gates via NOR (7402)',
    legend: "Exp 03b: Basic Gates via NOR (7402) | SW0=A, SW1=B | LED0=NOT(A'), LED1=OR(A+B), LED2=AND(A·B)",
    hint: 'Two 7402 Quad NOR ICs (outputs on pins 1, 4, 10, 13)',
    icSpecs: [
      { key: 'u1', type: '7402', boardIdx: 0, startCol: 14 },
      { key: 'u2', type: '7402', boardIdx: 1, startCol: 14 }
    ],
    buildSignalWires: (m) => [
      // NOT (A') via u1 Gate 1 (2,3 -> 1) -> LED0
      wire('SW_0', pin(m, 'u1', 2), WIRE_PALETTE.BLUE),
      wire(pin(m, 'u1', 2), pin(m, 'u1', 3), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u1', 1), 'LED_0', WIRE_PALETTE.ORANGE),

      // OR (A+B) via u1 Gate 2 (5,6 -> 4) + Gate 3 (8,9 -> 10) -> LED1
      wire('SW_0', pin(m, 'u1', 5), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),
      wire('SW_1', pin(m, 'u1', 6), WIRE_PALETTE.GREEN),
      wire(pin(m, 'u1', 4), pin(m, 'u1', 8), WIRE_PALETTE.YELLOW, { bend: { dx: 18, dy: 0 } }),
      wire(pin(m, 'u1', 8), pin(m, 'u1', 9), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'u1', 10), 'LED_1', WIRE_PALETTE.YELLOW),

      // AND (A.B) via u2 Gate 1 (A'), Gate 2 (B'), Gate 3 (NOR) -> LED2
      wire('SW_0', pin(m, 'u2', 2), WIRE_PALETTE.BLUE),
      wire(pin(m, 'u2', 2), pin(m, 'u2', 3), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 6 } }),
      wire('SW_1', pin(m, 'u2', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 10 } }),
      wire(pin(m, 'u2', 5), pin(m, 'u2', 6), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u2', 1), pin(m, 'u2', 8), WIRE_PALETTE.WHITE, { bend: { dx: -16, dy: 0 } }),
      wire(pin(m, 'u2', 4), pin(m, 'u2', 9), WIRE_PALETTE.WHITE, { bend: { dx: 18, dy: 0 } }),
      wire(pin(m, 'u2', 10), 'LED_2', WIRE_PALETTE.GREEN)
    ]
  }),

  // 4. Exp 03c: F1 = A'B + AB' (NOR Only)
  createPreset({
    id: 'exp03c',
    label: "Exp 03c: F1 = A'B + AB' (NOR Only)",
    legend: "Exp 03c: F1 = A'B + AB' (NOR Only) | SW0=A, SW1=B | LED0=F1 (XOR)",
    hint: '5-gate NOR XOR network across two 7402 ICs',
    icSpecs: [
      { key: 'u1', type: '7402', boardIdx: 0, startCol: 14 },
      { key: 'u2', type: '7402', boardIdx: 1, startCol: 14 }
    ],
    buildSignalWires: (m) => [
      // N1 = NOR(A, B) on u1 Gate 1 (2,3 -> 1)
      wire('SW_0', pin(m, 'u1', 2), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'u1', 3), WIRE_PALETTE.GREEN),

      // N2 = NOR(A, N1) on u1 Gate 2 (5,6 -> 4)
      wire(pin(m, 'u1', 2), pin(m, 'u1', 5), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'u1', 1), pin(m, 'u1', 6), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: 14 } }),

      // N3 = NOR(B, N1) on u1 Gate 3 (8,9 -> 10)
      wire(pin(m, 'u1', 3), pin(m, 'u1', 8), WIRE_PALETTE.GREEN, { bend: { dx: 16, dy: 0 } }),
      wire(pin(m, 'u1', 1), pin(m, 'u1', 9), WIRE_PALETTE.YELLOW, { bend: { dx: -16, dy: 0 } }),

      // N4 = NOR(N2, N3) on u1 Gate 4 (11,12 -> 13)
      wire(pin(m, 'u1', 4), pin(m, 'u1', 11), WIRE_PALETTE.WHITE, { bend: { dx: 12, dy: 0 } }),
      wire(pin(m, 'u1', 10), pin(m, 'u1', 12), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),

      // N5 = NOR(N4, N4) on u2 Gate 1 (2,3 -> 1) -> LED0
      wire(pin(m, 'u1', 13), pin(m, 'u2', 2), WIRE_PALETTE.ORANGE),
      wire(pin(m, 'u2', 2), pin(m, 'u2', 3), WIRE_PALETTE.ORANGE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u2', 1), 'LED_0', WIRE_PALETTE.ORANGE)
    ]
  }),

  // 5. Exp 03d: F2 = AB + A'B' (NAND Only)
  createPreset({
    id: 'exp03d',
    label: "Exp 03d: F2 = AB + A'B' (NAND Only)",
    legend: "Exp 03d: F2 = AB + A'B' (NAND Only) | SW0=A, SW1=B | LED0=F2 (XNOR)",
    hint: '5-gate NAND XNOR network across two 7400 ICs',
    icSpecs: [
      { key: 'u1', type: '7400', boardIdx: 0, startCol: 14 },
      { key: 'u2', type: '7400', boardIdx: 1, startCol: 14 }
    ],
    buildSignalWires: (m) => [
      // N1 = NAND(A, B) on u1 Gate 1 (1,2 -> 3)
      wire('SW_0', pin(m, 'u1', 1), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'u1', 2), WIRE_PALETTE.GREEN),

      // N2 = NAND(A, N1) on u1 Gate 2 (4,5 -> 6)
      wire(pin(m, 'u1', 1), pin(m, 'u1', 4), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'u1', 3), pin(m, 'u1', 5), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: 14 } }),

      // N3 = NAND(B, N1) on u1 Gate 3 (9,10 -> 8)
      wire(pin(m, 'u1', 2), pin(m, 'u1', 9), WIRE_PALETTE.GREEN, { bend: { dx: 18, dy: 0 } }),
      wire(pin(m, 'u1', 3), pin(m, 'u1', 10), WIRE_PALETTE.YELLOW, { bend: { dx: -16, dy: 0 } }),

      // N4 = NAND(N2, N3) on u1 Gate 4 (12,13 -> 11)
      wire(pin(m, 'u1', 6), pin(m, 'u1', 12), WIRE_PALETTE.WHITE, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'u1', 8), pin(m, 'u1', 13), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),

      // N5 = NAND(N4, N4) on u2 Gate 1 (1,2 -> 3) -> LED0
      wire(pin(m, 'u1', 11), pin(m, 'u2', 1), WIRE_PALETTE.ORANGE),
      wire(pin(m, 'u2', 1), pin(m, 'u2', 2), WIRE_PALETTE.ORANGE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'u2', 3), 'LED_0', WIRE_PALETTE.ORANGE)
    ]
  }),

  // 6. Exp 04a: Half Adder
  createPreset({
    id: 'exp04a',
    label: 'Exp 04a: Half Adder',
    legend: 'Exp 04a: Half Adder | SW0=A, SW1=B | LED0=Sum, LED1=Carry',
    hint: 'SUM = A XOR B (7486) | CARRY = A AND B (7408)',
    icSpecs: [
      { key: 'xor', type: '7486', boardIdx: 0, startCol: 14 },
      { key: 'and', type: '7408', boardIdx: 1, startCol: 14 }
    ],
    buildSignalWires: (m) => [
      wire('SW_0', pin(m, 'xor', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'xor', 1), pin(m, 'and', 1), WIRE_PALETTE.BLUE, { bend: { dx: -12, dy: 0 } }),
      wire('SW_1', pin(m, 'xor', 2), WIRE_PALETTE.GREEN),
      wire(pin(m, 'xor', 2), pin(m, 'and', 2), WIRE_PALETTE.GREEN, { bend: { dx: -6, dy: 0 } }),
      wire(pin(m, 'xor', 3), 'LED_0', WIRE_PALETTE.ORANGE),
      wire(pin(m, 'and', 3), 'LED_1', WIRE_PALETTE.YELLOW)
    ]
  }),

  // 7. Exp 04b: Full Adder
  createPreset({
    id: 'exp04b',
    label: 'Exp 04b: Full Adder',
    legend: 'Exp 04b: Full Adder | SW0=A, SW1=B, SW2=Cin | LED0=Sum, LED1=Cout',
    hint: 'SUM = (A XOR B) XOR Cin | Cout = ((A XOR B) AND Cin) OR (A AND B)',
    icSpecs: [
      { key: 'xor', type: '7486', boardIdx: 0, startCol: 10 },
      { key: 'and', type: '7408', boardIdx: 0, startCol: 29 },
      { key: 'or', type: '7432', boardIdx: 1, startCol: 19 }
    ],
    buildSignalWires: (m) => [
      // Inputs
      wire('SW_0', pin(m, 'xor', 1), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'xor', 2), WIRE_PALETTE.GREEN),
      wire('SW_2', pin(m, 'xor', 5), WIRE_PALETTE.YELLOW),

      // Sum path: (A ^ B) -> xor G2 -> LED0
      wire(pin(m, 'xor', 3), pin(m, 'xor', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'xor', 6), 'LED_0', WIRE_PALETTE.ORANGE),

      // Carry path: (A^B).Cin + A.B -> or G1 -> LED1
      wire(pin(m, 'xor', 3), pin(m, 'and', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -8 } }),
      wire(pin(m, 'xor', 5), pin(m, 'and', 2), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'xor', 1), pin(m, 'and', 4), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -14 } }),
      wire(pin(m, 'xor', 2), pin(m, 'and', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 14 } }),

      wire(pin(m, 'and', 3), pin(m, 'or', 1), WIRE_PALETTE.WHITE),
      wire(pin(m, 'and', 6), pin(m, 'or', 2), WIRE_PALETTE.WHITE, { bend: { dx: 8, dy: 0 } }),
      wire(pin(m, 'or', 3), 'LED_1', WIRE_PALETTE.YELLOW)
    ]
  }),

  // 8. Exp 05a: Half Subtractor
  createPreset({
    id: 'exp05a',
    label: 'Exp 05a: Half Subtractor',
    legend: 'Exp 05a: Half Subtractor | SW0=A, SW1=B | LED0=Diff, LED1=Borrow',
    hint: "DIFF = A XOR B (7486) | BORROW = A' AND B (7404 + 7408)",
    icSpecs: [
      { key: 'xor', type: '7486', boardIdx: 0, startCol: 10 },
      { key: 'not', type: '7404', boardIdx: 0, startCol: 29 },
      { key: 'and', type: '7408', boardIdx: 1, startCol: 19 }
    ],
    buildSignalWires: (m) => [
      wire('SW_0', pin(m, 'xor', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'xor', 1), pin(m, 'not', 1), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),
      wire('SW_1', pin(m, 'xor', 2), WIRE_PALETTE.GREEN),
      wire(pin(m, 'xor', 2), pin(m, 'and', 2), WIRE_PALETTE.GREEN),

      wire(pin(m, 'xor', 3), 'LED_0', WIRE_PALETTE.ORANGE),
      wire(pin(m, 'not', 2), pin(m, 'and', 1), WIRE_PALETTE.WHITE),
      wire(pin(m, 'and', 3), 'LED_1', WIRE_PALETTE.YELLOW)
    ]
  }),

  // 9. Exp 05b: Full Subtractor
  createPreset({
    id: 'exp05b',
    label: 'Exp 05b: Full Subtractor',
    legend: 'Exp 05b: Full Subtractor | SW0=A, SW1=B, SW2=Bin | LED0=Diff, LED1=Bout',
    hint: "DIFF = (A XOR B) XOR Bin | Bout = (A'·B) + ((A XOR B)'·Bin)",
    icSpecs: [
      { key: 'xor', type: '7486', boardIdx: 0, startCol: 10 },
      { key: 'not', type: '7404', boardIdx: 0, startCol: 29 },
      { key: 'and', type: '7408', boardIdx: 1, startCol: 10 },
      { key: 'or', type: '7432', boardIdx: 1, startCol: 29 }
    ],
    buildSignalWires: (m) => [
      // Inputs
      wire('SW_0', pin(m, 'xor', 1), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'xor', 2), WIRE_PALETTE.GREEN),
      wire('SW_2', pin(m, 'xor', 5), WIRE_PALETTE.YELLOW),

      // Diff: (A ^ B) ^ Bin -> LED0
      wire(pin(m, 'xor', 3), pin(m, 'xor', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'xor', 6), 'LED_0', WIRE_PALETTE.ORANGE),

      // Inversions: A' (not G1), (A^B)' (not G2)
      wire(pin(m, 'xor', 1), pin(m, 'not', 1), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),
      wire(pin(m, 'xor', 3), pin(m, 'not', 3), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 10 } }),

      // Borrow terms: A'.B (and G1) + (A^B)'.Bin (and G2) -> or G1 -> LED1
      wire(pin(m, 'not', 2), pin(m, 'and', 1), WIRE_PALETTE.WHITE),
      wire(pin(m, 'xor', 2), pin(m, 'and', 2), WIRE_PALETTE.GREEN, { bend: { dx: -8, dy: 0 } }),
      wire(pin(m, 'not', 4), pin(m, 'and', 4), WIRE_PALETTE.WHITE, { bend: { dx: 8, dy: 0 } }),
      wire(pin(m, 'xor', 5), pin(m, 'and', 5), WIRE_PALETTE.YELLOW, { bend: { dx: -14, dy: 0 } }),

      wire(pin(m, 'and', 3), pin(m, 'or', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'and', 6), pin(m, 'or', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 12 } }),
      wire(pin(m, 'or', 3), 'LED_1', WIRE_PALETTE.YELLOW)
    ]
  }),

  // 10. Exp 06: 1-Bit Comparator
  createPreset({
    id: 'exp06',
    label: 'Exp 06: 1-Bit Comparator',
    legend: 'Exp 06: 1-Bit Comparator | SW0=A, SW1=B | LED0=(A>B), LED1=(A=B), LED2=(A<B)',
    hint: "(A>B)=A·B' (7408) | (A=B)=A XNOR B (74266) | (A<B)=A'·B (7408)",
    icSpecs: [
      { key: 'not', type: '7404', boardIdx: 0, startCol: 10 },
      { key: 'and', type: '7408', boardIdx: 0, startCol: 29 },
      { key: 'xnor', type: '74266', boardIdx: 1, startCol: 19 }
    ],
    buildSignalWires: (m) => [
      wire('SW_0', pin(m, 'not', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'not', 1), pin(m, 'and', 1), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),
      wire(pin(m, 'not', 1), pin(m, 'xnor', 1), WIRE_PALETTE.BLUE),

      wire('SW_1', pin(m, 'not', 3), WIRE_PALETTE.GREEN),
      wire(pin(m, 'not', 3), pin(m, 'and', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 10 } }),
      wire(pin(m, 'not', 3), pin(m, 'xnor', 2), WIRE_PALETTE.GREEN),

      // (A > B) = A . B' -> LED0
      wire(pin(m, 'not', 4), pin(m, 'and', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'and', 3), 'LED_0', WIRE_PALETTE.ORANGE),

      // (A = B) = XNOR(A, B) -> LED1
      wire(pin(m, 'xnor', 3), 'LED_1', WIRE_PALETTE.YELLOW),

      // (A < B) = A' . B -> LED2
      wire(pin(m, 'not', 2), pin(m, 'and', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 12 } }),
      wire(pin(m, 'and', 6), 'LED_2', WIRE_PALETTE.GREEN)
    ]
  }),

  // 11. Exp 07: 3x8 Decoder
  createPreset({
    id: 'exp07',
    label: 'Exp 07: 3×8 Decoder',
    legend: 'Exp 07: 3×8 Decoder | SW0=X, SW1=Y, SW2=Z | LED0..LED7=D0..D7',
    hint: '7404 inverts X,Y,Z; 7408 #1 decodes X,Y minterms; 7408 #2 & #3 gate with Z/Z\'',
    icSpecs: [
      { key: 'not', type: '7404', boardIdx: 0, startCol: 10 },
      { key: 'xy', type: '7408', boardIdx: 0, startCol: 29 },
      { key: 'lo', type: '7408', boardIdx: 1, startCol: 10 },
      { key: 'hi', type: '7408', boardIdx: 1, startCol: 29 }
    ],
    buildSignalWires: (m) => [
      // Inputs X (SW_0), Y (SW_1), Z (SW_2) -> 7404 inverters
      wire('SW_0', pin(m, 'not', 1), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'not', 3), WIRE_PALETTE.GREEN),
      wire('SW_2', pin(m, 'not', 5), WIRE_PALETTE.YELLOW),

      // XY Minterms on u_xy (7408): M00=X'Y', M01=X'Y, M10=XY', M11=XY
      wire(pin(m, 'not', 2), pin(m, 'xy', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'not', 4), pin(m, 'xy', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'not', 2), pin(m, 'xy', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 14 } }),
      wire(pin(m, 'not', 3), pin(m, 'xy', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 18 } }),
      wire(pin(m, 'not', 1), pin(m, 'xy', 9), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -10 } }),
      wire(pin(m, 'not', 4), pin(m, 'xy', 10), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -14 } }),
      wire(pin(m, 'not', 1), pin(m, 'xy', 12), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -18 } }),
      wire(pin(m, 'not', 3), pin(m, 'xy', 13), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: -22 } }),

      // Z' (not.6) and Z (not.5) buses across lo & hi AND chips
      wire(pin(m, 'not', 6), pin(m, 'lo', 2), WIRE_PALETTE.WHITE),
      wire(pin(m, 'lo', 2), pin(m, 'lo', 10), WIRE_PALETTE.WHITE, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'not', 6), pin(m, 'hi', 2), WIRE_PALETTE.WHITE, { bend: { dx: -8, dy: 0 } }),
      wire(pin(m, 'hi', 2), pin(m, 'hi', 10), WIRE_PALETTE.WHITE, { bend: { dx: 14, dy: 0 } }),

      wire(pin(m, 'not', 5), pin(m, 'lo', 5), WIRE_PALETTE.YELLOW),
      wire(pin(m, 'lo', 5), pin(m, 'lo', 13), WIRE_PALETTE.YELLOW, { bend: { dx: 16, dy: 0 } }),
      wire(pin(m, 'not', 5), pin(m, 'hi', 5), WIRE_PALETTE.YELLOW, { bend: { dx: -12, dy: 0 } }),
      wire(pin(m, 'hi', 5), pin(m, 'hi', 13), WIRE_PALETTE.YELLOW, { bend: { dx: 16, dy: 0 } }),

      // D0..D3 (lo: M00 & M01 with Z'/Z)
      wire(pin(m, 'xy', 3), pin(m, 'lo', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'xy', 3), pin(m, 'lo', 4), WIRE_PALETTE.BLUE, { bend: { dx: 6, dy: 0 } }),
      wire(pin(m, 'xy', 6), pin(m, 'lo', 9), WIRE_PALETTE.GREEN),
      wire(pin(m, 'xy', 6), pin(m, 'lo', 12), WIRE_PALETTE.GREEN, { bend: { dx: 6, dy: 0 } }),

      // D4..D7 (hi: M10 & M11 with Z'/Z)
      wire(pin(m, 'xy', 8), pin(m, 'hi', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'xy', 8), pin(m, 'hi', 4), WIRE_PALETTE.BLUE, { bend: { dx: 6, dy: 0 } }),
      wire(pin(m, 'xy', 11), pin(m, 'hi', 9), WIRE_PALETTE.GREEN),
      wire(pin(m, 'xy', 11), pin(m, 'hi', 12), WIRE_PALETTE.GREEN, { bend: { dx: 6, dy: 0 } }),

      // Outputs LED0..LED7
      wire(pin(m, 'lo', 3), 'LED_0', WIRE_PALETTE.ORANGE),
      wire(pin(m, 'lo', 6), 'LED_1', WIRE_PALETTE.YELLOW),
      wire(pin(m, 'lo', 8), 'LED_2', WIRE_PALETTE.GREEN),
      wire(pin(m, 'lo', 11), 'LED_3', WIRE_PALETTE.BLUE),
      wire(pin(m, 'hi', 3), 'LED_4', WIRE_PALETTE.WHITE),
      wire(pin(m, 'hi', 6), 'LED_5', WIRE_PALETTE.ORANGE),
      wire(pin(m, 'hi', 8), 'LED_6', WIRE_PALETTE.YELLOW),
      wire(pin(m, 'hi', 11), 'LED_7', WIRE_PALETTE.GREEN)
    ]
  }),

  // 12. Exp 08: 8x3 Encoder
  createPreset({
    id: 'exp08',
    label: 'Exp 08: 8×3 Encoder',
    legend: 'Exp 08: 8×3 Encoder | SW0..SW7=D0..D7 | LED0=Z, LED1=Y, LED2=X',
    hint: 'X=D4+D5+D6+D7 | Y=D2+D3+D6+D7 | Z=D1+D3+D5+D7 (three 7432 OR ICs)',
    icSpecs: [
      { key: 'orZ', type: '7432', boardIdx: 0, startCol: 10 },
      { key: 'orY', type: '7432', boardIdx: 0, startCol: 29 },
      { key: 'orX', type: '7432', boardIdx: 1, startCol: 19 }
    ],
    buildSignalWires: (m) => [
      // Z = D1 + D3 + D5 + D7 (orZ) -> LED0
      wire('SW_1', pin(m, 'orZ', 1), WIRE_PALETTE.BLUE),
      wire('SW_3', pin(m, 'orZ', 2), WIRE_PALETTE.GREEN),
      wire('SW_5', pin(m, 'orZ', 4), WIRE_PALETTE.YELLOW),
      wire('SW_7', pin(m, 'orZ', 5), WIRE_PALETTE.WHITE),
      wire(pin(m, 'orZ', 3), pin(m, 'orZ', 9), WIRE_PALETTE.ORANGE, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'orZ', 6), pin(m, 'orZ', 10), WIRE_PALETTE.ORANGE, { bend: { dx: 22, dy: 0 } }),
      wire(pin(m, 'orZ', 8), 'LED_0', WIRE_PALETTE.ORANGE),

      // Y = D2 + D3 + D6 + D7 (orY) -> LED1
      wire('SW_2', pin(m, 'orY', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'orZ', 2), pin(m, 'orY', 2), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 10 } }),
      wire('SW_6', pin(m, 'orY', 4), WIRE_PALETTE.YELLOW),
      wire(pin(m, 'orZ', 5), pin(m, 'orY', 5), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 16 } }),
      wire(pin(m, 'orY', 3), pin(m, 'orY', 9), WIRE_PALETTE.YELLOW, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'orY', 6), pin(m, 'orY', 10), WIRE_PALETTE.YELLOW, { bend: { dx: 22, dy: 0 } }),
      wire(pin(m, 'orY', 8), 'LED_1', WIRE_PALETTE.YELLOW),

      // X = D4 + D5 + D6 + D7 (orX) -> LED2
      wire('SW_4', pin(m, 'orX', 1), WIRE_PALETTE.BLUE),
      wire(pin(m, 'orZ', 4), pin(m, 'orX', 2), WIRE_PALETTE.YELLOW),
      wire(pin(m, 'orY', 4), pin(m, 'orX', 4), WIRE_PALETTE.YELLOW),
      wire(pin(m, 'orY', 5), pin(m, 'orX', 5), WIRE_PALETTE.WHITE, { bend: { dx: 6, dy: 0 } }),
      wire(pin(m, 'orX', 3), pin(m, 'orX', 9), WIRE_PALETTE.GREEN, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'orX', 6), pin(m, 'orX', 10), WIRE_PALETTE.GREEN, { bend: { dx: 22, dy: 0 } }),
      wire(pin(m, 'orX', 8), 'LED_2', WIRE_PALETTE.GREEN)
    ]
  }),

  // 13. Exp 09a: 4:1 Multiplexer
  createPreset({
    id: 'exp09a',
    label: 'Exp 09a: 4:1 Multiplexer',
    legend: 'Exp 09a: 4:1 Multiplexer | SW0=A, SW1=B, SW2..SW5=I0..I3 | LED0=Y',
    hint: '7404 + 7408 decode select A,B -> 7408 data-gating I0..I3 -> 7432 OR tree to Y',
    icSpecs: [
      { key: 'not', type: '7404', boardIdx: 0, startCol: 10 },
      { key: 'dec', type: '7408', boardIdx: 0, startCol: 29 },
      { key: 'gate', type: '7408', boardIdx: 1, startCol: 10 },
      { key: 'or', type: '7432', boardIdx: 1, startCol: 29 }
    ],
    buildSignalWires: (m) => [
      // Select A (SW_0) & B (SW_1)
      wire('SW_0', pin(m, 'not', 1), WIRE_PALETTE.BLUE),
      wire('SW_1', pin(m, 'not', 3), WIRE_PALETTE.GREEN),

      // Minterm decode on dec (7408): A'B', A'B, AB', AB
      wire(pin(m, 'not', 2), pin(m, 'dec', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'not', 4), pin(m, 'dec', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'not', 2), pin(m, 'dec', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 14 } }),
      wire(pin(m, 'not', 3), pin(m, 'dec', 5), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: 18 } }),
      wire(pin(m, 'not', 1), pin(m, 'dec', 9), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -10 } }),
      wire(pin(m, 'not', 4), pin(m, 'dec', 10), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -14 } }),
      wire(pin(m, 'not', 1), pin(m, 'dec', 12), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -18 } }),
      wire(pin(m, 'not', 3), pin(m, 'dec', 13), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: -22 } }),

      // Data gating on gate (7408): dec minterms + I0..I3 (SW_2..SW_5)
      wire(pin(m, 'dec', 3), pin(m, 'gate', 1), WIRE_PALETTE.YELLOW),
      wire('SW_2', pin(m, 'gate', 2), WIRE_PALETTE.BLUE),
      wire(pin(m, 'dec', 6), pin(m, 'gate', 4), WIRE_PALETTE.YELLOW, { bend: { dx: 8, dy: 0 } }),
      wire('SW_3', pin(m, 'gate', 5), WIRE_PALETTE.GREEN),
      wire(pin(m, 'dec', 8), pin(m, 'gate', 9), WIRE_PALETTE.YELLOW),
      wire('SW_4', pin(m, 'gate', 10), WIRE_PALETTE.WHITE),
      wire(pin(m, 'dec', 11), pin(m, 'gate', 12), WIRE_PALETTE.YELLOW, { bend: { dx: 8, dy: 0 } }),
      wire('SW_5', pin(m, 'gate', 13), WIRE_PALETTE.ORANGE),

      // Output OR tree on or (7432) -> LED0
      wire(pin(m, 'gate', 3), pin(m, 'or', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 6 } }),
      wire(pin(m, 'gate', 6), pin(m, 'or', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 12 } }),
      wire(pin(m, 'gate', 8), pin(m, 'or', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'gate', 11), pin(m, 'or', 5), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -12 } }),

      wire(pin(m, 'or', 3), pin(m, 'or', 9), WIRE_PALETTE.ORANGE, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'or', 6), pin(m, 'or', 10), WIRE_PALETTE.ORANGE, { bend: { dx: 22, dy: 0 } }),
      wire(pin(m, 'or', 8), 'LED_0', WIRE_PALETTE.ORANGE)
    ]
  }),

  // 14. Exp 09b: 1:4 De-multiplexer
  createPreset({
    id: 'exp09b',
    label: 'Exp 09b: 1:4 De-multiplexer',
    legend: 'Exp 09b: 1:4 De-multiplexer | SW0=En, SW1=S1, SW2=S0 | LED0..LED3=Y0..Y3',
    hint: '7404 + 7408 #1 decode S1,S0 -> 7408 #2 gates each decoded line with En',
    icSpecs: [
      { key: 'not', type: '7404', boardIdx: 0, startCol: 10 },
      { key: 'dec', type: '7408', boardIdx: 0, startCol: 29 },
      { key: 'en', type: '7408', boardIdx: 1, startCol: 19 }
    ],
    buildSignalWires: (m) => [
      // Select S1 (SW_1) & S0 (SW_2)
      wire('SW_1', pin(m, 'not', 1), WIRE_PALETTE.GREEN),
      wire('SW_2', pin(m, 'not', 3), WIRE_PALETTE.YELLOW),

      // Decoding AND gates on dec (7408): S1'S0', S1'S0, S1S0', S1S0
      wire(pin(m, 'not', 2), pin(m, 'dec', 1), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -6 } }),
      wire(pin(m, 'not', 4), pin(m, 'dec', 2), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'not', 2), pin(m, 'dec', 4), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: 14 } }),
      wire(pin(m, 'not', 3), pin(m, 'dec', 5), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: 18 } }),
      wire(pin(m, 'not', 1), pin(m, 'dec', 9), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: -10 } }),
      wire(pin(m, 'not', 4), pin(m, 'dec', 10), WIRE_PALETTE.WHITE, { bend: { dx: 0, dy: -14 } }),
      wire(pin(m, 'not', 1), pin(m, 'dec', 12), WIRE_PALETTE.GREEN, { bend: { dx: 0, dy: -18 } }),
      wire(pin(m, 'not', 3), pin(m, 'dec', 13), WIRE_PALETTE.YELLOW, { bend: { dx: 0, dy: -22 } }),

      // Enable (SW_0) distributed to all 4 gates on en (7408)
      wire('SW_0', pin(m, 'en', 2), WIRE_PALETTE.BLUE),
      wire(pin(m, 'en', 2), pin(m, 'en', 5), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: 8 } }),
      wire(pin(m, 'en', 2), pin(m, 'en', 10), WIRE_PALETTE.BLUE, { bend: { dx: 14, dy: 0 } }),
      wire(pin(m, 'en', 10), pin(m, 'en', 13), WIRE_PALETTE.BLUE, { bend: { dx: 0, dy: -8 } }),

      // Decoded select lines -> en (7408)
      wire(pin(m, 'dec', 3), pin(m, 'en', 1), WIRE_PALETTE.WHITE),
      wire(pin(m, 'dec', 6), pin(m, 'en', 4), WIRE_PALETTE.WHITE, { bend: { dx: 6, dy: 0 } }),
      wire(pin(m, 'dec', 8), pin(m, 'en', 9), WIRE_PALETTE.WHITE),
      wire(pin(m, 'dec', 11), pin(m, 'en', 12), WIRE_PALETTE.WHITE, { bend: { dx: 6, dy: 0 } }),

      // Outputs Y0..Y3 -> LED0..LED3
      wire(pin(m, 'en', 3), 'LED_0', WIRE_PALETTE.ORANGE),
      wire(pin(m, 'en', 6), 'LED_1', WIRE_PALETTE.YELLOW),
      wire(pin(m, 'en', 8), 'LED_2', WIRE_PALETTE.GREEN),
      wire(pin(m, 'en', 11), 'LED_3', WIRE_PALETTE.BLUE)
    ]
  })
];

export function getPresetById(id) {
  return LAB_PRESETS.find(p => p.id === id) || null;
}
