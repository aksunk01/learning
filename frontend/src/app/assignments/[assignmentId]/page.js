"use client";

import { fetchCourse } from '@/lib/courses-api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { fetchAssignment, unlinkAssignmentMaterial, updateAssignmentMaterial, updateAssignmentCompletion } from '@/lib/assignments-api';
import { Button } from "@/components/ui/button";
import { fetchCourseMaterialFile } from '@/lib/course-materials-api';
import { usePageBreadcrumb } from "@/components/providers/breadcrumb-provider";
import { formatWallClockDate, parseWallClockDate } from "@/lib/date-helpers";
import {
  Edit as EditIcon,
  ExternalLinkIcon,
  CheckIcon,
  ClockIcon,
  LayoutGridIcon,
  BarChart3Icon,
  FileTextIcon,
  ChevronRightIcon,
  PlusIcon,
} from "lucide-react";
import Link from "next/link";
import { EditAssignmentDialog } from "@/components/assignments/edit-assignment-dialog";
import { LinkMaterialDialog } from "@/components/assignments/link-material-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { AssignmentSubtasksCard } from "@/components/assignments/assignment-subtasks-card";
import { useWheelActions } from "@/components/providers/action-wheel-provider";
import { getDueMeta } from "@/components/dashboard/dashboard-shared";

function formatCountdown(dueAt) {
  if (!dueAt) return null;
  const due = parseWallClockDate(dueAt);
  const diffMs = due - new Date();
  const past = diffMs < 0;
  const abs = Math.abs(diffMs);
  const days = Math.floor(abs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((abs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const label = `${String(days).padStart(2, "0")}d ${String(hours).padStart(2, "0")}h`;
  return past ? `${label} overdue` : label;
}

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// Shared height cap for the desktop document viewer, used across its
// loading/error/pdf/docx/unsupported states so they all stay the same size.
const VIEWER_SIZE_CLASS = "h-[70vh] md:h-[75vh] lg:h-[80vh] max-h-[900px]";

export default function AssignmentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [course, setCourse] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedViewerMaterialId, setSelectedViewerMaterialId] = useState(null);
  const [unlinking, setUnlinking] = useState(null);
  const [unlinkError, setUnlinkError] = useState('');
  const [makingPrimary, setMakingPrimary] = useState(null);
  const [makePrimaryError, setMakePrimaryError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [linkMaterialOpen, setLinkMaterialOpen] = useState(false);
  const [isTogglingCompletion, setIsTogglingCompletion] = useState(false);
  const [completionError, setCompletionError] = useState('');
  const [viewerBlob, setViewerBlob] = useState(null);
  const [viewerObjectUrl, setViewerObjectUrl] = useState(null);
  const [viewerMimeType, setViewerMimeType] = useState('');
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');
  const [token, setToken] = useState(null);
  const [subtasksGenerating, setSubtasksGenerating] = useState(false);
  const docxContainerRef = useRef(null);
  const generateSubtasksRef = useRef(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    const token = localStorage.getItem('access_token');

    if (!token) {
      // Redirect to login page if no token
      router.push('/login');
      return;
    }

    Promise.resolve().then(() => setToken(token));

    const fetchAssignmentData = async () => {
      try {
        const data = await fetchAssignment(params.assignmentId, token);
        setAssignment(data);

        if(data.course_id){
          const courseData = await fetchCourse(data.course_id, token);
          setCourse(courseData)
        }
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          // Authentication error
          localStorage.removeItem('access_token');
          router.push('/login');
        } else {
          setError(err.message || 'Failed to fetch assignment');
        }
      } finally {
        setLoading(false);
      }
    };

    fetchAssignmentData();
  }, [params.assignmentId, router]);


  const linkedMaterials = assignment?.linked_materials || [];

  const viewerSelectionStillLinked = linkedMaterials.some(
    (material) => material.material_id === selectedViewerMaterialId
  );

  const primaryViewerMaterial = linkedMaterials.find(
    (material) => material.is_primary
  );

  const effectiveViewerMaterialId = viewerSelectionStillLinked
    ? selectedViewerMaterialId
    : primaryViewerMaterial?.material_id ?? linkedMaterials[0]?.material_id ?? null;

  const selectedViewerMaterial =
    linkedMaterials.find(
      (material) => material.material_id === effectiveViewerMaterialId
    ) || null;

  // Desktop shows the document inline; mobile links out to the full-screen viewer instead.
  useEffect(() => {
    let isCancelled = false;

    const loadViewerMaterial = async () => {
      if (isMobile || !assignment?.course_id || !effectiveViewerMaterialId) {
        return;
      }

      try {
        const token = localStorage.getItem('access_token');
        setViewerLoading(true);
        setViewerError('');

        const blob = await fetchCourseMaterialFile(
          assignment.course_id,
          effectiveViewerMaterialId,
          token
        );

        if (isCancelled) return;

        setViewerMimeType(blob.type);
        setViewerBlob(blob);
      } catch (err) {
        if (!isCancelled) {
          setViewerError(err.message || 'Failed to load document');
          setViewerBlob(null);
          setViewerMimeType('');
        }
      } finally {
        if (!isCancelled) {
          setViewerLoading(false);
        }
      }
    };

    loadViewerMaterial();

    return () => {
      isCancelled = true;
      setViewerBlob(null);
      setViewerMimeType('');
      setViewerError('');
    };
  }, [isMobile, assignment?.course_id, effectiveViewerMaterialId]);

  // Handle DOCX rendering separately from file loading
  useEffect(() => {
    if (!viewerBlob || !docxContainerRef.current) {
      return;
    }

    if (viewerMimeType !== DOCX_MIME_TYPE) {
      return;
    }

    let isCancelled = false;

    const renderDocx = async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        docxContainerRef.current.innerHTML = '';
        await renderAsync(viewerBlob, docxContainerRef.current, undefined, {
          ignoreWidth: true,
          ignoreHeight: true,
        });
      } catch (error) {
        if (!isCancelled) {
          setViewerError(`Failed to render DOCX: ${error.message}`);
        }
      }
    };

    renderDocx();

    return () => {
      isCancelled = true;
    };
  }, [viewerBlob, viewerMimeType]);

  // Hand PDFs off to the browser's native viewer instead of rendering them ourselves
  useEffect(() => {
    if (!viewerBlob || !viewerMimeType?.startsWith('application/pdf')) {
      return;
    }

    const url = URL.createObjectURL(viewerBlob);
    let isCancelled = false;

    Promise.resolve().then(() => {
      if (!isCancelled) setViewerObjectUrl(url);
    });

    return () => {
      isCancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [viewerBlob, viewerMimeType]);

  const handleAssignmentUpdated = (updatedAssignment) => {
    setAssignment((currentAssignment) => ({
      ...currentAssignment,
      ...updatedAssignment
    }));
  };

  const handleToggleCompletion = async () => {
    setCompletionError('');
    setIsTogglingCompletion(true);

    try {
      const token = localStorage.getItem('access_token');
      const updatedAssignment = await updateAssignmentCompletion(
        assignment.id,
        !assignment.is_completed,
        token
      );

      handleAssignmentUpdated(updatedAssignment);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        localStorage.removeItem('access_token');
        router.push('/login');
        return;
      }

      setCompletionError(err.message || 'Failed to update assignment');
    } finally {
      setIsTogglingCompletion(false);
    }
  };

  const wheelActions = useMemo(
    () => [
      {
        id: "assignment-detail:toggle-complete",
        execute: handleToggleCompletion,
        disabled: !assignment || isTogglingCompletion,
      },
      { id: "assignment-detail:edit-assignment", execute: () => setEditOpen(true), disabled: !assignment },
      { id: "assignment-detail:link-material", execute: () => setLinkMaterialOpen(true), disabled: !assignment },
      {
        id: "assignment-detail:generate-subtasks",
        execute: () => generateSubtasksRef.current?.(),
        disabled: !assignment || subtasksGenerating,
      },
    ],
    [assignment, isTogglingCompletion, subtasksGenerating]
  );
  useWheelActions("assignment-detail", wheelActions);

  const breadcrumbSegments = assignment
    ? [
        { label: "Courses", href: "/courses" },
        ...(course ? [{ label: course.code, href: `/courses/${course.id}` }] : []),
        { label: assignment.title },
      ]
    : null;
  usePageBreadcrumb(breadcrumbSegments);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg">Loading assignment...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg text-red-500">Error: {error}</div>
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg">Assignment not found</div>
      </div>
    );
  }

  const statusMeta = assignment.is_completed
    ? { label: "Done", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" }
    : getDueMeta(assignment.due_at);
  const dueDate = assignment.due_at ? parseWallClockDate(assignment.due_at) : null;

  return (
    <div className="flex-1 px-9 py-[26px] pb-24 md:pb-[26px]">
      <EditAssignmentDialog
        assignment={assignment}
        open={editOpen}
        onOpenChange={setEditOpen}
        onUpdated={handleAssignmentUpdated}
      />

      <div className="flex flex-col gap-[18px]">
        <div className="flex w-full items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[11px] text-muted-foreground uppercase">
              Assignments{assignment.assignment_type ? ` / ${assignment.assignment_type}` : ""}
            </p>
            <h1 className="text-[30px] leading-[34px] font-bold tracking-tight text-foreground">
              {assignment.title}
            </h1>
            {course && <p className="text-[15px] text-muted-foreground">{course.code} &middot; {course.name}</p>}
            {completionError && <p className="text-sm text-destructive">{completionError}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant={assignment.is_completed ? "outline" : "default"}
              size="sm"
              onClick={handleToggleCompletion}
              disabled={isTogglingCompletion}
            >
              <CheckIcon className="h-4 w-4 mr-2" />
              {isTogglingCompletion ? "Updating..." : assignment.is_completed ? "Mark Incomplete" : "Mark Complete"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <EditIcon className="h-4 w-4 mr-2" />
              Edit assignment
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-[14px] border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="font-mono text-xs text-muted-foreground">DUE IN</p>
              <ClockIcon className="size-[18px] text-muted-foreground" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">
              {formatCountdown(assignment.due_at) ?? "\u2014"}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {dueDate
                ? dueDate.toLocaleString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "No due date"}
            </p>
          </div>

          <div className="rounded-[14px] border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="font-mono text-xs text-muted-foreground">STATUS</p>
              <LayoutGridIcon className="size-[18px] text-muted-foreground" />
            </div>
            <span className={`mt-2 inline-block rounded-md px-2 py-1 text-[11px] font-semibold ${statusMeta.className}`}>
              {statusMeta.label}
            </span>
            {assignment.is_completed && assignment.completed_at && (
              <p className="mt-1 text-[13px] text-muted-foreground">
                Completed {formatWallClockDate(assignment.completed_at)}
              </p>
            )}
          </div>

          <div className="rounded-[14px] border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="font-mono text-xs text-muted-foreground">SCORE</p>
              <BarChart3Icon className="size-[18px] text-muted-foreground" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-foreground">
              {assignment.score_earned ?? "\u2014"} / {assignment.points ?? "\u2014"}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {assignment.score_earned != null ? "Graded" : "Not graded yet"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-[1fr_360px]">
          <div>
            {selectedViewerMaterial ? (
              <div>
                {isMobile ? (
                  <Link href={`/courses/${assignment.course_id}/materials/${selectedViewerMaterial.material_id}`}>
                    <Button size="sm" className="w-full">
                      <ExternalLinkIcon className="h-4 w-4 mr-2" />
                      Open document
                    </Button>
                  </Link>
                ) : viewerLoading ? (
                  <div className={`flex items-center justify-center ${VIEWER_SIZE_CLASS}`}>
                    <p className="text-muted-foreground">Loading document...</p>
                  </div>
                ) : viewerError ? (
                  <div className={`flex items-center justify-center ${VIEWER_SIZE_CLASS}`}>
                    <p className="text-center text-destructive">{viewerError}</p>
                  </div>
                ) : viewerBlob ? (
                  viewerMimeType?.startsWith('application/pdf') ? (
                    <div className={`w-full overflow-hidden rounded border border-border ${VIEWER_SIZE_CLASS}`}>
                      <iframe src={viewerObjectUrl} title={selectedViewerMaterial.name} className="h-full w-full border-0" />
                    </div>
                  ) : viewerMimeType === DOCX_MIME_TYPE ? (
                    <div
                      ref={docxContainerRef}
                      className={`docx-viewer w-full overflow-y-auto rounded border border-border bg-white p-4 text-black ${VIEWER_SIZE_CLASS}`}
                      aria-label={`DOCX document viewer for ${selectedViewerMaterial.name}`}
                    />
                  ) : (
                    <div className={`flex flex-col items-center justify-center p-4 text-center ${VIEWER_SIZE_CLASS}`}>
                      <p className="mb-4 text-muted-foreground">Preview is currently available for PDF and DOCX files only.</p>
                      <Link href={`/courses/${assignment.course_id}/materials/${selectedViewerMaterial.material_id}`}>
                        <Button size="sm">
                          <ExternalLinkIcon className="h-4 w-4 mr-2" />
                          Open document
                        </Button>
                      </Link>
                    </div>
                  )
                ) : null}
              </div>
            ) : (
              <div className={`flex items-center justify-center rounded-[14px] border border-dashed border-border ${VIEWER_SIZE_CLASS}`}>
                <p className="text-muted-foreground">No material selected for viewer</p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-[18px]">
            {assignment.description && (
              <div className="rounded-[14px] border border-border bg-card p-4">
                <h3 className="mb-2 text-sm font-semibold text-foreground">Description</h3>
                <p className="whitespace-pre-line text-sm text-muted-foreground">{assignment.description}</p>
              </div>
            )}

            <div className="rounded-[14px] border border-border bg-card p-[17px]">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <FileTextIcon className="size-[17px]" />
                  Linked materials
                </h3>
                <LinkMaterialDialog
                  assignment={assignment}
                  token={token}
                  onLinked={handleAssignmentUpdated}
                  open={linkMaterialOpen}
                  onOpenChange={setLinkMaterialOpen}
                  trigger={
                    <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Link material">
                      <PlusIcon className="size-4" />
                    </button>
                  }
                />
              </div>

              {linkedMaterials.length === 0 ? (
                <p className="text-sm text-muted-foreground">No materials linked to this assignment yet.</p>
              ) : (
                <div className="flex flex-col gap-1">
                  {linkedMaterials.map((material) => (
                    <button
                      key={material.material_id}
                      type="button"
                      onClick={() => setSelectedViewerMaterialId(material.material_id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] ${
                        effectiveViewerMaterialId === material.material_id
                          ? "bg-accent text-foreground"
                          : "text-foreground hover:bg-accent/50"
                      }`}
                    >
                      <FileTextIcon className="size-[13px] shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate font-medium">{material.name}</span>
                      {material.is_primary && (
                        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          Primary
                        </span>
                      )}
                      <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}

              {linkedMaterials.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  {!selectedViewerMaterial?.is_primary && selectedViewerMaterial && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        setMakePrimaryError('');
                        setMakingPrimary(selectedViewerMaterial.material_id);
                        try {
                          const token = localStorage.getItem('access_token');
                          await updateAssignmentMaterial(assignment.id, selectedViewerMaterial.material_id, { is_primary: true }, token);
                          const refreshedAssignment = await fetchAssignment(assignment.id, token);
                          setAssignment(refreshedAssignment);
                        } catch (e) {
                          setMakePrimaryError(e.message || "Failed to make material primary");
                        } finally {
                          setMakingPrimary(null);
                        }
                      }}
                      disabled={makingPrimary === selectedViewerMaterial?.material_id}
                    >
                      {makingPrimary === selectedViewerMaterial?.material_id ? "Updating..." : "Make primary"}
                    </Button>
                  )}
                  {selectedViewerMaterial && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        setUnlinkError('');
                        setUnlinking(selectedViewerMaterial.material_id);
                        try {
                          const token = localStorage.getItem('access_token');
                          await unlinkAssignmentMaterial(assignment.id, selectedViewerMaterial.material_id, token);
                          const refreshedAssignment = await fetchAssignment(assignment.id, token);
                          setAssignment(refreshedAssignment);
                        } catch (err) {
                          setUnlinkError(err.message || 'Failed to unlink material');
                        } finally {
                          setUnlinking(null);
                        }
                      }}
                      disabled={unlinking === selectedViewerMaterial?.material_id}
                    >
                      {unlinking === selectedViewerMaterial?.material_id ? "Unlinking..." : "Unlink"}
                    </Button>
                  )}
                </div>
              )}
              {unlinkError && <p className="mt-2 text-sm text-destructive">{unlinkError}</p>}
              {makePrimaryError && <p className="mt-2 text-sm text-destructive">{makePrimaryError}</p>}
            </div>

            <AssignmentSubtasksCard
              assignmentId={assignment.id}
              generateActionRef={generateSubtasksRef}
              onGeneratingChange={setSubtasksGenerating}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
