"use client";

import Link from "next/link";
import { BookOpenIcon, CalendarIcon, MoreVerticalIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DAY_OPTIONS } from "@/lib/course-schedule";
import { hexToRgba, DEFAULT_COURSE_COLOR } from "@/lib/colors";

const DAY_LABEL_BY_VALUE = Object.fromEntries(DAY_OPTIONS.map(({ value, label }) => [value, label]));

export function CourseCard({ course, grade, completed, total, onEdit, onDelete, onArchiveToggle }) {
  const color = course.color || DEFAULT_COURSE_COLOR;
  const meeting = course.schedule?.meetings?.find((m) => !m.is_online);
  const progress = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <Link
      href={`/courses/${course.id}`}
      className="flex h-full min-w-0 flex-col gap-[18px] rounded-[14px] border border-border bg-card p-[22px] transition-colors hover:bg-accent/30"
    >
      <div
        className="flex min-h-[132px] w-full flex-col gap-3 rounded-[11px] p-[19px]"
        style={{ backgroundColor: hexToRgba(color, 0.12) }}
      >
        <div className="flex w-full items-center justify-between">
          <span
            className="rounded-md px-2 py-1 text-[11px] font-semibold"
            style={{ backgroundColor: hexToRgba(color, 0.12), color }}
          >
            {course.code}
          </span>
          <div className="flex items-center gap-1">
            <BookOpenIcon className="size-[21px]" style={{ color }} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  className="rounded-md p-1 text-muted-foreground hover:bg-background/60"
                  aria-label="Course options"
                >
                  <MoreVerticalIcon className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onEdit(course)}>Edit</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onArchiveToggle(course)}>
                  {course.archived ? "Unarchive" : "Archive"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDelete(course)}>Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <p className="line-clamp-2 text-[26px] leading-[32px] font-bold tracking-tight" style={{ color }}>
          {course.name}
        </p>
      </div>

      <div className="flex min-h-[22px] w-full items-center justify-between gap-2">
        {meeting ? (
          <div className="flex min-w-0 items-center gap-2">
            <CalendarIcon className="size-[18px] shrink-0 text-foreground" />
            <span className="truncate text-sm font-semibold text-foreground">
              {meeting.days.map((d) => DAY_LABEL_BY_VALUE[d] || d).join(" \u00b7 ")}
            </span>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">No scheduled meetings</span>
        )}
        {meeting && (
          <span className="shrink-0 font-mono text-[13px] text-muted-foreground">
            {meeting.start_time}&ndash;{meeting.end_time}
          </span>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-[18px]">
        <div className="flex flex-col gap-3">
          <div className="h-px w-full bg-border" />

          <div className="flex w-full items-center justify-between text-sm">
            <span className="font-semibold text-foreground">Assignment progress</span>
            <span className="font-mono text-muted-foreground">
              {completed} / {total}
            </span>
          </div>
          <div className="-mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{ width: `${progress}%`, backgroundColor: color }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-0.5 font-mono">
          <span className="text-[11px] text-muted-foreground">CURRENT GRADE</span>
          <span className="text-[26px]" style={{ color }}>
            {grade != null ? `${grade.toFixed(1)}%` : "\u2014"}
          </span>
        </div>
      </div>
    </Link>
  );
}
