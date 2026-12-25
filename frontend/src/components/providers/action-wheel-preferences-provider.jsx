"use client";

import * as React from "react";
import {
  computeDefaultGlobalSlots,
  computeDefaultPageSlots,
  WHEEL_PAGE_KEYS,
  GLOBAL_PAGE_KEY,
} from "@/components/action-wheel/actions-catalog";

const STORAGE_KEY = "action_wheel_preferences";
const SEGMENT_COUNTS = [4, 6, 8];
const ACTIVATIONS = ["hover", "click"];

// `code` is the physical key (KeyboardEvent.code), not the character it
// produces - required for Alt-based shortcuts to work on macOS, where
// Option+letter composes an accented character instead of reporting the
// plain letter in `event.key`. See wheel-keyboard-utils.js.
export const DEFAULT_SHORTCUT = { code: "KeyA", alt: true, ctrl: false, shift: false, meta: false };

const DEFAULT_PREFERENCES = {
  segmentCount: 4,
  activation: "hover",
  shortcut: DEFAULT_SHORTCUT,
  showLabels: true,
  showNumbers: true,
  animationsEnabled: true,
  globalSlots: null, // null => use catalog defaults for current segmentCount
  pageSlots: {}, // { [pageKey]: { [slot]: actionId | null } } - absent key => use catalog defaults
};

function sanitizeShortcut(value) {
  if (!value || typeof value !== "object" || typeof value.code !== "string" || !value.code) {
    return DEFAULT_SHORTCUT;
  }
  return {
    code: value.code,
    alt: !!value.alt,
    ctrl: !!value.ctrl,
    shift: !!value.shift,
    meta: !!value.meta,
  };
}

function sanitizeSlotMap(value) {
  if (!value || typeof value !== "object") return null;
  const result = {};
  for (const [slot, actionId] of Object.entries(value)) {
    if (!/^\d+$/.test(slot)) continue;
    if (actionId === null || typeof actionId === "string") {
      result[slot] = actionId;
    }
  }
  return result;
}

function sanitizePreferences(value) {
  if (!value || typeof value !== "object") return DEFAULT_PREFERENCES;

  const segmentCount = SEGMENT_COUNTS.includes(value.segmentCount) ? value.segmentCount : DEFAULT_PREFERENCES.segmentCount;
  const activation = ACTIVATIONS.includes(value.activation) ? value.activation : DEFAULT_PREFERENCES.activation;

  const pageSlotsRaw = value.pageSlots && typeof value.pageSlots === "object" ? value.pageSlots : {};
  const pageSlots = {};
  for (const pageKey of WHEEL_PAGE_KEYS) {
    if (pageKey === GLOBAL_PAGE_KEY) continue;
    const sanitized = sanitizeSlotMap(pageSlotsRaw[pageKey]);
    if (sanitized) pageSlots[pageKey] = sanitized;
  }

  return {
    segmentCount,
    activation,
    shortcut: sanitizeShortcut(value.shortcut),
    showLabels: value.showLabels ?? DEFAULT_PREFERENCES.showLabels,
    showNumbers: value.showNumbers ?? DEFAULT_PREFERENCES.showNumbers,
    animationsEnabled: value.animationsEnabled ?? DEFAULT_PREFERENCES.animationsEnabled,
    globalSlots: sanitizeSlotMap(value.globalSlots),
    pageSlots,
  };
}

const ActionWheelPreferencesContext = React.createContext({
  preferences: DEFAULT_PREFERENCES,
  setPreferences: () => {},
  updatePreferences: () => {},
  getEffectiveGlobalSlots: () => ({}),
  getEffectivePageSlots: () => ({}),
  setGlobalSlots: () => {},
  setPageSlots: () => {},
  resetGlobalSlots: () => {},
  resetPageSlots: () => {},
  resetAll: () => {},
});

export function ActionWheelPreferencesProvider({ children }) {
  const [preferences, setPreferencesState] = React.useState(DEFAULT_PREFERENCES);

  React.useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (stored) setPreferencesState(sanitizePreferences(stored));
    } catch {
      // Keep defaults if stored value is missing or malformed.
    }
  }, []);

  const persist = React.useCallback((next) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  }, []);

  const setPreferences = React.useCallback(
    (updater) => {
      setPreferencesState((current) => {
        const next = sanitizePreferences(typeof updater === "function" ? updater(current) : updater);
        return persist(next);
      });
    },
    [persist]
  );

  const updatePreferences = React.useCallback(
    (partial) => {
      setPreferences((current) => ({ ...current, ...partial }));
    },
    [setPreferences]
  );

  const getEffectiveGlobalSlots = React.useCallback(
    (segmentCount = preferences.segmentCount) =>
      preferences.globalSlots ?? computeDefaultGlobalSlots(segmentCount),
    [preferences.globalSlots, preferences.segmentCount]
  );

  const getEffectivePageSlots = React.useCallback(
    (pageKey, segmentCount = preferences.segmentCount) =>
      preferences.pageSlots[pageKey] ?? computeDefaultPageSlots(pageKey, segmentCount),
    [preferences.pageSlots, preferences.segmentCount]
  );

  const setGlobalSlots = React.useCallback(
    (slots) => setPreferences((current) => ({ ...current, globalSlots: slots })),
    [setPreferences]
  );

  const setPageSlots = React.useCallback(
    (pageKey, slots) =>
      setPreferences((current) => ({
        ...current,
        pageSlots: { ...current.pageSlots, [pageKey]: slots },
      })),
    [setPreferences]
  );

  const resetGlobalSlots = React.useCallback(() => setGlobalSlots(null), [setGlobalSlots]);

  const resetPageSlots = React.useCallback(
    (pageKey) =>
      setPreferences((current) => {
        const nextPageSlots = { ...current.pageSlots };
        delete nextPageSlots[pageKey];
        return { ...current, pageSlots: nextPageSlots };
      }),
    [setPreferences]
  );

  const resetAll = React.useCallback(() => setPreferences(DEFAULT_PREFERENCES), [setPreferences]);

  const contextValue = React.useMemo(
    () => ({
      preferences,
      setPreferences,
      updatePreferences,
      getEffectiveGlobalSlots,
      getEffectivePageSlots,
      setGlobalSlots,
      setPageSlots,
      resetGlobalSlots,
      resetPageSlots,
      resetAll,
    }),
    [
      preferences,
      setPreferences,
      updatePreferences,
      getEffectiveGlobalSlots,
      getEffectivePageSlots,
      setGlobalSlots,
      setPageSlots,
      resetGlobalSlots,
      resetPageSlots,
      resetAll,
    ]
  );

  return (
    <ActionWheelPreferencesContext.Provider value={contextValue}>
      {children}
    </ActionWheelPreferencesContext.Provider>
  );
}

export function useActionWheelPreferences() {
  return React.useContext(ActionWheelPreferencesContext);
}
