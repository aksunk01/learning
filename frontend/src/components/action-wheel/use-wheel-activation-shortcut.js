"use client";

import * as React from "react";
import { isTypingTarget, matchesShortcut } from "./wheel-keyboard-utils";

// Global, app-wide keyboard shortcut that opens/closes the action wheel.
// Mount once (e.g. in AppDock, which already renders the wheel trigger).
export function useWheelActivationShortcut(shortcut, onToggle) {
  React.useEffect(() => {
    function handleKeyDown(event) {
      if (event.repeat) return;
      if (isTypingTarget(event.target)) return;
      if (!matchesShortcut(event, shortcut)) return;

      event.preventDefault();
      onToggle();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [shortcut, onToggle]);
}
