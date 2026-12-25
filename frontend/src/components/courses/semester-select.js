"use client";

import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchSemesters } from "@/lib/semesters-api";

const NONE_VALUE = "__none__";

export function SemesterSelect({ token, value, onChange }) {
  const [semesters, setSemesters] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!token) return;

    let isCancelled = false;

    fetchSemesters(token)
      .then((data) => {
        if (!isCancelled) setSemesters(data);
      })
      .catch(() => {
        if (!isCancelled) setError("Failed to load semesters");
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [token]);

  const handleSelectChange = (selected) => {
    onChange(selected === NONE_VALUE ? null : selected);
  };

  return (
    <>
      <Select
        value={value || NONE_VALUE}
        onValueChange={handleSelectChange}
        disabled={isLoading}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Select a semester" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE_VALUE}>No semester</SelectItem>
          {semesters.map((semester) => (
            <SelectItem key={semester.id} value={semester.id}>
              {semester.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </>
  );
}
