"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchCourses, deleteCourse, updateCourse } from "@/lib/courses-api";
import { fetchCourseGrade } from "@/lib/grading-api";
import { fetchCourseAssignments } from "@/lib/assignments-api";
import { fetchSemesters } from "@/lib/semesters-api";
import { useAddMenuActions } from "@/components/navigation/use-add-menu-actions";
import { useWheelActions } from "@/components/providers/action-wheel-provider";
import { useFavoriteSemester } from "@/components/providers/favorite-semester-provider";
import { EditCourseDialog } from "@/components/courses/edit-course-dialog";
import { CourseCard } from "@/components/courses/course-card";
import { Skeleton } from "@/components/ui/skeleton";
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
import { BookOpenIcon, PlusIcon, SparklesIcon, UploadIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const COURSES_ADD_MENU_CATALOG_IDS = {
  addCourse: "courses:add-course",
  addAssignment: "courses:add-assignment",
  uploadDocument: "courses:upload-document",
  addEvent: "courses:add-event",
};

export default function CoursesPage() {
  const { favoriteSemesterId, setFavoriteSemester } = useFavoriteSemester();
  const selectedSemesterId = favoriteSemesterId;
  const [courses, setCourses] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [activeTab, setActiveTab] = useState("all");
  const [courseStats, setCourseStats] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [editingCourse, setEditingCourse] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [courseToDelete, setCourseToDelete] = useState(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingCourseId, setDeletingCourseId] = useState(null);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    const fetchCoursesData = async () => {
      try {
        const coursesData = await fetchCourses(storedToken);
        setToken(storedToken);
        setCourses(coursesData);
      } catch (err) {
        if (err.message.includes("401") || err.message.includes("403")) {
          localStorage.removeItem("access_token");
          router.push("/login");
        } else {
          setError("Failed to load courses");
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchCoursesData();
  }, [router]);

  useEffect(() => {
    if (!token) return;
    let isCancelled = false;
    fetchSemesters(token)
      .then((data) => {
        if (!isCancelled) setSemesters(data);
      })
      .catch(() => {});
    return () => {
      isCancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || courses.length === 0) return;
    let isCancelled = false;

    Promise.all(
      courses.map(async (course) => {
        const [grade, assignments] = await Promise.all([
          fetchCourseGrade(course.id, token).catch(() => null),
          fetchCourseAssignments(course.id, token).catch(() => []),
        ]);
        return [
          course.id,
          {
            grade: grade?.overall_percent ?? null,
            total: assignments.length,
            completed: assignments.filter((a) => a.is_completed).length,
          },
        ];
      })
    ).then((entries) => {
      if (!isCancelled) setCourseStats(Object.fromEntries(entries));
    });

    return () => {
      isCancelled = true;
    };
  }, [token, courses]);

  const handleToggleFavorite = async (semesterId) => {
    await setFavoriteSemester(semesterId);
    setSelectedSemesterId(semesterId);
  };

  const handleCourseCreated = (createdCourse) => {
    setCourses((current) => [...current, createdCourse]);
  };

  const handleCourseUpdated = (updatedCourse) => {
    setCourses((current) =>
      current.map((course) => (course.id === updatedCourse.id ? { ...course, ...updatedCourse } : course))
    );
  };

  const handleArchiveToggle = async (course) => {
    try {
      const updated = await updateCourse(course.id, { archived: !course.archived }, token);
      handleCourseUpdated(updated);
    } catch (err) {
      setError(err.message || "Failed to update course");
    }
  };

  const handleDeleteCourse = async () => {
    if (!courseToDelete) return;
    const course = courseToDelete;
    setDeletingCourseId(course.id);

    try {
      await deleteCourse(course.id, token);
      setCourses((current) => current.filter((item) => item.id !== course.id));
      setDeleteDialogOpen(false);
      setCourseToDelete(null);
      setDeleteError("");
    } catch (err) {
      if (err.message.includes("401") || err.message.includes("403")) {
        localStorage.removeItem("access_token");
        router.push("/login");
        return;
      }
      setDeleteError(err.message || "Failed to delete course");
    } finally {
      setDeletingCourseId(null);
    }
  };

  const activeSemester = semesters.find((s) => s.id === selectedSemesterId);

  const visibleCourses = useMemo(() => {
    const bySemester = selectedSemesterId
      ? courses.filter((course) => course.semester_id === selectedSemesterId)
      : courses;
    const byTab = bySemester.filter((course) => Boolean(course.archived) === (activeTab === "archived"));
    return [...byTab].sort((a, b) => a.code.localeCompare(b.code));
  }, [courses, selectedSemesterId, activeTab]);

  const { actions: addMenuActions, dialogs: addMenuDialogs } = useAddMenuActions({
    token,
    onCourseCreated: handleCourseCreated,
    catalogIds: COURSES_ADD_MENU_CATALOG_IDS,
  });
  useWheelActions("courses", addMenuActions);

  const handleAddCourse = () =>
    addMenuActions.find((action) => action.id === COURSES_ADD_MENU_CATALOG_IDS.addCourse)?.execute();

  if (isLoading) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2">
          {[1, 2].map((item) => (
            <Skeleton key={item} className="h-[320px] w-full rounded-[14px]" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <div className="rounded-lg border border-border bg-card p-6 text-center">
          <p className="text-destructive">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <EditCourseDialog
        course={editingCourse}
        token={token}
        open={editOpen}
        onOpenChange={setEditOpen}
        onUpdated={handleCourseUpdated}
      />

      <AlertDialog open={deleteDialogOpen} onOpenChange={(open) => !deletingCourseId && setDeleteDialogOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Deletion</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{courseToDelete?.name}&quot;?
              <br />
              This course and its assignments will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <div className="mb-2 text-sm text-destructive">{deleteError}</div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCourseId === courseToDelete?.id}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleDeleteCourse();
              }}
              disabled={deletingCourseId === courseToDelete?.id}
            >
              {deletingCourseId === courseToDelete?.id ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {addMenuDialogs}

      <div className="flex flex-col gap-[23px]">

        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-1 rounded-[9px] bg-muted p-1">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`rounded-md px-2.5 py-1.5 text-xs ${
                activeTab === "all"
                  ? "border border-border bg-background font-bold text-foreground"
                  : "font-medium text-muted-foreground"
              }`}
            >
              All courses
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("archived")}
              className={`rounded-md px-2.5 py-1.5 text-xs ${
                activeTab === "archived"
                  ? "border border-border bg-background font-bold text-foreground"
                  : "font-medium text-muted-foreground"
              }`}
            >
              Archived
            </button>
          </div>
          {activeSemester && (
            <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase">
              {activeSemester.name}
            </span>
          )}
        </div>

        {visibleCourses.length > 0 ? (
          <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-3">
            {visibleCourses.map((course) => (
              <CourseCard
                key={course.id}
                course={course}
                grade={courseStats[course.id]?.grade}
                completed={courseStats[course.id]?.completed || 0}
                total={courseStats[course.id]?.total || 0}
                onEdit={(c) => {
                  setEditingCourse(c);
                  setEditOpen(true);
                }}
                onDelete={(c) => {
                  setCourseToDelete(c);
                  setDeleteError("");
                  setDeleteDialogOpen(true);
                }}
                onArchiveToggle={handleArchiveToggle}
              />
            ))}
          </div>
        ) : activeTab === "archived" ? (
          <div className="rounded-[14px] border border-border bg-card p-6 text-center">
            <h2 className="mb-2 text-xl font-semibold text-foreground">No archived courses</h2>
            <p className="text-muted-foreground">Courses you archive will show up here.</p>
          </div>
        ) : (
          <div className="flex w-full flex-col items-center gap-4 rounded-[14px] border border-border bg-card p-12 text-center">
            <BookOpenIcon className="size-[35px] text-foreground" />
            <h2 className="text-[25px] leading-[36px] font-bold text-foreground">Start with your first course</h2>
            <p className="text-sm text-muted-foreground">
              Enter course details yourself, or upload a syllabus to fill them in.
            </p>
            <div className="flex items-center gap-2.5">
              <Link
                href={selectedSemesterId ? `/semesters/${selectedSemesterId}/courses/new` : "/semesters/new"}
                className="flex w-[160px] shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
              >
                <UploadIcon className="size-4" />
                Upload syllabus
              </Link>
              <button
                type="button"
                onClick={handleAddCourse}
                className="flex w-[160px] shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
              >
                <PlusIcon className="size-4" />
                Add manually
              </button>
            </div>
          </div>
        )}

        {visibleCourses.length > 0 && (
        <div className="flex w-full items-center gap-3 rounded-[12px] bg-muted p-[18px]">
          <SparklesIcon className="size-5 shrink-0 text-primary" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-[15px] font-bold text-foreground">Set up a course from a syllabus</p>
            <p className="text-[13px] text-muted-foreground">
              Review suggested meetings, grading weights, and assignments before adding them.
            </p>
          </div>
          <Link
            href={selectedSemesterId ? `/semesters/${selectedSemesterId}/courses/new` : "/semesters/new"}
            className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
          >
            <UploadIcon className="size-4" />
            Upload syllabus
          </Link>
        </div>
        )}
      </div>
    </div>
  );
}
