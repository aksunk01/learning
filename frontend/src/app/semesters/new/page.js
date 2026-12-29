"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSemester, fetchSemester, updateSemester } from "@/lib/semesters-api";
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SetupProgressCard } from "@/components/semesters/setup-progress-card";
import { usePageBreadcrumb } from "@/components/providers/breadcrumb-provider";
import { useFavoriteSemester } from "@/components/providers/favorite-semester-provider";
import { ArrowRightIcon, CalendarIcon, ChevronDownIcon } from "lucide-react";

const TIME_ZONE_OPTIONS = [
  "Eastern Time (ET)",
  "Central Time (CT)",
  "Mountain Time (MT)",
  "Pacific Time (PT)",
];

export default function NewSemesterPage() {
  return (
    <Suspense fallback={null}>
      <NewSemesterForm />
    </Suspense>
  );
}

function NewSemesterForm() {
  usePageBreadcrumb([{ label: "Semester setup" }]);

  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshSemesterScope } = useFavoriteSemester();

  // Present when the sidebar's step 2/3 brought the user back here to edit
  // an already-created semester (and, if a course draft is in progress,
  // which one to resume into once they move forward again).
  const resumeSemesterId = searchParams.get("semesterId");
  const resumeCourseId = searchParams.get("courseId");

  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [timeZone, setTimeZone] = useState(TIME_ZONE_OPTIONS[0]);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!resumeSemesterId) return;

    const token = localStorage.getItem("access_token");
    if (!token) {
      router.push("/login");
      return;
    }

    fetchSemester(resumeSemesterId, token)
      .then((semester) => {
        setName(semester.name || "");
        setStartDate(semester.start_date || "");
        setEndDate(semester.end_date || "");
      })
      .catch((err) => setError(err.message || "Failed to load semester"));
  }, [resumeSemesterId, router]);

  const goToCourseWizard = (semesterId) => {
    router.push(
      `/semesters/${semesterId}/courses/new${resumeCourseId ? `?courseId=${resumeCourseId}` : ""}`
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Semester name is required");
      return;
    }

    const token = localStorage.getItem("access_token");
    if (!token) {
      router.push("/login");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      if (resumeSemesterId) {
        await updateSemester(
          resumeSemesterId,
          { name: trimmedName, start_date: startDate || null, end_date: endDate || null },
          token
        );
        refreshSemesterScope();
        goToCourseWizard(resumeSemesterId);
      } else {
        const semester = await createSemester(
          { name: trimmedName, start_date: startDate || null, end_date: endDate || null },
          token
        );
        refreshSemesterScope();
        router.push(`/semesters/${semester.id}/courses`);
      }
    } catch (err) {
      setError(err.message || "Failed to save semester");
      setIsSubmitting(false);
    }
  };

  const handleStepClick = async (step) => {
    if (!resumeSemesterId) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Semester name is required");
      return;
    }

    const token = localStorage.getItem("access_token");
    if (!token) {
      router.push("/login");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      await updateSemester(
        resumeSemesterId,
        { name: trimmedName, start_date: startDate || null, end_date: endDate || null },
        token
      );
      refreshSemesterScope();
      goToCourseWizard(resumeSemesterId);
    } catch (err) {
      setError(err.message || "Failed to save semester");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <div className="flex flex-col gap-[23px]">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-[11px] uppercase text-muted-foreground">Onboarding / Step 01 of 03</p>
          <h1 className="text-[39px] leading-[44px] font-bold tracking-tight text-foreground">Create a semester</h1>
          <p className="text-[15px] text-muted-foreground">Start with your term dates. You can change them later.</p>
        </div>

        <div className="flex items-start gap-4">
          <SetupProgressCard
            activeStep={1}
            onStepClick={handleStepClick}
            disabledSteps={resumeSemesterId ? [] : [2, 3]}
          />

          <form
            onSubmit={handleSubmit}
            className="flex flex-1 flex-col gap-[15px] rounded-[14px] border border-border bg-card p-5"
          >
            <h2 className="text-[23px] font-bold text-foreground">Semester basics</h2>

            <FieldGroup>
              <Field name="name">
                <FieldLabel className="text-[13px] font-semibold text-foreground">Semester name</FieldLabel>
                <Input
                  placeholder="e.g. Fall 2026"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                  className="rounded-lg border-border bg-background"
                />
              </Field>

              <div className="flex gap-2.5">
                <Field name="start_date" className="flex-1">
                  <FieldLabel className="text-[13px] font-semibold text-foreground">First day</FieldLabel>
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5">
                    <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
                    <Input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </Field>

                <Field name="end_date" className="flex-1">
                  <FieldLabel className="text-[13px] font-semibold text-foreground">Last day</FieldLabel>
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5">
                    <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
                    <Input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </Field>
              </div>

              <Field name="time_zone">
                <FieldLabel className="text-[13px] font-semibold text-foreground">Time zone</FieldLabel>
                <div className="relative flex items-center rounded-lg border border-border bg-background px-2.5">
                  <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                  <select
                    value={timeZone}
                    onChange={(e) => setTimeZone(e.target.value)}
                    className="h-9 w-full appearance-none bg-transparent px-2 text-sm text-foreground outline-none"
                  >
                    {TIME_ZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </Field>
            </FieldGroup>

            {error && <FieldError>{error}</FieldError>}

            <div className="h-px w-full bg-border" />

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                disabled={isSubmitting}
                className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 rounded-lg bg-primary px-3 py-[9px] text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
              >
                <ArrowRightIcon className="size-4" />
                {isSubmitting ? "Saving..." : resumeSemesterId ? "Save and continue" : "Create semester"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
