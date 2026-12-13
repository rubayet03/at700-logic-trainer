/* ============================================================================
 * AT-700 Dual 830-Point Breadboard Grid & DIP-14 IC Figure Renderer
 * ============================================================================ */

import { state, NUM_COLS, IC_SPAN_COLS, socketRegistry } from './state.js';
import { IC_LIBRARY } from './ic-library.js';

let uidAutoCounter = 0;
let tooltipEl = null;
let hoveredIcId = null;

/**
 * Registers a DOM terminal (.socket or .bb-hole) in socketRegistry if needed.
 */
export function registerSocketElement(el) {
  if (!el.dataset.uid) {
    el.dataset.uid = `sock_${++uidAutoCounter}`;
  }
  socketRegistry.set(el.dataset.uid, el.dataset.node);
}

/**
 * Highlights all breadboard holes sharing the same internal metal clip.
 */
export function highlightStrip(nodeId, active) {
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
 * Computes faceplate-relative bounding coordinates for a 7-column DIP-14 slot.
 */
export function getSlotGeometry(boardIdx, startCol) {
  const topLeftHole = document.querySelector(`.bb-hole[data-board="${boardIdx}"][data-row="F"][data-col="${startCol}"]`);
  const botRightHole = document.querySelector(`.bb-hole[data-board="${boardIdx}"][data-row="E"][data-col="${startCol + IC_SPAN_COLS - 1}"]`);
  if (!topLeftHole || !botRightHole) return null;

  const tl = topLeftHole.getBoundingClientRect();
  const br = botRightHole.getBoundingClientRect();

  const colCenters = [];
  for (let p = 0; p < IC_SPAN_COLS; p++) {
    const h = document.querySelector(`.bb-hole[data-board="${boardIdx}"][data-row="F"][data-col="${startCol + p}"]`);
    if (h) {
      const hr = h.getBoundingClientRect();
      colCenters.push(hr.left + hr.width / 2);
    }
  }

  return {
    viewportLeft: tl.left - 2,
    viewportTop: tl.bottom + 1,
    width: (br.right - tl.left) + 4,
    height: Math.max(18, (br.top - tl.bottom) - 2),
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
  for (let b = 0; b < 2; b++) {
    const trench = document.querySelector(`.bb-trench[data-board="${b}"]`);
    const rowJ = document.querySelector(`.bb-hole[data-board="${b}"][data-row="J"][data-col="1"]`);
    const rowA = document.querySelector(`.bb-hole[data-board="${b}"][data-row="A"][data-col="1"]`);
    const col1 = document.querySelector(`.bb-hole[data-board="${b}"][data-row="F"][data-col="1"]`);
    const col50 = document.querySelector(`.bb-hole[data-board="${b}"][data-row="F"][data-col="${NUM_COLS}"]`);
    if (!trench || !rowJ || !rowA || !col1 || !col50) continue;

    const jRect = rowJ.getBoundingClientRect();
    const aRect = rowA.getBoundingClientRect();
    const c1Rect = col1.getBoundingClientRect();
    const c50Rect = col50.getBoundingClientRect();

    // Generous vertical capture zone covering the terminal strips around the trench
    if (clientY >= jRect.top - 10 && clientY <= aRect.bottom + 10 &&
        clientX >= c1Rect.left - 24 && clientX <= c50Rect.right + 24) {
      let nearestCol = 1;
      let minDist = Infinity;
      for (let c = 1; c <= NUM_COLS; c++) {
        const hole = document.querySelector(`.bb-hole[data-board="${b}"][data-row="F"][data-col="${c}"]`);
        if (!hole) continue;
        const r = hole.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const dist = Math.abs(clientX - cx);
        if (dist < minDist) {
          minDist = dist;
          nearestCol = c;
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

  document.querySelectorAll('.dip-ic').forEach(el => {
    const icId = el.dataset.icId;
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
    return document.querySelector(`.bb-hole[data-board="${ic.boardIdx}"][data-row="E"][data-col="${col}"]`);
  }
  const col = ic.startCol + (14 - pinNumber);
  return document.querySelector(`.bb-hole[data-board="${ic.boardIdx}"][data-row="F"][data-col="${col}"]`);
}

function resolveFaultAnchorPosition(fault, fpRect, icById) {
  if (fault.anchorPinRef) {
    const { icId, pin } = fault.anchorPinRef;
    const legEl = document.querySelector(`.dip-pin-leg[data-ic-id="${icId}"][data-pin="${pin}"]`);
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
    const chipEl = document.querySelector(`.dip-ic[data-ic-id="${fault.anchorIcId}"]`);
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
    terminalEl = document.querySelector(`[data-uid="${fault.anchorElId}"]`);
  }
  if (!terminalEl && fault.anchorNodeId) {
    terminalEl = document.querySelector(`[data-node="${fault.anchorNodeId}"]`);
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
  document.querySelectorAll('.bb-hole.hole-fault-error, .bb-hole.hole-fault-warning, .bb-hole.is-fault-dimmed, .socket.hole-fault-error, .socket.hole-fault-warning, .socket.is-fault-dimmed')
    .forEach(el => {
      el.classList.remove('hole-fault-error', 'hole-fault-warning', 'is-fault-dimmed');
    });

  document.querySelectorAll('.dip-pin-leg.pin-fault-error, .dip-pin-leg.pin-fault-warning')
    .forEach(el => {
      el.classList.remove('pin-fault-error', 'pin-fault-warning');
    });

  const badgesLayer = document.getElementById('fault-badges-layer');
  if (badgesLayer) badgesLayer.innerHTML = '';

  const faults = state.faults || [];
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
      const el = document.querySelector(`[data-uid="${elId}"]`);
      markElement(el, f.severity, isFocused);
    }

    for (const ref of f.pinRefs || []) {
      const legEl = document.querySelector(`.dip-pin-leg[data-ic-id="${ref.icId}"][data-pin="${ref.pin}"]`);
      markLeg(legEl, f.severity);
      const holeEl = getIcPinHoleElement(icById.get(ref.icId), ref.pin);
      markElement(holeEl, f.severity, isFocused);
    }

    if (!hasElTargets && f.nodeIds) {
      for (const nodeId of f.nodeIds) {
        const el = document.querySelector(`[data-node="${nodeId}"]`);
        markElement(el, f.severity, isFocused);
      }
    }
  }

  elSeverity.forEach((severity, el) => {
    el.classList.add(severity === 'error' ? 'hole-fault-error' : 'hole-fault-warning');
    if (activeFocusedFault && !focusedEls.has(el)) {
      el.classList.add('is-fault-dimmed');
    }
  });

  legSeverity.forEach((severity, legEl) => {
    legEl.classList.add(severity === 'error' ? 'pin-fault-error' : 'pin-fault-warning');
  });

  if (!badgesLayer) return;
  const faceplate = document.getElementById('faceplate');
  if (!faceplate) return;
  const fpRect = faceplate.getBoundingClientRect();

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
  document.querySelectorAll('.dip-ic').forEach(el => el.remove());
  hideIcTooltip();

  const faceplate = document.getElementById('faceplate');
  const fpRect = faceplate.getBoundingClientRect();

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

      const topLeg = document.createElement('div');
      topLeg.className = 'dip-pin-leg dip-pin-leg-top';
      topLeg.dataset.icId = ic.id;
      topLeg.dataset.pin = String(14 - p);
      topLeg.style.left = `${centerX}px`;
      chip.appendChild(topLeg);

      const botLeg = document.createElement('div');
      botLeg.className = 'dip-pin-leg dip-pin-leg-bot';
      botLeg.dataset.icId = ic.id;
      botLeg.dataset.pin = String(p + 1);
      botLeg.style.left = `${centerX}px`;
      chip.appendChild(botLeg);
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

    faceplate.appendChild(chip);
  });

  updateIcPowerVisuals();
}
