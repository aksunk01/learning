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
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2Icon } from "lucide-react";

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

export default function NewCourseInSemesterPage() {
  const { semesterId } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  // A courseId in the URL means the wizard was interrupted earlier (the
  // user navigated away, closed the tab, etc.) and the hub page's "Continue
  // setup" button is resuming that same draft course rather than starting a
  // fresh one.
  const resumeCourseId = searchParams.get("courseId");
  const hasResumedRef = useRef(false);

  const [token, setToken] = useState(null);
  const [step, setStep] = useState(resumeCourseId ? "working" : "upload"); // upload | working | review
  const [workingMessage, setWorkingMessage] = useState(
    resumeCourseId ? "Loading your draft..." : ""
  );
  const [workingSeconds, setWorkingSeconds] = useState(0);
  const [error, setError] = useState("");

  const [draftCourseId, setDraftCourseId] = useState(resumeCourseId || null);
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
    if (!resumeCourseId || !token || hasResumedRef.current) return;
    hasResumedRef.current = true;

    const resume = async () => {
      try {
        const course = await fetchCourse(resumeCourseId, token);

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
  }, [resumeCourseId, token]);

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

  const handleSave = async (event) => {
    event.preventDefault();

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
      <div className="mx-auto w-full max-w-lg px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle>Add a course</CardTitle>
            <CardDescription>
              Upload a syllabus to autofill the course name, code,
              description, and meeting schedule. You can review and change
              anything before it&apos;s saved.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input
              type="file"
              accept=".pdf,.docx,.pptx,.txt"
              onChange={handleUpload}
            />

            {error && <FieldError>{error}</FieldError>}

            <div className="flex items-center justify-between">
              <Button type="button" variant="ghost" onClick={handleSkip}>
                Skip, I&apos;ll enter details manually
              </Button>
              <Button type="button" variant="outline" onClick={handleCancel}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (step === "working") {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-10 text-center">
        <Loader2Icon className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
        <p className="text-foreground">{workingMessage}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {workingSeconds}s elapsed
          {workingSeconds >= 15 &&
            " - longer syllabi (and a busy AI provider) can take up to a minute or two"}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className={syllabusBlob ? "grid gap-6 md:grid-cols-2" : ""}>
        {syllabusBlob && (
          <div className="max-h-[80vh] overflow-y-auto rounded-md border p-3">
            <PdfViewer blob={syllabusBlob} />
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Review course details</CardTitle>
            <CardDescription>
              {syllabusBlob
                ? "Confirm or edit what we pulled from the syllabus."
                : "Fill in the course details."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <FieldGroup>
                <Field name="name">
                  <FieldLabel>Name</FieldLabel>
                  <Input
                    placeholder="Course name"
                    value={form.name}
                    onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                  />
                </Field>

                <Field name="code">
                  <FieldLabel>Code</FieldLabel>
                  <Input
                    placeholder="Course code"
                    value={form.code}
                    onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))}
                  />
                </Field>

                <Field name="description">
                  <FieldLabel>Description</FieldLabel>
                  <Textarea
                    placeholder="Course description"
                    value={form.description}
                    onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
                  />
                </Field>

                <Field name="color">
                  <FieldLabel>Color</FieldLabel>
                  <CourseColorPicker
                    value={form.color}
                    onChange={(color) => setForm((c) => ({ ...c, color }))}
                  />
                </Field>

                <Field name="meetingTime">
                  <FieldLabel>Meeting Time</FieldLabel>
                  <MeetingTimeField
                    value={form.meetingTime}
                    onChange={(value) => setForm((c) => ({ ...c, meetingTime: value }))}
                  />
                </Field>
              </FieldGroup>

              {error && <FieldError>{error}</FieldError>}

              <div className="flex items-center justify-between">
                <Button type="button" variant="outline" onClick={handleCancel} disabled={isSaving}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? "Saving..." : "Save course"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
