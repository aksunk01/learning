"use client";

import { useMemo } from "react";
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

const DONE_META = { label: "Done", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" };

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
  onSwitchToKanban,
  token,
  onDataChanged,
}) {
  const todayKey = formatDateKey(new Date());
  const dueToday = (todayAssignmentsByDay[todayKey] || []).filter((a) => !a.is_completed);

  const combinedItems = useMemo(() => {
    const items = [
      ...(overdue || []).map((a) => ({ ...a, _meta: getDueMeta(a.due_at) })),
      ...(upcoming || []).map((a) => ({ ...a, _meta: getDueMeta(a.due_at) })),
      ...(completed || []).slice(0, 3).map((a) => ({ ...a, _meta: DONE_META })),
    ];

    return items
      .sort((a, b) => parseWallClockDate(a.due_at) - parseWallClockDate(b.due_at))
      .slice(0, 6);
  }, [overdue, upcoming, completed]);

  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="flex w-full flex-col gap-[18px]">
      <div className="flex w-full items-center justify-between gap-4">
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

      <SemesterPulseBanner semester={activeSemester} />

      <div className="flex w-full items-center gap-3">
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

      <div className="flex w-full items-start gap-4">
        <div className="min-w-0 flex-1 rounded-[14px] border border-border bg-card">
          <div className="flex w-full flex-col gap-1.5 px-4 py-3.5">
            <div className="flex w-full items-center justify-between">
              <h2 className="text-[19px] font-bold text-foreground">Upcoming assignments</h2>
              <div className="flex items-center gap-1 rounded-[9px] bg-muted p-1">
                <span className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground">
                  List
                </span>
                <button
                  type="button"
                  onClick={onSwitchToKanban}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground"
                >
                  Kanban
                </button>
              </div>
            </div>
            <p className="text-xs font-medium text-muted-foreground">Sorted by urgency</p>
          </div>
          <div className="w-full border-t border-border">
            {combinedItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No assignments to show</p>
            ) : (
              combinedItems.map((item) => {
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

        <div className="flex w-[416px] shrink-0 flex-col gap-2.5">
          <TodayClassesCard courseMeetingsByDay={courseMeetingsByDay} onCourseClick={onCourseClick} />
          <AiPlannerCard token={token} getCourseColor={getCourseColor} onDataChanged={onDataChanged} />
        </div>
      </div>
    </div>
  );
}
