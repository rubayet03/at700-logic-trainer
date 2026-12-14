/* ============================================================================
 * AT-700 Dual 830-Point Breadboard Grid & DIP-14 IC Figure Renderer
 * ============================================================================ */

import { state, NUM_COLS, IC_SPAN_COLS, socketRegistry } from './state.js';
import { IC_LIBRARY } from './ic-library.js';

let uidAutoCounter = 0;
let tooltipEl = null;
let hoveredIcId = null;

const uidElementMap = new Map();
const firstElementByNode = new Map();
const holesByNode = new Map();
const terminalHoleByKey = new Map();
const icElementById = new Map();
const legElementByKey = new Map();
const activeFaultHoleEls = new Set();
const activeFaultLegEls = new Set();
let hasFaultBadges = false;

let cachedFaceplateRect = null;
let cachedBoardMetrics = null;
let geometryListenersBound = false;

export function invalidateGeometryCache() {
  cachedFaceplateRect = null;
  cachedBoardMetrics = null;
}

function ensureGeometryInvalidationListeners() {
  if (geometryListenersBound) return;
  geometryListenersBound = true;
  window.addEventListener('resize', invalidateGeometryCache, { passive: true });
  window.addEventListener('scroll', invalidateGeometryCache, { capture: true, passive: true });
}

export function getCachedFaceplateRect() {
  ensureGeometryInvalidationListeners();
  if (!cachedFaceplateRect) {
    const faceplate = document.getElementById('faceplate');
    if (faceplate) {
      cachedFaceplateRect = faceplate.getBoundingClientRect();
    }
  }
  return cachedFaceplateRect;
}

export function getTerminalByUid(uid) {
  return uidElementMap.get(uid) || document.querySelector(`[data-uid="${uid}"]`);
}

/**
 * Registers a DOM terminal (.socket or .bb-hole) in socketRegistry if needed.
 */
export function registerSocketElement(el) {
  if (!el.dataset.uid) {
    el.dataset.uid = `sock_${++uidAutoCounter}`;
  }
  uidElementMap.set(el.dataset.uid, el);
  if (el.dataset.node && !firstElementByNode.has(el.dataset.node)) {
    firstElementByNode.set(el.dataset.node, el);
  }
  socketRegistry.set(el.dataset.uid, el.dataset.node);
}

/**
 * Highlights all breadboard holes sharing the same internal metal clip.
 */
export function highlightStrip(nodeId, active) {
  const holes = holesByNode.get(nodeId);
  if (holes) {
    for (let i = 0; i < holes.length; i++) {
      holes[i].classList.toggle('strip-highlight', active);
    }
    return;
  }
  document.querySelectorAll(`.bb-hole[data-node="${nodeId}"]`).forEach(h => {
    h.classList.toggle('strip-highlight', active);
  });
}

function createPowerRailRow(boardIdx, pos) {
  const wrap = document.createElement('div');
  wrap.className = `bb-rail-wrap ${pos === 'BOT' ? 'bb-rail-wrap-bot' : ''}`;

  ['+', '-'].forEach(polarity => {
    const line = document.createElement('div');
    line.className = 'bb-rail-line';

    const sign = document.createElement('span');
    sign.className = `bb-rail-sign ${polarity === '+' ? 'bb-rail-sign-pos' : 'bb-rail-sign-neg'}`;
    sign.textContent = polarity;
    line.appendChild(sign);

    const holesGrid = document.createElement('div');
    holesGrid.className = 'bb-holes-grid';
    holesGrid.style.gridTemplateColumns = `repeat(${NUM_COLS}, minmax(0, 1fr))`;

    for (let c = 1; c <= NUM_COLS; c++) {
      const half = c <= 25 ? 'L' : 'R';
      const nodeId = `BB${boardIdx}_RAIL_${pos}_${polarity}_${half}`;

      const cell = document.createElement('div');
      cell.className = 'bb-hole-cell';
      if (c % 5 === 1 && c !== 1) cell.classList.add('bb-rail-gap');

      const hole = document.createElement('div');
      hole.className = 'bb-hole';
      hole.dataset.node = nodeId;
      hole.title = `Board ${boardIdx === 0 ? 'A' : 'B'} ${pos} (${polarity}) Rail [${half === 'L' ? 'Cols 1-25' : 'Cols 26-50'}]`;
      let list = holesByNode.get(nodeId);
      if (!list) {
        list = [];
        holesByNode.set(nodeId, list);
      }
      list.push(hole);
      cell.appendChild(hole);
      holesGrid.appendChild(cell);
    }

    line.appendChild(holesGrid);
    wrap.appendChild(line);
  });

  return wrap;
}

function createTerminalRow(boardIdx, rowLetter) {
  const rowWrap = document.createElement('div');
  rowWrap.className = 'bb-terminal-row';

  const leftLbl = document.createElement('span');
  leftLbl.className = 'bb-row-label bb-row-label-left';
  leftLbl.textContent = rowLetter;
  rowWrap.appendChild(leftLbl);

  const grid = document.createElement('div');
  grid.className = 'bb-holes-grid';
  grid.style.gridTemplateColumns = `repeat(${NUM_COLS}, minmax(0, 1fr))`;

  const stripGroup = ['A', 'B', 'C', 'D', 'E'].includes(rowLetter) ? 'BOT' : 'TOP';

  for (let c = 1; c <= NUM_COLS; c++) {
    const nodeId = `BB${boardIdx}_STRIP_${stripGroup}_C${c}`;

    const cell = document.createElement('div');
    cell.className = 'bb-hole-cell';

    const hole = document.createElement('div');
    hole.className = 'bb-hole';
    hole.dataset.node = nodeId;
    hole.dataset.board = String(boardIdx);
    hole.dataset.row = rowLetter;
    hole.dataset.col = String(c);
    hole.title = `Board ${boardIdx === 0 ? 'A' : 'B'} • Row ${rowLetter}, Col ${c}`;
    let list = holesByNode.get(nodeId);
    if (!list) {
      list = [];
      holesByNode.set(nodeId, list);
    }
    list.push(hole);
    terminalHoleByKey.set(`${boardIdx}:${rowLetter}:${c}`, hole);

    cell.appendChild(hole);
    grid.appendChild(cell);
  }

  rowWrap.appendChild(grid);

  const rightLbl = document.createElement('span');
  rightLbl.className = 'bb-row-label';
  rightLbl.textContent = rowLetter;
  rowWrap.appendChild(rightLbl);

  return rowWrap;
}

/**
 * Builds Board A (0) and Board B (1) inside #breadboards-wrapper.
 */
export function initBreadboards() {
  const bbWrapper = document.getElementById('breadboards-wrapper');
  bbWrapper.innerHTML = '';
  holesByNode.clear();
  terminalHoleByKey.clear();
  invalidateGeometryCache();

  for (let b = 0; b < 2; b++) {
    const boardEl = document.createElement('div');
    boardEl.id = `breadboard-${b}`;
    boardEl.dataset.board = String(b);
    boardEl.className = 'breadboard-plate';

    boardEl.appendChild(createPowerRailRow(b, 'TOP'));

    const numHeader = document.createElement('div');
    numHeader.className = 'bb-col-numbers';
    numHeader.style.gridTemplateColumns = `repeat(${NUM_COLS}, minmax(0, 1fr))`;
    for (let c = 1; c <= NUM_COLS; c++) {
      const lbl = document.createElement('div');
      lbl.className = 'bb-col-num';
      lbl.textContent = (c === 1 || c % 5 === 0) ? String(c) : '';
      numHeader.appendChild(lbl);
    }
    boardEl.appendChild(numHeader);

    ['J', 'I', 'H', 'G', 'F'].forEach(rowLetter => {
      boardEl.appendChild(createTerminalRow(b, rowLetter));
    });

    const trench = document.createElement('div');
    trench.className = 'bb-trench';
    trench.dataset.board = String(b);
    trench.innerHTML = `<span class="bb-trench-label">BOARD ${b === 0 ? 'A' : 'B'} &bull; DIP IC TRENCH (DRAG OR CLICK TO PLACE 74xx IC)</span><span class="bb-trench-pin1">PIN 1 &darr;</span>`;
    boardEl.appendChild(trench);

    ['E', 'D', 'C', 'B', 'A'].forEach(rowLetter => {
      boardEl.appendChild(createTerminalRow(b, rowLetter));
    });

    boardEl.appendChild(createPowerRailRow(b, 'BOT'));
    bbWrapper.appendChild(boardEl);
  }
}

/**
 * Builds and caches viewport metrics for all 50 columns of Board A and Board B
 * in a single read pass; invalidated automatically on resize or scroll.
 */
export function ensureBoardMetrics() {
  ensureGeometryInvalidationListeners();
  if (cachedBoardMetrics) return cachedBoardMetrics;

  const boards = [];
  for (let b = 0; b < 2; b++) {
    const rowJ = terminalHoleByKey.get(`${b}:J:1`);
    const rowA = terminalHoleByKey.get(`${b}:A:1`);
    const f1 = terminalHoleByKey.get(`${b}:F:1`);
    const e1 = terminalHoleByKey.get(`${b}:E:1`);
    const f50 = terminalHoleByKey.get(`${b}:F:${NUM_COLS}`);
    if (!rowJ || !rowA || !f1 || !e1 || !f50) {
      boards.push(null);
      continue;
    }

    const jRect = rowJ.getBoundingClientRect();
    const aRect = rowA.getBoundingClientRect();
    const f1Rect = f1.getBoundingClientRect();
    const e1Rect = e1.getBoundingClientRect();
    const f50Rect = f50.getBoundingClientRect();

    const colCenters = new Array(NUM_COLS);
    const colLefts = new Array(NUM_COLS);
    const colRights = new Array(NUM_COLS);

    for (let c = 1; c <= NUM_COLS; c++) {
      const fHole = terminalHoleByKey.get(`${b}:F:${c}`);
      const eHole = terminalHoleByKey.get(`${b}:E:${c}`);
      const fr = fHole ? fHole.getBoundingClientRect() : f1Rect;
      const er = eHole ? eHole.getBoundingClientRect() : fr;
      colLefts[c - 1] = fr.left;
      colCenters[c - 1] = fr.left + fr.width / 2;
      colRights[c - 1] = er.right;
    }

    boards.push({
      zoneTop: jRect.top - 10,
      zoneBottom: aRect.bottom + 10,
      zoneLeft: f1Rect.left - 24,
      zoneRight: f50Rect.right + 24,
      rowFBottom: f1Rect.bottom,
      rowETop: e1Rect.top,
      height: Math.max(18, (e1Rect.top - f1Rect.bottom) - 2),
      colCenters,
      colLefts,
      colRights
    });
  }

  cachedBoardMetrics = boards;
  return cachedBoardMetrics;
}

/**
 * Computes viewport bounding coordinates for a 7-column DIP-14 slot.
 */
export function getSlotGeometry(boardIdx, startCol) {
  const boards = ensureBoardMetrics();
  const board = boards[boardIdx];
  if (!board) return null;

  const startIdx = startCol - 1;
  const endIdx = startCol + IC_SPAN_COLS - 2;
  if (startIdx < 0 || endIdx >= NUM_COLS) return null;

  const viewportLeft = board.colLefts[startIdx] - 2;
  const width = (board.colRights[endIdx] - board.colLefts[startIdx]) + 4;
  const colCenters = board.colCenters.slice(startIdx, startIdx + IC_SPAN_COLS);

  return {
    viewportLeft,
    viewportTop: board.rowFBottom + 1,
    width,
    height: board.height,
    colCenters
  };
}

/**
 * Checks whether a 7-column slot [startCol .. startCol + 6] on boardIdx is within bounds and collision-free.
 */
export function isSlotValid(boardIdx, startCol, excludeIcId = null) {
  if (boardIdx !== 0 && boardIdx !== 1) return false;
  if (startCol < 1 || startCol > NUM_COLS - IC_SPAN_COLS + 1) return false;

  return !state.ics.some(ic =>
    ic.id !== excludeIcId &&
    ic.boardIdx === boardIdx &&
    !(startCol + IC_SPAN_COLS - 1 < ic.startCol || startCol > ic.startCol + IC_SPAN_COLS - 1)
  );
}

/**
 * Resolves a viewport pointer coordinate to a snapped breadboard slot if near a center trench.
 */
export function getBreadboardSlotFromPoint(clientX, clientY) {
  const boards = ensureBoardMetrics();
  for (let b = 0; b < 2; b++) {
    const board = boards[b];
    if (!board) continue;

    // Generous vertical capture zone covering the terminal strips around the trench
    if (clientY >= board.zoneTop && clientY <= board.zoneBottom &&
        clientX >= board.zoneLeft && clientX <= board.zoneRight) {
      let nearestCol = 1;
      let minDist = Infinity;
      const centers = board.colCenters;
      for (let i = 0; i < NUM_COLS; i++) {
        const dist = Math.abs(clientX - centers[i]);
        if (dist < minDist) {
          minDist = dist;
          nearestCol = i + 1;
        }
      }
      // Shift so cursor sits near middle of the 7-column DIP package
      const rawStartCol = nearestCol - 3;
      const inBounds = rawStartCol >= 1 && rawStartCol <= NUM_COLS - IC_SPAN_COLS + 1;
      const clampedStartCol = Math.max(1, Math.min(NUM_COLS - IC_SPAN_COLS + 1, rawStartCol));
      return {
        boardIdx: b,
        startCol: inBounds ? rawStartCol : clampedStartCol,
        inBounds
      };
    }
  }
  return null;
}

function ensureTooltipEl() {
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'dip-ic-tooltip';
    tooltipEl.style.display = 'none';
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function formatPinPowerLabel(pinState, expected) {
  if (pinState === expected) {
    return { text: 'OK', cls: 'pwr-ok' };
  }
  if (pinState === 'FLOAT') {
    return { text: 'OPEN', cls: 'pwr-open' };
  }
  if (pinState === 'SHORT') {
    return { text: 'SHORT!', cls: 'pwr-fault' };
  }
  return { text: `FAULT (${pinState})`, cls: 'pwr-fault' };
}

function showIcTooltip(ic, anchorEl) {
  const spec = IC_LIBRARY[ic.type];
  if (!spec) return;
  const tip = ensureTooltipEl();
  const pwr = state.icPowerStatus.get(ic.id) || {
    vccState: 'FLOAT',
    gndState: 'FLOAT',
    isActive: false,
    isReversed: false
  };

  const vccFmt = formatPinPowerLabel(pwr.vccState, 'HIGH');
  const gndFmt = formatPinPowerLabel(pwr.gndState, 'LOW');

  tip.innerHTML = `
    <div class="dip-ic-tooltip-title">${spec.name} &mdash; ${spec.desc}</div>
    <div class="dip-ic-tooltip-pwr">
      Pin 14 (+5V): <span class="${vccFmt.cls}">${vccFmt.text}</span>
      &nbsp;|&nbsp;
      Pin 7 (GND): <span class="${gndFmt.cls}">${gndFmt.text}</span>
    </div>
    <div class="dip-ic-tooltip-hint">${spec.pinoutHint}</div>
  `;
  tip.style.display = 'block';

  const rect = anchorEl.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, rect.left + rect.width / 2 - tipRect.width / 2));
  const top = rect.top - tipRect.height - 10 >= 8 ? rect.top - tipRect.height - 10 : rect.bottom + 10;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

export function hideIcTooltip() {
  hoveredIcId = null;
  if (tooltipEl) {
    tooltipEl.style.display = 'none';
  }
}

/**
 * Updates visual power/fault borders and live tooltip on rendered DIP-14 ICs.
 */
export function updateIcPowerVisuals() {
  const errorIcIds = new Set();
  for (const f of state.faults || []) {
    if (f.severity === 'error' && (f.type === 'REVERSED_POWER' || f.type === 'OSCILLATION')) {
      for (const icId of f.icIds || []) {
        errorIcIds.add(icId);
      }
    }
  }

  icElementById.forEach((el, icId) => {
    const pwr = state.icPowerStatus.get(icId);
    el.classList.toggle('ic-powered', Boolean(pwr && pwr.isActive));
    el.classList.toggle('ic-fault', Boolean((pwr && pwr.isReversed) || errorIcIds.has(icId)));

    if (hoveredIcId === icId) {
      const ic = state.ics.find(item => item.id === icId);
      if (ic) showIcTooltip(ic, el);
    }
  });
}

function getIcPinHoleElement(ic, pinNumber) {
  if (!ic) return null;
  if (pinNumber >= 1 && pinNumber <= 7) {
    const col = ic.startCol + (pinNumber - 1);
    return terminalHoleByKey.get(`${ic.boardIdx}:E:${col}`) || null;
  }
  const col = ic.startCol + (14 - pinNumber);
  return terminalHoleByKey.get(`${ic.boardIdx}:F:${col}`) || null;
}

function resolveFaultAnchorPosition(fault, fpRect, icById) {
  if (fault.anchorPinRef) {
    const { icId, pin } = fault.anchorPinRef;
    const legEl = legElementByKey.get(`${icId}:${pin}`) || null;
    const ic = icById.get(icId);
    const holeEl = getIcPinHoleElement(ic, pin);
    const targetEl = holeEl || legEl;
    if (targetEl) {
      const r = targetEl.getBoundingClientRect();
      const isBottomPin = pin >= 1 && pin <= 7;
      return {
        x: (r.left + r.width / 2) - fpRect.left,
        y: isBottomPin ? (r.bottom - fpRect.top + 6) : (r.top - fpRect.top - 6),
        isBelow: isBottomPin
      };
    }
  }

  if (fault.anchorIcId) {
    const chipEl = icElementById.get(fault.anchorIcId) || null;
    if (chipEl) {
      const r = chipEl.getBoundingClientRect();
      return {
        x: (r.left + r.width / 2) - fpRect.left,
        y: r.top - fpRect.top - 8,
        isBelow: false
      };
    }
  }

  let terminalEl = null;
  if (fault.anchorElId) {
    terminalEl = getTerminalByUid(fault.anchorElId);
  }
  if (!terminalEl && fault.anchorNodeId) {
    terminalEl = firstElementByNode.get(fault.anchorNodeId) || document.querySelector(`[data-node="${fault.anchorNodeId}"]`);
  }
  if (terminalEl) {
    const r = terminalEl.getBoundingClientRect();
    return {
      x: (r.left + r.width / 2) - fpRect.left,
      y: r.top - fpRect.top - 7,
      isBelow: false
    };
  }

  return null;
}

/**
 * Renders pulsing error/warning rings on offending holes, sockets, and IC pin legs,
 * plus compact floating inline callout badges inside #fault-badges-layer.
 */
export function updateFaultVisuals() {
  const faults = state.faults || [];
  if (faults.length === 0 && activeFaultHoleEls.size === 0 && activeFaultLegEls.size === 0 && !hasFaultBadges) {
    return;
  }

  activeFaultHoleEls.forEach(el => {
    el.classList.remove('hole-fault-error', 'hole-fault-warning', 'is-fault-dimmed');
  });
  activeFaultHoleEls.clear();

  activeFaultLegEls.forEach(el => {
    el.classList.remove('pin-fault-error', 'pin-fault-warning');
  });
  activeFaultLegEls.clear();

  const badgesLayer = document.getElementById('fault-badges-layer');
  if (badgesLayer && hasFaultBadges) {
    badgesLayer.textContent = '';
    hasFaultBadges = false;
  }

  if (faults.length === 0) return;

  const icById = new Map(state.ics.map(ic => [ic.id, ic]));
  const activeFocusedFault = state.focusedFaultId
    ? faults.find(f => f.id === state.focusedFaultId) || null
    : null;

  const elSeverity = new Map();
  const focusedEls = new Set();
  const legSeverity = new Map();

  const markElement = (el, severity, isFocused) => {
    if (!el) return;
    const prev = elSeverity.get(el);
    if (prev !== 'error') {
      elSeverity.set(el, severity);
    }
    if (isFocused) focusedEls.add(el);
  };

  const markLeg = (legEl, severity) => {
    if (!legEl) return;
    const prev = legSeverity.get(legEl);
    if (prev !== 'error') {
      legSeverity.set(legEl, severity);
    }
  };

  for (const f of faults) {
    const isFocused = Boolean(activeFocusedFault && f.id === activeFocusedFault.id);
    const hasElTargets = (f.elIds && f.elIds.length > 0) || (f.pinRefs && f.pinRefs.length > 0);

    for (const elId of f.elIds || []) {
      const el = getTerminalByUid(elId);
      markElement(el, f.severity, isFocused);
    }

    for (const ref of f.pinRefs || []) {
      const legEl = legElementByKey.get(`${ref.icId}:${ref.pin}`) || null;
      markLeg(legEl, f.severity);
      const holeEl = getIcPinHoleElement(icById.get(ref.icId), ref.pin);
      markElement(holeEl, f.severity, isFocused);
    }

    if (!hasElTargets && f.nodeIds) {
      for (const nodeId of f.nodeIds) {
        const el = firstElementByNode.get(nodeId) || document.querySelector(`[data-node="${nodeId}"]`);
        markElement(el, f.severity, isFocused);
      }
    }
  }

  elSeverity.forEach((severity, el) => {
    el.classList.add(severity === 'error' ? 'hole-fault-error' : 'hole-fault-warning');
    if (activeFocusedFault && !focusedEls.has(el)) {
      el.classList.add('is-fault-dimmed');
    }
    activeFaultHoleEls.add(el);
  });

  legSeverity.forEach((severity, legEl) => {
    legEl.classList.add(severity === 'error' ? 'pin-fault-error' : 'pin-fault-warning');
    activeFaultLegEls.add(legEl);
  });

  if (!badgesLayer) return;
  const fpRect = getCachedFaceplateRect();
  if (!fpRect) return;

  // Prioritize focused fault, then error faults, then warning faults (cap at 3)
  const MAX_VISIBLE_BADGES = 3;
  const ordered = [];
  if (activeFocusedFault) ordered.push(activeFocusedFault);
  for (const f of faults) {
    if (f.severity === 'error' && (!activeFocusedFault || f.id !== activeFocusedFault.id)) {
      ordered.push(f);
    }
  }
  for (const f of faults) {
    if (f.severity !== 'error' && (!activeFocusedFault || f.id !== activeFocusedFault.id)) {
      ordered.push(f);
    }
  }

  const placedCoords = [];
  let shown = 0;

  for (const f of ordered) {
    if (shown >= MAX_VISIBLE_BADGES) break;
    const pos = resolveFaultAnchorPosition(f, fpRect, icById);
    if (!pos) continue;

    const clampedX = Math.max(58, Math.min(fpRect.width - 58, pos.x));
    let finalY = pos.y;

    for (const prev of placedCoords) {
      if (Math.abs(clampedX - prev.x) < 105 && Math.abs(finalY - prev.y) < 22) {
        finalY += pos.isBelow ? 20 : -20;
      }
    }
    placedCoords.push({ x: clampedX, y: finalY });

    const badge = document.createElement('div');
    badge.className = `fault-badge fault-badge-${f.severity}`;
    if (pos.isBelow) badge.classList.add('is-below');
    if (activeFocusedFault) {
      badge.classList.add(f.id === activeFocusedFault.id ? 'is-focused' : 'is-fault-dimmed');
    }
    badge.style.left = `${clampedX}px`;
    badge.style.top = `${finalY}px`;
    badge.textContent = f.shortLabel;
    badgesLayer.appendChild(badge);
    hasFaultBadges = true;
    shown++;
  }
}

/**
 * Renders all placed DIP-14 ICs across Breadboard A and B.
 * Optional handlers allow decoupling drag-and-drop and quick removal.
 */
let icInteractionHooks = {
  onIcPointerDown: null,
  onIcRemove: null
};

export function setIcInteractionHooks(hooks) {
  icInteractionHooks = { ...icInteractionHooks, ...hooks };
}

export function renderPlacedICs() {
  icElementById.forEach(el => el.remove());
  icElementById.clear();
  legElementByKey.clear();
  activeFaultLegEls.clear();
  hideIcTooltip();

  const faceplate = document.getElementById('faceplate');
  const fpRect = getCachedFaceplateRect();
  if (!faceplate || !fpRect) return;

  const frag = document.createDocumentFragment();

  state.ics.forEach(ic => {
    const geom = getSlotGeometry(ic.boardIdx, ic.startCol);
    const spec = IC_LIBRARY[ic.type];
    if (!geom || !spec) return;

    const left = geom.viewportLeft - fpRect.left;
    const top = geom.viewportTop - fpRect.top;

    const chip = document.createElement('div');
    chip.className = 'dip-ic';
    chip.dataset.icId = ic.id;
    chip.style.left = `${left}px`;
    chip.style.top = `${top}px`;
    chip.style.width = `${geom.width}px`;
    chip.style.height = `${geom.height}px`;

    chip.innerHTML = `
      <div class="dip-notch" aria-hidden="true"></div>
      <div class="dip-pin1-dot" aria-hidden="true"></div>
      <span class="dip-label">${spec.name}</span>
      <button type="button" class="dip-remove-btn" title="Remove ${spec.name}" aria-label="Remove ${spec.name}">&times;</button>
    `;

    // Align all 14 metallic legs directly over their breadboard hole columns
    for (let p = 0; p < IC_SPAN_COLS; p++) {
      const centerX = geom.colCenters[p] !== undefined
        ? (geom.colCenters[p] - geom.viewportLeft)
        : (6 + p * ((geom.width - 12) / (IC_SPAN_COLS - 1)));

      const topPin = 14 - p;
      const topLeg = document.createElement('div');
      topLeg.className = 'dip-pin-leg dip-pin-leg-top';
      topLeg.dataset.icId = ic.id;
      topLeg.dataset.pin = String(topPin);
      topLeg.style.left = `${centerX}px`;
      chip.appendChild(topLeg);
      legElementByKey.set(`${ic.id}:${topPin}`, topLeg);

      const botPin = p + 1;
      const botLeg = document.createElement('div');
      botLeg.className = 'dip-pin-leg dip-pin-leg-bot';
      botLeg.dataset.icId = ic.id;
      botLeg.dataset.pin = String(botPin);
      botLeg.style.left = `${centerX}px`;
      chip.appendChild(botLeg);
      legElementByKey.set(`${ic.id}:${botPin}`, botLeg);
    }

    const removeBtn = chip.querySelector('.dip-remove-btn');
    removeBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideIcTooltip();
      if (icInteractionHooks.onIcRemove) {
        icInteractionHooks.onIcRemove(ic.id);
      }
    });

    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideIcTooltip();
      if (icInteractionHooks.onIcRemove) {
        icInteractionHooks.onIcRemove(ic.id);
      }
    });

    chip.addEventListener('pointerenter', () => {
      hoveredIcId = ic.id;
      showIcTooltip(ic, chip);
    });

    chip.addEventListener('pointerleave', () => {
      if (hoveredIcId === ic.id) hideIcTooltip();
    });

    chip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target === removeBtn) return;
      hideIcTooltip();
      if (icInteractionHooks.onIcPointerDown) {
        icInteractionHooks.onIcPointerDown(e, ic, chip);
      }
    });

    icElementById.set(ic.id, chip);
    frag.appendChild(chip);
  });

  faceplate.appendChild(frag);
  updateIcPowerVisuals();
}
