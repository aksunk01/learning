"use client";

import * as React from "react";
import {
  getCatalogEntriesForPage,
  getCatalogEntry,
  GLOBAL_PAGE_KEY,
  MAX_WHEEL_ACTIONS,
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlusIcon, XIcon, LockIcon } from "lucide-react";

// Mirrors action-wheel.jsx's ringRadiusForCount/CARD_WIDTH/CARD_HEIGHT/
// HUB_SIZE (same layout, scaled down ~0.56x for a settings-panel preview):
// cards sit evenly around a full circle centered on a hub, auto-sized to
// however many actions are in the list, same as the real wheel.
const PREVIEW_CARD_WIDTH = 96;
const PREVIEW_CARD_HEIGHT = 44;
const PREVIEW_HUB_SIZE = 64;
const PREVIEW_MIN_RING_RADIUS = 85;
const PREVIEW_RING_PADDING = 1.1;
const PREVIEW_CARD_BOUNDING_RADIUS = Math.hypot(PREVIEW_CARD_WIDTH / 2, PREVIEW_CARD_HEIGHT / 2);
const PAGE_OPTIONS = WHEEL_PAGE_KEYS.filter((key) => key !== GLOBAL_PAGE_KEY);

function previewRingRadius(count) {
  if (count <= 1) return PREVIEW_MIN_RING_RADIUS;
  const required = (PREVIEW_CARD_BOUNDING_RADIUS * PREVIEW_RING_PADDING) / Math.sin(Math.PI / count);
  return Math.max(PREVIEW_MIN_RING_RADIUS, required);
}

// Moves fromId to sit where toId currently is, within an ordered id list.
function moveId(list, fromId, toId) {
  if (fromId === toId) return list;
  const withoutFrom = list.filter((id) => id !== fromId);
  const toIndex = withoutFrom.indexOf(toId);
  if (toIndex === -1) return list;
  withoutFrom.splice(toIndex, 0, fromId);
  return withoutFrom;
}

function ActionCard({
  id,
  position,
  width,
  height,
  reserved,
  showLabels,
  showNumbers,
  draggable,
  onDragStartId,
  onDropOnId,
  isDragging,
  onRemove,
}) {
  const entry = getCatalogEntry(id);
  const Icon = entry?.icon;
  const label = entry?.label ?? id;

  const card = (
    <div
      draggable={draggable}
      onDragStart={(event) => {
        if (!draggable) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
        onDragStartId?.(id);
      }}
      onDragOver={(event) => {
        if (reserved) return;
        event.preventDefault();
      }}
      onDrop={(event) => {
        if (reserved) return;
        event.preventDefault();
        onDropOnId?.(id);
      }}
      style={{ width, height }}
      className={`relative flex flex-col items-center justify-center gap-1 rounded-xl border transition-colors ${
        reserved
          ? "cursor-default border-dashed border-muted-foreground/40 bg-muted/40 text-muted-foreground"
          : "border-primary/40 bg-primary/5"
      } ${isDragging ? "opacity-40" : ""}`}
    >
      {reserved ? <LockIcon className="h-3.5 w-3.5" /> : Icon ? <Icon className="h-4 w-4" /> : null}
      {showLabels && (
        <span className="pointer-events-none px-1 text-center text-[11px] font-medium leading-tight">{label}</span>
      )}
      {showNumbers && (
        <span className="pointer-events-none absolute -top-1.5 -right-1.5 rounded-full bg-background px-1 text-[9px] text-muted-foreground ring-1 ring-border">
          {position}
        </span>
      )}
      {!reserved && (
        <button
          type="button"
          draggable={false}
          aria-label={`Remove ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          className="absolute -top-1.5 -left-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-background text-muted-foreground ring-1 ring-border hover:bg-destructive hover:text-destructive-foreground"
        >
          <XIcon className="h-2.5 w-2.5" />
        </button>
      )}
    </div>
  );

  if (reserved) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{card}</TooltipTrigger>
        <TooltipContent>{`Reserved by global action: ${label}`}</TooltipContent>
      </Tooltip>
    );
  }

  // The label is already shown inline on the card when showLabels is on, so
  // the hover tooltip is only needed to surface it when labels are hidden.
  if (!showLabels) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{card}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  }

  return card;
}

function WheelPreview({ ids, reservedIds, showLabels, showNumbers, onRemove, onReorder }) {
  const [draggingId, setDraggingId] = React.useState(null);
  const count = ids.length;
  const ringR = previewRingRadius(count);

  // Cards sit evenly around a full circle, starting straight up and going
  // clockwise, same geometry as the real wheel's slotPosition in
  // action-wheel.jsx.
  const slotPosition = (index) => {
    const angle = (-90 + index * (360 / count)) * (Math.PI / 180);
    return { x: ringR * Math.cos(angle), y: ringR * Math.sin(angle) };
  };

  const maxX = count === 0 ? PREVIEW_HUB_SIZE / 2 : Math.max(...ids.map((_, i) => Math.abs(slotPosition(i).x))) + PREVIEW_CARD_WIDTH / 2;
  const maxY = count === 0 ? PREVIEW_HUB_SIZE / 2 : Math.max(...ids.map((_, i) => Math.abs(slotPosition(i).y))) + PREVIEW_CARD_HEIGHT / 2;
  const boxWidth = maxX * 2;
  const boxHeight = maxY * 2;
  const centerX = boxWidth / 2;
  const centerY = boxHeight / 2;

  return (
    <div className="relative mx-auto" style={{ width: boxWidth, height: boxHeight }}>
      <svg className="pointer-events-none absolute inset-0" width={boxWidth} height={boxHeight} aria-hidden="true">
        {ids.map((id, index) => {
          const { x, y } = slotPosition(index);
          return (
            <line
              key={id}
              x1={centerX}
              y1={centerY}
              x2={centerX + x}
              y2={centerY + y}
              stroke="currentColor"
              strokeWidth={1}
              strokeDasharray="3 4"
              className="text-border"
            />
          );
        })}
      </svg>

      <div
        aria-hidden="true"
        className="absolute flex items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground"
        style={{
          left: centerX - PREVIEW_HUB_SIZE / 2,
          top: centerY - PREVIEW_HUB_SIZE / 2,
          width: PREVIEW_HUB_SIZE,
          height: PREVIEW_HUB_SIZE,
        }}
      >
        <PlusIcon className="h-4 w-4" />
      </div>

      {ids.map((id, index) => {
        const { x, y } = slotPosition(index);
        const reserved = reservedIds?.has(id);

        return (
          <div
            key={id}
            className="absolute"
            style={{ left: centerX + x - PREVIEW_CARD_WIDTH / 2, top: centerY + y - PREVIEW_CARD_HEIGHT / 2 }}
          >
            <ActionCard
              id={id}
              position={index + 1}
              width={PREVIEW_CARD_WIDTH}
              height={PREVIEW_CARD_HEIGHT}
              reserved={reserved}
              showLabels={showLabels}
              showNumbers={showNumbers}
              draggable={!reserved}
              isDragging={draggingId === id}
              onDragStartId={setDraggingId}
              onRemove={() => onRemove(id)}
              onDropOnId={(targetId) => {
                if (draggingId !== null && draggingId !== targetId && !reservedIds?.has(targetId)) {
                  onReorder(draggingId, targetId);
                }
                setDraggingId(null);
              }}
            />
          </div>
        );
      })}

      {count === 0 && (
        <p className="absolute left-1/2 top-full mt-2 w-max -translate-x-1/2 text-xs text-muted-foreground">
          No actions added yet.
        </p>
      )}
    </div>
  );
}

function AddActionButton({ label, availableEntries, onAdd }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={availableEntries.length === 0}>
          <PlusIcon className="h-4 w-4" />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {availableEntries.map((entry) => (
          <DropdownMenuItem key={entry.id} onSelect={() => onAdd(entry.id)}>
            <entry.icon className="h-4 w-4" />
            {entry.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
    getEffectiveGlobalActionIds,
    getEffectivePageActionIds,
    setGlobalActionIds,
    setPageActionIds,
    resetGlobalActionIds,
    resetPageActionIds,
    resetAll,
  } = useActionWheelPreferences();

  const [selectedPageKey, setSelectedPageKey] = React.useState(PAGE_OPTIONS[0]);

  const globalIds = getEffectiveGlobalActionIds();
  const pageIds = getEffectivePageActionIds(selectedPageKey);
  const globalCatalog = getCatalogEntriesForPage(GLOBAL_PAGE_KEY);
  const pageCatalog = getCatalogEntriesForPage(selectedPageKey);

  const globalIdSet = React.useMemo(() => new Set(globalIds), [globalIds]);

  // Same merge the real wheel uses: global actions first, then this page's
  // own actions (minus any already shown globally), capped at the max.
  const pageDisplayIds = React.useMemo(() => {
    const merged = [...globalIds, ...pageIds.filter((id) => !globalIdSet.has(id))];
    return merged.slice(0, MAX_WHEEL_ACTIONS);
  }, [globalIds, pageIds, globalIdSet]);

  const addGlobal = (id) => setGlobalActionIds([...globalIds, id]);
  const removeGlobal = (id) => setGlobalActionIds(globalIds.filter((existing) => existing !== id));
  const reorderGlobal = (fromId, toId) => setGlobalActionIds(moveId(globalIds, fromId, toId));

  const addPage = (id) => setPageActionIds(selectedPageKey, [...pageIds, id]);
  const removePage = (id) => setPageActionIds(selectedPageKey, pageIds.filter((existing) => existing !== id));
  const reorderPage = (fromId, toId) => {
    if (globalIdSet.has(fromId) || globalIdSet.has(toId)) return;
    setPageActionIds(selectedPageKey, moveId(pageIds, fromId, toId));
  };

  const availableGlobalEntries = globalCatalog.filter((entry) => !globalIdSet.has(entry.id));
  const availablePageEntries =
    pageDisplayIds.length >= MAX_WHEEL_ACTIONS
      ? []
      : pageCatalog.filter((entry) => !globalIdSet.has(entry.id) && !pageIds.includes(entry.id));

  return (
    <div className="space-y-8">
      {/* Wheel preferences */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-xl">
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
              Kept in the same position on every page.
            </p>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={resetGlobalActionIds}>
            Reset global
          </Button>
        </div>
        <WheelPreview
          ids={globalIds}
          showLabels={preferences.showLabels}
          showNumbers={preferences.showNumbers}
          onRemove={removeGlobal}
          onReorder={reorderGlobal}
        />
        <div className="flex items-center justify-center gap-3">
          <AddActionButton label="Add action" availableEntries={availableGlobalEntries} onAdd={addGlobal} />
          <span className="text-xs text-muted-foreground">
            {globalIds.length}/{MAX_WHEEL_ACTIONS} actions
          </span>
        </div>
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
          <Button type="button" size="sm" variant="ghost" onClick={() => resetPageActionIds(selectedPageKey)}>
            Reset this page
          </Button>
        </div>
        <p className="text-xs text-muted-foreground max-w-xl">
          Cards marked with a lock are reserved by a global action and can&apos;t be reassigned here.
        </p>
        <WheelPreview
          ids={pageDisplayIds}
          reservedIds={globalIdSet}
          showLabels={preferences.showLabels}
          showNumbers={preferences.showNumbers}
          onRemove={removePage}
          onReorder={reorderPage}
        />
        <div className="flex items-center justify-center gap-3">
          <AddActionButton label="Add action" availableEntries={availablePageEntries} onAdd={addPage} />
          <span className="text-xs text-muted-foreground">
            {pageDisplayIds.length}/{MAX_WHEEL_ACTIONS} actions
          </span>
        </div>
      </div>

      <div>
        <Button type="button" variant="outline" onClick={resetAll}>
          Restore all action wheel preferences to defaults
        </Button>
      </div>
    </div>
  );
}
