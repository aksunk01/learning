# Semester Rewind

A "YouTube Rewind" / Spotify-Wrapped-style slideshow that recaps a student's whole
semester in one view: completed work, study time, grades, and highlights.

This is a spec **and** build plan — it documents what to build and lists the concrete
implementation steps, so it can be picked up and built directly from this file.

## Overview

- One full-screen slideshow per semester, reachable once a semester exists.
- 9 slides, click / arrow-key / swipe to advance, with progress dots, ending in a
  shareable recap slide.
- Entirely computed from existing tables via one new deterministic backend endpoint.
  **No new models, no LLM call** — this is pure DB aggregation, consistent with the
  project's deterministic-vs-generative split (see `CLAUDE.md`).
- **v1 shows end-of-semester totals only, not trend charts.** No grade-over-time or
  activity-over-time history is tracked anywhere today (no snapshot table), so trend
  lines are out of scope until that tracking exists.

## Data sources (all existing, nothing new)

| Data | Source |
|---|---|
| Courses in the semester | `Semester 1→N Course` (`semester_id` FK) |
| Assignments completed / total | `Assignment.is_completed`, scoped to the semester's course IDs |
| Study time | `TaskTimeLog.actual_minutes`, already indexed on `(user_id, course_id)` |
| Busiest week | `TaskTimeLog.logged_at` grouped by ISO week (fallback: `Assignment.completed_at` if no time logs exist) |
| Materials uploaded per course | `COUNT(CourseMaterial)` grouped by `course_id` |
| Assignment type breakdown | `Assignment.assignment_type` grouped |
| Per-course grade | `services/grade_calculation.compute_course_grade()` (current percent, not historical — categories with no graded work are excluded from the weighting, so this is a "current" grade, not a locked-in final) |

There is no GPA / credit-hours model, so "semester grade" is a simple average of each
course's current percent — explicitly labeled as such in the UI copy, not presented as
a real GPA.

## Slide-by-slide content

1. **Title** — semester name + date range, e.g. "Fall 2026 Rewind", Aug 25 – Dec 12.
2. **Assignments completed** — big number: count of completed assignments across the
   semester's courses, with an "out of N total" subcaption.
3. **Study time** — big number: `SUM(TaskTimeLog.actual_minutes) / 60`, formatted as
   hours, across the semester.
4. **Busiest week** — the ISO week with the most logged activity; show the week range
   plus the count/hours for that week.
5. **Course grid** — one tile per course: name, code, course color, current grade %,
   materials-uploaded count.
6. **Superlative: most time spent** — "You spent the most time on {course}", from
   per-course `TaskTimeLog` sums.
7. **Assignment type breakdown** — ranked list (not a chart), e.g.
   "12 homeworks · 4 exams · 3 projects".
8. **Semester snapshot** — simple average of each course's current `overall_percent`,
   captioned "a simple average across your courses, not a weighted GPA".
9. **Recap / share** — restates 3–4 headline numbers from slides 2, 3, 6, and 8.
   "Save as image" is a stretch goal, not v1 (no screenshot library in the project
   today).

## Backend design

### Service — `backend/app/services/semester_rewind.py`

```
build_semester_rewind(db: Session, user_id: int, semester_id: UUID) -> SemesterRewindData
```

- Validates the semester belongs to `user_id` (404 otherwise) — mirror the exact
  pattern already used in `backend/app/api/v1/semesters.py`'s other routes:
  `db.query(Semester).filter(Semester.id == semester_id, Semester.user_id == current_user.id).first()`,
  raising `HTTPException(404, "Semester not found")` if it's `None`. Note `semester_id`
  is a `UUID` there, not an int.
- Resolves the semester's course IDs, then runs:
  - completed/total assignment counts (an unlimited `COUNT()`, not the capped list
    pattern `query_completed_assignments` in `assignments.py` uses for the dashboard)
  - `SUM(TaskTimeLog.actual_minutes)` total, and grouped by `course_id`
  - busiest week: group `TaskTimeLog.logged_at` (fallback `Assignment.completed_at`)
    by ISO week — same `Counter`-by-date approach as `planner_engine.build_daily_workload`
  - `COUNT(CourseMaterial)` grouped by `course_id`
  - `assignment_type` counts grouped
  - `compute_course_grade()` called once per course (unchanged — no edits to that
    function)

### Schema — `backend/app/schemas/semester_rewind.py`

`SemesterRewindResponse` with fields mirroring the 9 slides: `semester`,
`assignments_completed`, `assignments_total`, `study_minutes_total`, `busiest_week`,
`courses: list[CourseRewindItem]`, `top_course_by_time`, `assignment_type_breakdown`,
`semester_avg_percent`.

### Route

`GET /api/v1/semesters/{semester_id}/rewind` — add directly to the existing
`backend/app/api/v1/semesters.py` router (confirmed present, with `create_semester`,
`get_semesters`, `get_semester`, `update_semester`, `delete_semester` already defined
there). Uses the same `get_current_user` + `get_db` dependencies as its sibling
routes; calls `build_semester_rewind`.

**Not touched:** grading extraction, planner AI, RAG — this feature only reads
existing data.

## Frontend design

### Route

`frontend/src/app/semesters/[semesterId]/rewind/page.js` — first use of a
`semesters/[id]` segment (today semesters are only a `?semester_id=` filter param).
This introduces just this one leaf route, not a full semester-detail page.

### API

`fetchSemesterRewind(token, semesterId)` added to `frontend/src/lib/semesters-api.js`,
following the existing `fetchSemesters` fetch/error-handling pattern.

### Components — `frontend/src/components/rewind/`

- `RewindSlideshow.js` — container. Holds the current slide index in state; handles
  keyboard (←/→), click-to-advance, and touch swipe; renders progress dots
  (`●●●○○○○○○`); renders a `RewindSlide` per slide.
- `RewindSlide.js` — one presentational component with variants (`title`,
  `big-number`, `course-grid`, `ranked-list`, `recap`) driven by props. Reuses the
  existing `Card`, `Badge` shadcn primitives and `courseAccentColor` from
  `@/lib/colors` — **no new UI primitives, no charting library** (none exists in the
  project today, and v1 needs none since it's stat cards/lists, not charts).

### Entry point

A single "View Rewind" link next to the existing semester selector on the dashboard
(or courses page) header, shown once the selected semester has at least one completed
assignment. Not a new nav paradigm, not a new semesters list page — keep this to one
link.

## Build checklist

1. Backend: add `semester_rewind.py` service with the aggregation queries above.
2. Backend: add `SemesterRewindResponse` + `CourseRewindItem` schemas.
3. Backend: add `GET /api/v1/semesters/{semester_id}/rewind` route + ownership check.
4. Backend: focused validation —
   `PYTHONPATH=backend python -c "..."` calling `build_semester_rewind` against a real
   seeded semester; inspect the returned data.
5. Frontend: add `fetchSemesterRewind` to `semesters-api.js`.
6. Frontend: build `RewindSlideshow` + `RewindSlide` components.
7. Frontend: add `app/semesters/[semesterId]/rewind/page.js` wiring fetch → slideshow.
8. Frontend: add the one "View Rewind" entry-point link.
9. Manual test: `scripts/dev-up.sh`, open the rewind page for a seeded semester in a
   browser, click/arrow through all 9 slides, confirm numbers match a manual DB
   spot-check.

## Explicitly out of scope for v1

- Trend charts / grade-over-time (no historical snapshot data exists; would need new
  tracking, not requested).
- "Save as image" / share-to-social export (no screenshot library in the project).
- Any new charting library — everything is stat cards/lists.
- Any change to grading, planner, or RAG logic.
