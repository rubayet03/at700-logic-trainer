/* ============================================================================
 * AT-700 Pointer-Based Drag-and-Drop for DIP-14 74xx ICs
 *   - Tray -> Breadboard placement with 7-column snapping & valid/invalid ghost
 *   - Breadboard -> Breadboard repositioning (leaves jumper wires intact)
 *   - Off-board drag, right-click, or x badge removal
 * ============================================================================ */

import { state, NUM_COLS, IC_SPAN_COLS, generateId } from './state.js';
import { IC_LIBRARY } from './ic-library.js';
import { pushSnapshot } from './history.js';
import { evaluateCircuit } from './engine.js';
import { scheduleAutosave } from './storage.js';
import {
  ensureBoardMetrics,
  getBreadboardSlotFromPoint,
  getSlotGeometry,
  isSlotValid,
  renderPlacedICs,
  setIcInteractionHooks
} from './ui-breadboard.js';
import { cancelPendingWire } from './ui-wires.js';
import { setStatus } from './ui-panel.js';

const DRAG_THRESHOLD_PX = 4;

let dragSession = null;

export function updateTrayButtonStyles() {
  document.querySelectorAll('.ic-tray-btn').forEach(btn => {
    const isSelected = btn.dataset.ic === state.selectedIcToPlace;
    btn.classList.toggle('selected', isSelected);
  });
}

export function clearSelectedIc() {
  if (!state.selectedIcToPlace) return false;
  state.selectedIcToPlace = null;
  updateTrayButtonStyles();
  return true;
}

/**
 * Click-to-place fallback when clicking a tray button without dragging.
 */
export function selectIcFromTray(icType) {
  if (state.selectedIcToPlace === icType) {
    state.selectedIcToPlace = null;
    updateTrayButtonStyles();
    setStatus('IC placement cancelled.');
    return;
  }
  state.selectedIcToPlace = icType;
  cancelPendingWire();
  updateTrayButtonStyles();
  const spec = IC_LIBRARY[icType];
  setStatus(
    `Drag ${spec.name} onto Breadboard A or B (or click a column 1-${NUM_COLS - IC_SPAN_COLS + 1} to insert).`,
    spec.pinoutHint
  );
}

/**
 * Places a new IC at (boardIdx, startCol), clamping click-to-place within bounds.
 */
export function placeIcAtSlot(icType, boardIdx, startCol, clampToBounds = true) {
  const col = clampToBounds
    ? Math.max(1, Math.min(NUM_COLS - IC_SPAN_COLS + 1, startCol))
    : startCol;

  if (!isSlotValid(boardIdx, col)) {
    setStatus('Cannot place IC there — slot overlaps an existing chip or exceeds board bounds.');
    return false;
  }

  pushSnapshot();
  state.ics.push({
    id: generateId('ic'),
    type: icType,
    boardIdx,
    startCol: col
  });

  state.selectedIcToPlace = null;
  updateTrayButtonStyles();
  renderPlacedICs();
  const result = evaluateCircuit();
  scheduleAutosave(state);

  if (!result.shortCircuit) {
    const spec = IC_LIBRARY[icType];
    setStatus(
      `Inserted ${spec.name} on Board ${boardIdx === 0 ? 'A' : 'B'} (Cols ${col}–${col + 6}). Connect Pin 7 (Col ${col + 6}, Row E) to GND and Pin 14 (Col ${col}, Row F) to +5V.`,
      spec.pinoutHint
    );
  }
  return true;
}

/**
 * Removes an existing IC by ID, recording an undo snapshot first.
 */
export function removeIcById(icId) {
  const existing = state.ics.find(ic => ic.id === icId);
  if (!existing) return false;

  pushSnapshot();
  state.ics = state.ics.filter(ic => ic.id !== icId);
  renderPlacedICs();
  const result = evaluateCircuit();
  scheduleAutosave(state);
  if (!result.shortCircuit) {
    setStatus(`Removed ${existing.type} from Board ${existing.boardIdx === 0 ? 'A' : 'B'}.`);
  }
  return true;
}

function createDragGhost(icType, width, height) {
  const ghost = document.createElement('div');
  ghost.className = 'dip-drag-ghost';
  ghost.style.width = `${width}px`;
  ghost.style.height = `${height}px`;
  ghost.style.willChange = 'transform';
  ghost.innerHTML = `
    <div class="dip-notch" aria-hidden="true"></div>
    <div class="dip-pin1-dot" aria-hidden="true"></div>
    <span class="dip-label">${icType}</span>
    <span class="dip-ghost-badge"></span>
  `;
  document.body.appendChild(ghost);
  return {
    ghostEl: ghost,
    badgeEl: ghost.querySelector('.dip-ghost-badge')
  };
}

function setGhostClass(ghostEl, nextClass) {
  if (dragSession.lastGhostClass === nextClass) return;
  ghostEl.classList.remove('ghost-valid', 'ghost-invalid', 'ghost-remove');
  if (nextClass) {
    ghostEl.classList.add(nextClass);
  }
  dragSession.lastGhostClass = nextClass;
}

function setGhostSize(ghostEl, width, height) {
  if (dragSession.lastGhostWidth !== width) {
    ghostEl.style.width = `${width}px`;
    dragSession.lastGhostWidth = width;
  }
  if (dragSession.lastGhostHeight !== height) {
    ghostEl.style.height = `${height}px`;
    dragSession.lastGhostHeight = height;
  }
}

function setGhostTransform(ghostEl, x, y) {
  if (dragSession.lastGhostX === x && dragSession.lastGhostY === y) return;
  ghostEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  dragSession.lastGhostX = x;
  dragSession.lastGhostY = y;
}

function setGhostBadgeText(badgeEl, text) {
  if (dragSession.lastBadgeText === text) return;
  badgeEl.textContent = text;
  dragSession.lastBadgeText = text;
}

function positionGhost(clientX, clientY) {
  if (!dragSession || !dragSession.ghostEl) return;

  const { ghostEl, badgeEl, mode, ic, defaultWidth, defaultHeight } = dragSession;
  const slot = getBreadboardSlotFromPoint(clientX, clientY);

  dragSession.currentSlot = slot;

  if (slot) {
    const excludeId = mode === 'move' ? ic.id : null;
    const valid = slot.inBounds && isSlotValid(slot.boardIdx, slot.startCol, excludeId);
    const geom = getSlotGeometry(slot.boardIdx, slot.startCol);

    if (geom) {
      setGhostSize(ghostEl, geom.width, geom.height);
      setGhostTransform(ghostEl, geom.viewportLeft, geom.viewportTop);
    } else {
      setGhostTransform(ghostEl, clientX - defaultWidth / 2, clientY - defaultHeight / 2);
    }

    if (valid) {
      setGhostClass(ghostEl, 'ghost-valid');
      setGhostBadgeText(badgeEl, `Board ${slot.boardIdx === 0 ? 'A' : 'B'} • Cols ${slot.startCol}-${slot.startCol + 6}`);
    } else {
      setGhostClass(ghostEl, 'ghost-invalid');
      setGhostBadgeText(badgeEl, slot.inBounds ? 'COLLISION' : 'OUT OF BOUNDS');
    }
    dragSession.isValidDrop = valid;
    return;
  }

  dragSession.isValidDrop = false;
  setGhostSize(ghostEl, defaultWidth, defaultHeight);
  setGhostTransform(ghostEl, clientX - defaultWidth / 2, clientY - defaultHeight / 2);

  if (mode === 'move') {
    setGhostClass(ghostEl, 'ghost-remove');
    setGhostBadgeText(badgeEl, 'RELEASE TO REMOVE');
  } else {
    setGhostClass(ghostEl, '');
    setGhostBadgeText(badgeEl, 'DROP ON TRENCH');
  }
}

function flushDragFrame() {
  if (!dragSession) return;
  dragSession.rafId = 0;
  positionGhost(dragSession.latestClientX, dragSession.latestClientY);
}

function handlePointerMove(e) {
  if (!dragSession) return;

  if (!dragSession.active) {
    const dist = Math.hypot(e.clientX - dragSession.startX, e.clientY - dragSession.startY);
    if (dist < DRAG_THRESHOLD_PX) return;

    dragSession.active = true;
    cancelPendingWire();
    clearSelectedIc();
    ensureBoardMetrics();

    const sampleGeom = getSlotGeometry(0, 1);
    const w = sampleGeom ? sampleGeom.width : 98;
    const h = sampleGeom ? sampleGeom.height : 20;
    dragSession.defaultWidth = w;
    dragSession.defaultHeight = h;

    const { ghostEl, badgeEl } = createDragGhost(dragSession.icType, w, h);
    dragSession.ghostEl = ghostEl;
    dragSession.badgeEl = badgeEl;
    dragSession.lastGhostWidth = w;
    dragSession.lastGhostHeight = h;

    if (dragSession.mode === 'move' && dragSession.sourceEl) {
      dragSession.sourceEl.classList.add('dragging-source');
    }
  }

  dragSession.latestClientX = e.clientX;
  dragSession.latestClientY = e.clientY;
  if (!dragSession.rafId) {
    dragSession.rafId = requestAnimationFrame(flushDragFrame);
  }
}

function cleanupDragSession() {
  if (!dragSession) return;
  if (dragSession.rafId) {
    cancelAnimationFrame(dragSession.rafId);
    dragSession.rafId = 0;
  }
  if (dragSession.ghostEl) {
    dragSession.ghostEl.style.willChange = 'auto';
    dragSession.ghostEl.remove();
  }
  if (dragSession.sourceEl) {
    dragSession.sourceEl.classList.remove('dragging-source');
  }
  window.removeEventListener('pointermove', handlePointerMove);
  window.removeEventListener('pointerup', handlePointerUp);
  window.removeEventListener('pointercancel', handlePointerCancel);
  dragSession = null;
}

function handlePointerUp(e) {
  if (!dragSession) return;

  if (dragSession.active && dragSession.rafId) {
    cancelAnimationFrame(dragSession.rafId);
    dragSession.rafId = 0;
    positionGhost(e.clientX, e.clientY);
  }

  const session = dragSession;
  cleanupDragSession();

  // Click without dragging on tray button toggles click-to-place mode
  if (!session.active) {
    if (session.mode === 'place') {
      selectIcFromTray(session.icType);
    }
    return;
  }

  if (session.mode === 'place') {
    if (session.currentSlot && session.isValidDrop) {
      placeIcAtSlot(session.icType, session.currentSlot.boardIdx, session.currentSlot.startCol, false);
    } else if (session.currentSlot) {
      setStatus('Cannot drop IC there — slot overlaps an existing chip or extends past board bounds.');
    } else {
      setStatus('IC placement cancelled.');
    }
    return;
  }

  if (session.mode === 'move') {
    if (session.currentSlot) {
      if (session.isValidDrop) {
        const { boardIdx, startCol } = session.currentSlot;
        if (boardIdx !== session.ic.boardIdx || startCol !== session.ic.startCol) {
          pushSnapshot();
          session.ic.boardIdx = boardIdx;
          session.ic.startCol = startCol;
          renderPlacedICs();
          const result = evaluateCircuit();
          scheduleAutosave(state);
          if (!result.shortCircuit) {
            setStatus(
              `Moved ${session.ic.type} to Board ${boardIdx === 0 ? 'A' : 'B'} (Cols ${startCol}–${startCol + 6}). Jumper wires remain in place.`,
              IC_LIBRARY[session.ic.type].pinoutHint
            );
          }
        }
      } else {
        setStatus('Cannot move IC there — slot overlaps another chip or extends past board bounds.');
      }
    } else {
      // Dragged off breadboard area -> remove IC
      removeIcById(session.ic.id);
    }
  }
}

function handlePointerCancel() {
  cleanupDragSession();
}

function startDragSession(config) {
  cleanupDragSession();
  ensureBoardMetrics();
  dragSession = {
    active: false,
    ghostEl: null,
    badgeEl: null,
    currentSlot: null,
    isValidDrop: false,
    defaultWidth: 98,
    defaultHeight: 20,
    latestClientX: config.startX,
    latestClientY: config.startY,
    rafId: 0,
    lastGhostClass: '',
    lastGhostWidth: null,
    lastGhostHeight: null,
    lastGhostX: null,
    lastGhostY: null,
    lastBadgeText: '',
    ...config
  };
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
}

/**
 * Initializes tray-to-board and board-to-board pointer drag-and-drop handlers.
 */
export function initDragDrop() {
  document.querySelectorAll('.ic-tray-btn').forEach(btn => {
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startDragSession({
        mode: 'place',
        icType: btn.dataset.ic,
        startX: e.clientX,
        startY: e.clientY
      });
    });
  });

  setIcInteractionHooks({
    onIcPointerDown: (e, ic, chipEl) => {
      e.preventDefault();
      startDragSession({
        mode: 'move',
        ic,
        icType: ic.type,
        sourceEl: chipEl,
        startX: e.clientX,
        startY: e.clientY
      });
    },
    onIcRemove: (icId) => {
      removeIcById(icId);
    }
  });
}
