"use client";

import { useEffect, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchCourses } from "@/lib/courses-api";
import { useFavoriteSemester } from "@/components/providers/favorite-semester-provider";

const NONE_VALUE = "__none__";

export function CourseSelect({ token, value, onChange, allowNone = false, noneLabel = "No course", autoSelectFirst = false }) {
  const [courses, setCourses] = useState([]);
  const hasAutoSelected = useRef(false);
  const { effectiveSemesterId, semesterScopeStatus } = useFavoriteSemester();

  useEffect(() => {
    if (!token) return;

    let isCancelled = false;

    fetchCourses(token)
      .then((data) => {
        if (!isCancelled) setCourses(data);
      })
      .catch(() => {
        if (!isCancelled) setCourses([]);
      });

    return () => {
      isCancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!autoSelectFirst || hasAutoSelected.current || value || courses.length === 0) return;
    if (semesterScopeStatus !== "ready") return;
    const preferred = effectiveSemesterId
      ? courses.find((c) => c.semester_id === effectiveSemesterId)
      : null;
    hasAutoSelected.current = true;
    onChange((preferred ?? courses[0]).id);
  }, [autoSelectFirst, courses, value, onChange, effectiveSemesterId, semesterScopeStatus]);

  return (
    <Select
      value={value || (allowNone ? NONE_VALUE : "")}
      onValueChange={(selected) =>
        onChange(selected === NONE_VALUE ? null : selected)
      }
    >
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Select a course" />
      </SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value={NONE_VALUE}>{noneLabel}</SelectItem>}
        {courses.map((course) => (
          <SelectItem key={course.id} value={course.id}>
            {course.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
