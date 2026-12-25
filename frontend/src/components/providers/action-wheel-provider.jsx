"use client";

import * as React from "react";
import { getCatalogEntry, GLOBAL_PAGE_KEY } from "@/components/action-wheel/actions-catalog";

// Live action registry for the action wheel. Pages register only
// {id, execute, visible?, disabled?} for ids that exist in the static
// actions-catalog; label/icon/defaultSlot come from the catalog so there is
// one source of truth. Only one contextual page is ever mounted at a time
// (app router routes are mutually exclusive), so contextual registration is
// a single slot rather than a map keyed by page.
const ActionWheelContext = React.createContext({
  globalActions: [],
  contextual: null, // { pageKey, actions } | null
  registerGlobalActions: () => {},
  registerContextualActions: () => {},
});

function resolveActions(pageKey, liveActions) {
  return liveActions
    .map((live) => {
      const entry = getCatalogEntry(live.id);
      if (!entry || entry.pageKey !== pageKey) return null;
      return {
        id: entry.id,
        label: entry.label,
        icon: entry.icon,
        defaultSlot: entry.defaultSlot,
        pageKey,
        execute: live.execute,
        visible: live.visible ?? true,
        disabled: live.disabled ?? false,
      };
    })
    .filter(Boolean);
}

export function ActionWheelProvider({ children }) {
  const [globalActions, setGlobalActions] = React.useState([]);
  const [contextual, setContextual] = React.useState(null);

  const registerGlobalActions = React.useCallback((liveActions) => {
    setGlobalActions(resolveActions(GLOBAL_PAGE_KEY, liveActions));
    return () => setGlobalActions([]);
  }, []);

  const registerContextualActions = React.useCallback((pageKey, liveActions) => {
    setContextual({ pageKey, actions: resolveActions(pageKey, liveActions) });
    return () => {
      setContextual((current) => (current?.pageKey === pageKey ? null : current));
    };
  }, []);

  const contextValue = React.useMemo(
    () => ({ globalActions, contextual, registerGlobalActions, registerContextualActions }),
    [globalActions, contextual, registerGlobalActions, registerContextualActions]
  );

  return <ActionWheelContext.Provider value={contextValue}>{children}</ActionWheelContext.Provider>;
}

// liveActions must be a memoized array ([{id, execute, visible?, disabled?}]).
export function useWheelActions(pageKey, liveActions) {
  const { registerContextualActions } = React.useContext(ActionWheelContext);
  React.useEffect(() => {
    return registerContextualActions(pageKey, liveActions);
  }, [registerContextualActions, pageKey, liveActions]);
}

// liveActions must be a memoized array; intended to be called exactly once
// from a component mounted for the lifetime of the app (e.g. in layout).
export function useRegisterGlobalActions(liveActions) {
  const { registerGlobalActions } = React.useContext(ActionWheelContext);
  React.useEffect(() => {
    return registerGlobalActions(liveActions);
  }, [registerGlobalActions, liveActions]);
}

// Returns the full set of actions relevant to what's on screen right now:
// the live contextual actions for the currently mounted page (if any) plus
// the live global actions. Used by the wheel UI.
export function useActiveWheelActions() {
  const { globalActions, contextual } = React.useContext(ActionWheelContext);
  return React.useMemo(
    () => ({
      pageKey: contextual?.pageKey ?? null,
      contextualActions: contextual?.actions ?? [],
      globalActions,
    }),
    [contextual, globalActions]
  );
}
