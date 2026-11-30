"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { extractSyllabus, createCourseFromSyllabus, fetchCourses } from "@/lib/courses-api";
import { DAY_OPTIONS, formatMeeting, meetingFormValueToSchedule } from "@/lib/course-schedule";
import { PdfViewer } from "@/components/documents/pdf-viewer";
import { DocxViewer } from "@/components/documents/docx-viewer";
import { SemesterSelect } from "@/components/courses/semester-select";
import { CourseColorPicker, COURSE_COLOR_PALETTE } from "@/components/courses/course-color-picker";
import { MeetingTimeField } from "@/components/courses/meeting-time-field";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

const STEPS = ["Course details", "Grading", "Assignments", "Review"];
const VALID_DAYS = new Set(DAY_OPTIONS.map((d) => d.value));

// ISO timestamp -> "YYYY-MM-DDTHH:MM" in the browser's timezone, for <input type="datetime-local">.
function toLocalInputValue(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function toNumberOrNull(value) {
  return value === "" || value === null || value === undefined ? null : Number(value);
}

// Shape the backend's loose extraction into the form state the steps edit.
function draftToFormState(draft) {
  return {
    course: {
      name: draft.course.name || "",
      code: draft.course.code || "",
      description: draft.course.description || "",
      semester_id: null,
      color: COURSE_COLOR_PALETTE[0],
      timezone: draft.course.timezone || null,
      meetings: draft.course.meetings.map((m) => ({
        days: m.days.map((d) => d.toLowerCase()).filter((d) => VALID_DAYS.has(d)),
        start_time: m.start_time || "",
        end_time: m.end_time || "",
        location: m.location || "",
        is_online: m.is_online,
      })),
    },
    gradingCategories: draft.grading_categories.map((c) => ({
      name: c.name,
      weight_percent: c.weight_percent ?? "",
    })),
    assignments: draft.assignments.map((a) => ({
      title: a.title,
      assignment_type: a.assignment_type || "",
      due_at: toLocalInputValue(a.due_at),
      points: a.points ?? "",
      weight_percent: a.weight_percent ?? "",
      description: a.description || "",
      raw_due_text: a.raw_due_text,
    })),
  };
}

function formStateToPayload({ course, gradingCategories, assignments }) {
  const meetings = course.meetings
    .map((m) => meetingFormValueToSchedule(m)?.meetings[0])
    .filter(Boolean);

  return {
    course: {
      name: course.name.trim(),
      code: course.code.trim(),
      description: course.description.trim() || null,
      semester_id: course.semester_id || null,
      color: course.color,
      schedule: meetings.length
        ? {
            timezone: course.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
            meetings,
          }
        : null,
    },
    grading_categories: gradingCategories
      .filter((c) => c.name.trim())
      .map((c) => ({ name: c.name.trim(), weight_percent: toNumberOrNull(c.weight_percent) })),
    assignments: assignments
      .filter((a) => a.title.trim())
      .map((a) => ({
        title: a.title.trim(),
        description: a.description.trim() || null,
        assignment_type: a.assignment_type.trim() || null,
        due_at: a.due_at ? new Date(a.due_at).toISOString() : null,
        points: toNumberOrNull(a.points),
        weight_percent: toNumberOrNull(a.weight_percent),
      })),
  };
}

export default function NewCourseFromSyllabusPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState(null);
  const [step, setStep] = useState(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [existingCourses, setExistingCourses] = useState([]);

  useEffect(() => {
    const storedToken = localStorage.getItem("access_token");
    if (!storedToken) {
      router.push("/login");
      return;
    }
    fetchCourses(storedToken)
      .then((courses) => {
        setToken(storedToken);
        setExistingCourses(courses);
      })
      .catch((err) => {
        if (err.message.includes("401") || err.message.includes("403")) {
          localStorage.removeItem("access_token");
          router.push("/login");
        } else {
          // Only used to gray out taken colors; the backend still rejects duplicates.
          setToken(storedToken);
        }
      });
  }, [router]);

  const semesterId = form?.course.semester_id;

  const takenColors = useMemo(
    () => (semesterId ? existingCourses.filter((c) => c.semester_id === semesterId).map((c) => c.color) : []),
    [existingCourses, semesterId]
  );

  const isPdf = file?.name.toLowerCase().endsWith(".pdf");

  const handleExtract = async () => {
    if (!file) return;
    setIsExtracting(true);
    setError("");
    try {
      const draft = await extractSyllabus(file, token);
      setForm(draftToFormState(draft));
      setStep(0);
    } catch (err) {
      setError(err.message || "Failed to read syllabus");
    } finally {
      setIsExtracting(false);
    }
  };

  const handleConfirm = async () => {
    setIsSubmitting(true);
    setError("");
    try {
      const course = await createCourseFromSyllabus(file, formStateToPayload(form), token);
      router.push(`/courses/${course.id}`);
    } catch (err) {
      setError(err.message || "Failed to create course");
      setIsSubmitting(false);
    }
  };

  const updateCourse = (patch) => setForm((f) => ({ ...f, course: { ...f.course, ...patch } }));

  const updateListItem = (key, index, patch) =>
    setForm((f) => ({
      ...f,
      [key]: f[key].map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));

  const removeListItem = (key, index) =>
    setForm((f) => ({ ...f, [key]: f[key].filter((_, i) => i !== index) }));

  const addListItem = (key, item) => setForm((f) => ({ ...f, [key]: [...f[key], item] }));

  const weightTotal = useMemo(
    () => (form?.gradingCategories || []).reduce((sum, c) => sum + (Number(c.weight_percent) || 0), 0),
    [form]
  );

  if (!form) {
    return (
      <div className="max-w-xl mx-auto p-6 space-y-6">
        <Button variant="ghost" size="sm" onClick={() => router.push("/courses")}>
          <ArrowLeftIcon className="h-4 w-4 mr-2" />
          Courses
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">New course from syllabus</h1>
          <p className="text-muted-foreground mt-1">
            Upload your syllabus and we&apos;ll fill in the course, grading breakdown and
            deadlines. You can review and edit everything before it&apos;s saved.
          </p>
        </div>
        <Field>
          <FieldLabel htmlFor="syllabus-file">Syllabus (PDF or DOCX)</FieldLabel>
          <Input
            id="syllabus-file"
            type="file"
            accept=".pdf,.docx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
        </Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={handleExtract} disabled={!file || !token || isExtracting}>
          {isExtracting ? "Reading syllabus..." : "Continue"}
        </Button>
      </div>
    );
  }

  const { course, gradingCategories, assignments } = form;

  return (
    <div className="grid lg:grid-cols-2 h-dvh">
      <div className="overflow-y-auto border-r bg-muted/30 p-2 sm:p-4">
        {isPdf ? <PdfViewer blob={file} /> : <DocxViewer blob={file} />}
      </div>

      <div className="flex flex-col overflow-hidden">
        <div className="border-b p-4 space-y-3">
          <h1 className="text-xl font-semibold">Review your new course</h1>
          <ol className="flex gap-2 text-sm">
            {STEPS.map((label, i) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  aria-current={i === step ? "step" : undefined}
                  className={`rounded-md px-2 py-1 ${
                    i === step ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                >
                  {i + 1}. {label}
                </button>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {step === 0 && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="course-name">Name</FieldLabel>
                <Input id="course-name" value={course.name} onChange={(e) => updateCourse({ name: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="course-code">Code</FieldLabel>
                <Input id="course-code" value={course.code} onChange={(e) => updateCourse({ code: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="course-description">Description</FieldLabel>
                <Textarea
                  id="course-description"
                  value={course.description}
                  onChange={(e) => updateCourse({ description: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel>Semester</FieldLabel>
                <SemesterSelect
                  token={token}
                  value={course.semester_id}
                  onChange={(id) => updateCourse({ semester_id: id })}
                />
              </Field>
              <Field>
                <FieldLabel>Color</FieldLabel>
                <CourseColorPicker
                  value={course.color}
                  onChange={(color) => updateCourse({ color })}
                  disabledColors={takenColors}
                />
              </Field>
              <Field>
                <FieldLabel>Meeting times</FieldLabel>
                <div className="space-y-4">
                  {course.meetings.map((meeting, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-2">
                      <MeetingTimeField
                        value={meeting}
                        onChange={(value) =>
                          updateCourse({ meetings: course.meetings.map((m, j) => (j === i ? value : m)) })
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => updateCourse({ meetings: course.meetings.filter((_, j) => j !== i) })}
                      >
                        <Trash2Icon className="h-4 w-4 mr-2" />
                        Remove meeting
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateCourse({
                        meetings: [
                          ...course.meetings,
                          { days: [], start_time: "", end_time: "", location: "", is_online: false },
                        ],
                      })
                    }
                  >
                    <PlusIcon className="h-4 w-4 mr-2" />
                    Add meeting
                  </Button>
                </div>
              </Field>
            </FieldGroup>
          )}

          {step === 1 && (
            <div className="space-y-3">
              {gradingCategories.length === 0 && (
                <p className="text-sm text-muted-foreground">No grading breakdown was found. Add categories below.</p>
              )}
              {gradingCategories.map((category, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <Input
                    aria-label="Category name"
                    placeholder="Category"
                    value={category.name}
                    onChange={(e) => updateListItem("gradingCategories", i, { name: e.target.value })}
                  />
                  <Input
                    aria-label="Weight percent"
                    type="number"
                    min="0"
                    max="100"
                    className="w-24"
                    value={category.weight_percent}
                    onChange={(e) => updateListItem("gradingCategories", i, { weight_percent: e.target.value })}
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove category"
                    onClick={() => removeListItem("gradingCategories", i)}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => addListItem("gradingCategories", { name: "", weight_percent: "" })}
              >
                <PlusIcon className="h-4 w-4 mr-2" />
                Add category
              </Button>
              <p className={`text-sm ${weightTotal === 100 ? "text-muted-foreground" : "text-amber-600"}`}>
                Total: {weightTotal}%{weightTotal !== 100 && " (usually adds up to 100%)"}
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {assignments.length === 0 && (
                <p className="text-sm text-muted-foreground">No dated assignments were found. Add them below.</p>
              )}
              {assignments.map((assignment, i) => (
                <div key={i} className="rounded-md border p-3 space-y-2">
                  <div className="flex gap-2">
                    <Input
                      aria-label="Assignment title"
                      placeholder="Title"
                      value={assignment.title}
                      onChange={(e) => updateListItem("assignments", i, { title: e.target.value })}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove assignment"
                      onClick={() => removeListItem("assignments", i)}
                    >
                      <Trash2Icon className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      aria-label="Type"
                      placeholder="Type (homework, exam...)"
                      value={assignment.assignment_type}
                      onChange={(e) => updateListItem("assignments", i, { assignment_type: e.target.value })}
                    />
                    <Input
                      aria-label="Due date"
                      type="datetime-local"
                      value={assignment.due_at}
                      onChange={(e) => updateListItem("assignments", i, { due_at: e.target.value })}
                    />
                    <Input
                      aria-label="Points"
                      type="number"
                      placeholder="Points"
                      value={assignment.points}
                      onChange={(e) => updateListItem("assignments", i, { points: e.target.value })}
                    />
                    <Input
                      aria-label="Weight percent"
                      type="number"
                      placeholder="Weight %"
                      value={assignment.weight_percent}
                      onChange={(e) => updateListItem("assignments", i, { weight_percent: e.target.value })}
                    />
                  </div>
                  {assignment.raw_due_text && (
                    <p className="text-xs text-muted-foreground">Syllabus says: &ldquo;{assignment.raw_due_text}&rdquo;</p>
                  )}
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  addListItem("assignments", {
                    title: "",
                    assignment_type: "",
                    due_at: "",
                    points: "",
                    weight_percent: "",
                    description: "",
                    raw_due_text: null,
                  })
                }
              >
                <PlusIcon className="h-4 w-4 mr-2" />
                Add assignment
              </Button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-sm">
              <div>
                <h2 className="font-semibold">
                  {course.code} · {course.name}
                </h2>
                {course.description && <p className="text-muted-foreground">{course.description}</p>}
                {course.meetings.map((m, i) => (
                  <p key={i}>{m.is_online || m.days.length ? formatMeeting(m) : "Meeting with no days set"}</p>
                ))}
              </div>
              <div>
                <h3 className="font-medium">Grading ({weightTotal}%)</h3>
                <ul className="list-disc pl-5">
                  {gradingCategories.map((c, i) => (
                    <li key={i}>
                      {c.name || "(unnamed)"}: {c.weight_percent || 0}%
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-medium">Assignments ({assignments.length})</h3>
                <ul className="list-disc pl-5">
                  {assignments.map((a, i) => (
                    <li key={i}>
                      {a.title || "(untitled)"}
                      {a.due_at && ` · due ${new Date(a.due_at).toLocaleString()}`}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="border-t p-4 space-y-2">
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep((s) => s - 1)} disabled={step === 0 || isSubmitting}>
              Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button onClick={() => setStep((s) => s + 1)}>Next</Button>
            ) : (
              <Button onClick={handleConfirm} disabled={isSubmitting}>
                {isSubmitting ? "Creating course..." : "Create course"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
