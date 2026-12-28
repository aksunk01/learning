"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { XIcon, PlusIcon } from "lucide-react";
import { useActiveWheelActions } from "@/components/providers/action-wheel-provider";
import { useActionWheelPreferences } from "@/components/providers/action-wheel-preferences-provider";
import { isTypingTarget, digitKeyToSlot } from "@/components/action-wheel/wheel-keyboard-utils";
import { MAX_WHEEL_ACTIONS } from "@/components/action-wheel/actions-catalog";

const SMALL_VIEWPORT_WIDTH = 480;
const SMALL_VIEWPORT_SCALE = 0.72;
const CARD_WIDTH = 128;
const CARD_HEIGHT = 64;
const HUB_SIZE = 132;
const MIN_RING_RADIUS = 210;
// Extra breathing room beyond the minimum distance needed so adjacent
// cards' bounding circles don't touch.
const RING_PADDING = 1.1;
const CARD_BOUNDING_RADIUS = Math.hypot(CARD_WIDTH / 2, CARD_HEIGHT / 2);

// Distance from the center hub to each action card, in pixels. Derived from
// how many actions are shown so the ring is always just wide enough for
// that many cards not to overlap - the wheel auto-sizes from 1 up to
// MAX_WHEEL_ACTIONS.
function ringRadiusForCount(count) {
  if (count <= 1) return MIN_RING_RADIUS;
  const required = (CARD_BOUNDING_RADIUS * RING_PADDING) / Math.sin(Math.PI / count);
  return Math.max(MIN_RING_RADIUS, required);
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Builds the ordered, resolved action list for the wheel: global actions
// first (same position on every page), then this page's own actions (minus
// any already shown globally), capped at MAX_WHEEL_ACTIONS. The wheel
// auto-sizes to however many actions this resolves to - there are no empty
// placeholder slots.
function buildActions({ contextualActions, globalActions, pageKey, getEffectiveGlobalActionIds, getEffectivePageActionIds }) {
  const allActions = new Map([...contextualActions, ...globalActions].map((a) => [a.id, a]));
  const globalIds = getEffectiveGlobalActionIds();
  const pageIds = pageKey ? getEffectivePageActionIds(pageKey) : [];
  const orderedIds = [...globalIds, ...pageIds.filter((id) => !globalIds.includes(id))];

  const resolved = [];
  for (const id of orderedIds) {
    const action = allActions.get(id);
    if (action && action.visible !== false) resolved.push(action);
    if (resolved.length >= MAX_WHEEL_ACTIONS) break;
  }
  return resolved.map((action, index) => ({ slot: index + 1, action }));
}

export function ActionWheel({
  open,
  openedVia,
  anchorRef,
  onClose,
  onActionExecuted,
}) {
  const { pageKey, contextualActions, globalActions } = useActiveWheelActions();
  const { preferences, getEffectiveGlobalActionIds, getEffectivePageActionIds } = useActionWheelPreferences();
  const { showLabels, showNumbers, animationsEnabled } = preferences;

  const rootRef = React.useRef(null);
  const buttonRefs = React.useRef(new Map());
  const [highlightedId, setHighlightedId] = React.useState(null);
  const [focusedSlot, setFocusedSlot] = React.useState(null);
  const [mounted, setMounted] = React.useState(false);
  const [scale, setScale] = React.useState(1);

  React.useEffect(() => setMounted(true), []);

  const slots = React.useMemo(
    () => buildActions({ contextualActions, globalActions, pageKey, getEffectiveGlobalActionIds, getEffectivePageActionIds }),
    [contextualActions, globalActions, pageKey, getEffectiveGlobalActionIds, getEffectivePageActionIds]
  );
  const segmentCount = slots.length;

  // Shrink the whole layout on small viewports rather than anchoring/clamping
  // to a trigger - the wheel is now a centered modal.
  React.useEffect(() => {
    if (!open) return;
    const recompute = () => setScale(window.innerWidth <= SMALL_VIEWPORT_WIDTH ? SMALL_VIEWPORT_SCALE : 1);
    recompute();
    window.addEventListener("resize", recompute);
    return () => window.removeEventListener("resize", recompute);
  }, [open]);

  // Reset transient highlight/focus state whenever the wheel closes, and
  // seed keyboard focus onto the first available card when opened via keyboard.
  React.useEffect(() => {
    if (!open) {
      setHighlightedId(null);
      setFocusedSlot(null);
      return;
    }
    if (openedVia === "keyboard") {
      const first = slots.find((s) => s.action && !s.action.disabled) ?? slots[0];
      if (first) {
        setFocusedSlot(first.slot);
        requestAnimationFrame(() => buttonRefs.current.get(first.slot)?.focus());
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, openedVia]);

  const closeAndRestoreFocus = React.useCallback(() => {
    onClose?.();
    anchorRef.current?.focus?.();
  }, [onClose, anchorRef]);

  const runAction = React.useCallback(
    (action) => {
      if (!action || action.disabled) return;
      action.execute();
      onActionExecuted?.();
      anchorRef.current?.focus?.();
    },
    [onActionExecuted, anchorRef]
  );

  // Keyboard handling: only attached while open.
  React.useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event) => {
      if (event.repeat || isTypingTarget(event.target)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        closeAndRestoreFocus();
        return;
      }

      const digitSlot = digitKeyToSlot(event);
      if (digitSlot !== null) {
        const entry = slots.find((s) => s.slot === digitSlot);
        if (entry?.action && !entry.action.disabled) {
          event.preventDefault();
          runAction(entry.action);
        }
        return;
      }

      if (["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        const dir = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
        setFocusedSlot((current) => {
          const base = current ?? slots[0]?.slot ?? 1;
          let next = base;
          for (let i = 0; i < segmentCount; i += 1) {
            next = ((next - 1 + dir + segmentCount) % segmentCount) + 1;
            if (next === base) break;
          }
          buttonRefs.current.get(next)?.focus();
          return next;
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, slots, segmentCount, closeAndRestoreFocus, runAction]);

  // Clicking the backdrop (anything outside the card) dismisses the wheel,
  // regardless of how it was opened.
  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        closeAndRestoreFocus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, openedVia, closeAndRestoreFocus]);

  if (!mounted || !open) return null;

  const reduceMotion = prefersReducedMotion() || !animationsEnabled;
  const ringR = ringRadiusForCount(segmentCount) * scale;
  const cardWidth = CARD_WIDTH * scale;
  const cardHeight = CARD_HEIGHT * scale;
  const hubSize = HUB_SIZE * scale;

  // Cards sit evenly around a full circle, starting straight up and going
  // clockwise, so slot 1 lands at the top the way the design shows it.
  const slotPosition = (index) => {
    const angle = (-90 + index * (360 / segmentCount)) * (Math.PI / 180);
    return { x: ringR * Math.cos(angle), y: ringR * Math.sin(angle) };
  };

  // With no actions configured, size the box to just the hub.
  const maxX = segmentCount === 0 ? hubSize / 2 : Math.max(...slots.map((_, i) => Math.abs(slotPosition(i).x))) + cardWidth / 2;
  const maxY = segmentCount === 0 ? hubSize / 2 : Math.max(...slots.map((_, i) => Math.abs(slotPosition(i).y))) + cardHeight / 2;
  const boxWidth = maxX * 2;
  const boxHeight = maxY * 2;
  const centerX = boxWidth / 2;
  const centerY = boxHeight / 2;

  const modal = (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        ref={rootRef}
        role="menu"
        aria-label="Quick actions"
        className={`relative flex max-h-[90vh] max-w-[95vw] flex-col items-center overflow-auto rounded-[2.5rem] border border-border/40 bg-popover px-8 py-7 text-popover-foreground shadow-2xl ${
          reduceMotion ? "opacity-100" : "animate-in fade-in zoom-in-95 duration-150"
        }`}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={closeAndRestoreFocus}
          className="absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-full border border-border/40 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="h-4 w-4" />
        </button>

        <div className="w-full pr-10">
          <h2 className="text-2xl font-bold tracking-tight">Action Wheel</h2>
          <p className="mt-1 text-sm text-muted-foreground">Jump straight to what you need.</p>
        </div>

        <div className="relative mt-6" style={{ width: boxWidth, height: boxHeight }}>
          <svg className="pointer-events-none absolute inset-0" width={boxWidth} height={boxHeight} aria-hidden="true">
            {segmentCount > 0 && (
              <circle
                cx={centerX}
                cy={centerY}
                r={ringR}
                fill="none"
                stroke="currentColor"
                strokeWidth={1}
                strokeDasharray="3 4"
                className="text-border"
              />
            )}
          </svg>

          <div
            aria-hidden="true"
            className="absolute flex flex-col items-center justify-center rounded-full bg-sidebar-primary text-center text-sidebar-primary-foreground"
            style={{
              left: centerX - hubSize / 2,
              top: centerY - hubSize / 2,
              width: hubSize,
              height: hubSize,
            }}
          >
            <PlusIcon className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">Quick Actions</span>
          </div>

          {slots.map(({ slot, action }, index) => {
            const isDisabled = action.disabled;
            const isHighlighted = action.id === highlightedId;
            const isFocused = focusedSlot === slot;
            const Icon = action.icon;
            const { x, y } = slotPosition(index);

            return (
              <button
                key={slot}
                ref={(el) => {
                  if (el) buttonRefs.current.set(slot, el);
                  else buttonRefs.current.delete(slot);
                }}
                type="button"
                role="menuitemradio"
                aria-checked={isHighlighted}
                aria-label={isDisabled ? `${action.label} (unavailable)` : action.label}
                disabled={isDisabled}
                tabIndex={focusedSlot === slot || (focusedSlot === null && index === 0) ? 0 : -1}
                onMouseEnter={() => !isDisabled && setHighlightedId(action.id)}
                onMouseLeave={() => setHighlightedId((current) => (current === action.id ? null : current))}
                onFocus={() => {
                  setFocusedSlot(slot);
                  if (!isDisabled) setHighlightedId(action.id);
                }}
                onBlur={() => setHighlightedId((current) => (current === action.id ? null : current))}
                onClick={() => runAction(action)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    runAction(action);
                  }
                }}
                style={{
                  position: "absolute",
                  left: centerX + x - cardWidth / 2,
                  top: centerY + y - cardHeight / 2,
                  width: cardWidth,
                  height: cardHeight,
                }}
                className={`relative flex flex-col items-center justify-center gap-1.5 rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
                  isHighlighted ? "border-accent bg-accent text-accent-foreground" : "border-border bg-background text-foreground"
                } ${isDisabled ? "opacity-40" : ""} ${isFocused ? "ring-2 ring-ring" : ""}`}
              >
                {Icon && <Icon className="h-5 w-5 pointer-events-none" />}
                {showLabels && (
                  <span className="pointer-events-none px-2 text-center text-sm font-semibold leading-tight">
                    {action.label}
                  </span>
                )}
                {showNumbers && (
                  <span className="pointer-events-none absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-background text-[10px] text-muted-foreground ring-1 ring-border">
                    {slot}
                  </span>
                )}
              </button>
            );
          })}

          {segmentCount === 0 && (
            <p className="absolute left-1/2 top-full mt-3 w-max -translate-x-1/2 text-xs text-muted-foreground">
              No actions configured for this page yet.
            </p>
          )}
        </div>

        <div className="mt-6 rounded-full border border-border/40 px-3 py-1 text-xs text-muted-foreground">Esc to close</div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
