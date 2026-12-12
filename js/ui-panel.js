/* ============================================================================
 * AT-700 Panel Controls, 7-Segment Displays, 3-State Probe, DVM & mA Meter
 * ============================================================================ */

import { state } from './state.js';
import { evaluateCircuit } from './engine.js';
import { onHistoryChange } from './history.js';
import { updateIcPowerVisuals } from './ui-breadboard.js';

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

function render7SegDigit(svgEl, char, showDot = false) {
  const active = new Set(SEG_MAP[char] || []);
  const onCol = '#ff2a2a';
  const offCol = '#271212';

  svgEl.innerHTML = `
    <polygon points="8,4 32,4 28,9 12,9" fill="${active.has('a') ? onCol : offCol}" />
    <polygon points="33,5 36,29 31,27 29,10" fill="${active.has('b') ? onCol : offCol}" />
    <polygon points="36,33 33,57 29,52 31,35" fill="${active.has('c') ? onCol : offCol}" />
    <polygon points="12,53 28,53 32,58 8,58" fill="${active.has('d') ? onCol : offCol}" />
    <polygon points="4,33 9,35 11,52 7,57" fill="${active.has('e') ? onCol : offCol}" />
    <polygon points="7,5 11,10 9,27 4,29" fill="${active.has('f') ? onCol : offCol}" />
    <polygon points="9,31 12,28 28,28 31,31 28,34 12,34" fill="${active.has('g') ? onCol : offCol}" />
    <circle cx="37" cy="57" r="2.5" fill="${showDot ? onCol : offCol}" />
  `;
}

function updateLogicProbeDisplay(logicState) {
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
  const scLed = document.getElementById('sc-led-pos5');
  scLed.className = `led ${result.shortCircuit ? 'led-red-on' : 'led-red-off'}`;

  if (result.reversedPowerFault) {
    setStatus(
      'REVERSED IC POWER FAULT! Pin 14 is tied to GND and Pin 7 to +5V. Disconnect or swap power leads immediately.',
      '',
      true
    );
  } else if (result.hasContentionShort) {
    setStatus(
      'SHORT CIRCUIT DETECTED! +5V is tied directly to GND or two outputs are fighting. Remove the conflicting wire.',
      '',
      true
    );
  }

  result.ledStates.forEach((isOn, i) => {
    const ledEl = document.getElementById(`disp-led-${i}`);
    if (ledEl) {
      ledEl.className = `led ${isOn ? 'led-red-on' : 'led-red-off'}`;
    }
  });

  updateLogicProbeDisplay(result.probeState);
  updateDvmDisplay(result.dvmState);

  document.getElementById('ma-readout').textContent = `${result.currentMa} mA`;
  const angle = -48 + (result.currentMa / 100) * 96;
  document.getElementById('ma-needle').setAttribute('transform', `rotate(${angle} 60 64)`);

  updateIcPowerVisuals();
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
 * Resets all 8 Data Switches to 0 and syncs their DOM switch states.
 */
export function resetDataSwitches() {
  for (let i = 0; i < 8; i++) {
    state.dataSwitches[i] = 0;
    const swEl = document.getElementById(`data-sw-${i}`);
    if (swEl) {
      swEl.setAttribute('data-state', '0');
      swEl.setAttribute('aria-checked', 'false');
    }
  }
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
  onUndo,
  onRedo
}) {
  // Master Power Switch
  const pwrSw = document.getElementById('main-power-sw');
  const togglePower = () => {
    state.powerOn = !state.powerOn;
    syncPowerSwitchUI();
    evaluateCircuit();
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
  document.querySelectorAll('.wire-color-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.selectedWireColor = btn.dataset.color;
      document.querySelectorAll('.wire-color-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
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

  // Clear Wires, Reset Board, Lab Presets Dropdown
  document.getElementById('btn-clear-wires').addEventListener('click', onClearWires);
  document.getElementById('btn-reset-board').addEventListener('click', onResetBoard);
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
