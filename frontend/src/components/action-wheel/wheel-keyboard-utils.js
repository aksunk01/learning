// Shared keyboard-safety helpers used by both the global activation
// shortcut and the in-wheel number-key handling, so "don't steal keystrokes
// from typing" is enforced identically in both places.

export function isTypingTarget(target) {
  if (!target || typeof target.closest !== "function") return false;
  return !!target.closest(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="alertdialog"]'
  );
}

// Matches on event.code (the physical key), not event.key. On macOS, Option
// (the browser's "Alt") recomposes letter keys into accented characters at
// the OS level - Option+A reports event.key === "å", not "a" - so matching
// on `key` silently breaks every Alt-based shortcut for Mac users. `code`
// reports the physical key ("KeyA") regardless of what character modifier
// keys turned it into, so it works the same on every platform/layout.
export function matchesShortcut(event, shortcut) {
  if (!shortcut) return false;
  return (
    event.code === shortcut.code &&
    event.altKey === !!shortcut.alt &&
    event.ctrlKey === !!shortcut.ctrl &&
    event.shiftKey === !!shortcut.shift &&
    event.metaKey === !!shortcut.meta
  );
}

function isMacPlatform() {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.userAgentData?.platform || navigator.platform || "");
}

// Turns a KeyboardEvent.code like "KeyA"/"Digit1"/"Space" into a short
// display label ("A"/"1"/"Space").
function codeToLabel(code) {
  if (!code) return "";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return code;
}

export function formatShortcut(shortcut) {
  if (!shortcut) return "";
  const mac = isMacPlatform();
  const parts = [];
  if (shortcut.ctrl) parts.push(mac ? "⌃" : "Ctrl");
  if (shortcut.alt) parts.push(mac ? "⌥" : "Alt");
  if (shortcut.shift) parts.push(mac ? "⇧" : "Shift");
  if (shortcut.meta) parts.push(mac ? "⌘" : "Meta");
  parts.push(codeToLabel(shortcut.code));
  return parts.join(mac ? "" : "+");
}

// Maps a numeric keyboard digit (standard row "1".."9"/"0" or numpad
// "Numpad1".."Numpad9"/"Numpad0") to a 1-based slot number (0 means the
// 10th slot, matching MAX_WHEEL_ACTIONS), or null if the key isn't a
// supported digit.
export function digitKeyToSlot(event) {
  if (/^Digit[1-9]$/.test(event.code)) return Number(event.code.slice(5));
  if (event.code === "Digit0") return 10;
  if (/^Numpad[1-9]$/.test(event.code)) return Number(event.code.slice(6));
  if (event.code === "Numpad0") return 10;
  if (/^[1-9]$/.test(event.key)) return Number(event.key);
  if (event.key === "0") return 10;
  return null;
}
