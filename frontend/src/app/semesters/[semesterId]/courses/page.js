"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { fetchSemester } from "@/lib/semesters-api";
import { fetchCourses } from "@/lib/courses-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PlusIcon } from "lucide-react";

export default function SemesterCoursesPage() {
  const { semesterId } = useParams();
  const router = useRouter();

  const [semester, setSemester] = useState(null);
  const [courses, setCourses] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [token, setToken] = useState(null);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    setToken(storedToken);

    Promise.all([
      fetchSemester(semesterId, storedToken),
      fetchCourses(storedToken),
    ])
      .then(([semesterData, allCourses]) => {
        setSemester(semesterData);
        setCourses(allCourses.filter((course) => course.semester_id === semesterId));
      })
      .catch((err) => setError(err.message || "Failed to load semester"))
      .finally(() => setIsLoading(false));
  }, [semesterId, router]);

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (error) {
    return <div className="mx-auto w-full max-w-3xl px-4 py-10 text-destructive">{error}</div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{semester?.name}</h1>
          <p className="text-sm text-muted-foreground">
            Add each course for this semester. Upload a syllabus for any of
            them to autofill its details.
          </p>
        </div>
        <Button
          className="shrink-0"
          onClick={() => router.push(`/semesters/${semesterId}/courses/new`)}
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add course
        </Button>
      </div>

      {courses.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            No courses yet. Add your first one to get started.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {courses.map((course) => {
            // The wizard creates the course with this exact placeholder
            // code before the user reviews/saves it - if it's still there,
            // setup was interrupted (navigated away, closed the tab, etc.)
            // and should resume rather than open the normal course page.
            const isDraft = course.code === "TBD";

            if (isDraft) {
              return (
                <Card key={course.id}>
                  <CardHeader className="flex-row items-center gap-3 space-y-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: course.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base">{course.name}</CardTitle>
                      <p className="text-sm text-muted-foreground">Setup in progress</p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() =>
                        router.push(`/semesters/${semesterId}/courses/new?courseId=${course.id}`)
                      }
                    >
                      Continue setup
                    </Button>
                  </CardHeader>
                </Card>
              );
            }

            return (
              <Link key={course.id} href={`/courses/${course.id}`}>
                <Card className="hover:bg-muted/50 transition-colors">
                  <CardHeader className="flex-row items-center gap-3 space-y-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: course.color }}
                    />
                    <div>
                      <CardTitle className="text-base">{course.name}</CardTitle>
                      <p className="text-sm text-muted-foreground">{course.code}</p>
                    </div>
                  </CardHeader>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <div className="flex justify-end">
        <Button variant="outline" onClick={() => router.push("/courses")}>
          Finish setup
        </Button>
      </div>
    </div>
  );
}
