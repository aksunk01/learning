"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { CourseSelect } from "@/components/courses/course-select";
import { fetchCourseGrade } from "@/lib/grading-api";
import { fetchCourseAssignments } from "@/lib/assignments-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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
    return {
      id: category.id,
      name: category.name,
      weight: String(category.weight_percent ?? 0),
      score: category.percent === null || category.percent === undefined
        ? ""
        : String(round(category.percent)),
      assignments,
    };
  });
}

export default function GradeCalculatorPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [courseId, setCourseId] = useState(null);
  const [rows, setRows] = useState([]);
  const [target, setTarget] = useState("90");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedCategoryIds, setExpandedCategoryIds] = useState(new Set());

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

        setRows(buildRowsFromGrade(grade, assignmentsByCategory));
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

  return (
    <div className="flex-1 p-6 pb-24 md:pb-6">
      <div className="mb-8 flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Grade Calculator</h1>
          <p className="text-muted-foreground mt-2">
            See what score you need on the rest of a course to hit your target grade.
          </p>
        </div>
        <ThemeToggle />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Course</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <CourseSelect token={token} value={courseId} onChange={setCourseId} />

            <div className="space-y-1.5">
              <Label htmlFor="target-grade">Target overall grade (%)</Label>
              <Input
                id="target-grade"
                type="number"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>

            {error && <p className="text-destructive text-sm">{error}</p>}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Categories</CardTitle>
          </CardHeader>
          <CardContent>
            {!courseId && (
              <p className="text-muted-foreground">Select a course to load its grading categories.</p>
            )}

            {courseId && isLoading && <p className="text-muted-foreground">Loading...</p>}

            {courseId && !isLoading && rows.length === 0 && !error && (
              <p className="text-muted-foreground">
                This course has no grading categories yet.
              </p>
            )}

            {rows.length > 0 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Weights and scores are prefilled from your current grades. Clear a score to
                  treat that category as remaining, or edit any value to experiment. Expand a
                  category to try hypothetical scores on individual assignments instead &mdash;
                  nothing here is saved.
                </p>

                <div className="grid grid-cols-[1fr_7rem_7rem] gap-3 text-sm font-medium text-muted-foreground">
                  <span>Category</span>
                  <span>Weight %</span>
                  <span>Score %</span>
                </div>

                {rows.map((row) => {
                  const hasAssignments = row.assignments.length > 0;
                  const isExpanded = expandedCategoryIds.has(row.id);

                  return (
                    <div key={row.id} className="space-y-2">
                      <div className="grid grid-cols-[1fr_7rem_7rem] gap-3 items-center">
                        {hasAssignments ? (
                          <button
                            type="button"
                            onClick={() => toggleCategoryExpanded(row.id)}
                            className="truncate text-left hover:underline"
                          >
                            {isExpanded ? "▾" : "▸"} {row.name}
                          </button>
                        ) : (
                          <span className="truncate">{row.name}</span>
                        )}
                        <Input
                          type="number"
                          value={row.weight}
                          onChange={(e) => handleRowChange(row.id, "weight", e.target.value)}
                        />
                        <Input
                          type="number"
                          placeholder="remaining"
                          value={row.score}
                          disabled={hasAssignments}
                          onChange={(e) => handleRowChange(row.id, "score", e.target.value)}
                        />
                      </div>

                      {hasAssignments && isExpanded && (
                        <div className="ml-4 border-l pl-4">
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
                            <div
                              key={assignment.id}
                              className="grid grid-cols-[1fr_6rem_6rem] gap-3 items-center"
                            >
                              <span className="truncate text-sm">{assignment.title}</span>
                              <Input
                                type="number"
                                placeholder="ungraded"
                                value={assignment.score}
                                onChange={(e) =>
                                  handleAssignmentChange(row.id, assignment.id, "score", e.target.value)
                                }
                              />
                              <Input
                                type="number"
                                value={assignment.points}
                                onChange={(e) =>
                                  handleAssignmentChange(row.id, assignment.id, "points", e.target.value)
                                }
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
            )}
          </CardContent>
        </Card>
      </div>

      {result && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Result</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {result.currentOverall !== null && (
              <p>
                Current grade from completed work:{" "}
                <span className="font-semibold">{result.currentOverall}%</span>
              </p>
            )}

            {result.remainingWeight === 0 ? (
              <p>
                There is no remaining weight left to earn &mdash; your final grade is{" "}
                <span className="font-semibold">{result.currentOverall ?? "unknown"}%</span>,{" "}
                {result.achieved === true && "which meets your target."}
                {result.achieved === false && "which does not meet your target."}
              </p>
            ) : (
              <p>
                You need to average{" "}
                <span
                  className={`font-semibold ${
                    result.neededAverage > 100
                      ? "text-destructive"
                      : result.neededAverage <= 0
                      ? "text-green-600 dark:text-green-500"
                      : ""
                  }`}
                >
                  {result.neededAverage}%
                </span>{" "}
                on the remaining {result.remainingWeight}% of the course to reach a{" "}
                {target}% overall grade.
                {result.neededAverage > 100 && " That isn't achievable with the current weights."}
                {result.neededAverage <= 0 && " You've already secured this grade."}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
