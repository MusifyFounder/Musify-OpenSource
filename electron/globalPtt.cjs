const { uIOhook, UiohookKey } = require('uiohook-napi');

let isRecordingKeyHeld = false;
let isPttActive = false;
let currentShortcut = 'Alt+Space';
let parsedShortcut = null;
let onStartCallback = null;
let onStopCallback = null;
let isStarted = false;

// Normalize key name to UiohookKey constant
function getKeycodeFromName(name) {
  if (!name || typeof name !== 'string') return null;
  const clean = name.trim();
  const lower = clean.toLowerCase();

  if (lower === 'space') return UiohookKey.Space;
  if (lower === 'enter' || lower === 'return') return UiohookKey.Enter;
  if (lower === 'tab') return UiohookKey.Tab;
  if (lower === 'escape' || lower === 'esc') return UiohookKey.Escape;
  if (lower === 'backspace') return UiohookKey.Backspace;
  if (lower === 'capslock') return UiohookKey.CapsLock;
  if (lower === 'alt') return UiohookKey.Alt;
  if (lower === 'ctrl' || lower === 'control') return UiohookKey.Ctrl;
  if (lower === 'shift') return UiohookKey.Shift;
  if (lower === 'meta' || lower === 'win' || lower === 'cmd') return UiohookKey.Meta;

  // Single character A-Z or 0-9
  if (clean.length === 1) {
    const upper = clean.toUpperCase();
    if (UiohookKey[upper] !== undefined) return UiohookKey[upper];
  }

  // F-keys: F1 to F24
  const fMatch = clean.match(/^f([0-9]{1,2})$/i);
  if (fMatch) {
    const fKey = `F${fMatch[1]}`;
    if (UiohookKey[fKey] !== undefined) return UiohookKey[fKey];
  }

  // Capitalized lookup
  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
  if (UiohookKey[capitalized] !== undefined) return UiohookKey[capitalized];

  return null;
}

function parseShortcut(shortcutStr) {
  if (!shortcutStr || typeof shortcutStr !== 'string') {
    return { alt: true, ctrl: false, shift: false, meta: false, mainKeyName: 'Space', targetKeycode: UiohookKey.Space };
  }

  const parts = shortcutStr
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!parts.length) {
    return { alt: true, ctrl: false, shift: false, meta: false, mainKeyName: 'Space', targetKeycode: UiohookKey.Space };
  }

  let alt = false;
  let ctrl = false;
  let shift = false;
  let meta = false;
  let mainKeyName = null;

  for (const part of parts) {
    const p = part.toLowerCase();
    if (p === 'alt' || p === 'option') {
      alt = true;
    } else if (p === 'ctrl' || p === 'control') {
      ctrl = true;
    } else if (p === 'shift') {
      shift = true;
    } else if (p === 'meta' || p === 'cmd' || p === 'command' || p === 'win' || p === 'super') {
      meta = true;
    } else {
      mainKeyName = part;
    }
  }

  // Fallback if only modifier specified
  if (!mainKeyName && parts.length === 1) {
    mainKeyName = parts[0];
  }

  const targetKeycode = mainKeyName ? getKeycodeFromName(mainKeyName) : null;

  return {
    alt,
    ctrl,
    shift,
    meta,
    mainKeyName,
    targetKeycode,
  };
}

function isMatchKeyDown(e, parsed) {
  if (!parsed) return false;

  // Main keycode match
  if (parsed.targetKeycode !== null && e.keycode !== parsed.targetKeycode) {
    // Modifier-as-primary-key match (e.g. holding Alt alone)
    if (parsed.mainKeyName?.toLowerCase() === 'alt' && (e.keycode === 56 || e.keycode === 3640)) return true;
    if (parsed.mainKeyName?.toLowerCase() === 'ctrl' && (e.keycode === 29 || e.keycode === 3613)) return true;
    if (parsed.mainKeyName?.toLowerCase() === 'shift' && (e.keycode === 42 || e.keycode === 54)) return true;
    return false;
  }

  // Modifiers check
  if (parsed.alt && !e.altKey && e.keycode !== 56 && e.keycode !== 3640) return false;
  if (parsed.ctrl && !e.ctrlKey && e.keycode !== 29 && e.keycode !== 3613) return false;
  if (parsed.shift && !e.shiftKey && e.keycode !== 42 && e.keycode !== 54) return false;
  if (parsed.meta && !e.metaKey && e.keycode !== 3675 && e.keycode !== 3676) return false;

  return true;
}

function isMatchKeyUp(e, parsed) {
  if (!parsed) return false;

  // If primary key was released
  if (parsed.targetKeycode !== null && e.keycode === parsed.targetKeycode) {
    return true;
  }

  // If any required modifier was released
  if (parsed.alt && (e.keycode === 56 || e.keycode === 3640)) return true;
  if (parsed.ctrl && (e.keycode === 29 || e.keycode === 3613)) return true;
  if (parsed.shift && (e.keycode === 42 || e.keycode === 54)) return true;
  if (parsed.meta && (e.keycode === 3675 || e.keycode === 3676)) return true;

  return false;
}

function handleKeyDown(e) {
  if (e && e.repeat) return;
  if (!parsedShortcut) return;

  if (isMatchKeyDown(e, parsedShortcut)) {
    if (isRecordingKeyHeld) return;
    isRecordingKeyHeld = true;
    isPttActive = true;
    if (typeof onStartCallback === 'function') {
      try {
        onStartCallback();
      } catch (err) {
        console.error('Error invoking PTT onStart callback:', err);
      }
    }
  }
}

function handleKeyUp(e) {
  if (!parsedShortcut) return;

  if (isRecordingKeyHeld && isMatchKeyUp(e, parsedShortcut)) {
    isRecordingKeyHeld = false;
    isPttActive = false;
    if (typeof onStopCallback === 'function') {
      try {
        onStopCallback();
      } catch (err) {
        console.error('Error invoking PTT onStop callback:', err);
      }
    }
  }
}

function initGlobalPTT({ initialShortcut = 'Alt+Space', onStartVoice, onStopVoice }) {
  currentShortcut = initialShortcut || 'Alt+Space';
  parsedShortcut = parseShortcut(currentShortcut);
  onStartCallback = onStartVoice;
  onStopCallback = onStopVoice;

  if (!isStarted) {
    try {
      uIOhook.on('keydown', handleKeyDown);
      uIOhook.on('keyup', handleKeyUp);
      uIOhook.start();
      isStarted = true;
      console.log(`Global Push-to-Talk active with shortcut: "${currentShortcut}"`);
    } catch (err) {
      console.warn('Failed to start uIOhook global listener:', err.message);
    }
  }
}

function updateShortcut(newShortcut) {
  if (!newShortcut || typeof newShortcut !== 'string') return false;
  currentShortcut = newShortcut.trim();
  parsedShortcut = parseShortcut(currentShortcut);
  isRecordingKeyHeld = false;
  isPttActive = false;
  console.log(`Global Push-to-Talk shortcut updated to: "${currentShortcut}"`);
  return true;
}

function getShortcut() {
  return currentShortcut;
}

function destroyGlobalPTT() {
  if (isStarted) {
    try {
      uIOhook.stop();
    } catch (_e) {}
    isStarted = false;
    isRecordingKeyHeld = false;
    isPttActive = false;
  }
}

module.exports = {
  initGlobalPTT,
  updateShortcut,
  getShortcut,
  destroyGlobalPTT,
  parseShortcut,
};
