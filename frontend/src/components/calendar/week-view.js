"use client";

import { DEFAULT_EVENT_COLOR, hexToRgba, courseAccentColor } from "@/lib/colors";
import { formatDateKey } from "@/lib/date-helpers";
import { DayHourGrid, GUTTER_WIDTH_CLASS } from "@/components/calendar/day-hour-grid";

// A single bordered week calendar: a day-header row and an all-day chip row
// sitting directly on top of an hour-by-hour grid, sharing the same day
// columns so the three read as one item (Google Calendar/Teams style).
export function WeekView({
  gridDays,
  assignmentsByDay,
  eventsByDay = {},
  coursesById,
  intensityFactor,
  todayKey,
  onAssignmentClick,
  onEventClick,
}) {
  return (
    <div className="mt-4 overflow-hidden rounded-[14px] border border-border bg-card">
      {/* Day header row - shares the same day columns as the rows below it */}
      <div className="flex divide-x divide-border border-b border-border bg-muted">
        <div className={`${GUTTER_WIDTH_CLASS} shrink-0 flex h-10 items-center px-2 font-mono text-[11px] text-muted-foreground`}>
          ET
        </div>
        {gridDays.map((day) => {
          const key = formatDateKey(day);
          const isToday = key === todayKey;

          return (
            <div
              key={key}
              className={`flex h-10 flex-1 min-w-0 items-center gap-1.5 px-2.5 text-xs ${
                isToday ? "bg-accent/40" : ""
              }`}
            >
              <span className="font-semibold text-foreground">
                {day.toLocaleDateString("en-US", { weekday: "short" })}
              </span>
              <span className="font-mono text-muted-foreground">{day.getDate()}</span>
            </div>
          );
        })}
      </div>

      {/* All-day row - shows all-day events/deadlines inline */}
      <div className="flex divide-x divide-border border-b border-border">
        <div className={`${GUTTER_WIDTH_CLASS} shrink-0 flex h-[38px] items-center px-2 font-mono text-[10px] text-muted-foreground`}>
          All day
        </div>
        {gridDays.map((day) => {
          const key = formatDateKey(day);
          const allDayEvents = (eventsByDay[key] || []).filter((event) => event.all_day);

          return (
            <div
              key={key}
              className="flex h-[38px] flex-1 min-w-0 items-center gap-1 overflow-hidden px-1.5 py-1"
            >
              {allDayEvents.map((event) => {
                const eventColor =
                  event.color ||
                  (event.course_id && coursesById[event.course_id]?.color) ||
                  DEFAULT_EVENT_COLOR;

                return (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => onEventClick(event)}
                    className="shrink-0 truncate rounded-md px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
                    style={{
                      backgroundColor: hexToRgba(eventColor, 0.25 * intensityFactor),
                      color: courseAccentColor(eventColor, intensityFactor),
                    }}
                    title={event.title}
                  >
                    {event.title}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Hour-by-hour grid, scrolling as one unit beneath the rows above */}
      <DayHourGrid
        days={gridDays}
        assignmentsByDay={assignmentsByDay}
        eventsByDay={eventsByDay}
        coursesById={coursesById}
        intensityFactor={intensityFactor}
        todayKey={todayKey}
        onAssignmentClick={onAssignmentClick}
        onEventClick={onEventClick}
      />
    </div>
  );
}
