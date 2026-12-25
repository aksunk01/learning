"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useActiveWheelActions } from "@/components/providers/action-wheel-provider";
import { useActionWheelPreferences } from "@/components/providers/action-wheel-preferences-provider";
import { isTypingTarget, digitKeyToSlot } from "@/components/action-wheel/wheel-keyboard-utils";

// More segments need more room per segment to avoid shrinking - and to
// actually grow the circles rather than just hold them steady, the wheel
// itself has to grow faster than the per-segment angle shrinks. Keyed by
// segmentCount (the only values the segment-count setting allows).
const DIAMETER_BY_SEGMENT_COUNT = { 4: 220, 6: 360, 8: 520 };
const SMALL_VIEWPORT_WIDTH = 480;
const SMALL_VIEWPORT_SCALE = 0.72;
const RING_RADIUS_FRACTION = 0.72;
const MIN_BUTTON_SIZE = 28;
const MAX_BUTTON_SIZE = 72;
const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 12;
const HUB_PAD = 4;

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Builds the 1-based slot -> resolved action map for the current segment
// count, with global slot assignments taking priority over page ones.
function buildSlots({ segmentCount, contextualActions, globalActions, pageKey, getEffectiveGlobalSlots, getEffectivePageSlots }) {
  const allActions = new Map([...contextualActions, ...globalActions].map((a) => [a.id, a]));
  const globalSlots = getEffectiveGlobalSlots();
  const pageSlots = pageKey ? getEffectivePageSlots(pageKey) : {};

  const slots = [];
  for (let n = 1; n <= segmentCount; n += 1) {
    const id = globalSlots[String(n)] ?? pageSlots[String(n)];
    const action = id ? allActions.get(id) : null;
    const resolved = action && action.visible !== false ? action : null;
    slots.push({ slot: n, action: resolved });
  }
  return slots;
}

// The wheel is a half-circle (a "D" shape) that opens to the right of the
// trigger: its flat edge - where the wedges converge - faces the trigger, at
// local coordinates (hubX, radius) inside a (boxWidth x boxHeight) box.
// Position the box so that point lands at the trigger's right edge,
// vertically centered on it, then clamp the box (not just that point) into
// the viewport.
function computePosition(anchorRef, { hubX, radius, boxWidth, boxHeight }) {
  const rect = anchorRef.current?.getBoundingClientRect();
  if (!rect) return { top: VIEWPORT_MARGIN, left: VIEWPORT_MARGIN };

  let left = rect.right + TRIGGER_GAP - hubX;
  let top = rect.top + rect.height / 2 - radius;

  const maxLeft = window.innerWidth - boxWidth - VIEWPORT_MARGIN;
  const maxTop = window.innerHeight - boxHeight - VIEWPORT_MARGIN;

  left = Math.min(Math.max(left, VIEWPORT_MARGIN), Math.max(maxLeft, VIEWPORT_MARGIN));
  top = Math.min(Math.max(top, VIEWPORT_MARGIN), Math.max(maxTop, VIEWPORT_MARGIN));

  return { top, left };
}

export function ActionWheel({
  open,
  openedVia,
  anchorRef,
  onClose,
  onActionExecuted,
  onPointerEnter,
  onPointerLeave,
}) {
  const { pageKey, contextualActions, globalActions } = useActiveWheelActions();
  const { preferences, getEffectiveGlobalSlots, getEffectivePageSlots } = useActionWheelPreferences();
  const { segmentCount, showLabels, showNumbers, animationsEnabled } = preferences;

  const rootRef = React.useRef(null);
  const buttonRefs = React.useRef(new Map());
  const [position, setPosition] = React.useState(null);
  const [diameter, setDiameter] = React.useState(DIAMETER_BY_SEGMENT_COUNT[segmentCount] ?? 260);
  const [highlightedId, setHighlightedId] = React.useState(null);
  const [focusedSlot, setFocusedSlot] = React.useState(null);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  const slots = React.useMemo(
    () => buildSlots({ segmentCount, contextualActions, globalActions, pageKey, getEffectiveGlobalSlots, getEffectivePageSlots }),
    [segmentCount, contextualActions, globalActions, pageKey, getEffectiveGlobalSlots, getEffectivePageSlots]
  );

  // Recompute diameter + anchored position on open and on resize.
  React.useEffect(() => {
    if (!open) return;

    const recompute = () => {
      const baseDiameter = DIAMETER_BY_SEGMENT_COUNT[segmentCount] ?? 260;
      const nextDiameter =
        window.innerWidth <= SMALL_VIEWPORT_WIDTH ? baseDiameter * SMALL_VIEWPORT_SCALE : baseDiameter;
      setDiameter(nextDiameter);
      const nextRadius = nextDiameter / 2;
      const nextHubX = HUB_PAD;
      setPosition(
        computePosition(anchorRef, {
          hubX: nextHubX,
          radius: nextRadius,
          boxWidth: nextHubX + nextRadius + HUB_PAD,
          boxHeight: nextDiameter,
        })
      );
    };

    recompute();
    window.addEventListener("resize", recompute);
    return () => window.removeEventListener("resize", recompute);
  }, [open, anchorRef, segmentCount]);

  // Reset transient highlight/focus state whenever the wheel closes, and
  // seed keyboard focus onto the first available wedge when opened via keyboard.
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

  // An explicit click outside the wheel always dismisses it, regardless of
  // how it was opened - keyboard-opened wheels only skip the hover/pointer
  // *leave* auto-close (handled by the parent), not an explicit outside click.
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

  if (!mounted || !open || !position) return null;

  const reduceMotion = prefersReducedMotion() || !animationsEnabled;
  const radius = diameter / 2;
  // Half-circle ("D" shape): buttons sit on a ring near the rim, swept
  // across 180 degrees from straight up (-90) through directly right (0,
  // facing away from the sidebar) to straight down (+90). `hubX` is just a
  // small offset so the box's pivot point (not a drawn element - there's no
  // wedge or hub anymore) sits at the box's left edge.
  const wedgeAngle = 180 / segmentCount;
  const hubX = HUB_PAD;
  const boxWidth = hubX + radius + HUB_PAD;
  const boxHeight = diameter;

  // Ring radius (distance from the pivot to each button's center): placed
  // so the buttons form a ring near the edge of the circle rather than
  // spanning from the center outward.
  const ringR = radius * RING_RADIUS_FRACTION;

  const slotPosition = (index) => {
    const midAngle = ((index + 0.5) * wedgeAngle - 90) * (Math.PI / 180);
    return {
      x: hubX + ringR * Math.cos(midAngle),
      y: radius + ringR * Math.sin(midAngle),
    };
  };

  // Each button's size comes from the chord width available at the ring
  // radius for its own wedge slice (so neighbors never overlap), capped to
  // a sane range. Because the wheel's diameter grows per segment count
  // faster than the per-segment angle shrinks (see DIAMETER_BY_SEGMENT_COUNT),
  // this chord width - and so the circle size - actually grows as more
  // actions are added, rather than shrinking to fit them. Buttons are
  // always a perfect circle (equal width/height) - never an oval.
  const chordWidth = 2 * ringR * Math.sin(wedgeAngle * (Math.PI / 180) / 2) * 0.85;
  const size = Math.min(MAX_BUTTON_SIZE, Math.max(MIN_BUTTON_SIZE, chordWidth));

  const highlightedIndex = highlightedId ? slots.findIndex((s) => s.action?.id === highlightedId) : -1;
  const highlightedLabel = highlightedIndex >= 0 ? slots[highlightedIndex].action.label : null;
  const highlightedPos = highlightedIndex >= 0 ? slotPosition(highlightedIndex) : null;

  const wheel = (
    <div
      ref={rootRef}
      role="menu"
      aria-label="Quick actions"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        width: boxWidth,
        height: boxHeight,
        zIndex: 60,
      }}
      className={
        reduceMotion
          ? "opacity-100"
          : "animate-in fade-in zoom-in-95 duration-150"
      }
    >
      {slots.map(({ slot, action }, index) => {
        const isEmpty = !action;
        const isDisabled = action?.disabled;
        const isHighlighted = action && action.id === highlightedId;
        const isFocused = focusedSlot === slot;
        const Icon = action?.icon;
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
            aria-label={isEmpty ? "Empty slot" : isDisabled ? `${action.label} (unavailable)` : action.label}
            disabled={isEmpty || isDisabled}
            tabIndex={focusedSlot === slot || (focusedSlot === null && index === 0) ? 0 : -1}
            onMouseEnter={() => action && !isDisabled && setHighlightedId(action.id)}
            onMouseLeave={() => setHighlightedId((current) => (action && current === action.id ? null : current))}
            onFocus={() => {
              setFocusedSlot(slot);
              if (action && !isDisabled) setHighlightedId(action.id);
            }}
            onBlur={() => setHighlightedId((current) => (action && current === action.id ? null : current))}
            onClick={() => runAction(action)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                runAction(action);
              }
            }}
            style={{
              position: "absolute",
              left: x - size / 2,
              top: y - size / 2,
              width: size,
              height: size,
            }}
            className={`relative flex items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
              isHighlighted
                ? "border-accent bg-accent text-accent-foreground"
                : isEmpty
                  ? "border-dashed border-border/60 bg-popover/40"
                  : "border-border bg-popover text-popover-foreground"
            } ${isDisabled ? "opacity-40" : ""} ${isFocused ? "ring-2 ring-ring" : ""}`}
          >
            {Icon && <Icon className="h-5 w-5 pointer-events-none" />}
            {showNumbers && (
              <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-background text-[9px] text-muted-foreground ring-1 ring-border">
                {slot}
              </span>
            )}
          </button>
        );
      })}

      {/* Label for the currently hovered/focused action only - shown next
          to that button, not inline in it (which would stretch it into an
          oval), and only while something is actually highlighted. */}
      {showLabels && highlightedPos && highlightedLabel && (
        <span
          className="pointer-events-none absolute whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
          style={{
            left: highlightedPos.x,
            top: highlightedPos.y - size / 2 - 8,
            transform: "translate(-50%, -100%)",
          }}
        >
          {highlightedLabel}
        </span>
      )}
    </div>
  );

  return createPortal(wheel, document.body);
}
