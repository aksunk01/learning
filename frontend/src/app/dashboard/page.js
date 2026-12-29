"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SemesterHeading } from "@/components/semesters/semester-heading";
import { SemesterProgress } from "@/components/semester-progress";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchDashboard } from "@/lib/dashboard-api";
import { fetchCourses } from "@/lib/courses-api";
import { fetchAssignmentsInRange } from "@/lib/assignments-api";
import { getCurrentUser } from "@/lib/auth-api";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { formatDateKey, parseWallClockDate } from "@/lib/date-helpers";
import { buildCourseMeetingsByDay } from "@/lib/course-schedule";
import { PlannerPanel } from "@/components/planner/planner-panel";
import { DEFAULT_COURSE_COLOR } from "@/lib/colors";
import { StandardDashboard } from "@/components/dashboard/standard-dashboard";
import { OriginalDashboard } from "@/components/dashboard/original-dashboard";
import { useAddMenuActions } from "@/components/navigation/use-add-menu-actions";
import { useWheelActions } from "@/components/providers/action-wheel-provider";
import { useFavoriteSemester } from "@/components/providers/favorite-semester-provider";
import { DayScheduleSidebar } from "@/components/dashboard/day-schedule-sidebar";
import { useColorIntensity } from "@/components/providers/color-intensity-provider";

const DASHBOARD_LAYOUTS = {
  standard: StandardDashboard,
  original: OriginalDashboard,
};

const DASHBOARD_ADD_MENU_CATALOG_IDS = {
  addCourse: "dashboard:add-course",
  addAssignment: "dashboard:add-assignment",
  uploadDocument: "dashboard:upload-document",
  addEvent: "dashboard:add-event",
};

export default function DashboardPage() {
  const { intensityFactor } = useColorIntensity();
  const [dashboardData, setDashboardData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSemesterId, setSelectedSemesterId] = useState(undefined);
  const [showOverdue, setShowOverdue] = useState(false);
  const [token, setToken] = useState(null);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [coursesById, setCoursesById] = useState({});
  const [courses, setCourses] = useState([]);
  const [todayAssignments, setTodayAssignments] = useState([]);
  const [layout, setLayout] = useState("standard");
  const [displayName, setDisplayName] = useState("");
  const { favoriteSemesterId, setFavoriteSemester, effectiveSemesterId, semesterScopeStatus, semesters, refreshSemesterScope } =
    useFavoriteSemester();
  const [userLoaded, setUserLoaded] = useState(false);
  const [mainColumnHeight, setMainColumnHeight] = useState(null);
  const mainColumnObserverRef = useRef(null);
  const router = useRouter();

  // Measure the main dashboard column so the day-schedule sidebar can match
  // its height exactly (a CSS-only percentage-height chain through nested
  // flex/scroll containers isn't reliable here). A callback ref is used
  // instead of useRef+useEffect because this element only exists behind the
  // isLoading/error/!dashboardData early returns below - an effect with an
  // empty dep array would run on the very first (loading) render, find
  // nothing attached yet, and never fire again.
  const mainColumnRef = useCallback((node) => {
    mainColumnObserverRef.current?.disconnect();
    mainColumnObserverRef.current = null;

    if (!node || typeof ResizeObserver === "undefined") return;

    // Measure to the bottom edge of the last child rather than the
    // container's own content-box height: as a flex item, this div
    // establishes a block-formatting context, so a trailing margin on its
    // last child (e.g. the dashboard layout's final section) gets counted
    // in its content height instead of collapsing through as it normally
    // would - inflating the measurement past where the content visually ends.
    const measure = () => {
      const lastChild = node.lastElementChild;
      const height = lastChild
        ? lastChild.getBoundingClientRect().bottom - node.getBoundingClientRect().top
        : node.getBoundingClientRect().height;
      setMainColumnHeight(height);
    };

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    mainColumnObserverRef.current = observer;
  }, []);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    Promise.resolve().then(() => setToken(storedToken));
  }, [router]);

  const selectedSemesterIdRef = useRef(selectedSemesterId);
  useEffect(() => {
    selectedSemesterIdRef.current = selectedSemesterId;
  }, [selectedSemesterId]);
  const dashboardLoadGenRef = useRef(0);

  const loadDashboardData = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setIsLoading(true);

      const requestedSemesterId = selectedSemesterIdRef.current;
      const loadGen = ++dashboardLoadGenRef.current;
      const shouldApply = () =>
        loadGen === dashboardLoadGenRef.current && requestedSemesterId === selectedSemesterIdRef.current;

      try {
        const data = await fetchDashboard(token, requestedSemesterId);
        if (!shouldApply()) return;
        setDashboardData(data);
      } catch (err) {
        if (!shouldApply()) return;
        if (err.message.includes("401") || err.message.includes("403")) {
          // Authentication error
          localStorage.removeItem("access_token");
          router.push("/login");
        } else {
          setError("Failed to load dashboard data");
        }
      } finally {
        if (loadGen === dashboardLoadGenRef.current) setIsLoading(false);
      }
    },
    [router, token]
  );

  useEffect(() => {
    if (semesterScopeStatus === "ready") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local selector to the provider's effective semester whenever it resolves or changes elsewhere (e.g. topbar switcher)
      setSelectedSemesterId(effectiveSemesterId);
    }
  }, [semesterScopeStatus, effectiveSemesterId]);

  useEffect(() => {
    // undefined = scope not resolved yet. Don't block on that forever when scope
    // resolution itself failed (semesterScopeStatus === "error") - that failure can be
    // caused by an expired/401 token, and loadDashboardData's own catch block is the
    // only place that redirects an expired session to /login. Run unscoped so that
    // 401 detection still happens; a non-auth scope failure is still surfaced by the
    // separate error effect below.
    if (!token || !userLoaded) return;
    if (selectedSemesterId === undefined && semesterScopeStatus !== "error") return;
    loadDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedSemesterId, userLoaded, semesterScopeStatus]);

  useEffect(() => {
    if (semesterScopeStatus === "error" && selectedSemesterId === undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- surfaces the provider's scope-resolution failure (round-3 finding 1: the loading skeleton can still render ahead of this, per spec)
      setError("Couldn't load your semesters.");
    }
  }, [semesterScopeStatus, selectedSemesterId]);

  const handleRetryScope = () => {
    setError("");
    refreshSemesterScope();
  };

  const { actions: addMenuActions, dialogs: addMenuDialogs } = useAddMenuActions({
    token,
    onCourseCreated: () => loadDashboardData({ silent: true }),
    onAssignmentCreated: () => loadDashboardData({ silent: true }),
    onMaterialUploaded: () => loadDashboardData({ silent: true }),
    onEventCreated: () => loadDashboardData({ silent: true }),
    catalogIds: DASHBOARD_ADD_MENU_CATALOG_IDS,
  });

  const wheelActions = useMemo(
    () => [...addMenuActions, { id: "dashboard:view-planner", execute: () => setPlannerOpen(true) }],
    [addMenuActions]
  );
  useWheelActions("dashboard", wheelActions);

  useEffect(() => {
    if (!token) return;

    let isCancelled = false;

    fetchCourses(token)
      .then((data) => {
        if (isCancelled) return;
        setCourses(data);
        setCoursesById(
          Object.fromEntries(
            data.map((course) => [
              course.id,
              { name: course.name, color: course.color || DEFAULT_COURSE_COLOR },
            ])
          )
        );
      })
      .catch(() => {
        // Glow just stays off if this fails
      });

    return () => {
      isCancelled = true;
    };
  }, [token]);

  useEffect(() => {
    // undefined = scope not resolved yet
    if (!token || selectedSemesterId === undefined) return;

    let isCancelled = false;
    const todayKey = formatDateKey(new Date());
    Promise.resolve().then(() => {
      if (!isCancelled) setTodayAssignments([]);
    });

    fetchAssignmentsInRange(todayKey, todayKey, token, {
      includeCompleted: true,
      semesterId: selectedSemesterId,
    })
      .then((data) => {
        if (!isCancelled) setTodayAssignments(data);
      })
      .catch(() => {
        // Day schedule sidebar just stays empty if this fails
        if (!isCancelled) setTodayAssignments([]);
      });

    return () => {
      isCancelled = true;
    };
  }, [token, selectedSemesterId]);

  useEffect(() => {
    if (!token) return;

    let isCancelled = false;

    getCurrentUser(token)
      .then((user) => {
        if (isCancelled) return;
        if (user?.dashboard_layout) setLayout(user.dashboard_layout);
        setDisplayName(user?.display_name || user?.email?.split("@")[0] || "there");
      })
      .catch(() => {
        // Layout/favorite preference just stays at the default if this fails
      })
      .finally(() => {
        if (!isCancelled) setUserLoaded(true);
      });

    return () => {
      isCancelled = true;
    };
  }, [token]);

  const handleToggleFavorite = async (semesterId) => {
    // Only move the view once setFavoriteSemester confirms the write actually applied
    // (not dropped as failed/superseded) - the ready-sync effect alone can miss this when
    // semesterId was already the effective semester, since effectiveSemesterId's value
    // wouldn't change and the effect wouldn't re-fire.
    const applied = await setFavoriteSemester(semesterId);
    if (applied && semesterId !== null) setSelectedSemesterId(semesterId);
  };

  // Helper function to get course name by ID
  const getCourseName = (courseId) => {
    if (!course_summaries) return null;
    const summary = course_summaries.find(s => s.course_id === courseId);
    return summary ? summary.course_name : null;
  };

  const getCourseColor = (courseId) => coursesById[courseId]?.color || DEFAULT_COURSE_COLOR;

  const todayAssignmentsByDay = useMemo(() => {
    const todayKey = formatDateKey(new Date());
    const map = {};

    for (const assignment of todayAssignments) {
      if (!assignment.due_at) continue;
      (map[formatDateKey(parseWallClockDate(assignment.due_at))] ||= []).push(assignment);
    }

    if (map[todayKey]) {
      map[todayKey].sort((a, b) => parseWallClockDate(a.due_at) - parseWallClockDate(b.due_at));
    }

    return map;
  }, [todayAssignments]);

  const courseMeetingsByDay = useMemo(() => {
    const now = new Date();
    const activeCourses = courses.filter((course) => {
      const endDate = course.semester?.end_date;
      if (!endDate) return true;
      const semesterOver = parseWallClockDate(endDate);
      semesterOver.setDate(semesterOver.getDate() + 7);
      return now <= semesterOver;
    });
    return buildCourseMeetingsByDay(activeCourses);
  }, [courses]);

  // Handle navigation to assignment detail page
  const handleAssignmentClick = (assignmentId) => {
    router.push(`/assignments/${assignmentId}?from=dashboard`);
  };

  const handleCourseClick = (courseId) => {
    router.push(`/courses/${courseId}`);
  };

  // Handle navigation to exam detail page
  const handleExamClick = (examId) => {
    router.push(`/assignments/${examId}?from=dashboard`);
  };

  // Handle navigation to project detail page
  const handleProjectClick = (projectId) => {
    router.push(`/assignments/${projectId}?from=dashboard`);
  };

  if (isLoading) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <div className="mb-8 flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
            <p className="text-muted-foreground mt-2">
              Your academic overview and upcoming work
            </p>
          </div>
        </div>

        {/* Summary Metrics Skeleton */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {[1, 2, 3].map((item) => (
            <Card key={item}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">
                  <Skeleton className="h-4 w-20" />
                </CardTitle>
                <Skeleton className="h-9 w-9 rounded-full" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-12 mb-1" />
                <Skeleton className="h-3 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Upcoming Work Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-32" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                {[1, 2, 3].map((item) => (
                  <div key={item} className="flex items-center justify-between p-3 border rounded-lg mb-3">
                    <div>
                      <Skeleton className="h-4 w-24 mb-2" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-6 w-16" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Upcoming Exams and Upcoming Projects Skeleton */}
          <div>
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-24" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                {[1, 2, 3].map((item) => (
                  <div key={item} className="flex items-center justify-between p-3 border rounded-lg mb-3">
                    <div>
                      <Skeleton className="h-4 w-20 mb-2" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-6 w-16" />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-24" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                {[1, 2, 3].map((item) => (
                  <div key={item} className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <Skeleton className="h-4 w-20 mb-2" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-6 w-16" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Course Overview Skeleton */}
        <Card className="mb-8">
          <CardHeader>
            <CardTitle>
              <Skeleton className="h-6 w-32" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((course) => (
                <div key={course} className="p-4 border rounded-lg">
                  <Skeleton className="h-5 w-16 mb-2" />
                  <Skeleton className="h-3 w-20 mb-2" />
                  <div className="flex justify-between items-center">
                    <Skeleton className="h-5 w-16" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <PlannerPanel
          open={plannerOpen}
          onOpenChange={setPlannerOpen}
          token={token}
          semesterId={selectedSemesterId ?? null}
          scopeReady={selectedSemesterId !== undefined}
        />
        {addMenuDialogs}
      </div>
    );
  }

  if (error || (semesterScopeStatus === "error" && selectedSemesterId === undefined)) {
    return (
      <div className="flex-1 p-6 pb-24 md:pb-6">
        <div className="mb-8 flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
            <p className="text-muted-foreground mt-2">
              Your academic overview and upcoming work
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-destructive">
          <span>{error || "Couldn't load your semesters."}</span>
          {semesterScopeStatus === "error" && selectedSemesterId === undefined && (
            <Button size="sm" variant="outline" onClick={handleRetryScope}>
              Retry
            </Button>
          )}
        </div>
        <PlannerPanel
          open={plannerOpen}
          onOpenChange={setPlannerOpen}
          token={token}
          semesterId={selectedSemesterId ?? null}
          scopeReady={selectedSemesterId !== undefined}
        />
        {addMenuDialogs}
      </div>
    );
  }

  if (!dashboardData) {
    return null;
  }

  const activeSemester = selectedSemesterId ? semesters.find((semester) => semester.id === selectedSemesterId) : null;

  const {
    upcoming,
    overdue,
    upcoming_exams,
    upcoming_projects,
    counts,
    course_summaries,
    completed
  } = dashboardData;

  if (layout === "standard") {
    return (
      <div className="flex h-[calc(100dvh-var(--topbar-height,0px))] flex-col overflow-hidden p-6 pb-24 md:pb-6">
        <div className="min-h-0 flex-1">
          <StandardDashboard
            counts={counts}
            upcoming={upcoming}
            overdue={overdue}
            completed={completed}
            activeSemester={activeSemester}
            displayName={displayName}
            todayAssignmentsByDay={todayAssignmentsByDay}
            courseMeetingsByDay={courseMeetingsByDay}
            getCourseName={getCourseName}
            getCourseColor={getCourseColor}
            onAssignmentClick={handleAssignmentClick}
            onCourseClick={handleCourseClick}
            token={token}
            semesterId={selectedSemesterId}
            onDataChanged={() => loadDashboardData({ silent: true })}
          />
        </div>
        <PlannerPanel
          open={plannerOpen}
          onOpenChange={setPlannerOpen}
          token={token}
          semesterId={selectedSemesterId ?? null}
          scopeReady={selectedSemesterId !== undefined}
        />
        {addMenuDialogs}
      </div>
    );
  }

  const DashboardLayout = DASHBOARD_LAYOUTS[layout] || StandardDashboard;

  return (
    <div className="flex-1 p-6 pb-24 md:pb-6">
      <div className="mb-8 flex justify-between items-center">
        <div>
          <SemesterHeading
            token={token}
            value={selectedSemesterId}
            onChange={setSelectedSemesterId}
            onSemesterUpdated={() => refreshSemesterScope()}
            favoriteSemesterId={favoriteSemesterId}
            onToggleFavorite={handleToggleFavorite}
          />
          <p className="text-muted-foreground mt-2">
            Your academic overview and upcoming work
          </p>
        </div>
      </div>

      <SemesterProgress semester={activeSemester} />

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <div ref={mainColumnRef} className="flex-1 min-w-0">
          <DashboardLayout
            counts={counts}
            upcoming={upcoming}
            overdue={overdue}
            upcoming_exams={upcoming_exams}
            upcoming_projects={upcoming_projects}
            completed={completed}
            course_summaries={course_summaries}
            showOverdue={showOverdue}
            setShowOverdue={setShowOverdue}
            getCourseName={getCourseName}
            getCourseColor={getCourseColor}
            onAssignmentClick={handleAssignmentClick}
            onExamClick={handleExamClick}
            onProjectClick={handleProjectClick}
            onCourseClick={handleCourseClick}
            token={token}
            onDataChanged={() => loadDashboardData({ silent: true })}
          />
        </div>

        <div
          className="w-full lg:w-[320px] shrink-0"
          style={mainColumnHeight ? { "--sidebar-height": `${mainColumnHeight}px` } : undefined}
        >
          <DayScheduleSidebar
            assignmentsByDay={todayAssignmentsByDay}
            courseMeetingsByDay={courseMeetingsByDay}
            coursesById={coursesById}
            intensityFactor={intensityFactor}
            onAssignmentClick={handleAssignmentClick}
            onCourseClick={handleCourseClick}
          />
        </div>
      </div>

      <PlannerPanel
        open={plannerOpen}
        onOpenChange={setPlannerOpen}
        token={token}
        semesterId={selectedSemesterId ?? null}
        scopeReady={selectedSemesterId !== undefined}
      />
      {addMenuDialogs}
    </div>
  );
}
