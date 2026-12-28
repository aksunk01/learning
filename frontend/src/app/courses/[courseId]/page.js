"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { fetchCourse } from "@/lib/courses-api";
import { fetchCourseMaterials, processCourseMaterial } from "@/lib/course-materials-api";
import { fetchCourseAssignments, deleteAssignment, updateAssignmentCompletion } from "@/lib/assignments-api";
import { UploadCourseMaterialDialog } from "@/components/courses/upload-course-material-dialog";
import { GradingTab } from "@/components/courses/grading-tab";
import { fetchCourseGrade } from "@/lib/grading-api";
import { CreateAssignmentDialog } from "@/components/assignments/create-assignment-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { usePageBreadcrumb } from "@/components/providers/breadcrumb-provider";
import { formatWallClockDateShort } from "@/lib/date-helpers";
import { getDueMeta } from "@/components/dashboard/dashboard-shared";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreVerticalIcon,
  BookOpenIcon,
  CalendarIcon,
  MapPinIcon,
  ChevronRightIcon,
  PlusIcon,
  UploadIcon,
  FileTextIcon,
} from "lucide-react";
import { EditAssignmentDialog } from "@/components/assignments/edit-assignment-dialog";
import { EditCourseDialog } from "@/components/courses/edit-course-dialog";
import Link from "next/link";
import { DEFAULT_COURSE_COLOR, hexToRgba } from "@/lib/colors";
import { useWheelActions } from "@/components/providers/action-wheel-provider";

const MATERIAL_STATUS_META = {
  pending: { label: "Pending", className: "bg-muted text-muted-foreground" },
  processing: { label: "Processing", className: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  completed: { label: "Ready", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  failed: { label: "Failed", className: "bg-destructive/10 text-destructive" },
};

const TABS = [
  { key: "documents", label: "Materials" },
  { key: "assignments", label: "Assignments" },
  { key: "grading", label: "Grading" },
];

export default function CourseDetailsPage() {
  const [course, setCourse] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [grade, setGrade] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [token, setToken] = useState(null);
  const [activeView, setActiveView] = useState("assignments");
  const [deletingAssignmentId, setDeletingAssignmentId] = useState(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [assignmentToDelete, setAssignmentToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [togglingCompletionId, setTogglingCompletionId] = useState(null);
  const [editingAssignment, setEditingAssignment] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [assignmentDialogOpen, setAssignmentDialogOpen] = useState(false);
  const [materialDialogOpen, setMaterialDialogOpen] = useState(false);

  const params = useParams();
  const router = useRouter();
  const courseId = params.courseId;

  usePageBreadcrumb(
    course
      ? [
          { label: "Courses", href: "/courses" },
          { label: course.code },
          { label: TABS.find((t) => t.key === activeView)?.label },
        ]
      : null
  );

  const handleAssignmentClick = (assignmentId, event) => {
    if (event?.target.closest("[data-dropdown-menu]")) return;
    router.push(`/assignments/${assignmentId}?from=dashboard`);
  };

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    const loadCourseAndMaterials = async () => {
      try {
        const courseData = await fetchCourse(courseId, storedToken);
        setCourse(courseData);

        const materialsData = await fetchCourseMaterials(courseId, storedToken);
        setMaterials(materialsData);

        const assignmentsData = await fetchCourseAssignments(courseId, storedToken);
        setAssignments(assignmentsData);

        try {
          const gradeData = await fetchCourseGrade(courseId, storedToken);
          setGrade(gradeData);
        } catch (gradeErr) {
          console.error("Failed to load course grade:", gradeErr);
        }

        setToken(storedToken);
      } catch (err) {
        if (err.message.includes("401") || err.message.includes("403")) {
          localStorage.removeItem("access_token");
          router.push("/login");
        } else {
          setError("Failed to load course details");
        }
      } finally {
        setIsLoading(false);
      }
    };

    loadCourseAndMaterials();
  }, [courseId, router]);

  const confirmDeleteAssignment = (assignment) => {
    setAssignmentToDelete(assignment);
    setDeleteError("");
    setDeleteDialogOpen(true);
  };

  const handleAssignmentCreated = (createdAssignment) => {
    setAssignments((current) => [...current, createdAssignment]);
  };

  const handleEditAssignment = (assignment, event) => {
    if (event) event.stopPropagation();
    setEditingAssignment(assignment);
    setEditOpen(true);
  };

  const handleCourseUpdated = (updatedCourse) => {
    setCourse((current) => ({ ...current, ...updatedCourse }));
  };

  const handleAssignmentUpdated = (updatedAssignment) => {
    setAssignments((current) =>
      current.map((item) => (item.id === updatedAssignment.id ? { ...item, ...updatedAssignment } : item))
    );
  };

  const handleDeleteAssignment = async () => {
    if (!assignmentToDelete) return;
    const assignment = assignmentToDelete;
    setDeletingAssignmentId(assignment.id);

    try {
      await deleteAssignment(assignment.id, token);
      setAssignments((current) => current.filter((item) => item.id !== assignment.id));
      setDeleteDialogOpen(false);
      setAssignmentToDelete(null);
      setDeleteError("");
    } catch (err) {
      if (err.message.includes("401") || err.message.includes("403")) {
        localStorage.removeItem("access_token");
        router.push("/login");
        return;
      }
      setDeleteError(err.message || "Failed to delete assignment");
    } finally {
      setDeletingAssignmentId(null);
    }
  };

  const handleCancelDelete = (open) => {
    if (!deletingAssignmentId) {
      setDeleteDialogOpen(open);
      if (!open) {
        setAssignmentToDelete(null);
        setDeleteError("");
      }
    }
  };

  const handleMaterialUploaded = async (uploadedMaterial) => {
    setMaterials((current) => [...current, uploadedMaterial]);
    setMaterials((current) =>
      current.map((material) =>
        material.id === uploadedMaterial.id ? { ...material, processing_status: "processing" } : material
      )
    );

    try {
      const processedMaterial = await processCourseMaterial(courseId, uploadedMaterial.id, token);
      setMaterials((current) =>
        current.map((material) =>
          material.id === uploadedMaterial.id
            ? {
                ...material,
                processing_status: processedMaterial.processing_status,
                processed_at: processedMaterial.processed_at,
                processing_error: null,
              }
            : material
        )
      );
    } catch (err) {
      if (err.message.includes("401") || err.message.includes("403")) {
        localStorage.removeItem("access_token");
        router.push("/login");
        return;
      }
      setMaterials((current) =>
        current.map((material) =>
          material.id === uploadedMaterial.id
            ? { ...material, processing_status: "failed", processing_error: err.message || "Failed to process document" }
            : material
        )
      );
    }
  };

  const handleAssignmentCompletion = async (assignmentId, isCompleted) => {
    setTogglingCompletionId(assignmentId);

    try {
      const updatedAssignment = await updateAssignmentCompletion(assignmentId, isCompleted, token);
      setAssignments((current) =>
        current.map((assignment) => (assignment.id === assignmentId ? updatedAssignment : assignment))
      );
    } catch (err) {
      if (err.message.includes("401") || err.message.includes("403")) {
        localStorage.removeItem("access_token");
        router.push("/login");
        return;
      }
      console.error("Failed to update assignment completion:", err);
    } finally {
      setTogglingCompletionId(null);
    }
  };

  const wheelActions = useMemo(
    () => [
      { id: "course-detail:edit-course", execute: () => setEditCourseOpen(true) },
      { id: "course-detail:add-assignment", execute: () => setAssignmentDialogOpen(true) },
      { id: "course-detail:upload-document", execute: () => setMaterialDialogOpen(true) },
    ],
    []
  );
  useWheelActions("course-detail", wheelActions);

  if (isLoading) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Loading course...</h1>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Course Details</h1>
        <p className="mt-2 text-destructive">{error || "Course not found"}</p>
      </div>
    );
  }

  const courseColor = course.color || DEFAULT_COURSE_COLOR;
  const sortedAssignments = [...assignments].sort((a, b) => {
    if (!a.due_at && !b.due_at) return 0;
    if (!a.due_at) return 1;
    if (!b.due_at) return -1;
    return a.due_at.localeCompare(b.due_at);
  });
  const meeting = course.schedule?.meetings?.find((m) => !m.is_online);

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <EditAssignmentDialog
        assignment={editingAssignment}
        open={editOpen}
        onOpenChange={setEditOpen}
        onUpdated={handleAssignmentUpdated}
      />
      <EditCourseDialog
        course={course}
        token={token}
        open={editCourseOpen}
        onOpenChange={setEditCourseOpen}
        onUpdated={handleCourseUpdated}
      />

      <div className="flex flex-col gap-[23px]">
        <div
          className="flex w-full flex-col gap-3 rounded-[14px] border border-border bg-card p-[22px]"
        >
          <div className="flex w-full items-center justify-between">
            <span
              className="rounded-md px-2 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: hexToRgba(courseColor, 0.12), color: courseColor }}
            >
              {course.code}
            </span>
            <div className="flex items-center gap-2">
              {course.semester?.name && (
                <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase">
                  {course.semester.name}
                </span>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Course options">
                    <MoreVerticalIcon className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditCourseOpen(true)}>Edit</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <h1 className="text-[30px] leading-[34px] font-bold tracking-tight" style={{ color: courseColor }}>
            {course.name}
          </h1>
          <div className="flex flex-wrap items-center gap-5 text-sm">
            {meeting ? (
              <>
                <span className="flex items-center gap-2 font-semibold text-foreground">
                  <CalendarIcon className="size-[18px]" />
                  {meeting.days.map((d) => d.slice(0, 3)).join(" \u00b7 ")} / {meeting.start_time}&ndash;{meeting.end_time}
                </span>
                {meeting.location && (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <MapPinIcon className="size-[18px]" />
                    {meeting.location}
                  </span>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setEditCourseOpen(true)}
                className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                + Add meeting time
              </button>
            )}
          </div>
        </div>

        <div className="flex w-fit items-center gap-1 rounded-[9px] bg-muted p-1">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveView(tab.key)}
              className={`rounded-md px-3 py-1.5 text-xs ${
                activeView === tab.key
                  ? "border border-border bg-background font-bold text-foreground"
                  : "font-medium text-muted-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeView === "assignments" && (
          <div className="flex flex-col gap-[18px]">
            <div className="flex w-full items-center justify-between">
              <div className="flex flex-col gap-1">
                <h2 className="text-[26px] font-bold tracking-tight text-foreground">Assignments</h2>
                <p className="text-[15px] text-muted-foreground">
                  Track deadlines and progress for {course.name}.
                </p>
              </div>
              <CreateAssignmentDialog
                courseId={courseId}
                token={token}
                onAssignmentCreated={handleAssignmentCreated}
                open={assignmentDialogOpen}
                onOpenChange={setAssignmentDialogOpen}
                trigger={
                  <button
                    type="button"
                    onClick={() => setAssignmentDialogOpen(true)}
                    className="flex shrink-0 items-center gap-2 rounded-lg bg-primary px-3 py-[9px] text-[13px] font-semibold text-primary-foreground"
                  >
                    <PlusIcon className="size-4" />
                    Add assignment
                  </button>
                }
              />
            </div>

            <div className="rounded-[14px] border border-border bg-card">
              {sortedAssignments.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">No assignments yet.</p>
              ) : (
                sortedAssignments.map((assignment) => {
                  const meta = assignment.is_completed
                    ? { label: "Done", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" }
                    : getDueMeta(assignment.due_at);
                  return (
                    <div
                      key={assignment.id}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => handleAssignmentClick(assignment.id, e)}
                      className="flex w-full items-center gap-3 border-b border-border px-4 py-3.5 text-left last:border-b-0 hover:bg-accent/50"
                    >
                      <p className={`min-w-0 flex-1 truncate text-sm font-semibold text-foreground ${assignment.is_completed ? "line-through opacity-70" : ""}`}>
                        {assignment.title}
                      </p>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {assignment.due_at ? formatWallClockDateShort(assignment.due_at) : "No due date"}
                      </span>
                      <span className="w-20 shrink-0 text-right font-mono text-xs text-muted-foreground">
                        {assignment.points != null ? `${assignment.score_earned ?? "\u2014"} / ${assignment.points}` : ""}
                      </span>
                      <span className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold ${meta.className}`}>
                        {meta.label}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            data-dropdown-menu
                            onClick={(e) => e.stopPropagation()}
                            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted"
                          >
                            <MoreVerticalIcon className="size-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => handleAssignmentCompletion(assignment.id, !assignment.is_completed)}
                            disabled={togglingCompletionId === assignment.id}
                          >
                            {assignment.is_completed ? "Mark incomplete" : "Mark complete"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={(e) => handleEditAssignment(assignment, e)}>Edit</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => confirmDeleteAssignment(assignment)}>Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <ChevronRightIcon className="size-[18px] shrink-0 text-muted-foreground" />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeView === "documents" && (
          <div className="flex flex-col gap-[18px]">
            <div className="flex w-full items-center justify-between">
              <div className="flex flex-col gap-1">
                <h2 className="text-[26px] font-bold tracking-tight text-foreground">Course materials</h2>
                <p className="text-[15px] text-muted-foreground">Files you can reference in the AI Assistant.</p>
              </div>
              <UploadCourseMaterialDialog
                courseId={courseId}
                token={token}
                onMaterialUploaded={handleMaterialUploaded}
                open={materialDialogOpen}
                onOpenChange={setMaterialDialogOpen}
                trigger={
                  <button
                    type="button"
                    onClick={() => setMaterialDialogOpen(true)}
                    className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
                  >
                    <UploadIcon className="size-4" />
                    Upload document
                  </button>
                }
              />
            </div>

            <div className="rounded-[14px] border border-border bg-card">
              {materials.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">No documents uploaded yet.</p>
              ) : (
                materials.map((material) => {
                  const meta = MATERIAL_STATUS_META[material.processing_status] || MATERIAL_STATUS_META.pending;
                  return (
                    <Link
                      key={material.id}
                      href={`/courses/${course.id}/materials/${material.id}`}
                      className="flex w-full items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-accent/50"
                    >
                      <FileTextIcon className="size-5 shrink-0 text-muted-foreground" />
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {material.name || material.file_name}
                      </p>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {formatWallClockDateShort(material.created_at)}
                      </span>
                      <span className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold ${meta.className}`}>
                        {meta.label}
                      </span>
                      <ChevronRightIcon className="size-[18px] shrink-0 text-muted-foreground" />
                    </Link>
                  );
                })
              )}
            </div>
            {materials.some((m) => m.processing_status === "failed" && m.processing_error) && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {materials.find((m) => m.processing_status === "failed")?.processing_error}
              </div>
            )}
          </div>
        )}

        {activeView === "grading" && <GradingTab courseId={courseId} token={token} onGradeChange={setGrade} />}
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={handleCancelDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Deletion</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{assignmentToDelete?.title}&quot;?
              <br />
              This assignment will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <div className="mb-2 text-sm text-destructive">{deleteError}</div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingAssignmentId === assignmentToDelete?.id}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleDeleteAssignment();
              }}
              disabled={deletingAssignmentId === assignmentToDelete?.id}
            >
              {deletingAssignmentId === assignmentToDelete?.id ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
