"use client";

import { getDayOfWeekValue } from "@/lib/course-schedule";
import { hexToRgba, DEFAULT_COURSE_COLOR } from "@/lib/colors";

function minutesBetween(start, end) {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

export function TodayClassesCard({ courseMeetingsByDay, onCourseClick }) {
  const today = new Date();
  const todayMeetings = (courseMeetingsByDay[getDayOfWeekValue(today)] || [])
    .slice()
    .sort((a, b) => a.meeting.start_time.localeCompare(b.meeting.start_time));

  const dayLabel = today
    .toLocaleDateString("en-US", { weekday: "short", day: "numeric" })
    .toUpperCase();

  return (
    <div className="flex w-full flex-col gap-2.5 rounded-[14px] border border-border bg-card px-[17px] py-3.5">
      <div className="flex w-full items-center justify-between">
        <h2 className="text-lg font-bold text-foreground">Today&rsquo;s classes</h2>
        <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">
          {dayLabel}
        </span>
      </div>

      {todayMeetings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No classes scheduled today.</p>
      ) : (
        todayMeetings.map(({ course, meeting }, index) => {
          const color = course.color || DEFAULT_COURSE_COLOR;
          return (
          <button
            key={`${course.id}-${index}`}
            type="button"
            onClick={() => onCourseClick(course.id)}
            className="flex w-full items-center gap-2.5 text-left"
          >
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {meeting.start_time}
            </span>
            <span
              className="flex flex-1 flex-col gap-0.5 rounded-lg px-2.5 py-2"
              style={{ backgroundColor: hexToRgba(color, 0.12) }}
            >
              <span className="text-[13px] font-bold" style={{ color }}>
                {course.name}
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">
                {meeting.location ? `${meeting.location} \u00b7 ` : ""}
                {minutesBetween(meeting.start_time, meeting.end_time)} min
              </span>
            </span>
          </button>
          );
        })
      )}
    </div>
  );
}
