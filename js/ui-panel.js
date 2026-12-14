/* ============================================================================
 * AT-700 Panel Controls, 7-Segment Displays, 3-State Probe, DVM & mA Meter
 * ============================================================================ */

import { state } from './state.js';
import { evaluateCircuit } from './engine.js';
import { onHistoryChange } from './history.js';
import { scheduleAutosave } from './storage.js';
import { updateIcPowerVisuals, updateFaultVisuals } from './ui-breadboard.js';
import { syncWireFaultVisuals } from './ui-wires.js';

const SEG_MAP = {
  '0': ['a', 'b', 'c', 'd', 'e', 'f'],
  '1': ['b', 'c'],
  '2': ['a', 'b', 'g', 'e', 'd'],
  '3': ['a', 'b', 'g', 'c', 'd'],
  '4': ['f', 'g', 'b', 'c'],
  '5': ['a', 'f', 'g', 'c', 'd'],
  '6': ['a', 'f', 'g', 'e', 'c', 'd'],
  '7': ['a', 'b', 'c'],
  '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  '9': ['a', 'b', 'c', 'd', 'f', 'g'],
  '-': ['g'],
  ' ': []
};

let clockInterval = null;
let hoveredFaultId = null;
let pinnedFaultId = null;
let lastFaultBarSignature = '';
let lastShortCircuit = null;
let lastProbeLedState = null;
let lastMaValue = null;
const lastDispLedStates = new Array(8).fill(null);

function computeFaultsSignature(faults) {
  if (!faults || faults.length === 0) return '';
  return faults
    .map(f => `${f.id}|${f.severity}|${f.message}|${(f.wireIds || []).join(',')}|${(f.pinRefs || []).map(p => `${p.icId}:${p.pin}`).join(',')}`)
    .join(';');
}

function syncFaultFocusState() {
  const candidate = hoveredFaultId || pinnedFaultId || null;
  const valid = candidate && (state.faults || []).some(f => f.id === candidate);
  state.focusedFaultId = valid ? candidate : null;

  if (!valid) {
    if (hoveredFaultId && !(state.faults || []).some(f => f.id === hoveredFaultId)) hoveredFaultId = null;
    if (pinnedFaultId && !(state.faults || []).some(f => f.id === pinnedFaultId)) pinnedFaultId = null;
  }

  document.querySelectorAll('#fault-bar .fault-pill').forEach(pill => {
    pill.classList.toggle('is-focused', pill.dataset.faultId === state.focusedFaultId);
  });

  syncWireFaultVisuals();
  updateFaultVisuals();
}

/**
 * Clears any hovered or pinned fault isolation focus. Returns true if focus was active.
 */
export function clearFaultFocus() {
  if (!hoveredFaultId && !pinnedFaultId && !state.focusedFaultId) return false;
  hoveredFaultId = null;
  pinnedFaultId = null;
  state.focusedFaultId = null;
  syncFaultFocusState();
  return true;
}

function renderFaultBar(faults) {
  const faultBar = document.getElementById('fault-bar');
  if (!faultBar) return;

  const sig = computeFaultsSignature(faults);
  if (sig === lastFaultBarSignature) {
    syncFaultFocusState();
    return;
  }
  lastFaultBarSignature = sig;
  faultBar.innerHTML = '';

  if (!faults || faults.length === 0) {
    faultBar.hidden = true;
    hoveredFaultId = null;
    pinnedFaultId = null;
    state.focusedFaultId = null;
    syncFaultFocusState();
    return;
  }

  faultBar.hidden = false;

  faults.forEach(fault => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `fault-pill fault-pill-${fault.severity}`;
    pill.dataset.faultId = fault.id;
    pill.title = 'Hover or click to isolate this diagnostic on the board';

    const dot = document.createElement('span');
    dot.className = 'fault-pill-dot';
    dot.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.textContent = fault.message;

    pill.appendChild(dot);
    pill.appendChild(label);

    pill.addEventListener('pointerenter', () => {
      hoveredFaultId = fault.id;
      syncFaultFocusState();
    });

    pill.addEventListener('pointerleave', () => {
      if (hoveredFaultId === fault.id) {
        hoveredFaultId = null;
        syncFaultFocusState();
      }
    });

    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      pinnedFaultId = pinnedFaultId === fault.id ? null : fault.id;
      syncFaultFocusState();
    });

    faultBar.appendChild(pill);
  });

  const hasTargets = faults.some(f => (f.wireIds && f.wireIds.length > 0) || (f.pinRefs && f.pinRefs.length > 0));
  if (hasTargets) {
    const hint = document.createElement('span');
    hint.className = 'fault-bar-hint';
    hint.textContent = 'Hover or click a diagnostic to isolate';
    faultBar.appendChild(hint);
  }

  syncFaultFocusState();
}

/**
 * Updates the status banner and optional pinout hint.
 */
export function setStatus(msg, hint = '', isFault = false) {
  const statusEl = document.getElementById('status-text');
  const hintEl = document.getElementById('pinout-hint');
  if (statusEl) {
    statusEl.textContent = msg;
    statusEl.classList.toggle('status-fault', isFault);
  }
  if (hintEl) {
    hintEl.textContent = hint || '';
  }
}

/**
 * Builds the 8 Data Switches (0..7) in #data-switches-container.
 */
export function initDataSwitches() {
  const dsContainer = document.getElementById('data-switches-container');
  dsContainer.innerHTML = '';

  for (let i = 0; i < 8; i++) {
    const row = document.createElement('div');
    row.className = 'data-switch-row';
    row.innerHTML = `
      <span class="silk-label data-switch-index">${i}</span>
      <div id="data-sw-${i}" class="toggle-switch" data-state="0" title="Data Switch ${i} (Click to toggle 0/1)" role="switch" aria-checked="false" tabindex="0">
        <div class="toggle-nut"><div class="toggle-bat"></div></div>
      </div>
      <div class="socket-pair">
        <div class="socket socket-red" data-node="SW_${i}" title="Data Switch ${i} Output"></div>
        <div class="socket socket-red" data-node="SW_${i}" title="Data Switch ${i} Output"></div>
      </div>
    `;
    dsContainer.appendChild(row);

    const swEl = row.querySelector(`#data-sw-${i}`);
    const toggle = () => {
      state.dataSwitches[i] = state.dataSwitches[i] ? 0 : 1;
      swEl.setAttribute('data-state', String(state.dataSwitches[i]));
      swEl.setAttribute('aria-checked', String(Boolean(state.dataSwitches[i])));
      evaluateCircuit();
      scheduleAutosave(state);
    };
    swEl.addEventListener('click', toggle);
    swEl.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        toggle();
      }
    });
  }
}

/**
 * Builds the 8-Bit LED Display (0..7) in #led-display-container.
 */
export function initLedDisplay() {
  const ledContainer = document.getElementById('led-display-container');
  ledContainer.innerHTML = '';

  for (let i = 0; i < 8; i++) {
    const col = document.createElement('div');
    col.className = 'led-display-cell';
    col.innerHTML = `
      <span class="silk-label mb-xxs">${i}</span>
      <div id="disp-led-${i}" class="led led-red-off"></div>
      <div class="socket-stack">
        <div class="socket socket-red" data-node="LED_${i}" title="LED ${i} Input (+5V HIGH = ON)"></div>
        <div class="socket socket-red" data-node="LED_${i}" title="LED ${i} Input"></div>
      </div>
    `;
    ledContainer.appendChild(col);
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SEG_POINTS = [
  ['a', '8,4 32,4 28,9 12,9'],
  ['b', '33,5 36,29 31,27 29,10'],
  ['c', '36,33 33,57 29,52 31,35'],
  ['d', '12,53 28,53 32,58 8,58'],
  ['e', '4,33 9,35 11,52 7,57'],
  ['f', '7,5 11,10 9,27 4,29'],
  ['g', '9,31 12,28 28,28 31,31 28,34 12,34']
];
const segNodesCache = new WeakMap();

function ensure7SegNodes(svgEl) {
  let cached = segNodesCache.get(svgEl);
  if (cached) return cached;

  svgEl.textContent = '';
  const segs = {};
  for (const [key, pts] of SEG_POINTS) {
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', pts);
    svgEl.appendChild(poly);
    segs[key] = poly;
  }
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '37');
  dot.setAttribute('cy', '57');
  dot.setAttribute('r', '2.5');
  svgEl.appendChild(dot);

  cached = { segs, dot, lastKey: '' };
  segNodesCache.set(svgEl, cached);
  return cached;
}

function render7SegDigit(svgEl, char, showDot = false) {
  if (!svgEl) return;
  const cached = ensure7SegNodes(svgEl);
  const key = `${char}|${showDot ? 1 : 0}`;
  if (cached.lastKey === key) return;
  cached.lastKey = key;

  const active = SEG_MAP[char] || [];
  const onCol = '#ff2a2a';
  const offCol = '#271212';

  for (const [segName] of SEG_POINTS) {
    cached.segs[segName].setAttribute('fill', active.includes(segName) ? onCol : offCol);
  }
  cached.dot.setAttribute('fill', showDot ? onCol : offCol);
}

function updateLogicProbeDisplay(logicState) {
  const effectiveState = state.powerOn ? logicState : 'OFF';
  if (lastProbeLedState === effectiveState) return;
  lastProbeLedState = effectiveState;

  const highLed = document.getElementById('probe-led-high');
  const openLed = document.getElementById('probe-led-open');
  const lowLed = document.getElementById('probe-led-low');
  const segSvg = document.getElementById('probe-7seg');

  highLed.className = 'led led-red-off';
  openLed.className = 'led led-yellow-off';
  lowLed.className = 'led led-green-off';

  if (!state.powerOn) {
    render7SegDigit(segSvg, ' ');
    return;
  }

  if (logicState === 'HIGH') {
    highLed.className = 'led led-red-on';
    render7SegDigit(segSvg, '1');
  } else if (logicState === 'LOW') {
    lowLed.className = 'led led-green-on';
    render7SegDigit(segSvg, '0');
  } else {
    openLed.className = 'led led-yellow-on';
    render7SegDigit(segSvg, '-');
  }
}

function updateDvmDisplay(logicState) {
  const d0 = document.getElementById('dvm-d0');
  const d1 = document.getElementById('dvm-d1');
  const d2 = document.getElementById('dvm-d2');
  const d3 = document.getElementById('dvm-d3');

  if (!state.powerOn) {
    [d0, d1, d2, d3].forEach(d => render7SegDigit(d, ' '));
    return;
  }

  if (logicState === 'HIGH') {
    render7SegDigit(d0, ' ', false);
    render7SegDigit(d1, '5', true);
    render7SegDigit(d2, '0', false);
    render7SegDigit(d3, '0', false);
  } else if (logicState === 'LOW') {
    render7SegDigit(d0, ' ', false);
    render7SegDigit(d1, '0', true);
    render7SegDigit(d2, '0', false);
    render7SegDigit(d3, '0', false);
  } else {
    render7SegDigit(d0, '-', false);
    render7SegDigit(d1, '-', false);
    render7SegDigit(d2, '-', false);
    render7SegDigit(d3, '-', false);
  }
}

/**
 * Syncs panel hardware displays with the latest engine evaluation output.
 */
export function applyEvaluationTelemetry(result) {
  const isShort = Boolean(result.shortCircuit);
  if (lastShortCircuit !== isShort) {
    lastShortCircuit = isShort;
    const scLed = document.getElementById('sc-led-pos5');
    if (scLed) {
      scLed.className = `led ${isShort ? 'led-red-on' : 'led-red-off'}`;
    }
  }

  const statusEl = document.getElementById('status-text');
  if (result.reversedPowerFault) {
    setStatus(
      'REVERSED IC POWER FAULT! Pin 14 is tied to GND and Pin 7 to +5V. Inspect highlighted power wires.',
      '',
      true
    );
  } else if (result.hasPowerShort || result.hasContentionShort) {
    setStatus(
      'SHORT CIRCUIT DETECTED! Circuit outputs halted — inspect highlighted wires and pins below.',
      '',
      true
    );
  } else if (result.hasOscillation) {
    setStatus(
      'OSCILLATION LOOP DETECTED! Combinational feedback fails to stabilize — inspect highlighted loop.',
      '',
      true
    );
  } else if (statusEl && statusEl.classList.contains('status-fault')) {
    setStatus(state.powerOn ? 'Circuit OK — fault resolved.' : 'Power OFF.', '', false);
  }

  result.ledStates.forEach((isOn, i) => {
    const val = Boolean(isOn);
    if (lastDispLedStates[i] === val) return;
    lastDispLedStates[i] = val;
    const ledEl = document.getElementById(`disp-led-${i}`);
    if (ledEl) {
      ledEl.className = `led ${val ? 'led-red-on' : 'led-red-off'}`;
    }
  });

  updateLogicProbeDisplay(result.probeState);
  updateDvmDisplay(result.dvmState);

  if (lastMaValue !== result.currentMa) {
    lastMaValue = result.currentMa;
    document.getElementById('ma-readout').textContent = `${result.currentMa} mA`;
    const angle = -48 + (result.currentMa / 100) * 96;
    document.getElementById('ma-needle').setAttribute('transform', `rotate(${angle} 60 64)`);
  }

  updateIcPowerVisuals();
  if (document.getElementById('fault-bar')) {
    renderFaultBar(result.faults || []);
  } else {
    syncWireFaultVisuals();
    updateFaultVisuals();
  }
}

/**
 * Starts or restarts the TTL clock generator timer based on clockRateIndex.
 */
export function restartClockTimer() {
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
  const hz = state.clockRates[state.clockRateIndex];
  if (hz === 0) return;

  const halfPeriodMs = Math.round(500 / hz);
  clockInterval = setInterval(() => {
    if (!state.powerOn) return;
    state.clockHigh = !state.clockHigh;
    document.getElementById('clock-led').className = `led ${state.clockHigh ? 'led-green-on' : 'led-green-off'}`;
    evaluateCircuit();
  }, halfPeriodMs);
}

/**
 * Syncs master power switch DOM attributes with state.powerOn.
 */
export function syncPowerSwitchUI() {
  const pwrSw = document.getElementById('main-power-sw');
  pwrSw.setAttribute('data-state', state.powerOn ? '1' : '0');
  pwrSw.setAttribute('aria-checked', String(state.powerOn));
  document.getElementById('power-led').className = `led ${state.powerOn ? 'led-red-on' : 'led-red-off'}`;
}

/**
 * Syncs all 8 Data Switches DOM states with state.dataSwitches.
 */
export function syncDataSwitchesUI() {
  for (let i = 0; i < 8; i++) {
    const val = state.dataSwitches[i] ? 1 : 0;
    const swEl = document.getElementById(`data-sw-${i}`);
    if (swEl) {
      swEl.setAttribute('data-state', String(val));
      swEl.setAttribute('aria-checked', String(Boolean(val)));
    }
  }
}

/**
 * Syncs Level Switches 0 & 1 DOM states with state.levelSwitches.
 */
export function syncLevelSwitchesUI() {
  [0, 1].forEach(idx => {
    const val = state.levelSwitches[idx] ? 1 : 0;
    const sw = document.getElementById(`lvl-sw-${idx}`);
    if (sw) {
      sw.setAttribute('data-state', String(val));
      sw.setAttribute('aria-checked', String(Boolean(val)));
    }
  });
}

/**
 * Syncs the active wire color button highlight with state.selectedWireColor.
 */
export function syncWireColorUI() {
  const options = Array.from(document.querySelectorAll('.wire-color-option[data-color]'));
  const hasMatch = options.some(btn => btn.dataset.color.toLowerCase() === String(state.selectedWireColor).toLowerCase());
  if (!hasMatch && options.length > 0) {
    state.selectedWireColor = options[0].dataset.color;
  }
  options.forEach(btn => {
    const isActive = btn.dataset.color.toLowerCase() === String(state.selectedWireColor).toLowerCase();
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
}

/**
 * Resets all 8 Data Switches to 0 and syncs their DOM switch states.
 */
export function resetDataSwitches() {
  for (let i = 0; i < 8; i++) {
    state.dataSwitches[i] = 0;
  }
  syncDataSwitchesUI();
}

/**
 * Populates the toolbar Presets Dropdown from the registered lab presets.
 */
export function populatePresetSelect(presets) {
  const selectEl = document.getElementById('preset-select');
  if (!selectEl) return;
  selectEl.innerHTML = '<option value="">Load Lab Preset...</option>';
  presets.forEach(preset => {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    selectEl.appendChild(opt);
  });
}

/**
 * Resets the Presets Dropdown back to the default placeholder option.
 */
export function resetPresetSelect() {
  const selectEl = document.getElementById('preset-select');
  if (selectEl) {
    selectEl.value = '';
  }
}

/**
 * Binds panel switches, clock controls, toolbar buttons, and history UI states.
 */
export function bindPanelControls({
  onBeforeProbeToggle,
  onClearWires,
  onResetBoard,
  onLoadPreset,
  onExport,
  onImportFile,
  onUndo,
  onRedo
}) {
  // Master Power Switch
  const pwrSw = document.getElementById('main-power-sw');
  const togglePower = () => {
    state.powerOn = !state.powerOn;
    syncPowerSwitchUI();
    evaluateCircuit();
    scheduleAutosave(state);
  };
  pwrSw.addEventListener('click', togglePower);
  pwrSw.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      togglePower();
    }
  });

  // Level Switches 0 & 1
  [0, 1].forEach(idx => {
    const sw = document.getElementById(`lvl-sw-${idx}`);
    const toggle = () => {
      state.levelSwitches[idx] = state.levelSwitches[idx] ? 0 : 1;
      sw.setAttribute('data-state', String(state.levelSwitches[idx]));
      sw.setAttribute('aria-checked', String(Boolean(state.levelSwitches[idx])));
      evaluateCircuit();
      scheduleAutosave(state);
    };
    sw.addEventListener('click', toggle);
    sw.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        toggle();
      }
    });
  });

  // Momentary Pulse Switches A & B
  const pulseABtn = document.getElementById('pulse-a-btn');
  const setPulseA = (val) => {
    state.pulseA = val;
    pulseABtn.classList.toggle('pressed', Boolean(val));
    evaluateCircuit();
  };
  pulseABtn.addEventListener('mousedown', () => setPulseA(1));
  pulseABtn.addEventListener('mouseup', () => setPulseA(0));
  pulseABtn.addEventListener('mouseleave', () => { if (state.pulseA) setPulseA(0); });
  pulseABtn.addEventListener('touchstart', (e) => { e.preventDefault(); setPulseA(1); });
  pulseABtn.addEventListener('touchend', () => setPulseA(0));

  const pulseBBtn = document.getElementById('pulse-b-btn');
  const setPulseB = (val) => {
    state.pulseB = val;
    pulseBBtn.classList.toggle('pressed', val === 0);
    evaluateCircuit();
  };
  pulseBBtn.addEventListener('mousedown', () => setPulseB(0));
  pulseBBtn.addEventListener('mouseup', () => setPulseB(1));
  pulseBBtn.addEventListener('mouseleave', () => { if (state.pulseB === 0) setPulseB(1); });
  pulseBBtn.addEventListener('touchstart', (e) => { e.preventDefault(); setPulseB(0); });
  pulseBBtn.addEventListener('touchend', () => setPulseB(1));

  // Clock Frequency Knob & Manual Step
  const freqKnob = document.getElementById('clk-freq-knob');
  const freqLabel = document.getElementById('clk-freq-label');
  const knobAngles = [-35, -10, 20, 50];
  const cycleClockRate = () => {
    state.clockRateIndex = (state.clockRateIndex + 1) % state.clockRates.length;
    const hz = state.clockRates[state.clockRateIndex];
    freqKnob.style.transform = `rotate(${knobAngles[state.clockRateIndex]}deg)`;
    freqLabel.textContent = hz === 0 ? 'MANUAL' : `${hz} Hz`;
    restartClockTimer();
  };
  freqKnob.addEventListener('click', cycleClockRate);
  freqKnob.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      cycleClockRate();
    }
  });

  document.getElementById('clk-step-btn').addEventListener('click', () => {
    state.clockHigh = !state.clockHigh;
    document.getElementById('clock-led').className = `led ${state.clockHigh ? 'led-green-on' : 'led-green-off'}`;
    evaluateCircuit();
  });

  // Wire Color Picker
  const wireColorOptions = document.querySelectorAll('.wire-color-option[data-color]');
  wireColorOptions.forEach(btn => {
    btn.addEventListener('click', () => {
      state.selectedWireColor = btn.dataset.color;
      syncWireColorUI();
      scheduleAutosave(state);
    });
  });

  // Logic Probe Mode Toggle
  const probeBtn = document.getElementById('btn-probe-mode');
  const probeLbl = document.getElementById('probe-mode-label');
  probeBtn.addEventListener('click', () => {
    state.probeMode = !state.probeMode;
    if (onBeforeProbeToggle) onBeforeProbeToggle();
    probeLbl.textContent = state.probeMode ? 'ON' : 'OFF';
    probeBtn.classList.toggle('active', state.probeMode);
    setStatus(
      state.probeMode
        ? 'LOGIC PROBE ACTIVE: Click any breadboard hole or panel socket to read its logic level & voltage.'
        : 'Logic Probe Mode OFF — back to normal jumper wiring.'
    );
  });

  // History Toolbar Buttons
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  undoBtn.addEventListener('click', onUndo);
  redoBtn.addEventListener('click', onRedo);

  onHistoryChange(({ canUndo, canRedo }) => {
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;
  });

  // Clear Wires, Reset Board, Export/Import & Lab Presets Dropdown
  document.getElementById('btn-clear-wires').addEventListener('click', onClearWires);
  document.getElementById('btn-reset-board').addEventListener('click', onResetBoard);

  const exportBtn = document.getElementById('btn-export');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      if (onExport) onExport();
    });
  }

  const importBtn = document.getElementById('btn-import');
  const importInput = document.getElementById('import-file-input');
  if (importBtn && importInput) {
    importBtn.addEventListener('click', () => {
      importInput.click();
    });
    importInput.addEventListener('change', () => {
      const file = importInput.files && importInput.files[0];
      importInput.value = '';
      if (file && onImportFile) {
        onImportFile(file);
      }
    });
  }

  const presetSelect = document.getElementById('preset-select');
  if (presetSelect) {
    presetSelect.addEventListener('change', () => {
      const presetId = presetSelect.value;
      if (!presetId) return;
      if (onLoadPreset) onLoadPreset(presetId);
      presetSelect.blur();
    });
  }
}
