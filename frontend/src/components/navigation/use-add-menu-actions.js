"use client";

import { useMemo, useState } from "react";
import { CreateCourseDialog } from "@/components/courses/create-course-dialog";
import { CreateAssignmentDialog } from "@/components/assignments/create-assignment-dialog";
import { UploadCourseMaterialDialog } from "@/components/courses/upload-course-material-dialog";
import { CreateEventDialog } from "@/components/calendar/create-event-dialog";

// Headless replacement for the old <AddMenu> dropdown button: owns the same
// dialog state and renders the same dialogs (so every existing callback,
// validation, and permission check is reused untouched), but exposes the
// four create actions as wheel-registrable {id, execute} entries instead of
// a standalone top-right button. `catalogIds` maps the four fixed actions to
// this page's catalog ids (see actions-catalog.js) since the same dialogs
// are reused across dashboard/courses/calendar with different ids.
export function useAddMenuActions({
  token,
  courseId,
  onCourseCreated,
  onAssignmentCreated,
  onMaterialUploaded,
  onEventCreated,
  catalogIds,
}) {
  const [activeDialog, setActiveDialog] = useState(null);

  const actions = useMemo(
    () => [
      { id: catalogIds.addCourse, execute: () => setActiveDialog("course") },
      { id: catalogIds.addAssignment, execute: () => setActiveDialog("assignment") },
      { id: catalogIds.uploadDocument, execute: () => setActiveDialog("document") },
      { id: catalogIds.addEvent, execute: () => setActiveDialog("event") },
    ],
    [catalogIds]
  );

  const dialogs = (
    <>
      <CreateCourseDialog
        token={token}
        trigger={null}
        open={activeDialog === "course"}
        onOpenChange={(open) => setActiveDialog(open ? "course" : null)}
        onCourseCreated={(course) => {
          setActiveDialog(null);
          onCourseCreated?.(course);
        }}
      />

      <CreateAssignmentDialog
        token={token}
        courseId={courseId}
        trigger={null}
        open={activeDialog === "assignment"}
        onOpenChange={(open) => setActiveDialog(open ? "assignment" : null)}
        onAssignmentCreated={(assignment) => {
          setActiveDialog(null);
          onAssignmentCreated?.(assignment);
        }}
      />

      <UploadCourseMaterialDialog
        token={token}
        courseId={courseId}
        trigger={null}
        open={activeDialog === "document"}
        onOpenChange={(open) => setActiveDialog(open ? "document" : null)}
        onMaterialUploaded={(material) => {
          setActiveDialog(null);
          onMaterialUploaded?.(material);
        }}
      />

      <CreateEventDialog
        token={token}
        defaultCourseId={courseId}
        trigger={null}
        open={activeDialog === "event"}
        onOpenChange={(open) => setActiveDialog(open ? "event" : null)}
        onEventCreated={(event) => {
          setActiveDialog(null);
          onEventCreated?.(event);
        }}
      />
    </>
  );

  return { actions, dialogs };
}
