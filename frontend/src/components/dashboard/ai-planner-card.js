"use client";

import { useEffect, useRef, useState } from "react";
import { SparklesIcon, CheckIcon } from "lucide-react";
import { fetchTodayPlan } from "@/lib/planner-api";
import { updateAssignmentCompletion } from "@/lib/assignments-api";
import { hexToRgba, DEFAULT_COURSE_COLOR } from "@/lib/colors";

export function AiPlannerCard({ token, semesterId, getCourseColor, onDataChanged }) {
  const [todayPlan, setTodayPlan] = useState(null);
  const [completingId, setCompletingId] = useState(null);
  const semesterIdRef = useRef(semesterId);
  useEffect(() => {
    semesterIdRef.current = semesterId;
  }, [semesterId]);

  useEffect(() => {
    if (!token) return undefined;
    let isCancelled = false;
    fetchTodayPlan(token, semesterId)
      .then((data) => {
        if (!isCancelled) setTodayPlan(data);
      })
      .catch(() => {});
    return () => {
      isCancelled = true;
    };
  }, [token, semesterId]);

  const handleComplete = async (item) => {
    setCompletingId(item.assignment_id);
    try {
      await updateAssignmentCompletion(item.assignment_id, true, token, {
        actualMinutes: item.estimated_minutes,
      });
      const requestedSemesterId = semesterIdRef.current;
      fetchTodayPlan(token, requestedSemesterId)
        .then((data) => {
          if (semesterIdRef.current === requestedSemesterId) setTodayPlan(data);
        })
        .catch(() => {});
      onDataChanged?.();
    } finally {
      setCompletingId(null);
    }
  };

  const tasks = [...(todayPlan?.focus_now || []), ...(todayPlan?.up_next || [])];

  return (
    <div className="flex h-full w-full flex-col gap-1.5 rounded-[14px] border border-border bg-card px-[17px] py-3.5">
      <div className="flex w-full items-center justify-between">
        <div className="flex items-center gap-2">
          <SparklesIcon className="size-[18px] text-primary" />
          <h2 className="text-lg font-bold text-foreground">AI daily planner</h2>
        </div>
        <span className="rounded-md bg-secondary px-2 py-1 text-[11px] font-semibold text-secondary-foreground">
          DRAFT PLAN
        </span>
      </div>
      <p className="text-[13px] text-muted-foreground">A short plan around your class schedule.</p>

      <div className="min-h-0 flex-1 overflow-y-auto">
      {tasks.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">Nothing on your plan yet.</p>
      ) : (
        tasks.map((item) => {
          const color = getCourseColor(item.course_id) || DEFAULT_COURSE_COLOR;
          return (
            <div key={item.assignment_id} className="flex w-full items-center justify-between border-t border-border py-2.5 first:border-t-0">
              <div className="flex flex-col gap-0.5">
                <p className="text-[13px] font-semibold text-foreground">{item.title}</p>
                <div className="flex items-center gap-1.5">
                  <span
                    className="rounded-md px-2 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: hexToRgba(color, 0.12), color }}
                  >
                    {item.course_name}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {item.estimated_minutes} min
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={completingId === item.assignment_id}
                onClick={() => handleComplete(item)}
                className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground disabled:opacity-50"
              >
                <CheckIcon className="size-4" />
                Mark complete
              </button>
            </div>
          );
        })
      )}
      </div>
    </div>
  );
}
