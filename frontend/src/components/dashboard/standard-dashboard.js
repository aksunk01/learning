"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  ClockIcon,
} from "lucide-react";
import { formatDateKey, formatWallClockDateShort, parseWallClockDate } from "@/lib/date-helpers";
import { hexToRgba } from "@/lib/colors";
import { getDueMeta } from "@/components/dashboard/dashboard-shared";
import { SemesterPulseBanner } from "@/components/dashboard/semester-pulse-banner";
import { TodayClassesCard } from "@/components/dashboard/today-classes-card";
import { AiPlannerCard } from "@/components/dashboard/ai-planner-card";

const TYPE_FILTERS = [
  { value: "all", label: "All" },
  { value: "assignment", label: "Assignments" },
  { value: "exam", label: "Exams" },
  { value: "project", label: "Projects" },
];

const VISIBLE_ROW_LIMIT = 5;

function getTypeCategory(item) {
  const type = item.assignment_type?.toLowerCase();
  if (type === "exam") return "exam";
  if (type === "project") return "project";
  return "assignment";
}

function StatTile({ label, icon: Icon, value, caption }) {
  return (
    <div className="flex flex-1 flex-col gap-1.5 rounded-[14px] border border-border bg-card p-[13px]">
      <div className="flex w-full items-center justify-between">
        <span className="text-[13px] font-semibold text-muted-foreground">{label}</span>
        <Icon className="size-[17px] text-muted-foreground" />
      </div>
      <div className="flex w-full items-center justify-between whitespace-nowrap">
        <span className="font-mono text-[25px] text-foreground">{value}</span>
        <span className="truncate text-[11px] font-medium text-muted-foreground">{caption}</span>
      </div>
    </div>
  );
}

export function StandardDashboard({
  counts,
  upcoming,
  overdue,
  completed,
  activeSemester,
  displayName,
  todayAssignmentsByDay,
  courseMeetingsByDay,
  getCourseName,
  getCourseColor,
  onAssignmentClick,
  onCourseClick,
  token,
  semesterId,
  onDataChanged,
}) {
  const todayKey = formatDateKey(new Date());
  const dueToday = (todayAssignmentsByDay[todayKey] || []).filter((a) => !a.is_completed);
  const [typeFilter, setTypeFilter] = useState("all");

  const sortedItems = useMemo(() => {
    const items = [
      ...(overdue || []).map((a) => ({ ...a, _meta: getDueMeta(a.due_at) })),
      ...(upcoming || []).map((a) => ({ ...a, _meta: getDueMeta(a.due_at) })),
    ];

    return items.sort((a, b) => parseWallClockDate(a.due_at) - parseWallClockDate(b.due_at));
  }, [overdue, upcoming]);

  const filteredItems = useMemo(() => {
    return typeFilter === "all" ? sortedItems : sortedItems.filter((item) => getTypeCategory(item) === typeFilter);
  }, [sortedItems, typeFilter]);

  const listRef = useRef(null);
  const cardRef = useRef(null);
  const isCapped = filteredItems.length >= VISIBLE_ROW_LIMIT;
  const [cardHeight, setCardHeight] = useState(null);

  // Cap the list at the real rendered bottom of row 5 (row heights vary with the course pill).
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return undefined;
    el.scrollTop = 0;
    const measure = () => {
      if (el.children.length > VISIBLE_ROW_LIMIT) {
        const row = el.children[VISIBLE_ROW_LIMIT - 1];
        el.style.maxHeight = `${row.offsetTop + row.offsetHeight + el.clientTop}px`;
      } else {
        el.style.maxHeight = "";
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    Array.from(el.children).slice(0, VISIBLE_ROW_LIMIT).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [filteredItems]);

  // When the left card is capped at 5 rows, measure its height so the right column can
  // stop at the same height instead of stretching to the full row via items-stretch.
  // Sticky: once set, keep this height even after uncapping so the right column doesn't
  // shrink along with the left card. shortcut: if the dashboard never reaches 5+ items in
  // a session, cardHeight stays null and the right column falls back to full-row stretch.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || !isCapped) return undefined;
    const measure = () => setCardHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isCapped]);

  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="flex h-full w-full flex-col gap-[18px]">
      <div className="flex w-full shrink-0 items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-[11px] text-muted-foreground uppercase">
            {activeSemester?.name ? `${activeSemester.name} / ` : ""}
            {new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).toUpperCase()}
          </p>
          <h1 className="text-[39px] leading-[44px] font-bold tracking-tight text-foreground">
            Good morning, {displayName}.
          </h1>
          <p className="text-[15px] text-muted-foreground">{todayLabel} &middot; Here&rsquo;s what&rsquo;s ahead today.</p>
        </div>
      </div>

      <div className="shrink-0">
        <SemesterPulseBanner semester={activeSemester} />
      </div>

      <div className="flex w-full shrink-0 items-center gap-3">
        <StatTile
          label="Due today"
          icon={ClockIcon}
          value={String(dueToday.length).padStart(2, "0")}
          caption={dueToday[0]?.title || "All clear"}
        />
        <StatTile
          label="Overdue"
          icon={AlertTriangleIcon}
          value={String(counts.overdue).padStart(2, "0")}
          caption={counts.overdue > 0 ? "Needs your attention" : "All caught up"}
        />
        <StatTile
          label="Due this week"
          icon={CalendarClockIcon}
          value={String(counts.due_next_7_days).padStart(2, "0")}
          caption="Across all courses"
        />
        <StatTile
          label="Completed"
          icon={CheckCircle2Icon}
          value={String(completed?.length || 0).padStart(2, "0")}
          caption="This semester"
        />
      </div>

      <div className="flex w-full min-h-0 flex-1 items-stretch gap-4">
        <div ref={cardRef} className="flex min-w-0 max-h-full flex-1 self-start flex-col rounded-[14px] border border-border bg-card">
          <div className="flex w-full shrink-0 flex-col gap-1.5 px-4 py-3.5">
            <div className="flex w-full items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-[19px] font-bold text-foreground">Upcoming assignments</h2>
                <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">
                  {filteredItems.length}
                </span>
              </div>
              <div className="flex items-center gap-1 rounded-[9px] bg-muted p-1">
                {TYPE_FILTERS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTypeFilter(value)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                      typeFilter === value
                        ? "border border-border bg-background font-bold text-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs font-medium text-muted-foreground">Sorted by urgency</p>
          </div>
          <div ref={listRef} className="relative w-full min-h-0 overflow-y-auto border-t border-border">
            {filteredItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No assignments to show</p>
            ) : (
              filteredItems.map((item) => {
                const courseName = getCourseName(item.course_id);
                const courseColor = getCourseColor(item.course_id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onAssignmentClick(item.id)}
                    className="flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left last:border-b-0 hover:bg-accent/50"
                  >
                    <span
                      className="size-[7px] shrink-0 rounded-full"
                      style={{ backgroundColor: courseColor }}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      {courseName && (
                        <span
                          className="w-fit rounded-md px-2 py-1 text-[11px] font-semibold"
                          style={{ backgroundColor: hexToRgba(courseColor, 0.12), color: courseColor }}
                        >
                          {courseName}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      {formatWallClockDateShort(item.due_at)}
                    </span>
                    <span className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold ${item._meta.className}`}>
                      {item._meta.label}
                    </span>
                    <ChevronRightIcon className="size-[15px] shrink-0 text-muted-foreground" />
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div
          className={`flex w-[416px] shrink-0 flex-col gap-2.5 ${cardHeight != null ? "self-start" : ""}`}
          style={cardHeight != null ? { height: `${cardHeight}px` } : undefined}
        >
          <div className="shrink-0">
            <TodayClassesCard courseMeetingsByDay={courseMeetingsByDay} onCourseClick={onCourseClick} />
          </div>
          <div className="min-h-0 flex-1">
            <AiPlannerCard token={token} semesterId={semesterId} getCourseColor={getCourseColor} onDataChanged={onDataChanged} />
          </div>
        </div>
      </div>
    </div>
  );
}
