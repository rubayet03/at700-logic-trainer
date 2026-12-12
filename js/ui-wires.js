/* ============================================================================
 * AT-700 Jumper Wiring, Cubic Bézier SVG Overlay & Wire Deletion
 * ============================================================================ */

import { state, generateId } from './state.js';
import { pushSnapshot } from './history.js';
import { evaluateCircuit } from './engine.js';
import { registerSocketElement, highlightStrip } from './ui-breadboard.js';
import { setStatus } from './ui-panel.js';

/**
 * Cancels any half-completed wire connection.
 * Returns true if a pending wire was active and cancelled.
 */
export function cancelPendingWire() {
  if (!state.pendingSocketEl) return false;
  state.pendingSocketEl.classList.remove('pending-wire');
  state.pendingSocketEl = null;
  state.pendingNodeId = null;
  return true;
}

/**
 * Deletes an existing jumper wire by ID, pushing an undo snapshot first.
 */
export function deleteWire(wireId) {
  if (!state.wires.some(w => w.id === wireId)) return;
  pushSnapshot();
  state.wires = state.wires.filter(w => w.id !== wireId);
  renderWires();
  const result = evaluateCircuit();
  if (!result.shortCircuit) {
    setStatus('Jumper wire removed.');
  }
}

/**
 * Handles clicks on any panel socket or breadboard hole.
 */
export function handleTerminalClick(el) {
  const nodeId = el.dataset.node;

  if (state.probeMode) {
    state.probedNodeId = nodeId;
    state.probedLabel = el.title ? el.title.split('•')[0].trim() : nodeId;
    document.getElementById('probed-node-tag').textContent = state.probedLabel;
    evaluateCircuit();
    return;
  }

  if (!state.pendingSocketEl) {
    state.pendingSocketEl = el;
    state.pendingNodeId = nodeId;
    el.classList.add('pending-wire');
    setStatus(`Wiring from [${el.title || nodeId}] — click destination socket or breadboard hole.`);
    return;
  }

  if (state.pendingSocketEl === el) {
    cancelPendingWire();
    setStatus('Wire cancelled.');
    return;
  }

  pushSnapshot();
  state.wires.push({
    id: generateId('wire'),
    fromNode: state.pendingNodeId,
    toNode: nodeId,
    fromElId: state.pendingSocketEl.dataset.uid,
    toElId: el.dataset.uid,
    color: state.selectedWireColor
  });

  cancelPendingWire();
  renderWires();
  const result = evaluateCircuit();
  if (!result.shortCircuit) {
    setStatus('Jumper wire connected.');
  }
}

/**
 * Registers all panel sockets and breadboard holes for wiring & hover strip highlights.
 */
export function bindTerminalListeners({ onPlaceSelectedIc }) {
  document.querySelectorAll('.socket, .bb-hole').forEach(el => {
    registerSocketElement(el);

    el.addEventListener('click', (e) => {
      e.stopPropagation();

      if (state.selectedIcToPlace && el.classList.contains('bb-hole') && el.dataset.board !== undefined) {
        onPlaceSelectedIc(state.selectedIcToPlace, Number(el.dataset.board), Number(el.dataset.col));
        return;
      }

      handleTerminalClick(el);
    });

    if (el.classList.contains('bb-hole')) {
      el.addEventListener('mouseenter', () => highlightStrip(el.dataset.node, true));
      el.addEventListener('mouseleave', () => highlightStrip(el.dataset.node, false));
    }
  });
}

/**
 * Renders all active jumper wires as cubic Bézier curves in #wire-layer.
 */
export function renderWires() {
  const svg = document.getElementById('wire-layer');
  const faceplate = document.getElementById('faceplate');
  const fpRect = faceplate.getBoundingClientRect();
  svg.innerHTML = '';

  state.wires.forEach(w => {
    const elA = document.querySelector(`[data-uid="${w.fromElId}"]`);
    const elB = document.querySelector(`[data-uid="${w.toElId}"]`);
    if (!elA || !elB) return;

    const rA = elA.getBoundingClientRect();
    const rB = elB.getBoundingClientRect();

    const x1 = (rA.left + rA.width / 2) - fpRect.left;
    const y1 = (rA.top + rA.height / 2) - fpRect.top;
    const x2 = (rB.left + rB.width / 2) - fpRect.left;
    const y2 = (rB.top + rB.height / 2) - fpRect.top;

    const dist = Math.hypot(x2 - x1, y2 - y1);
    const arch = Math.min(55, Math.max(16, dist * 0.22));
    const cx1 = x1 + (x2 - x1) * 0.25;
    const cy1 = Math.min(y1, y2) - arch;
    const cx2 = x1 + (x2 - x1) * 0.75;
    const cy2 = Math.min(y1, y2) - arch;

    const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');

    const hitPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hitPath.setAttribute('d', d);
    hitPath.setAttribute('class', 'jumper-wire-hit');
    hitPath.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteWire(w.id);
    });

    const visPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    visPath.setAttribute('d', d);
    visPath.setAttribute('stroke', w.color);
    visPath.setAttribute('class', 'jumper-wire-vis');

    const cap1 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    cap1.setAttribute('cx', x1);
    cap1.setAttribute('cy', y1);
    cap1.setAttribute('r', '3.2');
    cap1.setAttribute('fill', '#e4e4e7');
    cap1.setAttribute('stroke', '#18181b');
    cap1.setAttribute('stroke-width', '1');

    const cap2 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    cap2.setAttribute('cx', x2);
    cap2.setAttribute('cy', y2);
    cap2.setAttribute('r', '3.2');
    cap2.setAttribute('fill', '#e4e4e7');
    cap2.setAttribute('stroke', '#18181b');
    cap2.setAttribute('stroke-width', '1');

    g.appendChild(hitPath);
    g.appendChild(visPath);
    g.appendChild(cap1);
    g.appendChild(cap2);
    svg.appendChild(g);
  });
}
