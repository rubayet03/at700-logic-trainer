/* ============================================================================
 * AT-700 74xx DIP-14 Integrated Circuit Library & Pinout Definitions
 *
 * Physical DIP-14 Pinout (Notch on Left):
 *   Top edge (Row F, STRIP_TOP):    Pins 14, 13, 12, 11, 10, 9, 8  (Left -> Right)
 *   Bottom edge (Row E, STRIP_BOT): Pins  1,  2,  3,  4,  5, 6, 7  (Left -> Right)
 *   Pin 14 (Top-Left)     = +5V (VCC)
 *   Pin 7  (Bottom-Right) = GND (0V)
 * ============================================================================ */

export const IC_LIBRARY = {
  '7400': {
    name: '7400',
    desc: 'Quad 2-Input NAND Gate',
    pinoutHint: '7400 NAND: Pin7=GND, Pin14=+5V | Gates: (1,2->3), (4,5->6), (9,10->8), (12,13->11)',
    gates: [
      { type: 'NAND', inputs: [1, 2], output: 3 },
      { type: 'NAND', inputs: [4, 5], output: 6 },
      { type: 'NAND', inputs: [9, 10], output: 8 },
      { type: 'NAND', inputs: [12, 13], output: 11 }
    ]
  },
  '7402': {
    name: '7402',
    desc: 'Quad 2-Input NOR Gate',
    pinoutHint: '7402 NOR: Pin7=GND, Pin14=+5V | Gates: (2,3->1), (5,6->4), (8,9->10), (11,12->13)',
    gates: [
      { type: 'NOR', inputs: [2, 3], output: 1 },
      { type: 'NOR', inputs: [5, 6], output: 4 },
      { type: 'NOR', inputs: [8, 9], output: 10 },
      { type: 'NOR', inputs: [11, 12], output: 13 }
    ]
  },
  '7404': {
    name: '7404',
    desc: 'Hex Inverter (NOT)',
    pinoutHint: '7404 NOT: Pin7=GND, Pin14=+5V | Inverters: (1->2), (3->4), (5->6), (9->8), (11->10), (13->12)',
    gates: [
      { type: 'NOT', inputs: [1], output: 2 },
      { type: 'NOT', inputs: [3], output: 4 },
      { type: 'NOT', inputs: [5], output: 6 },
      { type: 'NOT', inputs: [9], output: 8 },
      { type: 'NOT', inputs: [11], output: 10 },
      { type: 'NOT', inputs: [13], output: 12 }
    ]
  },
  '7408': {
    name: '7408',
    desc: 'Quad 2-Input AND Gate',
    pinoutHint: '7408 AND: Pin7=GND, Pin14=+5V | Gates: (1,2->3), (4,5->6), (9,10->8), (12,13->11)',
    gates: [
      { type: 'AND', inputs: [1, 2], output: 3 },
      { type: 'AND', inputs: [4, 5], output: 6 },
      { type: 'AND', inputs: [9, 10], output: 8 },
      { type: 'AND', inputs: [12, 13], output: 11 }
    ]
  },
  '7432': {
    name: '7432',
    desc: 'Quad 2-Input OR Gate',
    pinoutHint: '7432 OR: Pin7=GND, Pin14=+5V | Gates: (1,2->3), (4,5->6), (9,10->8), (12,13->11)',
    gates: [
      { type: 'OR', inputs: [1, 2], output: 3 },
      { type: 'OR', inputs: [4, 5], output: 6 },
      { type: 'OR', inputs: [9, 10], output: 8 },
      { type: 'OR', inputs: [12, 13], output: 11 }
    ]
  },
  '7486': {
    name: '7486',
    desc: 'Quad 2-Input XOR Gate',
    pinoutHint: '7486 XOR: Pin7=GND, Pin14=+5V | Gates: (1,2->3), (4,5->6), (9,10->8), (12,13->11)',
    gates: [
      { type: 'XOR', inputs: [1, 2], output: 3 },
      { type: 'XOR', inputs: [4, 5], output: 6 },
      { type: 'XOR', inputs: [9, 10], output: 8 },
      { type: 'XOR', inputs: [12, 13], output: 11 }
    ]
  },
  '74266': {
    name: '74266',
    desc: 'Quad 2-Input XNOR Gate',
    pinoutHint: '74266 XNOR: Pin7=GND, Pin14=+5V | Gates: (1,2->3), (5,6->4), (8,9->10), (12,13->11)',
    gates: [
      { type: 'XNOR', inputs: [1, 2], output: 3 },
      { type: 'XNOR', inputs: [5, 6], output: 4 },
      { type: 'XNOR', inputs: [8, 9], output: 10 },
      { type: 'XNOR', inputs: [12, 13], output: 11 }
    ]
  }
};

export const GATE_EVALUATORS = {
  NAND: (a, b) => ((a & b) ? 0 : 1),
  NOR: (a, b) => ((a | b) ? 0 : 1),
  AND: (a, b) => ((a & b) ? 1 : 0),
  OR: (a, b) => ((a | b) ? 1 : 0),
  XOR: (a, b) => ((a ^ b) ? 1 : 0),
  XNOR: (a, b) => ((a ^ b) ? 0 : 1),
  NOT: (a) => (a ? 0 : 1)
};

/**
 * Maps a placed DIP-14 IC and physical pin (1..14) to its breadboard strip node ID.
 */
export function getIcPinNode(ic, pinNumber) {
  if (pinNumber >= 1 && pinNumber <= 7) {
    const col = ic.startCol + (pinNumber - 1);
    return `BB${ic.boardIdx}_STRIP_BOT_C${col}`;
  }
  const col = ic.startCol + (14 - pinNumber);
  return `BB${ic.boardIdx}_STRIP_TOP_C${col}`;
}
