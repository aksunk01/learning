"use client";

import * as React from "react";
import {
  getCatalogEntriesForPage,
  getCatalogEntry,
  GLOBAL_PAGE_KEY,
  WHEEL_PAGE_KEYS,
  WHEEL_PAGE_LABELS,
} from "@/components/action-wheel/actions-catalog";
import { useActionWheelPreferences } from "@/components/providers/action-wheel-preferences-provider";
import { formatShortcut } from "@/components/action-wheel/wheel-keyboard-utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlusIcon, XIcon, LockIcon } from "lucide-react";

const SEGMENT_COUNTS = [4, 6, 8];
// Mirrors action-wheel.jsx's DIAMETER_BY_SEGMENT_COUNT (same ratios, just
// scaled down for a settings-panel preview): the wheel grows faster than
// the per-segment angle shrinks, so the circles actually get bigger as
// segments are added instead of shrinking to fit them.
const PREVIEW_DIAMETER_BY_SEGMENT_COUNT = { 4: 110, 6: 180, 8: 260 };
const PREVIEW_RING_RADIUS_FRACTION = 0.72;
const PREVIEW_MIN_BUTTON_SIZE = 24;
const PREVIEW_MAX_BUTTON_SIZE = 56;
const ACTIVATIONS = [
  { value: "hover", label: "Hover" },
  { value: "click", label: "Click" },
];
const PAGE_OPTIONS = WHEEL_PAGE_KEYS.filter((key) => key !== GLOBAL_PAGE_KEY);

// Swaps whatever occupies fromKey/toKey within a single slot map (move semantics
// when the target is empty, swap when it's occupied). Used for both drag-and-drop
// reordering and the "assign to a slot that already holds something else" case.
function swapSlotEntries(map, fromKey, toKey) {
  const next = { ...map };
  const a = next[fromKey];
  const b = next[toKey];
  if (b === undefined) delete next[fromKey];
  else next[fromKey] = b;
  if (a === undefined) delete next[toKey];
  else next[toKey] = a;
  return next;
}

// Builds the next slot map for assigning actionId to slot, starting from the full
// current effective map (so slots outside the active segmentCount survive), and
// clearing actionId from any other slot it already occupied (move semantics).
function withAssignment(currentMap, slot, actionId) {
  const next = { ...currentMap };
  const slotKey = String(slot);
  if (!actionId) {
    delete next[slotKey];
    return next;
  }
  for (const key of Object.keys(next)) {
    if (key !== slotKey && next[key] === actionId) delete next[key];
  }
  next[slotKey] = actionId;
  return next;
}

function SegmentButton({
  slot,
  size,
  actionId,
  reserved,
  showLabels,
  showNumbers,
  availableEntries,
  onAssign,
  onRemove,
  draggable,
  onDragStartSlot,
  onDropSlot,
  isDragging,
}) {
  const entry = actionId ? getCatalogEntry(actionId) : null;
  const Icon = entry?.icon;

  // Always a perfect circle (equal width/height, never an oval) - the label
  // is shown only as a hover tooltip, not inline, so it never stretches the
  // button, matching the real wheel's action-wheel.jsx.
  const button = (
    <button
      type="button"
      draggable={draggable && !!entry}
      onDragStart={(event) => {
        if (!draggable || !entry) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(slot));
        onDragStartSlot?.(slot);
      }}
      onDragOver={(event) => {
        if (reserved) return;
        event.preventDefault();
      }}
      onDrop={(event) => {
        if (reserved) return;
        event.preventDefault();
        onDropSlot?.(slot, event);
      }}
      style={{ width: size, height: size }}
      className={`relative flex items-center justify-center rounded-full border transition-colors ${
        reserved
          ? "cursor-default border-dashed border-muted-foreground/40 bg-muted/40 text-muted-foreground"
          : entry
            ? "border-primary/40 bg-primary/5 hover:bg-primary/10"
            : "border-dashed border-muted-foreground/30 text-muted-foreground hover:bg-muted/60"
      } ${isDragging ? "opacity-40" : ""}`}
    >
      {reserved ? (
        <LockIcon className="h-3.5 w-3.5" />
      ) : Icon ? (
        <Icon className="h-4 w-4" />
      ) : (
        <PlusIcon className="h-4 w-4" />
      )}
      {showNumbers && (
        <span className="absolute -top-1 -right-1 rounded-full bg-background px-1 text-[9px] text-muted-foreground ring-1 ring-border">
          {slot}
        </span>
      )}
    </button>
  );

  const tooltipLabel = reserved
    ? `Reserved by global action: ${entry?.label}`
    : entry
      ? entry.label
      : "Empty";

  if (reserved) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="relative">{button}</div>
        </TooltipTrigger>
        <TooltipContent>{tooltipLabel}</TooltipContent>
      </Tooltip>
    );
  }

  const triggerDiv = <div className="relative">{button}</div>;
  const dropdownContent = (
    <DropdownMenuContent align="center">
      {availableEntries.map((candidate) => (
        <DropdownMenuItem key={candidate.id} onSelect={() => onAssign(candidate.id)}>
          <candidate.icon className="h-4 w-4" />
          {candidate.label}
        </DropdownMenuItem>
      ))}
      {availableEntries.length === 0 && (
        <DropdownMenuItem disabled>No more actions available</DropdownMenuItem>
      )}
      {entry && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onRemove()}>
            <XIcon className="h-4 w-4" />
            Remove
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  );

  if (!showLabels) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{triggerDiv}</DropdownMenuTrigger>
        {dropdownContent}
      </DropdownMenu>
    );
  }

  // Nest the tooltip trigger and the dropdown trigger around the same
  // actual element (both are Radix "asChild" Slots) so hovering shows the
  // label while clicking still opens the assignment menu.
  return (
    <Tooltip>
      <DropdownMenu>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>{triggerDiv}</DropdownMenuTrigger>
        </TooltipTrigger>
        {dropdownContent}
      </DropdownMenu>
      <TooltipContent>{tooltipLabel}</TooltipContent>
    </Tooltip>
  );
}

function WheelPreview({
  segmentCount,
  displaySlots,
  editableSlots,
  reservedSlots,
  catalogEntries,
  showLabels,
  showNumbers,
  onAssign,
  onRemove,
  onReorder,
}) {
  const [draggingSlot, setDraggingSlot] = React.useState(null);
  const diameter = PREVIEW_DIAMETER_BY_SEGMENT_COUNT[segmentCount] ?? 180;
  const radius = diameter / 2;
  const centerY = radius;
  const hubX = 24;
  const width = hubX + radius + 24;
  const ringR = radius * PREVIEW_RING_RADIUS_FRACTION;
  // Chord width available per segment at the ring radius - this is what
  // makes the circles actually grow as segments are added: the preview's
  // diameter grows faster than the per-segment angle shrinks (same
  // approach as action-wheel.jsx).
  const wedgeAngle = 180 / segmentCount;
  const chordWidth = 2 * ringR * Math.sin(wedgeAngle * (Math.PI / 180) / 2) * 0.85;
  const size = Math.min(PREVIEW_MAX_BUTTON_SIZE, Math.max(PREVIEW_MIN_BUTTON_SIZE, chordWidth));
  const editable = editableSlots ?? displaySlots;

  return (
    <div className="relative mx-auto" style={{ width, height: centerY * 2 }}>
      {/* Dashed line marks the wheel's flat edge (hub side) - the wheel
          itself is a half-circle opening to the right, not a full circle. */}
      <div
        className="absolute border-l border-dashed border-border"
        style={{ left: hubX, top: 16, bottom: 16 }}
      />
      {Array.from({ length: segmentCount }, (_, i) => i + 1).map((slot) => {
        // Midpoint of each wedge's slice across a 180 degree sweep (-90..+90),
        // matching the real wheel's geometry in action-wheel.jsx.
        const angle = ((slot - 0.5) / segmentCount) * Math.PI - Math.PI / 2;
        const x = hubX + ringR * Math.cos(angle);
        const y = centerY + ringR * Math.sin(angle);
        const reserved = reservedSlots?.has(slot);
        const actionId = reserved ? displaySlots[String(slot)] : editable[String(slot)];
        const usedIds = new Set(Object.values(editable));
        const availableEntries = catalogEntries.filter(
          (candidate) => candidate.id === actionId || !usedIds.has(candidate.id)
        );

        return (
          <div
            key={slot}
            className="absolute"
            style={{ left: x, top: y, transform: "translate(-50%, -50%)" }}
          >
            <SegmentButton
              slot={slot}
              size={size}
              actionId={actionId}
              reserved={reserved}
              showLabels={showLabels}
              showNumbers={showNumbers}
              availableEntries={availableEntries}
              onAssign={(id) => onAssign(slot, id)}
              onRemove={() => onRemove(slot)}
              draggable={!reserved}
              isDragging={draggingSlot === slot}
              onDragStartSlot={setDraggingSlot}
              onDropSlot={(targetSlot) => {
                if (draggingSlot !== null && draggingSlot !== targetSlot) {
                  onReorder(draggingSlot, targetSlot);
                }
                setDraggingSlot(null);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function ShortcutRecorder({ shortcut, onChange }) {
  const [recording, setRecording] = React.useState(false);
  // formatShortcut reads navigator (to show Mac symbols vs "Alt+") - that's
  // unavailable during SSR, so the server always formats as non-Mac. Gate
  // the Mac-aware text behind a mounted flag so the initial client render
  // matches the server's (text-only) output; it then upgrades once mounted,
  // avoiding a hydration mismatch instead of racing the hydration diff.
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    if (!recording) return;

    const handleKeyDown = (event) => {
      event.preventDefault();
      // Modifier-only presses don't form a shortcut by themselves; keep
      // waiting for the next key. event.key (not .code) is the right check
      // here since it's the same literal "Alt"/"Control"/... regardless of
      // which physical Alt/Ctrl/Shift/Meta key or platform was pressed.
      if (["Alt", "Control", "Shift", "Meta"].includes(event.key)) return;
      onChange({
        code: event.code,
        alt: event.altKey,
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        meta: event.metaKey,
      });
      setRecording(false);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recording, onChange]);

  return (
    <Button type="button" variant="outline" onClick={() => setRecording(true)}>
      {recording ? "Press a key combo..." : mounted ? formatShortcut(shortcut) : ""}
    </Button>
  );
}

function Toggle({ label, checked, onChange }) {
  return (
    <label className="flex items-center justify-between gap-4 text-sm">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-primary"
      />
    </label>
  );
}

export default function ActionWheelSettings() {
  const {
    preferences,
    updatePreferences,
    getEffectiveGlobalSlots,
    getEffectivePageSlots,
    setGlobalSlots,
    setPageSlots,
    resetGlobalSlots,
    resetPageSlots,
    resetAll,
  } = useActionWheelPreferences();

  const [selectedPageKey, setSelectedPageKey] = React.useState(PAGE_OPTIONS[0]);

  const { segmentCount } = preferences;
  const globalSlots = getEffectiveGlobalSlots();
  const pageSlots = getEffectivePageSlots(selectedPageKey);
  const globalCatalog = getCatalogEntriesForPage(GLOBAL_PAGE_KEY);
  const pageCatalog = getCatalogEntriesForPage(selectedPageKey);

  const reservedByGlobal = React.useMemo(() => {
    const slots = new Set();
    for (let slot = 1; slot <= segmentCount; slot++) {
      if (globalSlots[String(slot)]) slots.add(slot);
    }
    return slots;
  }, [globalSlots, segmentCount]);

  // Merged view used only for display in the page preview: a global
  // assignment always wins over a page assignment in the same slot.
  const mergedPageDisplaySlots = React.useMemo(() => {
    const merged = { ...pageSlots };
    for (const [slot, actionId] of Object.entries(globalSlots)) {
      if (actionId) merged[slot] = actionId;
    }
    return merged;
  }, [globalSlots, pageSlots]);

  const assignGlobal = (slot, actionId) => setGlobalSlots(withAssignment(globalSlots, slot, actionId));
  const removeGlobal = (slot) => setGlobalSlots(withAssignment(globalSlots, slot, null));
  const reorderGlobal = (fromSlot, toSlot) =>
    setGlobalSlots(swapSlotEntries(globalSlots, String(fromSlot), String(toSlot)));

  const assignPage = (slot, actionId) =>
    setPageSlots(selectedPageKey, withAssignment(pageSlots, slot, actionId));
  const removePage = (slot) => setPageSlots(selectedPageKey, withAssignment(pageSlots, slot, null));
  const reorderPage = (fromSlot, toSlot) => {
    if (reservedByGlobal.has(fromSlot) || reservedByGlobal.has(toSlot)) return;
    setPageSlots(selectedPageKey, swapSlotEntries(pageSlots, String(fromSlot), String(toSlot)));
  };

  return (
    <div className="space-y-8">
      {/* Wheel preferences */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-xl">
        <div className="space-y-2">
          <p className="text-sm font-medium">Segments</p>
          <div className="flex gap-2">
            {SEGMENT_COUNTS.map((count) => (
              <Button
                key={count}
                type="button"
                size="sm"
                variant={segmentCount === count ? "default" : "outline"}
                onClick={() => updatePreferences({ segmentCount: count })}
              >
                {count}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Activation</p>
          <div className="flex gap-2">
            {ACTIVATIONS.map(({ value, label }) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={preferences.activation === value ? "default" : "outline"}
                onClick={() => updatePreferences({ activation: value })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Keyboard shortcut</p>
          <ShortcutRecorder
            shortcut={preferences.shortcut}
            onChange={(shortcut) => updatePreferences({ shortcut })}
          />
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Display</p>
          <div className="space-y-1.5">
            <Toggle
              label="Show labels"
              checked={preferences.showLabels}
              onChange={(showLabels) => updatePreferences({ showLabels })}
            />
            <Toggle
              label="Show number indicators"
              checked={preferences.showNumbers}
              onChange={(showNumbers) => updatePreferences({ showNumbers })}
            />
            <Toggle
              label="Animations"
              checked={preferences.animationsEnabled}
              onChange={(animationsEnabled) => updatePreferences({ animationsEnabled })}
            />
          </div>
        </div>
      </div>

      {/* Global assignments */}
      <div className="space-y-3">
        <div className="flex items-center justify-between max-w-xl">
          <div>
            <p className="text-sm font-medium">Global actions</p>
            <p className="text-xs text-muted-foreground">
              Kept in the same segments on every page.
            </p>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={resetGlobalSlots}>
            Reset global
          </Button>
        </div>
        <WheelPreview
          segmentCount={segmentCount}
          displaySlots={globalSlots}
          catalogEntries={globalCatalog}
          showLabels={preferences.showLabels}
          showNumbers={preferences.showNumbers}
          onAssign={assignGlobal}
          onRemove={removeGlobal}
          onReorder={reorderGlobal}
        />
      </div>

      {/* Page-specific assignments */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 max-w-xl">
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Page actions</p>
            <Select value={selectedPageKey} onValueChange={setSelectedPageKey}>
              <SelectTrigger size="sm" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_OPTIONS.map((key) => (
                  <SelectItem key={key} value={key}>
                    {WHEEL_PAGE_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => resetPageSlots(selectedPageKey)}>
            Reset this page
          </Button>
        </div>
        <p className="text-xs text-muted-foreground max-w-xl">
          Segments marked with a lock are reserved by a global action and can&apos;t be reassigned here.
        </p>
        <WheelPreview
          segmentCount={segmentCount}
          displaySlots={mergedPageDisplaySlots}
          editableSlots={pageSlots}
          reservedSlots={reservedByGlobal}
          catalogEntries={pageCatalog}
          showLabels={preferences.showLabels}
          showNumbers={preferences.showNumbers}
          onAssign={assignPage}
          onRemove={removePage}
          onReorder={reorderPage}
        />
      </div>

      <div>
        <Button type="button" variant="outline" onClick={resetAll}>
          Restore all action wheel preferences to defaults
        </Button>
      </div>
    </div>
  );
}
