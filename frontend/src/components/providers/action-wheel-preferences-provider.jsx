"use client";

import * as React from "react";
import {
  computeDefaultGlobalActionIds,
  computeDefaultPageActionIds,
  MAX_WHEEL_ACTIONS,
  WHEEL_PAGE_KEYS,
  GLOBAL_PAGE_KEY,
} from "@/components/action-wheel/actions-catalog";

const STORAGE_KEY = "action_wheel_preferences";

// `code` is the physical key (KeyboardEvent.code), not the character it
// produces - required for Alt-based shortcuts to work on macOS, where
// Option+letter composes an accented character instead of reporting the
// plain letter in `event.key`. See wheel-keyboard-utils.js.
export const DEFAULT_SHORTCUT = { code: "KeyA", alt: true, ctrl: false, shift: false, meta: false };

const DEFAULT_PREFERENCES = {
  shortcut: DEFAULT_SHORTCUT,
  showLabels: true,
  showNumbers: true,
  animationsEnabled: true,
  globalActionIds: null, // null => use catalog defaults
  pageActionIds: {}, // { [pageKey]: actionId[] } - absent key => use catalog defaults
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

// Ordered list of action ids: dedupes and caps at MAX_WHEEL_ACTIONS, or null
// if value isn't a usable list (meaning "use the catalog defaults").
function sanitizeActionIdList(value) {
  if (!Array.isArray(value)) return null;
  const seen = new Set();
  const result = [];
  for (const id of value) {
    if (typeof id !== "string" || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_WHEEL_ACTIONS) break;
  }
  return result;
}

function sanitizePreferences(value) {
  if (!value || typeof value !== "object") return DEFAULT_PREFERENCES;

  const pageActionIdsRaw = value.pageActionIds && typeof value.pageActionIds === "object" ? value.pageActionIds : {};
  const pageActionIds = {};
  for (const pageKey of WHEEL_PAGE_KEYS) {
    if (pageKey === GLOBAL_PAGE_KEY) continue;
    const sanitized = sanitizeActionIdList(pageActionIdsRaw[pageKey]);
    if (sanitized) pageActionIds[pageKey] = sanitized;
  }

  return {
    shortcut: sanitizeShortcut(value.shortcut),
    showLabels: value.showLabels ?? DEFAULT_PREFERENCES.showLabels,
    showNumbers: value.showNumbers ?? DEFAULT_PREFERENCES.showNumbers,
    animationsEnabled: value.animationsEnabled ?? DEFAULT_PREFERENCES.animationsEnabled,
    globalActionIds: sanitizeActionIdList(value.globalActionIds),
    pageActionIds,
  };
}

const ActionWheelPreferencesContext = React.createContext({
  preferences: DEFAULT_PREFERENCES,
  setPreferences: () => {},
  updatePreferences: () => {},
  getEffectiveGlobalActionIds: () => [],
  getEffectivePageActionIds: () => [],
  setGlobalActionIds: () => {},
  setPageActionIds: () => {},
  resetGlobalActionIds: () => {},
  resetPageActionIds: () => {},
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

  const getEffectiveGlobalActionIds = React.useCallback(
    () => preferences.globalActionIds ?? computeDefaultGlobalActionIds(),
    [preferences.globalActionIds]
  );

  const getEffectivePageActionIds = React.useCallback(
    (pageKey) => preferences.pageActionIds[pageKey] ?? computeDefaultPageActionIds(pageKey),
    [preferences.pageActionIds]
  );

  const setGlobalActionIds = React.useCallback(
    (ids) => setPreferences((current) => ({ ...current, globalActionIds: ids })),
    [setPreferences]
  );

  const setPageActionIds = React.useCallback(
    (pageKey, ids) =>
      setPreferences((current) => ({
        ...current,
        pageActionIds: { ...current.pageActionIds, [pageKey]: ids },
      })),
    [setPreferences]
  );

  const resetGlobalActionIds = React.useCallback(() => setGlobalActionIds(null), [setGlobalActionIds]);

  const resetPageActionIds = React.useCallback(
    (pageKey) =>
      setPreferences((current) => {
        const nextPageActionIds = { ...current.pageActionIds };
        delete nextPageActionIds[pageKey];
        return { ...current, pageActionIds: nextPageActionIds };
      }),
    [setPreferences]
  );

  const resetAll = React.useCallback(() => setPreferences(DEFAULT_PREFERENCES), [setPreferences]);

  const contextValue = React.useMemo(
    () => ({
      preferences,
      setPreferences,
      updatePreferences,
      getEffectiveGlobalActionIds,
      getEffectivePageActionIds,
      setGlobalActionIds,
      setPageActionIds,
      resetGlobalActionIds,
      resetPageActionIds,
      resetAll,
    }),
    [
      preferences,
      setPreferences,
      updatePreferences,
      getEffectiveGlobalActionIds,
      getEffectivePageActionIds,
      setGlobalActionIds,
      setPageActionIds,
      resetGlobalActionIds,
      resetPageActionIds,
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
