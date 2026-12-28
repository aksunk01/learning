"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchAssignmentsInRange } from "@/lib/assignments-api";
import { fetchCourses } from "@/lib/courses-api";
import { fetchCalendarEvents } from "@/lib/calendar-events-api";
import { formatDateKey, parseWallClockDate } from "@/lib/date-helpers";
import { DEFAULT_COURSE_COLOR, DEFAULT_EVENT_COLOR, hexToRgba, courseAccentColor } from "@/lib/colors";
import { useColorIntensity } from "@/components/providers/color-intensity-provider";
import { useAddMenuActions } from "@/components/navigation/use-add-menu-actions";
import { useWheelActions } from "@/components/providers/action-wheel-provider";
import { WeekView } from "@/components/calendar/week-view";
import { EditEventDialog } from "@/components/calendar/edit-event-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

const WEEKDAY_LABELS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const CALENDAR_ADD_MENU_CATALOG_IDS = {
  addCourse: "calendar:add-course",
  addAssignment: "calendar:add-assignment",
  uploadDocument: "calendar:upload-document",
  addEvent: "calendar:add-event",
};

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfWeek(date) {
  const start = new Date(date);
  start.setDate(start.getDate() - start.getDay());
  return start;
}

export default function CalendarPage() {
  const { intensityFactor } = useColorIntensity();
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [viewMode, setViewMode] = useState("month");
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [assignments, setAssignments] = useState([]);
  const [events, setEvents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [coursesById, setCoursesById] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeDayKey, setActiveDayKey] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [editEventOpen, setEditEventOpen] = useState(false);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    Promise.resolve().then(() => setToken(storedToken));
  }, [router]);

  const gridDays = useMemo(() => {
    if (viewMode === "week") {
      const weekStart = startOfWeek(cursorDate);

      return Array.from({ length: 7 }, (_, i) => {
        const day = new Date(weekStart);
        day.setDate(weekStart.getDate() + i);
        return day;
      });
    }

    const gridStart = startOfWeek(startOfMonth(cursorDate));

    return Array.from({ length: 42 }, (_, i) => {
      const day = new Date(gridStart);
      day.setDate(gridStart.getDate() + i);
      return day;
    });
  }, [viewMode, cursorDate]);

  const loadAssignments = useCallback(
    async ({ silent = false } = {}) => {
      if (!token) return;

      if (!silent) {
        setIsLoading(true);
        setActiveDayKey(null);
      }
      setError("");

      try {
        const start = formatDateKey(gridDays[0]);
        const end = formatDateKey(gridDays[gridDays.length - 1]);

        const [assignmentsData, coursesData, eventsData] = await Promise.all([
          fetchAssignmentsInRange(start, end, token, { includeCompleted: true }),
          fetchCourses(token),
          fetchCalendarEvents(token, { start, end }),
        ]);

        setAssignments(assignmentsData);
        setCourses(coursesData);
        setEvents(eventsData);
        setCoursesById(
          Object.fromEntries(
            coursesData.map((course) => [
              course.id,
              { name: course.name, color: course.color || DEFAULT_COURSE_COLOR },
            ])
          )
        );
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          localStorage.removeItem("access_token");
          router.push("/login");
          return;
        }

        setError("Failed to load calendar assignments");
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [token, gridDays, router]
  );

  useEffect(() => {
    loadAssignments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, gridDays, router]);

  const assignmentsByDay = useMemo(() => {
    const map = {};

    for (const assignment of assignments) {
      if (!assignment.due_at) continue;

      const key = formatDateKey(parseWallClockDate(assignment.due_at));
      (map[key] ||= []).push(assignment);
    }

    for (const key of Object.keys(map)) {
      map[key].sort(
        (a, b) => parseWallClockDate(a.due_at) - parseWallClockDate(b.due_at)
      );
    }

    return map;
  }, [assignments]);

  // Keyed by the event's start day. Multi-day all-day events only show on
  // their start day - good enough for one-off events and appointments.
  const eventsByDay = useMemo(() => {
    const map = {};

    for (const event of events) {
      const key = formatDateKey(new Date(event.start_at));
      (map[key] ||= []).push(event);
    }

    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    }

    return map;
  }, [events]);

  const handleEventClick = (event) => {
    setEditingEvent(event);
    setEditEventOpen(true);
  };

  // A series-level edit/delete can add, remove, or shift many occurrences
  // at once (e.g. changing the recurrence rule), so a full silent reload is
  // simpler and more correct than trying to patch the expanded event list
  // in place.
  const handleEventChanged = () => {
    loadAssignments({ silent: true });
  };

  const goToPrev = () =>
    setCursorDate((current) => {
      if (viewMode === "week") {
        const prev = new Date(current);
        prev.setDate(prev.getDate() - 7);
        return prev;
      }
      return new Date(current.getFullYear(), current.getMonth() - 1, 1);
    });

  const goToNext = () =>
    setCursorDate((current) => {
      if (viewMode === "week") {
        const next = new Date(current);
        next.setDate(next.getDate() + 7);
        return next;
      }
      return new Date(current.getFullYear(), current.getMonth() + 1, 1);
    });

  const goToToday = () => setCursorDate(new Date());

  const { actions: addMenuActions, dialogs: addMenuDialogs } = useAddMenuActions({
    token,
    onCourseCreated: () => loadAssignments({ silent: true }),
    onAssignmentCreated: () => loadAssignments({ silent: true }),
    onMaterialUploaded: () => loadAssignments({ silent: true }),
    onEventCreated: () => loadAssignments({ silent: true }),
    catalogIds: CALENDAR_ADD_MENU_CATALOG_IDS,
  });

  const wheelActions = useMemo(
    () => [
      ...addMenuActions,
      { id: "calendar:today", execute: goToToday },
      { id: "calendar:toggle-view", execute: () => setViewMode(viewMode === "month" ? "week" : "month") },
    ],
    [addMenuActions, viewMode]
  );
  useWheelActions("calendar", wheelActions);

  const handleAssignmentClick = (assignmentId) => {
    router.push(`/assignments/${assignmentId}`);
  };

  const todayKey = formatDateKey(new Date());

  const headerTitle =
    viewMode === "week"
      ? (() => {
          const start = gridDays[0];
          const end = gridDays[gridDays.length - 1];
          const sameMonth = start.getMonth() === end.getMonth();
          const startLabel = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
          const endLabel = end.toLocaleDateString(
            "en-US",
            sameMonth
              ? { day: "numeric", year: "numeric" }
              : { month: "short", day: "numeric", year: "numeric" }
          );
          return `${startLabel} – ${endLabel}`;
        })()
      : cursorDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <div className="flex flex-col gap-[23px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-[9px]">
            <button
              type="button"
              onClick={goToPrev}
              aria-label={viewMode === "week" ? "Previous week" : "Previous month"}
              className="flex items-center justify-center rounded-lg border border-border bg-background px-3 py-[9px] text-foreground"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={goToNext}
              aria-label={viewMode === "week" ? "Next week" : "Next month"}
              className="flex items-center justify-center rounded-lg border border-border bg-background px-3 py-[9px] text-foreground"
            >
              <ChevronRightIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={goToToday}
              className="rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
            >
              Today
            </button>
            <h2 className="text-2xl font-bold tracking-tight text-foreground">{headerTitle}</h2>
          </div>

          <div className="flex w-fit items-center gap-1 rounded-[9px] bg-muted p-1">
            <button
              type="button"
              onClick={() => setViewMode("month")}
              className={`rounded-md px-3 py-1.5 text-xs ${
                viewMode === "month" ? "border border-border bg-background font-bold text-foreground" : "font-medium text-muted-foreground"
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode("week")}
              className={`rounded-md px-3 py-1.5 text-xs ${
                viewMode === "week" ? "border border-border bg-background font-bold text-foreground" : "font-medium text-muted-foreground"
              }`}
            >
              Week
            </button>
          </div>
        </div>

      {error && (
        <div className="text-sm text-destructive">{error}</div>
      )}

      {viewMode === "week" ? (
        isLoading ? (
          <Skeleton className="h-[400px] sm:h-[500px] rounded-md" />
        ) : (
          <WeekView
            gridDays={gridDays}
            assignmentsByDay={assignmentsByDay}
            eventsByDay={eventsByDay}
            coursesById={coursesById}
            intensityFactor={intensityFactor}
            todayKey={todayKey}
            onAssignmentClick={handleAssignmentClick}
            onEventClick={handleEventClick}
          />
        )
      ) : (
        <>
          {isLoading ? (
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {Array.from({ length: gridDays.length }).map((_, i) => (
                <Skeleton key={i} className="h-20 sm:h-24 rounded-md" />
              ))}
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-[14px] border border-border bg-card">
              {activeDayKey && (
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setActiveDayKey(null)}
                />
              )}

              <div className="grid grid-cols-7 bg-muted text-center">
                {WEEKDAY_LABELS.map((label) => (
                  <div key={label} className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                    {label}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 divide-x divide-y divide-border border-t border-border [&>*:nth-child(7n+1)]:border-l-0">
                {gridDays.map((day, index) => {
                const key = formatDateKey(day);
                const isCurrentMonth = day.getMonth() === cursorDate.getMonth();
                const isToday = key === todayKey;
                const dayAssignments = assignmentsByDay[key] || [];
                const dayEvents = eventsByDay[key] || [];
                const hasAssignments = dayAssignments.length > 0;
                const hasEvents = dayEvents.length > 0;
                const hasItems = hasAssignments || hasEvents;
                const rowIndex = Math.floor(index / 7);
                const totalRows = gridDays.length / 7;
                const anchorAbove = rowIndex >= Math.ceil(totalRows / 2);
                const visiblePillCount = Math.min(3, dayAssignments.length);

                return (
                  <div
                    key={key}
                    className={`relative flex min-h-[80px] flex-col gap-[3px] px-2 py-1.5 transition-colors sm:min-h-[105px] ${
                      isCurrentMonth ? "" : "opacity-40"
                    } ${isToday ? "bg-accent/40" : ""} ${
                      hasItems ? "cursor-pointer hover:bg-accent/30" : ""
                    } ${activeDayKey === key ? "z-20" : ""}`}
                    onMouseEnter={() => hasItems && setActiveDayKey(key)}
                    onMouseLeave={() =>
                      setActiveDayKey((current) => (current === key ? null : current))
                    }
                    onClick={() =>
                      hasItems &&
                      setActiveDayKey((current) => (current === key ? null : key))
                    }
                  >
                    {isToday ? (
                      <span className="inline-flex w-fit items-center rounded-md bg-primary px-2 py-0.5 font-mono text-xs font-semibold text-primary-foreground">
                        {day.getDate()}
                      </span>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">{day.getDate()}</span>
                    )}

                    {dayAssignments.slice(0, 3).map((assignment) => {
                      const courseColor =
                        coursesById[assignment.course_id]?.color || DEFAULT_COURSE_COLOR;

                      return (
                        <span
                          key={assignment.id}
                          className={`flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-[10px] font-semibold ${
                            assignment.is_completed ? "line-through text-muted-foreground bg-muted" : ""
                          }`}
                          style={
                            assignment.is_completed
                              ? undefined
                              : { backgroundColor: hexToRgba(courseColor, 0.12 * intensityFactor) }
                          }
                        >
                          {!assignment.is_completed && (
                            <span
                              className="size-[5px] shrink-0 rounded-full"
                              style={{ backgroundColor: courseAccentColor(courseColor, intensityFactor) }}
                            />
                          )}
                          <span className="truncate" style={assignment.is_completed ? undefined : { color: courseAccentColor(courseColor, intensityFactor) }}>
                            {assignment.title}
                          </span>
                        </span>
                      );
                    })}

                    {dayEvents.slice(0, Math.max(0, 3 - dayAssignments.length)).map((event) => {
                      const eventColor =
                        event.color ||
                        (event.course_id && coursesById[event.course_id]?.color) ||
                        DEFAULT_EVENT_COLOR;

                      return (
                        <span
                          key={event.id}
                          className="flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: hexToRgba(eventColor, 0.12 * intensityFactor) }}
                        >
                          <span
                            className="size-[5px] shrink-0 rounded-full"
                            style={{ backgroundColor: courseAccentColor(eventColor, intensityFactor) }}
                          />
                          <span className="truncate" style={{ color: courseAccentColor(eventColor, intensityFactor) }}>
                            {event.title}
                          </span>
                        </span>
                      );
                    })}

                    {dayAssignments.length + dayEvents.length > visiblePillCount && (
                      <span className="text-[10px] text-muted-foreground">
                        +{dayAssignments.length + dayEvents.length - visiblePillCount} more
                      </span>
                    )}

                    {activeDayKey === key && (
                      <div
                        className={`absolute z-20 left-1/2 -translate-x-1/2 w-64 max-w-[80vw] ${
                          anchorAbove ? "bottom-full mb-1" : "top-full mt-1"
                        }`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Card className="shadow-lg py-0">
                          <CardContent className="p-3">
                            <p className="font-medium text-sm mb-2">
                              {day.toLocaleDateString("en-US", {
                                weekday: "long",
                                month: "long",
                                day: "numeric",
                              })}
                            </p>
                            <div className="space-y-2 max-h-60 overflow-y-auto">
                              {dayAssignments.map((assignment) => {
                                const courseColor =
                                  coursesById[assignment.course_id]?.color ||
                                  DEFAULT_COURSE_COLOR;

                                return (
                                  <div
                                    key={assignment.id}
                                    className="flex items-center justify-between gap-2 p-2 rounded border cursor-pointer hover:bg-muted/50 transition-colors"
                                    style={{ borderLeft: `3px solid ${courseAccentColor(courseColor, intensityFactor)}` }}
                                    onClick={() => handleAssignmentClick(assignment.id)}
                                  >
                                    <div className="min-w-0 flex items-start gap-2">
                                      <span
                                        className="h-2 w-2 rounded-full shrink-0 mt-1"
                                        style={{ backgroundColor: courseAccentColor(courseColor, intensityFactor) }}
                                      />
                                      <div className="min-w-0">
                                        <p
                                          className={`text-sm font-medium truncate ${
                                            assignment.is_completed
                                              ? "line-through text-muted-foreground"
                                              : ""
                                          }`}
                                        >
                                          {assignment.title}
                                        </p>
                                        <p className="text-xs text-muted-foreground truncate">
                                          {coursesById[assignment.course_id]?.name ||
                                            "Unknown course"}
                                          {assignment.assignment_type
                                            ? ` · ${assignment.assignment_type}`
                                            : ""}
                                        </p>
                                      </div>
                                    </div>
                                    <Badge
                                      variant={assignment.is_completed ? "secondary" : "outline"}
                                      className="shrink-0 text-xs"
                                    >
                                      {parseWallClockDate(assignment.due_at).toLocaleTimeString(
                                        "en-US",
                                        { hour: "numeric", minute: "2-digit" }
                                      )}
                                    </Badge>
                                  </div>
                                );
                              })}

                              {dayEvents.map((event) => {
                                const eventColor =
                                  event.color ||
                                  (event.course_id && coursesById[event.course_id]?.color) ||
                                  DEFAULT_EVENT_COLOR;

                                return (
                                  <div
                                    key={event.id}
                                    className="flex items-center justify-between gap-2 p-2 rounded border border-dashed cursor-pointer hover:bg-muted/50 transition-colors"
                                    style={{ borderLeftWidth: "3px", borderLeftStyle: "solid", borderLeftColor: courseAccentColor(eventColor, intensityFactor) }}
                                    onClick={() => handleEventClick(event)}
                                  >
                                    <div className="min-w-0 flex items-start gap-2">
                                      <span
                                        className="h-2 w-2 rounded-full shrink-0 mt-1"
                                        style={{ backgroundColor: courseAccentColor(eventColor, intensityFactor) }}
                                      />
                                      <div className="min-w-0">
                                        <p className="text-sm font-medium truncate">
                                          {event.title}
                                        </p>
                                        <p className="text-xs text-muted-foreground truncate">
                                          {event.course_id
                                            ? coursesById[event.course_id]?.name
                                            : "Personal event"}
                                          {event.location ? ` · ${event.location}` : ""}
                                        </p>
                                      </div>
                                    </div>
                                    <Badge variant="outline" className="shrink-0 text-xs">
                                      {event.all_day
                                        ? "All day"
                                        : new Date(event.start_at).toLocaleTimeString("en-US", {
                                            hour: "numeric",
                                            minute: "2-digit",
                                          })}
                                    </Badge>
                                  </div>
                                );
                              })}
                            </div>
                          </CardContent>
                        </Card>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            </div>
          )}
        </>
      )}
      </div>

      <EditEventDialog
        event={editingEvent}
        token={token}
        open={editEventOpen}
        onOpenChange={setEditEventOpen}
        onChanged={handleEventChanged}
      />
      {addMenuDialogs}
    </div>
  );
}
