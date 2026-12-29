"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CourseSelect } from "@/components/courses/course-select";
import { fetchCourseGrade } from "@/lib/grading-api";
import { fetchCourseAssignments } from "@/lib/assignments-api";
import { Input } from "@/components/ui/input";
import { XIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { gradeTier } from "@/components/courses/grade-gauge";

const CATEGORY_COLORS = ["#6545a8", "#08658f", "#08776d", "#b45309", "#be185d", "#4d7c0f"];

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildAssignmentDraft(assignment) {
  return {
    id: assignment.id,
    title: assignment.title,
    points: assignment.points === null || assignment.points === undefined ? "" : String(assignment.points),
    score: assignment.score_earned === null || assignment.score_earned === undefined ? "" : String(assignment.score_earned),
  };
}

// Mirrors the category-percent formula in backend/app/services/grade_calculation.py
// so the what-if category score matches what the assignment edits imply.
function computeCategoryScoreFromAssignments(assignments) {
  let earned = 0;
  let possible = 0;

  for (const assignment of assignments) {
    const points = parseFloat(assignment.points);
    const score = parseFloat(assignment.score);
    if (Number.isNaN(points) || points <= 0 || Number.isNaN(score)) continue;
    earned += score;
    possible += points;
  }

  if (possible <= 0) return null;
  return round((earned / possible) * 100);
}

function buildRowsFromGrade(grade, assignmentsByCategory) {
  return grade.categories.map((category) => {
    const assignments = (assignmentsByCategory[category.id] ?? []).map(buildAssignmentDraft);
    const actualScore =
      category.percent === null || category.percent === undefined ? "" : String(round(category.percent));
    return {
      id: category.id,
      name: category.name,
      weight: String(category.weight_percent ?? 0),
      score: actualScore,
      actualScore,
      assignments,
    };
  });
}

export default function GradeCalculatorPage() {
  return (
    <Suspense fallback={null}>
      <GradeCalculator />
    </Suspense>
  );
}

function GradeCalculator() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState(null);
  const [courseId, setCourseId] = useState(() => searchParams.get("courseId"));
  const [rows, setRows] = useState([]);
  const [target, setTarget] = useState("90");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedCategoryIds, setExpandedCategoryIds] = useState(new Set());
  const initialRowsRef = useRef([]);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    Promise.resolve().then(() => setToken(storedToken));
  }, [router]);

  useEffect(() => {
    if (!token || !courseId) {
      Promise.resolve().then(() => setRows([]));
      return;
    }

    let isCancelled = false;

    const loadGrade = async () => {
      setIsLoading(true);
      setError("");

      try {
        const [grade, assignments] = await Promise.all([
          fetchCourseGrade(courseId, token),
          fetchCourseAssignments(courseId, token),
        ]);
        if (isCancelled) return;

        const assignmentsByCategory = {};
        for (const assignment of assignments) {
          if (!assignment.category_id) continue;
          (assignmentsByCategory[assignment.category_id] ??= []).push(assignment);
        }

        const loadedRows = buildRowsFromGrade(grade, assignmentsByCategory);
        initialRowsRef.current = loadedRows;
        setRows(loadedRows);
      } catch (err) {
        if (isCancelled) return;
        if (err.message.includes("401") || err.message.includes("403")) {
          localStorage.removeItem("access_token");
          router.push("/login");
          return;
        }
        setError(err.message || "Failed to load grading categories for this course");
        setRows([]);
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    loadGrade();

    return () => {
      isCancelled = true;
    };
  }, [token, courseId, router]);

  const handleRowChange = (id, field, value) => {
    setRows((currentRows) =>
      currentRows.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleAssignmentChange = (categoryId, assignmentId, field, value) => {
    setRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== categoryId) return row;

        const assignments = row.assignments.map((assignment) =>
          assignment.id === assignmentId ? { ...assignment, [field]: value } : assignment
        );
        const derivedScore = computeCategoryScoreFromAssignments(assignments);

        return {
          ...row,
          assignments,
          score: derivedScore === null ? row.score : String(derivedScore),
        };
      })
    );
  };

  const handleReset = () => {
    setRows(initialRowsRef.current.map((row) => ({ ...row, assignments: row.assignments.map((a) => ({ ...a })) })));
  };

  const toggleCategoryExpanded = (categoryId) => {
    setExpandedCategoryIds((current) => {
      const next = new Set(current);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const result = useMemo(() => {
    const targetNum = parseFloat(target);
    if (!rows.length || Number.isNaN(targetNum)) return null;

    let totalWeight = 0;
    let knownWeight = 0;
    let knownWeightedScore = 0;
    let remainingCategories = 0;

    for (const row of rows) {
      const weight = parseFloat(row.weight);
      if (Number.isNaN(weight) || weight <= 0) continue;
      totalWeight += weight;

      const score = row.score.trim() === "" ? null : parseFloat(row.score);
      if (score !== null && !Number.isNaN(score)) {
        knownWeight += weight;
        knownWeightedScore += weight * score;
      } else {
        remainingCategories += 1;
      }
    }

    if (totalWeight <= 0) return null;

    const remainingWeight = totalWeight - knownWeight;
    const currentOverall = knownWeight > 0 ? knownWeightedScore / knownWeight : null;

    if (remainingWeight <= 0.001) {
      return {
        remainingWeight: 0,
        currentOverall,
        neededAverage: null,
        achieved: currentOverall !== null ? currentOverall >= targetNum : null,
      };
    }

    const neededAverage = (targetNum * totalWeight - knownWeightedScore) / remainingWeight;

    return {
      remainingWeight: round(remainingWeight),
      currentOverall: currentOverall !== null ? round(currentOverall) : null,
      neededAverage: round(neededAverage),
      remainingCategories,
    };
  }, [rows, target]);

  const liveTier = result?.currentOverall != null ? gradeTier(result.currentOverall) : null;

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <div className="flex flex-col gap-[23px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-56 items-center gap-3">
            <CourseSelect token={token} value={courseId} onChange={setCourseId} autoSelectFirst />
          </div>
          <div className="flex items-center gap-3">
            {courseId && (
              <span className="rounded-md bg-muted px-2 py-1 font-mono text-[11px] font-semibold text-muted-foreground">
                WHAT-IF MODE
              </span>
            )}
            <button
              type="button"
              onClick={handleReset}
              disabled={!rows.length}
              className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground disabled:opacity-50"
            >
              <XIcon className="size-4" />
              Reset scenario
            </button>
          </div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        {!courseId && (
          <p className="text-muted-foreground">Select a course to load its grading categories.</p>
        )}

        {courseId && isLoading && <p className="text-muted-foreground">Loading...</p>}

        {courseId && !isLoading && rows.length === 0 && !error && (
          <p className="text-muted-foreground">This course has no grading categories yet.</p>
        )}

        {rows.length > 0 && (
          <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-[1fr_380px]">
            <div className="rounded-[14px] border border-border bg-card p-[19px]">
              <h2 className="text-xl font-bold text-foreground">What-if scores</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">Category weights come from your syllabus.</p>

              <div className="mt-6 grid grid-cols-[1fr_5rem_5rem_6rem] gap-3 border-b border-border pb-2 font-mono text-[11px] text-muted-foreground">
                <span>CATEGORY</span>
                <span>WEIGHT</span>
                <span>ACTUAL</span>
                <span>WHAT IF</span>
              </div>

              {rows.map((row, index) => {
                const hasAssignments = row.assignments.length > 0;
                const isExpanded = expandedCategoryIds.has(row.id);
                const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];

                return (
                  <div key={row.id} className="border-b border-border py-3 last:border-b-0">
                    <div className="grid grid-cols-[1fr_5rem_5rem_6rem] items-center gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                        {hasAssignments ? (
                          <button
                            type="button"
                            onClick={() => toggleCategoryExpanded(row.id)}
                            className="flex min-w-0 items-center gap-1 truncate text-left text-sm font-semibold text-foreground hover:underline"
                          >
                            {isExpanded ? (
                              <ChevronDownIcon className="size-3.5 shrink-0" />
                            ) : (
                              <ChevronRightIcon className="size-3.5 shrink-0" />
                            )}
                            <span className="truncate">{row.name}</span>
                          </button>
                        ) : (
                          <span className="truncate text-sm font-semibold text-foreground">{row.name}</span>
                        )}
                      </div>
                      <Input
                        type="number"
                        value={row.weight}
                        onChange={(e) => handleRowChange(row.id, "weight", e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                      <span className="font-mono text-xs text-muted-foreground">
                        {row.actualScore ? `${row.actualScore}%` : "\u2014"}
                      </span>
                      <Input
                        type="number"
                        placeholder="remaining"
                        value={row.score}
                        onChange={(e) => handleRowChange(row.id, "score", e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>

                    {hasAssignments && isExpanded && (
                      <div className="ml-4 mt-3 border-l border-border pl-4">
                        <div className="grid grid-cols-[1fr_6rem_6rem] gap-3 text-xs font-medium text-muted-foreground">
                          <span>Assignment</span>
                          <span>Score</span>
                          <span>Points</span>
                        </div>
                        <div
                          className={
                            row.assignments.length > 5
                              ? "mt-2 max-h-56 space-y-2 overflow-y-auto pr-1"
                              : "mt-2 space-y-2"
                          }
                        >
                          {row.assignments.map((assignment) => (
                            <div key={assignment.id} className="grid grid-cols-[1fr_6rem_6rem] items-center gap-3">
                              <span className="truncate text-sm">{assignment.title}</span>
                              <Input
                                type="number"
                                placeholder="ungraded"
                                value={assignment.score}
                                onChange={(e) =>
                                  handleAssignmentChange(row.id, assignment.id, "score", e.target.value)
                                }
                                className="h-8"
                              />
                              <Input
                                type="number"
                                value={assignment.points}
                                onChange={(e) =>
                                  handleAssignmentChange(row.id, assignment.id, "points", e.target.value)
                                }
                                className="h-8"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-[18px]">
              <div className="rounded-[14px] border border-border bg-card p-[19px]">
                <p className="font-mono text-[11px] text-muted-foreground">LIVE PROJECTED GRADE</p>
                <div className="mt-3 flex items-end gap-2">
                  <span className="font-mono text-[34px] font-semibold leading-none" style={{ color: liveTier?.color }}>
                    {result?.currentOverall != null ? `${result.currentOverall}%` : "\u2014"}
                  </span>
                  {liveTier && (
                    <span
                      className="mb-1 rounded-md px-2 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: liveTier.tint, color: liveTier.color }}
                    >
                      {liveTier.letter(result.currentOverall)}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-[13px] text-muted-foreground">Based on the what-if scores above.</p>
              </div>

              <div className="rounded-[14px] border border-border bg-card p-[19px]">
                <h3 className="text-lg font-bold text-foreground">What do I need?</h3>
                <div className="mt-4 flex flex-col gap-1.5">
                  <label htmlFor="target-grade" className="text-sm text-muted-foreground">
                    Target course grade
                  </label>
                  <Input
                    id="target-grade"
                    type="number"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  />
                </div>

                {result && (
                  <>
                    <div className="my-4 border-t border-border" />
                    {result.remainingWeight === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No remaining weight left to earn &mdash; your final grade is{" "}
                        <span className="font-semibold text-foreground">{result.currentOverall ?? "unknown"}%</span>,{" "}
                        {result.achieved === true && "which meets your target."}
                        {result.achieved === false && "which does not meet your target."}
                      </p>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-muted-foreground">Required average</span>
                        <span
                          className={`font-mono text-lg font-semibold ${
                            result.neededAverage > 100
                              ? "text-destructive"
                              : result.neededAverage <= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-foreground"
                          }`}
                        >
                          {result.neededAverage}%
                        </span>
                      </div>
                    )}
                    {result.remainingWeight > 0 && (
                      <p className="mt-2 text-[13px] text-muted-foreground">
                        Across the remaining {result.remainingWeight}% of the course, to reach {target}% overall.
                        {result.neededAverage > 100 && " That isn't achievable with the current weights."}
                        {result.neededAverage <= 0 && " You've already secured this grade."}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
