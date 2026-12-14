/* ============================================================================
 * AT-700 Jumper Wiring, Quadratic Bézier SVG Overlay, Selection & Bend Handles
 * ============================================================================ */

import { state, generateId } from './state.js';
import { pushSnapshot, captureCircuitSnapshot } from './history.js';
import { evaluateCircuit } from './engine.js';
import { scheduleAutosave } from './storage.js';
import {
  registerSocketElement,
  highlightStrip,
  getCachedFaceplateRect,
  getTerminalByUid
} from './ui-breadboard.js';
import { setStatus } from './ui-panel.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HIT_ENDPOINT_INSET_PX = 11;
const BEND_DRAG_THRESHOLD_PX = 3;
const CURVE_ARC_STEPS = 32;

let ignoreNextBoardClick = false;
let activeEndpointDrag = null;
let hadWireFaultClasses = false;

function suppressNextDocumentClick() {
  ignoreNextBoardClick = true;
  requestAnimationFrame(() => {
    ignoreNextBoardClick = false;
  });
}

/**
 * Returns true once if a trailing document click immediately following a wire bend
 * drag should be ignored so the wire remains selected.
 */
export function consumeIgnoredBoardClick() {
  if (!ignoreNextBoardClick) return false;
  ignoreNextBoardClick = false;
  return true;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function syncRoutingLayerState() {
  const svg = document.getElementById('wire-layer');
  if (svg) {
    svg.classList.toggle('is-routing', Boolean(state.pendingSocketEl));
  }
}

function syncWireSelectionClasses() {
  document.querySelectorAll('#wire-layer .wire-group').forEach(g => {
    g.classList.toggle('is-selected', g.dataset.wireId === state.selectedWireId);
  });
}

/**
 * Applies fault error/warning classes and hover/click isolation dimming
 * onto all rendered jumper wires without rebuilding the SVG DOM.
 */
export function syncWireFaultVisuals() {
  const svg = document.getElementById('wire-layer');
  if (!svg) return;

  const faults = state.faults || [];
  if (faults.length === 0 && !state.focusedFaultId && !hadWireFaultClasses) {
    return;
  }

  const errorWireIds = new Set();
  const warningWireIds = new Set();
  const focusedWireIds = new Set();

  const activeFocusedFault = state.focusedFaultId
    ? faults.find(f => f.id === state.focusedFaultId) || null
    : null;

  for (const f of faults) {
    const targetSet = f.severity === 'error' ? errorWireIds : warningWireIds;
    for (const wId of f.wireIds || []) {
      targetSet.add(wId);
    }
    if (activeFocusedFault && f.id === activeFocusedFault.id) {
      for (const wId of f.wireIds || []) {
        focusedWireIds.add(wId);
      }
    }
  }

  svg.classList.toggle('has-focused-fault', Boolean(activeFocusedFault));

  svg.querySelectorAll('.wire-group').forEach(g => {
    const wId = g.dataset.wireId;
    const isErr = errorWireIds.has(wId);
    const isWarn = !isErr && warningWireIds.has(wId);
    g.classList.toggle('wire-fault-error', isErr);
    g.classList.toggle('wire-fault-warning', isWarn);
    g.classList.toggle('is-fault-focused', Boolean(activeFocusedFault && focusedWireIds.has(wId)));
  });

  hadWireFaultClasses = faults.length > 0 || Boolean(activeFocusedFault);
}

/**
 * Selects a jumper wire by ID and updates visual highlight classes.
 */
export function selectWire(wireId) {
  state.selectedWireId = wireId;
  syncWireSelectionClasses();
}

/**
 * Clears the active wire selection. Returns true if a wire was selected.
 */
export function clearSelectedWire() {
  if (!state.selectedWireId) return false;
  state.selectedWireId = null;
  syncWireSelectionClasses();
  return true;
}

/**
 * Cancels any half-completed wire connection.
 * Returns true if a pending wire was active and cancelled.
 */
export function cancelPendingWire() {
  if (!state.pendingSocketEl) return false;
  state.pendingSocketEl.classList.remove('pending-wire');
  state.pendingSocketEl = null;
  state.pendingNodeId = null;
  syncRoutingLayerState();
  return true;
}

/**
 * Deletes an existing jumper wire by ID, pushing an undo snapshot first.
 */
export function deleteWire(wireId) {
  if (!state.wires.some(w => w.id === wireId)) return;
  pushSnapshot();
  state.wires = state.wires.filter(w => w.id !== wireId);
  if (state.selectedWireId === wireId) {
    state.selectedWireId = null;
  }
  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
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
    clearSelectedWire();
    state.pendingSocketEl = el;
    state.pendingNodeId = nodeId;
    el.classList.add('pending-wire');
    syncRoutingLayerState();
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
    color: state.selectedWireColor,
    bend: { dx: 0, dy: 0 }
  });

  cancelPendingWire();
  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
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

function evalQuadPoint(t, x1, y1, cx, cy, x2, y2) {
  const u = 1 - t;
  return {
    x: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y: u * u * y1 + 2 * u * t * cy + t * t * y2
  };
}

function findTAtArcLength(cumLen, targetLen) {
  const steps = cumLen.length - 1;
  if (targetLen <= 0) return 0;
  if (targetLen >= cumLen[steps]) return 1;

  for (let i = 1; i <= steps; i++) {
    if (cumLen[i] >= targetLen) {
      const segLen = cumLen[i] - cumLen[i - 1];
      const frac = segLen > 0 ? (targetLen - cumLen[i - 1]) / segLen : 0;
      return (i - 1 + frac) / steps;
    }
  }
  return 1;
}

/**
 * Trims a Quadratic Bézier path inward from both endpoints by insetPx so the
 * invisible hit target never steals clicks from underlying pins or adjacent holes.
 */
function computeTrimmedQuadPath(x1, y1, cx, cy, x2, y2, insetPx) {
  const cumLen = new Array(CURVE_ARC_STEPS + 1);
  cumLen[0] = 0;
  let prev = { x: x1, y: y1 };

  for (let i = 1; i <= CURVE_ARC_STEPS; i++) {
    const pt = evalQuadPoint(i / CURVE_ARC_STEPS, x1, y1, cx, cy, x2, y2);
    cumLen[i] = cumLen[i - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }

  const totalLen = cumLen[CURVE_ARC_STEPS];
  if (totalLen <= 6) {
    return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
  }

  const trim = Math.min(insetPx, Math.max(0, (totalLen - 6) / 2));
  const tStart = findTAtArcLength(cumLen, trim);
  const tEnd = findTAtArcLength(cumLen, totalLen - trim);

  const pStart = evalQuadPoint(tStart, x1, y1, cx, cy, x2, y2);
  const pEnd = evalQuadPoint(tEnd, x1, y1, cx, cy, x2, y2);

  // Polar-form blossom b(tStart, tEnd) yields the exact sub-curve control point
  const u0 = 1 - tStart;
  const u1 = 1 - tEnd;
  const qcx = u0 * u1 * x1 + (u0 * tEnd + tStart * u1) * cx + tStart * tEnd * x2;
  const qcy = u0 * u1 * y1 + (u0 * tEnd + tStart * u1) * cy + tStart * tEnd * y2;

  return `M ${pStart.x} ${pStart.y} Q ${qcx} ${qcy} ${pEnd.x} ${pEnd.y}`;
}

function computeWireGeometry(x1, y1, x2, y2, bend) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const arch = Math.min(55, Math.max(16, dist * 0.22));

  // Slight horizontal bow on nearly-vertical spans keeps the arc legible instead of folding over itself
  const c0x = (Math.abs(dx) < 8 && Math.abs(dy) > 16)
    ? (x1 + x2) / 2 + 14
    : (x1 + x2) / 2;
  const c0y = (y1 + y2) / 2 - arch * 1.4;

  // Scaling bend by 2 at the control point shifts the t=0.5 curve midpoint 1:1 with the handle
  const bendDx = bend?.dx || 0;
  const bendDy = bend?.dy || 0;
  const cx = c0x + 2 * bendDx;
  const cy = c0y + 2 * bendDy;

  const visD = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
  const hitD = computeTrimmedQuadPath(x1, y1, cx, cy, x2, y2, HIT_ENDPOINT_INSET_PX);
  const mid = evalQuadPoint(0.5, x1, y1, cx, cy, x2, y2);

  return { visD, hitD, mx: mid.x, my: mid.y };
}

function applyWireGeometryToDom(geom, hitPath, shadowPath, visPath, faultPath, handleHit, handleVis) {
  hitPath.setAttribute('d', geom.hitD);
  if (shadowPath) shadowPath.setAttribute('d', geom.visD);
  visPath.setAttribute('d', geom.visD);
  if (faultPath) faultPath.setAttribute('d', geom.visD);
  handleHit.setAttribute('cx', geom.mx);
  handleHit.setAttribute('cy', geom.my);
  handleVis.setAttribute('cx', geom.mx);
  handleVis.setAttribute('cy', geom.my);
}

function getElementCenterInFaceplate(el, fpRect) {
  const r = el.getBoundingClientRect();
  return {
    x: (r.left + r.width / 2) - fpRect.left,
    y: (r.top + r.height / 2) - fpRect.top
  };
}

function clearEndpointDropHighlight() {
  if (!activeEndpointDrag) return;
  if (activeEndpointDrag.hoveredNodeId) {
    highlightStrip(activeEndpointDrag.hoveredNodeId, false);
    activeEndpointDrag.hoveredNodeId = null;
  }
  if (activeEndpointDrag.hoveredTargetEl) {
    activeEndpointDrag.hoveredTargetEl.classList.remove('wire-drop-target');
    activeEndpointDrag.hoveredTargetEl = null;
  }
}

function setEndpointDropHighlight(targetEl) {
  if (!activeEndpointDrag || activeEndpointDrag.hoveredTargetEl === targetEl) return;
  clearEndpointDropHighlight();
  if (!targetEl) return;
  activeEndpointDrag.hoveredTargetEl = targetEl;
  targetEl.classList.add('wire-drop-target');
  if (targetEl.classList.contains('bb-hole') && targetEl.dataset.node) {
    activeEndpointDrag.hoveredNodeId = targetEl.dataset.node;
    highlightStrip(targetEl.dataset.node, true);
  }
}

function isValidEndpointDropTarget(targetEl, drag) {
  if (!targetEl || !targetEl.dataset.node || !targetEl.dataset.uid) return false;
  const targetHoleId = targetEl.dataset.uid;
  return targetHoleId !== drag.fixedElId && targetHoleId !== drag.origElId;
}

function applyWireDomCoordinates(domRefs, x1, y1, x2, y2, bend) {
  const geom = computeWireGeometry(x1, y1, x2, y2, bend);
  applyWireGeometryToDom(
    geom,
    domRefs.hitPath,
    domRefs.shadowPath,
    domRefs.visPath,
    domRefs.faultPath,
    domRefs.bendHandleHit,
    domRefs.bendHandleVis
  );
  domRefs.cap1.setAttribute('cx', x1);
  domRefs.cap1.setAttribute('cy', y1);
  domRefs.cap2.setAttribute('cx', x2);
  domRefs.cap2.setAttribute('cy', y2);
  domRefs.fromHandleHit.setAttribute('cx', x1);
  domRefs.fromHandleHit.setAttribute('cy', y1);
  domRefs.fromHandleVis.setAttribute('cx', x1);
  domRefs.fromHandleVis.setAttribute('cy', y1);
  domRefs.toHandleHit.setAttribute('cx', x2);
  domRefs.toHandleHit.setAttribute('cy', y2);
  domRefs.toHandleVis.setAttribute('cx', x2);
  domRefs.toHandleVis.setAttribute('cy', y2);
}

function createEndpointHandle(x, y, color, endpointKey) {
  const wrap = createSvgEl('g', {
    class: 'wire-endpoint-handle-wrap',
    'data-endpoint': endpointKey
  });
  const hit = createSvgEl('circle', {
    cx: x,
    cy: y,
    r: 9,
    class: 'wire-endpoint-handle-hit'
  });
  const vis = createSvgEl('circle', {
    cx: x,
    cy: y,
    r: 5,
    fill: color,
    class: 'wire-endpoint-handle'
  });
  wrap.appendChild(hit);
  wrap.appendChild(vis);
  return { wrap, hit, vis };
}

function cleanupEndpointDrag(restoreGeometry = false) {
  if (!activeEndpointDrag) return;
  const drag = activeEndpointDrag;
  if (drag.rafId) {
    cancelAnimationFrame(drag.rafId);
    drag.rafId = 0;
  }
  window.removeEventListener('pointermove', handleEndpointPointerMove);
  window.removeEventListener('pointerup', handleEndpointPointerUp);
  window.removeEventListener('pointercancel', handleEndpointPointerCancel);

  clearEndpointDropHighlight();

  const svg = document.getElementById('wire-layer');
  if (svg) svg.classList.remove('is-dragging-wire');
  drag.domRefs.group.classList.remove('is-active-drag');
  drag.grabbedVis.classList.remove('is-grabbed', 'is-invalid-drop');

  if (restoreGeometry) {
    applyWireDomCoordinates(
      drag.domRefs,
      drag.origX1,
      drag.origY1,
      drag.origX2,
      drag.origY2,
      drag.origBend
    );
  }
  activeEndpointDrag = null;
}

/**
 * Cancels any active wire endpoint drag and snaps the wire back without recording history.
 * Returns true if an endpoint drag was active and cancelled.
 */
export function cancelEndpointDrag() {
  if (!activeEndpointDrag) return false;
  cleanupEndpointDrag(true);
  return true;
}

function flushEndpointDragFrame() {
  const drag = activeEndpointDrag;
  if (!drag) return;
  drag.rafId = 0;

  const fpRect = getCachedFaceplateRect();
  if (!fpRect) return;
  if (fpRect !== drag.fpRect) {
    drag.fpRect = fpRect;
    drag.targetCenterCache.clear();
  }

  const hitEl = document.elementFromPoint(drag.latestClientX, drag.latestClientY);
  const targetEl = hitEl ? hitEl.closest('.bb-hole, .socket') : null;

  let tipX;
  let tipY;
  if (isValidEndpointDropTarget(targetEl, drag)) {
    drag.grabbedVis.classList.remove('is-invalid-drop');
    setEndpointDropHighlight(targetEl);
    let center = drag.targetCenterCache.get(targetEl);
    if (!center) {
      center = getElementCenterInFaceplate(targetEl, fpRect);
      drag.targetCenterCache.set(targetEl, center);
    }
    tipX = center.x;
    tipY = center.y;
  } else {
    clearEndpointDropHighlight();
    const isOverSameOriginal = Boolean(targetEl && targetEl.dataset.uid === drag.origElId);
    drag.grabbedVis.classList.toggle('is-invalid-drop', !isOverSameOriginal);
    tipX = drag.latestClientX - fpRect.left;
    tipY = drag.latestClientY - fpRect.top;
  }

  const zeroBend = { dx: 0, dy: 0 };
  if (drag.endpointKey === 'from') {
    applyWireDomCoordinates(drag.domRefs, tipX, tipY, drag.fixedX, drag.fixedY, zeroBend);
  } else {
    applyWireDomCoordinates(drag.domRefs, drag.fixedX, drag.fixedY, tipX, tipY, zeroBend);
  }
}

function handleEndpointPointerMove(e) {
  const drag = activeEndpointDrag;
  if (!drag || e.pointerId !== drag.pointerId) return;

  if (!drag.movedPastThreshold) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < BEND_DRAG_THRESHOLD_PX) {
      return;
    }
    drag.movedPastThreshold = true;
  }

  drag.latestClientX = e.clientX;
  drag.latestClientY = e.clientY;
  if (!drag.rafId) {
    drag.rafId = requestAnimationFrame(flushEndpointDragFrame);
  }
}

function handleEndpointPointerUp(e) {
  const drag = activeEndpointDrag;
  if (!drag || e.pointerId !== drag.pointerId) return;

  suppressNextDocumentClick();

  const hitEl = document.elementFromPoint(e.clientX, e.clientY);
  const targetEl = hitEl ? hitEl.closest('.bb-hole, .socket') : null;

  if (!drag.movedPastThreshold || !isValidEndpointDropTarget(targetEl, drag)) {
    const didMove = drag.movedPastThreshold;
    cleanupEndpointDrag(true);
    if (didMove) {
      setStatus('Wire endpoint returned to original pin.');
    }
    return;
  }

  const { wireObj, endpointKey, preDragSnapshot } = drag;
  const newNode = targetEl.dataset.node;
  const newElId = targetEl.dataset.uid;
  const targetLabel = targetEl.title ? targetEl.title.split('•')[0].trim() : newNode;

  cleanupEndpointDrag(false);
  pushSnapshot(preDragSnapshot);

  if (endpointKey === 'from') {
    wireObj.fromNode = newNode;
    wireObj.fromElId = newElId;
  } else {
    wireObj.toNode = newNode;
    wireObj.toElId = newElId;
  }
  wireObj.bend = { dx: 0, dy: 0 };

  renderWires();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus(`Moved wire endpoint to [${targetLabel}].`);
  }
}

function handleEndpointPointerCancel(e) {
  const drag = activeEndpointDrag;
  if (!drag || e.pointerId !== drag.pointerId) return;
  cleanupEndpointDrag(true);
}

/**
 * Renders all active jumper wires as Quadratic Bézier curves in #wire-layer.
 */
export function renderWires() {
  cancelEndpointDrag();

  const svg = document.getElementById('wire-layer');
  const fpRect = getCachedFaceplateRect();
  if (!svg || !fpRect) return;
  svg.textContent = '';
  hadWireFaultClasses = false;
  syncRoutingLayerState();

  const centerCache = new Map();
  const getCachedCenter = (uid) => {
    let center = centerCache.get(uid);
    if (center) return center;
    const el = getTerminalByUid(uid);
    if (!el) return null;
    center = getElementCenterInFaceplate(el, fpRect);
    centerCache.set(uid, center);
    return center;
  };

  const frag = document.createDocumentFragment();

  state.wires.forEach(w => {
    const p1 = getCachedCenter(w.fromElId);
    const p2 = getCachedCenter(w.toElId);
    if (!p1 || !p2) return;
    const x1 = p1.x;
    const y1 = p1.y;
    const x2 = p2.x;
    const y2 = p2.y;

    const geom = computeWireGeometry(x1, y1, x2, y2, w.bend);

    const g = createSvgEl('g', {
      class: `wire-group${w.id === state.selectedWireId ? ' is-selected' : ''}`,
      'data-wire-id': w.id
    });

    const hitPath = createSvgEl('path', {
      d: geom.hitD,
      class: 'jumper-wire-hit'
    });

    const shadowPath = createSvgEl('path', {
      d: geom.visD,
      class: 'jumper-wire-shadow'
    });

    const visPath = createSvgEl('path', {
      d: geom.visD,
      stroke: w.color,
      class: 'jumper-wire-vis'
    });

    const faultPath = createSvgEl('path', {
      d: geom.visD,
      class: 'jumper-wire-fault'
    });

    const cap1 = createSvgEl('circle', {
      cx: x1,
      cy: y1,
      r: 3.2,
      fill: '#e4e4e7',
      stroke: '#18181b',
      'stroke-width': 1,
      class: 'jumper-wire-cap'
    });

    const cap2 = createSvgEl('circle', {
      cx: x2,
      cy: y2,
      r: 3.2,
      fill: '#e4e4e7',
      stroke: '#18181b',
      'stroke-width': 1,
      class: 'jumper-wire-cap'
    });

    const fromHandle = createEndpointHandle(x1, y1, w.color, 'from');
    const toHandle = createEndpointHandle(x2, y2, w.color, 'to');

    const handleWrap = createSvgEl('g', {
      class: 'wire-bend-handle-wrap'
    });

    const handleHit = createSvgEl('circle', {
      cx: geom.mx,
      cy: geom.my,
      r: 9,
      class: 'wire-bend-handle-hit'
    });

    const handleVis = createSvgEl('circle', {
      cx: geom.mx,
      cy: geom.my,
      r: 5.5,
      fill: w.color,
      class: 'wire-bend-handle'
    });

    handleWrap.appendChild(handleHit);
    handleWrap.appendChild(handleVis);

    const domRefs = {
      group: g,
      hitPath,
      shadowPath,
      visPath,
      faultPath,
      cap1,
      cap2,
      fromHandleHit: fromHandle.hit,
      fromHandleVis: fromHandle.vis,
      toHandleHit: toHandle.hit,
      toHandleVis: toHandle.vis,
      bendHandleHit: handleHit,
      bendHandleVis: handleVis
    };

    const bindEndpointHandle = (handle, endpointKey) => {
      handle.wrap.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      handle.wrap.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || state.pendingSocketEl || state.probeMode) return;
        e.preventDefault();
        e.stopPropagation();

        cancelEndpointDrag();
        selectWire(w.id);

        const isFrom = endpointKey === 'from';
        svg.classList.add('is-dragging-wire');
        g.classList.add('is-active-drag');
        handle.vis.classList.add('is-grabbed');

        activeEndpointDrag = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          latestClientX: e.clientX,
          latestClientY: e.clientY,
          rafId: 0,
          movedPastThreshold: false,
          wireObj: w,
          endpointKey,
          origElId: isFrom ? w.fromElId : w.toElId,
          fixedElId: isFrom ? w.toElId : w.fromElId,
          fixedX: isFrom ? x2 : x1,
          fixedY: isFrom ? y2 : y1,
          origX1: x1,
          origY1: y1,
          origX2: x2,
          origY2: y2,
          origBend: w.bend ? { dx: w.bend.dx, dy: w.bend.dy } : { dx: 0, dy: 0 },
          preDragSnapshot: captureCircuitSnapshot(),
          domRefs,
          grabbedVis: handle.vis,
          fpRect: getCachedFaceplateRect(),
          targetCenterCache: new Map(),
          hoveredTargetEl: null,
          hoveredNodeId: null
        };

        window.addEventListener('pointermove', handleEndpointPointerMove);
        window.addEventListener('pointerup', handleEndpointPointerUp);
        window.addEventListener('pointercancel', handleEndpointPointerCancel);
      });
    };

    bindEndpointHandle(fromHandle, 'from');
    bindEndpointHandle(toHandle, 'to');

    // Right-click anywhere on the wire (path or handle) deletes it immediately
    g.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteWire(w.id);
    });

    // Left-click on the wire body selects it
    hitPath.addEventListener('click', (e) => {
      e.stopPropagation();
      selectWire(w.id);
    });

    handleWrap.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    handleWrap.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const curBend = w.bend || { dx: 0, dy: 0 };
      if (curBend.dx === 0 && curBend.dy === 0) return;

      pushSnapshot();
      w.bend = { dx: 0, dy: 0 };
      const resetGeom = computeWireGeometry(x1, y1, x2, y2, w.bend);
      applyWireGeometryToDom(resetGeom, hitPath, shadowPath, visPath, faultPath, handleHit, handleVis);
      scheduleAutosave(state);
      setStatus('Wire bend reset.');
    });

    let activeDrag = null;

    const flushBendFrame = () => {
      if (!activeDrag) return;
      activeDrag.rafId = 0;
      const deltaX = activeDrag.latestClientX - activeDrag.startX;
      const deltaY = activeDrag.latestClientY - activeDrag.startY;
      w.bend = {
        dx: activeDrag.startBendDx + deltaX,
        dy: activeDrag.startBendDy + deltaY
      };
      const updatedGeom = computeWireGeometry(x1, y1, x2, y2, w.bend);
      applyWireGeometryToDom(updatedGeom, hitPath, shadowPath, visPath, faultPath, handleHit, handleVis);
    };

    handleWrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      selectWire(w.id);
      g.classList.add('is-bending');
      handleWrap.setPointerCapture(e.pointerId);

      activeDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        latestClientX: e.clientX,
        latestClientY: e.clientY,
        rafId: 0,
        startBendDx: w.bend?.dx || 0,
        startBendDy: w.bend?.dy || 0,
        preDragSnapshot: captureCircuitSnapshot(),
        movedPastThreshold: false
      };
    });

    handleWrap.addEventListener('pointermove', (e) => {
      if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;

      const deltaX = e.clientX - activeDrag.startX;
      const deltaY = e.clientY - activeDrag.startY;
      if (!activeDrag.movedPastThreshold) {
        if (Math.hypot(deltaX, deltaY) < BEND_DRAG_THRESHOLD_PX) return;
        activeDrag.movedPastThreshold = true;
      }

      activeDrag.latestClientX = e.clientX;
      activeDrag.latestClientY = e.clientY;
      if (!activeDrag.rafId) {
        activeDrag.rafId = requestAnimationFrame(flushBendFrame);
      }
    });

    handleWrap.addEventListener('pointerup', (e) => {
      if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
      if (activeDrag.rafId) {
        cancelAnimationFrame(activeDrag.rafId);
        activeDrag.rafId = 0;
      }
      if (handleWrap.hasPointerCapture(e.pointerId)) {
        handleWrap.releasePointerCapture(e.pointerId);
      }
      g.classList.remove('is-bending');

      if (activeDrag.movedPastThreshold) {
        activeDrag.latestClientX = e.clientX;
        activeDrag.latestClientY = e.clientY;
        flushBendFrame();
        pushSnapshot(activeDrag.preDragSnapshot);
        suppressNextDocumentClick();
        scheduleAutosave(state);
        setStatus('Wire bend adjusted.');
      }
      activeDrag = null;
    });

    handleWrap.addEventListener('pointercancel', (e) => {
      if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
      if (activeDrag.rafId) {
        cancelAnimationFrame(activeDrag.rafId);
        activeDrag.rafId = 0;
      }
      if (handleWrap.hasPointerCapture(e.pointerId)) {
        handleWrap.releasePointerCapture(e.pointerId);
      }
      g.classList.remove('is-bending');

      w.bend = { dx: activeDrag.startBendDx, dy: activeDrag.startBendDy };
      const restoredGeom = computeWireGeometry(x1, y1, x2, y2, w.bend);
      applyWireGeometryToDom(restoredGeom, hitPath, shadowPath, visPath, faultPath, handleHit, handleVis);
      activeDrag = null;
    });

    g.appendChild(hitPath);
    g.appendChild(shadowPath);
    g.appendChild(visPath);
    g.appendChild(faultPath);
    g.appendChild(cap1);
    g.appendChild(cap2);
    g.appendChild(fromHandle.wrap);
    g.appendChild(toHandle.wrap);
    g.appendChild(handleWrap);
    frag.appendChild(g);
  });

  svg.appendChild(frag);
  syncWireFaultVisuals();
}
