"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  createCourse,
  updateCourse,
  deleteCourse,
  fetchCourse,
  fetchCourses,
  detectCourseMetadata,
} from "@/lib/courses-api";
import {
  uploadCourseMaterial,
  processCourseMaterial,
  fetchCourseMaterialFile,
  fetchCourseMaterials,
} from "@/lib/course-materials-api";
import {
  CourseColorPicker,
  COURSE_COLOR_PALETTE,
} from "@/components/courses/course-color-picker";
import { MeetingTimeField } from "@/components/courses/meeting-time-field";
import { meetingFormValueToSchedule } from "@/lib/course-schedule";
import { DAY_OPTIONS } from "@/lib/course-schedule";
import { PdfViewer } from "@/components/documents/pdf-viewer";
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { SetupProgressCard } from "@/components/semesters/setup-progress-card";
import { usePageBreadcrumb } from "@/components/providers/breadcrumb-provider";
import { CheckIcon, Loader2Icon, UploadIcon } from "lucide-react";

const VALID_DAYS = new Set(DAY_OPTIONS.map((day) => day.value));
const TIME_PATTERN = /^\d{2}:\d{2}$/;

// Gemini's extraction output isn't guaranteed to match the backend's strict
// CourseMeeting schema (known weekday strings, HH:MM times). Drop anything
// that doesn't fit instead of letting it crash the review form or the save.
function sanitizeExtractedMeeting(meeting) {
  if (!meeting) return null;

  const days = (meeting.days || []).filter((day) => VALID_DAYS.has(day));
  const startTime = TIME_PATTERN.test(meeting.start_time) ? meeting.start_time : "";
  const endTime = TIME_PATTERN.test(meeting.end_time) ? meeting.end_time : "";

  return {
    is_online: !!meeting.is_online,
    days,
    start_time: startTime,
    end_time: endTime,
    location: meeting.location || "",
  };
}

async function pickNextAvailableColor(semesterId, token) {
  try {
    const courses = await fetchCourses(token);
    const taken = courses
      .filter((course) => course.semester_id === semesterId)
      .map((course) => course.color?.toLowerCase());

    return (
      COURSE_COLOR_PALETTE.find((color) => !taken.includes(color.toLowerCase())) ||
      COURSE_COLOR_PALETTE[0]
    );
  } catch {
    return COURSE_COLOR_PALETTE[0];
  }
}

function WizardShell({ step, eyebrow, title, subtitle, onStepClick, disabledSteps, children }) {
  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <div className="flex flex-col gap-[23px]">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-[11px] uppercase text-muted-foreground">{eyebrow}</p>
          <h1 className="text-[39px] leading-[44px] font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-[15px] text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex items-start gap-4">
          <SetupProgressCard activeStep={step} onStepClick={onStepClick} disabledSteps={disabledSteps} />
          <div className="flex flex-1 flex-col gap-[15px] rounded-[14px] border border-border bg-card p-5">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function NewCourseInSemesterPage() {
  usePageBreadcrumb([{ label: "Semester setup" }]);

  const { semesterId } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  // A courseId in the URL means the wizard was interrupted earlier (the
  // user navigated away, closed the tab, etc.) and the hub page's "Continue
  // setup" button is resuming that same draft course rather than starting a
  // fresh one.
  const resumeCourseId = searchParams.get("courseId");
  const validatedCourseIdRef = useRef(null);
  const [resumeAttempt, setResumeAttempt] = useState(0);

  const [token, setToken] = useState(null);
  const [step, setStep] = useState(resumeCourseId ? "working" : "upload"); // upload | working | review
  const [workingMessage, setWorkingMessage] = useState(
    resumeCourseId ? "Loading your draft..." : ""
  );
  const [workingSeconds, setWorkingSeconds] = useState(0);
  const [error, setError] = useState("");
  const [resumeRetryable, setResumeRetryable] = useState(false);

  const [draftCourseId, setDraftCourseId] = useState(null);
  const [materialId, setMaterialId] = useState(null);
  const [syllabusBlob, setSyllabusBlob] = useState(null);

  const [form, setForm] = useState({
    name: "",
    code: "",
    description: "",
    color: COURSE_COLOR_PALETTE[0],
    meetingTime: null,
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");

    if (!storedToken) {
      router.push("/login");
      return;
    }

    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!resumeCourseId || !token || validatedCourseIdRef.current === resumeCourseId) return;
    validatedCourseIdRef.current = resumeCourseId;
    setDraftCourseId(null);
    setError("");
    setResumeRetryable(false);

    const resume = async () => {
      let course;
      try {
        course = await fetchCourse(resumeCourseId, token);
      } catch (err) {
        if (err.status === 404) {
          // Outcome A: confirmed not a valid draft.
          setError("Course not found");
          setStep("upload");
          router.replace(`/semesters/${semesterId}/courses/new`);
        } else {
          // Outcome B: transient failure.
          setError("Couldn't load your draft. Check your connection and try again.");
          setResumeRetryable(true);
          setStep("review");
        }
        return;
      }

      if (course.semester_id !== semesterId || course.code !== "TBD") {
        // Outcome A: valid request, but not a resumable draft in this semester.
        setError("Course not found");
        setStep("upload");
        router.replace(`/semesters/${semesterId}/courses/new`);
        return;
      }

      // Outcome C: valid draft.
      setDraftCourseId(resumeCourseId);

      try {
        setForm((current) => ({
          ...current,
          name: course.name === "New Course" ? "" : course.name,
          code: course.code === "TBD" ? "" : course.code,
          description: course.description || "",
          color: course.color || current.color,
        }));

        const materials = await fetchCourseMaterials(resumeCourseId, token);
        const syllabus = materials
          .filter(
            (material) =>
              (material.material_type || "").trim().toLowerCase() === "syllabus" &&
              material.processing_status === "completed"
          )
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];

        if (syllabus) {
          setMaterialId(syllabus.id);
          setWorkingMessage("Autofilling course details...");

          const [extracted, blob] = await Promise.all([
            detectCourseMetadata(resumeCourseId, token, syllabus.id).catch(() => null),
            fetchCourseMaterialFile(resumeCourseId, syllabus.id, token).catch(() => null),
          ]);

          if (blob) setSyllabusBlob(blob);

          if (extracted) {
            setForm((current) => ({
              ...current,
              name: extracted.name?.trim() || current.name,
              code: extracted.code?.trim() || current.code,
              description: extracted.description?.trim() || current.description,
              meetingTime:
                sanitizeExtractedMeeting(extracted.meetings?.[0]) || current.meetingTime,
            }));
          }
        }

        setStep("review");
      } catch (err) {
        setError(err.message || "Failed to load your draft course");
        setStep("review");
      }
    };

    resume();
  }, [resumeCourseId, token, semesterId, resumeAttempt, router]);

  const handleRetryResume = () => {
    validatedCourseIdRef.current = null;
    setResumeAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (step !== "working") {
      setWorkingSeconds(0);
      return;
    }

    const interval = setInterval(() => {
      setWorkingSeconds((seconds) => seconds + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [step]);

  const startDraftCourse = async () => {
    const color = await pickNextAvailableColor(semesterId, token);

    const draft = await createCourse(
      {
        name: "New Course",
        code: "TBD",
        semester_id: semesterId,
        color,
      },
      token
    );

    setDraftCourseId(draft.id);
    setForm((current) => ({ ...current, color }));

    return draft;
  };

  const handleSkip = async () => {
    setError("");
    setStep("working");
    setWorkingMessage("Setting up your course...");

    try {
      await startDraftCourse();
      setStep("review");
    } catch (err) {
      setError(err.message || "Failed to start course");
      setStep("upload");
    }
  };

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setError("");
    setStep("working");

    try {
      setWorkingMessage("Creating course...");
      const draft = await startDraftCourse();

      setWorkingMessage("Uploading syllabus...");
      const material = await uploadCourseMaterial(
        draft.id,
        { name: "Syllabus", materialType: "Syllabus", file },
        token
      );
      setMaterialId(material.id);

      setWorkingMessage("Reading syllabus...");
      await processCourseMaterial(draft.id, material.id, token);

      setWorkingMessage("Autofilling course details...");
      const extracted = await detectCourseMetadata(draft.id, token, material.id);

      const blob = await fetchCourseMaterialFile(draft.id, material.id, token);
      setSyllabusBlob(blob);

      setForm((current) => ({
        ...current,
        name: extracted.name?.trim() || current.name,
        code: extracted.code?.trim() || current.code,
        description: extracted.description?.trim() || "",
        meetingTime: sanitizeExtractedMeeting(extracted.meetings?.[0]) || current.meetingTime,
      }));

      setStep("review");
    } catch (err) {
      setError(
        (err.message || "Failed to process syllabus") +
          " - you can still fill in the course details manually below."
      );
      setStep("review");
    }
  };

  const handleCancel = async () => {
    if (draftCourseId) {
      try {
        await deleteCourse(draftCourseId, token);
      } catch {
        // best-effort cleanup
      }
    }

    router.push(`/semesters/${semesterId}/courses`);
  };

  const handleStepClick = (targetStep) => {
    if (targetStep === 1) {
      const forwardedCourseId = draftCourseId ?? resumeCourseId;
      router.push(
        `/semesters/new?semesterId=${semesterId}${forwardedCourseId ? `&courseId=${forwardedCourseId}` : ""}`
      );
      return;
    }

    setStep(targetStep === 2 ? "upload" : "review");
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (!draftCourseId) {
      setError("Your draft hasn't loaded yet. Retry first.");
      return;
    }

    if (!form.name.trim() || !form.code.trim()) {
      setError("Name and code are required");
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await updateCourse(
        draftCourseId,
        {
          name: form.name.trim(),
          code: form.code.trim(),
          description: form.description.trim() || null,
          color: form.color,
          schedule: meetingFormValueToSchedule(form.meetingTime),
        },
        token
      );

      router.push(`/semesters/${semesterId}/courses`);
    } catch (err) {
      setError(err.message || "Failed to save course");
    } finally {
      setIsSaving(false);
    }
  };

  if (step === "upload") {
    return (
      <WizardShell
        step={2}
        eyebrow="Onboarding / Step 02 of 03"
        title="Upload syllabus"
        subtitle="Upload a syllabus to autofill the course name, code, description, and meeting schedule."
        onStepClick={handleStepClick}
        disabledSteps={draftCourseId ? [] : [3]}
      >
        <h2 className="text-[23px] font-bold text-foreground">Add a course</h2>
        <p className="text-[13px] text-muted-foreground">
          You can review and change anything before it&apos;s saved.
        </p>

        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background px-6 py-10 text-center">
          <UploadIcon className="size-6 text-muted-foreground" />
          <p className="text-[13px] font-semibold text-foreground">Click to upload a syllabus</p>
          <p className="text-xs text-muted-foreground">PDF, DOCX, PPTX, or TXT</p>
          <input
            type="file"
            accept=".pdf,.docx,.pptx,.txt"
            onChange={handleUpload}
            className="hidden"
          />
        </label>

        {error && <FieldError>{error}</FieldError>}

        <div className="h-px w-full bg-border" />

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleCancel}
            className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSkip}
            className="text-[13px] font-semibold text-muted-foreground hover:text-foreground"
          >
            Skip, I&apos;ll enter details manually
          </button>
        </div>
      </WizardShell>
    );
  }

  if (step === "working") {
    return (
      <WizardShell
        step={2}
        eyebrow="Onboarding / Step 02 of 03"
        title="Upload syllabus"
        subtitle="Upload a syllabus to autofill the course name, code, description, and meeting schedule."
      >
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
          <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
          <p className="text-foreground">{workingMessage}</p>
          <p className="text-sm text-muted-foreground">
            {workingSeconds}s elapsed
            {workingSeconds >= 15 &&
              " - longer syllabi (and a busy AI provider) can take up to a minute or two"}
          </p>
        </div>
      </WizardShell>
    );
  }

  return (
    <WizardShell
      step={3}
      eyebrow="Onboarding / Step 03 of 03"
      title="Review and finish"
      subtitle="Confirm or edit what we found. You can change this anytime."
      onStepClick={handleStepClick}
    >
      <h2 className="text-[23px] font-bold text-foreground">Course details</h2>
      <p className="text-[13px] text-muted-foreground">
        {syllabusBlob
          ? "Confirm or edit what we pulled from the syllabus."
          : "Fill in the course details."}
      </p>

      <form onSubmit={handleSave} className={syllabusBlob ? "grid gap-5 lg:grid-cols-[320px_1fr]" : ""}>
        {syllabusBlob && (
          <div className="max-h-[70vh] overflow-y-auto rounded-lg border border-border p-3">
            <PdfViewer blob={syllabusBlob} />
          </div>
        )}

        <div className="flex flex-col gap-[15px]">
          <FieldGroup>
            <Field name="name">
              <FieldLabel className="text-[13px] font-semibold text-foreground">Name</FieldLabel>
              <Input
                placeholder="Course name"
                value={form.name}
                onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                className="rounded-lg border-border bg-background"
              />
            </Field>

            <Field name="code">
              <FieldLabel className="text-[13px] font-semibold text-foreground">Code</FieldLabel>
              <Input
                placeholder="Course code"
                value={form.code}
                onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))}
                className="rounded-lg border-border bg-background"
              />
            </Field>

            <Field name="description">
              <FieldLabel className="text-[13px] font-semibold text-foreground">Description</FieldLabel>
              <Textarea
                placeholder="Course description"
                value={form.description}
                onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
                className="rounded-lg border-border bg-background"
              />
            </Field>

            <Field name="color">
              <FieldLabel className="text-[13px] font-semibold text-foreground">Color</FieldLabel>
              <CourseColorPicker
                value={form.color}
                onChange={(color) => setForm((c) => ({ ...c, color }))}
              />
            </Field>

            <Field name="meetingTime">
              <FieldLabel className="text-[13px] font-semibold text-foreground">Meeting time</FieldLabel>
              <MeetingTimeField
                value={form.meetingTime}
                onChange={(value) => setForm((c) => ({ ...c, meetingTime: value }))}
              />
            </Field>
          </FieldGroup>

          {error && (
            <div className="flex items-center gap-3">
              <FieldError>{error}</FieldError>
              {resumeRetryable && (
                <Button type="button" size="sm" variant="outline" onClick={handleRetryResume}>
                  Retry
                </Button>
              )}
            </div>
          )}

          <div className="h-px w-full bg-border" />

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={handleCancel}
              disabled={isSaving}
              className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-[9px] text-[13px] font-semibold text-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 rounded-lg bg-primary px-3 py-[9px] text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
            >
              {isSaving ? (
                "Saving..."
              ) : (
                <>
                  <CheckIcon className="size-4" />
                  Save course
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </WizardShell>
  );
}
