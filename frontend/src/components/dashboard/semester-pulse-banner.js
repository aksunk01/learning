"use client";

import { parseWallClockDate } from "@/lib/date-helpers";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function SemesterPulseBanner({ semester }) {
  if (!semester?.start_date || !semester?.end_date) return null;

  const start = parseWallClockDate(semester.start_date);
  const end = parseWallClockDate(semester.end_date);
  const now = new Date();

  const totalWeeks = Math.max(1, Math.round((end - start) / WEEK_MS));
  const elapsedMs = Math.min(Math.max(now - start, 0), end - start);
  const currentWeek = Math.min(totalWeeks, Math.max(1, Math.floor(elapsedMs / WEEK_MS) + 1));
  const percent = Math.round((elapsedMs / (end - start || 1)) * 100);

  const dateRange = `${start
    .toLocaleDateString("en-US", { month: "short", day: "numeric" })
    .toUpperCase()} \u2013 ${end
    .toLocaleDateString("en-US", { month: "short", day: "numeric" })
    .toUpperCase()}`;

  return (
    <div className="flex w-full flex-col gap-3 rounded-[15px] bg-[#183d2e] px-[23px] py-[17px] text-[#f2faf0]">
      <div className="flex w-full items-center justify-between font-mono text-[11px] text-[#bcd8c6]">
        <span>SEMESTER PULSE / {String(currentWeek).padStart(2, "0")}</span>
        <span>{dateRange}</span>
      </div>
      <div className="flex w-full items-center justify-between">
        <p className="text-[34px] leading-[39px] font-bold tracking-tight">
          Week {currentWeek} of {totalWeeks}
        </p>
        <p className="font-mono text-2xl text-[#b7f0a9]">{percent}%</p>
      </div>
      <div className="flex w-full items-center gap-1">
        {Array.from({ length: totalWeeks }, (_, i) => i + 1).map((week) => (
          <div
            key={week}
            className={`h-[6px] min-w-px flex-1 rounded-[3px] ${
              week === currentWeek ? "h-[9px]" : ""
            } ${week <= currentWeek ? "bg-[#b7f0a9]" : "bg-[#466557]"}`}
          />
        ))}
      </div>
      <div className="flex w-full items-center justify-between font-mono text-[10px]">
        <span className="text-[#bcd8c6]">W01 / START</span>
        <span className="text-[#b7f0a9]">
          W{String(currentWeek).padStart(2, "0")} / NOW
        </span>
        <span className="text-[#bcd8c6]">W{totalWeeks} / FINALS</span>
      </div>
    </div>
  );
}
