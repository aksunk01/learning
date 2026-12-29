"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalculatorIcon } from "lucide-react";
import {
  fetchGradingCategories,
  createGradingCategory,
  updateGradingCategory,
  deleteGradingCategory,
  detectGradingCategories,
  fetchCourseGrade,
} from "@/lib/grading-api";
import { fetchCourseAssignments, updateAssignment } from "@/lib/assignments-api";
import { fetchCourseMaterials } from "@/lib/course-materials-api";
import { GradingCategoryCard } from "@/components/courses/grading-category-card";
import { GradeGauge, gradeTier } from "@/components/courses/grade-gauge";

function formatPercent(value) {
  return value == null ? "—" : `${value.toFixed(1)}%`;
}

export function GradingTab({ courseId, token, onGradeChange }) {
  const [categories, setCategories] = useState([]);
  const [grade, setGrade] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [syllabusMaterial, setSyllabusMaterial] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDetecting, setIsDetecting] = useState(false);
  const [error, setError] = useState("");

  const [newName, setNewName] = useState("");
  const [newWeight, setNewWeight] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const load = async () => {
    setIsLoading(true);
    setError("");

    try {
      const [categoriesData, gradeData, materials, assignmentsData] = await Promise.all([
        fetchGradingCategories(courseId, token),
        fetchCourseGrade(courseId, token),
        fetchCourseMaterials(courseId, token),
        fetchCourseAssignments(courseId, token),
      ]);
      setCategories(categoriesData);
      setGrade(gradeData);
      onGradeChange?.(gradeData);
      setAssignments(assignmentsData);
      setSyllabusMaterial(
        materials
          .filter((m) => m.material_type?.trim().toLowerCase() === "syllabus" && m.processing_status === "completed")
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null
      );
    } catch (err) {
      setError(err.message || "Failed to load grading data");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDetect = async () => {
    setIsDetecting(true);
    setError("");

    try {
      await detectGradingCategories(courseId, token, syllabusMaterial?.id);
      await load();
    } catch (err) {
      setError(err.message || "Failed to detect grading categories");
    } finally {
      setIsDetecting(false);
    }
  };

  useEffect(() => {
    if (!courseId || !token) return;
    Promise.resolve().then(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, token]);

  const handleCreate = async (event) => {
    event.preventDefault();

    const weight = parseFloat(newWeight);
    if (!newName.trim() || isNaN(weight)) return;

    setIsCreating(true);
    setError("");

    try {
      await createGradingCategory(courseId, { name: newName.trim(), weight_percent: weight }, token);
      setNewName("");
      setNewWeight("");
      await load();
    } catch (err) {
      setError(err.message || "Failed to create category");
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveCategory = async (categoryId, updates) => {
    try {
      await updateGradingCategory(courseId, categoryId, updates, token);
      await load();
    } catch (err) {
      setError(err.message || "Failed to update category");
      throw err;
    }
  };

  const handleDeleteCategory = async (categoryId) => {
    try {
      await deleteGradingCategory(courseId, categoryId, token);
      await load();
    } catch (err) {
      setError(err.message || "Failed to delete category");
    }
  };

  // `updatesByAssignmentId` is { [assignmentId]: { score_earned, points } }
  // for every assignment in one category, saved together behind a single
  // "Save Scores" button rather than one request per row.
  const handleSaveCategoryScores = async (categoryId, updatesByAssignmentId) => {
    await Promise.all(
      Object.entries(updatesByAssignmentId).map(([assignmentId, updates]) =>
        updateAssignment(courseId, assignmentId, updates, token)
      )
    );
    await load();
  };

  if (isLoading) {
    return <p className="text-muted-foreground">Loading grading breakdown...</p>;
  }

  const overallPercent = grade?.overall_percent ?? null;
  const tier = overallPercent != null ? gradeTier(overallPercent) : null;

  return (
    <div>
      {error && <div className="text-destructive text-sm mb-4">{error}</div>}

      {grade && Math.abs(grade.weight_sum - 100) > 0.01 && categories.length > 0 && (
        <div className="mb-4 p-3 rounded-md border border-yellow-300 bg-yellow-50 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-300">
          Category weights add up to {grade.weight_sum}%, not 100%. Edit your categories below to fix this.
        </div>
      )}

      {grade && grade.uncategorized_graded_count > 0 && (
        <div className="mb-4 p-3 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
          {grade.uncategorized_graded_count} graded assignment{grade.uncategorized_graded_count === 1 ? "" : "s"} not
          assigned to a category yet - open an assignment&apos;s edit dialog to categorize it.
        </div>
      )}

      <div className="flex flex-col gap-[18px] md:flex-row md:items-start">
        <div className="flex w-full flex-col gap-4 rounded-[14px] border border-border bg-card p-[21px] md:w-[346px] md:shrink-0">
          <p className="font-mono text-[11px] text-muted-foreground">CURRENT GRADE</p>
          <div
            className="flex w-full flex-col items-center gap-[5px] rounded-[14px] px-[27px] py-[21px]"
            style={{ backgroundColor: tier?.tint ?? "var(--muted)" }}
          >
            <GradeGauge percent={overallPercent ?? 0} size={106} hideLabel />
            <p className="font-mono text-[41px] font-normal tracking-tight" style={{ color: tier?.color }}>
              {overallPercent != null ? formatPercent(overallPercent) : "\u2014"}
            </p>
            {tier && (
              <span
                className="rounded-md px-2 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: tier.tint, color: tier.color }}
              >
                {tier.letter(overallPercent)}
              </span>
            )}
          </div>
          <p className="text-[13px] text-muted-foreground">
            {overallPercent != null ? "Based on graded work only." : "Not enough graded work yet."}
          </p>
          <Link
            href={`/grade-calculator?courseId=${courseId}`}
            className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
          >
            <CalculatorIcon className="size-4" />
            Open Grade Calculator
          </Link>
        </div>

        <div className="flex w-full flex-1 flex-col gap-[15px] rounded-[14px] border border-border bg-card p-[21px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[22px] font-bold text-foreground">Weighted categories</h3>
              <p className="text-[13px] text-muted-foreground">Weights from your syllabus.</p>
            </div>
            {syllabusMaterial && (
              <Button size="sm" variant="outline" onClick={handleDetect} disabled={isDetecting}>
                {isDetecting ? "Detecting..." : `Detect from "${syllabusMaterial.name}"`}
              </Button>
            )}
          </div>

          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {syllabusMaterial
                ? "No grading categories yet. Click \"Detect from Syllabus\" above to auto-extract them, or add one below."
                : "No grading categories yet. Upload a document named \"Syllabus\" to auto-detect them, or add one below."}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {grade?.categories.map((categoryGrade, index) => {
                const category = categories.find((c) => c.id === categoryGrade.id);
                if (!category) return null;

                const categoryAssignments = assignments.filter((a) => a.category_id === category.id);

                return (
                  <GradingCategoryCard
                    key={category.id}
                    index={index}
                    category={category}
                    categoryGrade={categoryGrade}
                    categoryAssignments={categoryAssignments}
                    onSaveCategory={handleSaveCategory}
                    onDeleteCategory={handleDeleteCategory}
                    onSaveAssignmentScores={handleSaveCategoryScores}
                  />
                );
              })}
            </div>
          )}

          <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
            <div>
              <label className="text-sm text-muted-foreground block mb-1">Name</label>
              <Input
                placeholder="e.g. Homework"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-40"
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground block mb-1">Weight %</label>
              <Input
                type="number"
                min="0"
                max="100"
                step="any"
                placeholder="20"
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
                className="w-24"
              />
            </div>
            <Button type="submit" disabled={isCreating || !newName.trim() || !newWeight}>
              {isCreating ? "Adding..." : "Add Category"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
