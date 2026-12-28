---
feature_id: academic-health-risk-analysis
feature_name: Academic Health and Risk Analysis
complexity: complex
execution_mode: parallel
required_agents:
  - backend
  - frontend
frontend_required: true
backend_required: true
database_migration_required: true
api_contract_update_required: true
infrastructure_changes_required: false
merge_order:
  - backend
  - frontend
status: draft
---

# Academic Health and Risk Analysis

> **Source request was truncated** at the end of section 4 ("Workload and Available Time"). This spec only plans the parts that were received. See §13, item **T0**, before you start.

## Agent Coordination Rules (all agents)

- Read this entire specification before changing anything.
- Do only the work assigned to your role (see §9 File Ownership).
- If your role is marked **Required: No**, stop without modifying files.
- Treat this specification and the API contract in §4 as read-only. If you need a contract change, stop and ask for coordination. Do not change the contract on your own.
- Do not make unrelated changes, refactors, or "while I'm here" fixes. This includes the pre-existing issues listed in §13.
- Never weaken, skip, or delete tests or self-checks to make an implementation pass.
- When you finish, report: completed tasks, files created, files modified, commands run with their real output, and blockers.
- Follow the repo rules in `AGENTS.md` and `CLAUDE.md`: no commits, no branches, no history rewriting.
- The user has said they prefer to write large features themselves, with Claude planning and reviewing. Before any agent starts implementing, confirm with the user whether agents or the user will write the code.

---

## 1. Feature Overview

**Objective:** Turn data DueBoard already has (grades, grading categories, assignments, completion, time logs) into a per-course **risk score (0–100)**. Show the reasons behind each score, what the student needs to score to reach their goals, and concrete next steps. Everything is measured against goals the student sets, not against an assumed "A".

**Expected behavior**

1. A new **Academic Health** page (`/academic-health`) is added to the sidebar/dock and to the action wheel's navigation shortcuts. It respects the semester selector the same way `/courses` and `/dashboard` do.
2. The page shows:
   - status counts: On Track, Needs Attention, At Risk, Critical, and Insufficient Data
   - one card per course with current grade, target grade, risk score and classification, trend direction (when there is enough data), and the top reasons
   - up to 5 upcoming high-impact assessments across courses
   - up to 5 recommendations
   - an alert banner for courses at or above the user's alert threshold, if alerts are enabled
3. Selecting a course opens `/academic-health/[courseId]`. It shows a factor breakdown, feasibility numbers ("you need X% on remaining work to reach your target"), category performance, the score history by due date, overdue/missing work, upcoming work, the workload summary, and recommendations for that course.
4. **Academic goals**:
   - Account settings: default target %, default minimum acceptable %, optional target semester GPA, risk-alert toggle and threshold.
   - Course settings (Edit Course dialog): target % override, minimum % override, credit hours (needed for GPA).
   - Course values take precedence over account defaults.
5. The **risk engine is deterministic.** No LLM is used for grades, scores, trends, projections, reasons, or recommendations (recommendations are rule-based templates; see §13 **D1**).

**In scope:** backend risk engine and two read-only endpoints, goal fields on the existing user and course endpoints, one migration, the Academic Health pages, the account goals section, course goal fields, and navigation entries.

**Excluded (do not build):**
- Any notification *delivery* (email, push, scheduled jobs, toasts on other pages). Alert settings are stored, and their only effect in this spec is the `alerts` array and the banner on the Academic Health page (§13 **D6**).
- Gemini/LLM-generated text of any kind.
- A dashboard widget, or any changes to existing dashboard layouts.
- Grade-history snapshot tables (§13 **D3**).
- Late-submission policy fields on assignments (§13 **D4**).
- A UI for study availability (`planner_preferences.daily_available_minutes`) (§13 **D5**).
- Anything from the truncated part of the request (§13 **T0**).
- iOS UI. The API stays client-agnostic.

---

## 2. Existing Architecture

Every row below was checked against the code.

| Area | File | Finding / reuse |
|---|---|---|
| Grade calculation | `backend/app/services/grade_calculation.py` `compute_course_grade(db, course_id)` | **Reuse as-is** for current grade and per-category percent. Only assignments with both `score_earned` and `points` count. Categories with no graded work are excluded and the rest renormalized. `weight_sum` may not equal 100. Uncategorized assignments are ignored and reported as `uncategorized_graded_count`. |
| Grade schemas | `backend/app/schemas/grading_category.py` `CourseGradeResponse`, `CategoryGradeResponse` | Reuse in the detail response (`categories`). |
| Target-grade math | `frontend/src/app/grade-calculator/page.js` L161–206 | Frontend-only "needed average" formula: `(target*totalWeight - knownWeightedScore)/remainingWeight`. The backend feasibility in §5.4 F1 uses the same idea per assignment-points, so the wording on the two pages stays consistent. Do not change the calculator. |
| Grading categories | `backend/app/models/grading_category.py` | `name`, `weight_percent` (required). Assignments link via `Assignment.category_id`. |
| Assignment model | `backend/app/models/assignment.py` | `due_at` is **naive local wall-clock time** (Eastern). Also has `points`, `score_earned`, `weight_percent` (nullable and unused by `compute_course_grade`), `category_id`, `assignment_type` (free `String(50)`), `is_completed`, `completed_at`, `estimated_minutes`, `effort` (`light`/`moderate`/`heavy`), `created_at`, `updated_at`. **No late-submission field. No score-entry timestamp.** |
| Assessment types | `backend/app/services/assignment_extraction.py` L62 | Gemini extraction is told to use `homework, project, exam, quiz, lab, paper, other`. Values are not enforced, so manual entries may differ. Planner stakes weights live in `planner_scoring.TYPE_WEIGHTS` (exam 2.0, project 1.5, homework 1.0). |
| "Now" | `backend/app/api/v1/assignments.py` `current_wall_clock_time()` | **Reuse.** Naive Eastern time, matching `due_at`. Also reuse `query_upcoming_assignments` / `query_overdue_assignments` where they fit (`planner_engine.py` already imports them this way). |
| Planner scoring | `backend/app/services/planner_scoring.py` | Pure-function module with no DB access: the pattern to copy. **Reuse `EFFORT_MINUTES`** (light 45 / moderate 90 / heavy 180). **Do NOT reuse `estimate_minutes()`** for workload, because it silently maps unknown effort to 90 minutes, which this feature must not do (§5.4 F5). |
| Planner engine | `backend/app/services/planner_engine.py` | DB-fetch layer that calls pure scoring. Same split here: `academic_health.py` (DB) → `academic_risk.py` (pure). |
| Planner AI | `backend/app/services/planner_ai.py` | Gemini via `GeminiClientPool`. **Not used** by this feature (§13 D1). |
| Time logs | `backend/app/models/task_time_log.py` | `actual_minutes`, snapshot `estimated_minutes`, `assignment_type`, `course_id`, `user_id`. Written on completion in `assignments.py` `update_assignment_completion`. Used for estimate calibration (§5.4 F5). |
| Study availability | `backend/app/models/planner_preference.py` `daily_available_minutes` (default 120) | Table and relationship exist (`User.planner_preference`), but **no endpoint or UI reads or writes it**, and the planner uses the constant `DAILY_BUDGET_MINUTES = 300`. So availability counts as "configured" only when a `planner_preferences` row exists for the user. In practice that is nobody today (§13 D5). |
| Calendar | `backend/app/models/calendar_event.py`, `backend/app/services/calendar_recurrence.py` `occurrence_dates`, `backend/app/api/v1/calendar_events.py` `get_calendar_events` | Personal events with recurrence. Recurrence is expanded inline in the route function. Course meeting times live in `Course.schedule` JSONB, and the backend has no expansion helper for them. Calendar commitments are **excluded** from scoring (§5.4 F5). |
| Dashboard | `backend/app/api/v1/dashboard.py` | Ownership-scoped queries with an optional `semester_id` filter (`Course.user_id == user_id`, `Course.semester_id == semester_id`): the query pattern to follow. Not modified. |
| Courses API | `backend/app/api/v1/courses.py` `get_owned_course`, `create_course` (explicit field list), `update_course` (`model_dump(exclude_unset=True)` + `setattr` loop) | Reuse `get_owned_course` for the detail endpoint's 404. New course goal fields need to be added to `create_course`'s constructor. `update_course` picks them up automatically. |
| Course model/schema | `backend/app/models/course.py`, `backend/app/schemas/course.py` | Has `color` (hex), `semester_id`, `schedule`. **No credit hours, no target grade.** |
| User prefs pattern | `backend/app/models/user.py` (`dashboard_layout`, `planner_algorithm`, `favorite_semester_id` columns), `backend/app/schemas/user.py` `UserUpdate`/`UserResponse`, `backend/app/api/auth.py` `PATCH /auth/me` | Preferences live as **columns on `users`**, edited through `PATCH /api/v1/auth/me`. Nullable fields use `model_fields_set` so they can be cleared (see `favorite_semester_id`). Account goals follow this pattern, so no new endpoint is needed. |
| GPA | none | **No GPA scale and no credit hours exist anywhere.** See §5.4 GPA and §13 D7. |
| Auth | `get_current_user` (defined in `app/core/security.py`, imported in routers from `app.api.auth`) | Use it on all new endpoints. |
| Router wiring | `backend/app/main.py` | Add `academic_health.router` with `prefix="/api/v1"`. |
| Semester filter (FE) | `frontend/src/components/providers/favorite-semester-provider.jsx` `useFavoriteSemester()`, `frontend/src/components/semesters/semester-heading.js` `SemesterHeading`, used in `frontend/src/app/courses/page.js` L44–98 | There is no single global "selected semester" store. Each page keeps `selectedSemesterId` state, seeded from `favoriteSemesterId` with `useEffect(() => setSelectedSemesterId(c => c ?? favoriteSemesterId ?? null), [favoriteSemesterId])`, and renders `SemesterHeading`. **Copy the courses page pattern exactly.** |
| Navigation | `frontend/src/components/navigation/app-dock.js` `MAIN_NAV_ITEMS`, `frontend/src/components/action-wheel/actions-catalog.js` (`global:go-*`, defaultSlot ≥ 9), `frontend/src/components/action-wheel/global-wheel-actions.jsx` `NAV_SHORTCUT_IDS` | Add one entry to each. |
| Account page | `frontend/src/app/account/page.js` `NAV_SECTIONS` + `<section id=... ref={registerSection(...)}>` blocks; components `frontend/src/components/account/action-wheel-settings.jsx`, `google-calendar-settings.jsx` | Add an "Academic goals" section backed by a new component. |
| Course settings | `frontend/src/components/courses/edit-course-dialog.js` (zod `courseSchema`, `form.reset` from `course`, `updateCourse(course.id, courseData, token)`) | Add three optional fields. The grading tab (`grading-tab.js`) is **not** changed. |
| Course colors | `frontend/src/lib/colors.js` (`courseAccentColor`, `courseGlowStyle`, `DEFAULT_COURSE_COLOR`), `frontend/src/components/providers/color-intensity-provider.jsx` `useColorIntensity().intensityFactor` | Reuse for course accents, the same way the dashboard and courses pages do. |
| Grade visual | `frontend/src/components/courses/grade-gauge.js` `GradeGauge` | Reuse on the course detail page. |
| API layer | `frontend/src/lib/api-helpers.js` (`baseUrlOrThrow`, `handleResponse`), with `frontend/src/lib/planner-api.js` as the pattern; `auth-api.js` `updateProfile`, `getCurrentUser`; `courses-api.js` `updateCourse` | New `academic-health-api.js`. The existing `updateProfile`/`updateCourse` pass payloads through as-is, so they need no change. |
| UI kit | `frontend/src/components/ui/` (`card`, `badge`, `progress`, `button`, `input`, `label`, `select`, `skeleton`, `separator`, `tooltip`) | Reuse. No chart library is installed, so **do not add one**. |

**Data-support findings (drive the weight adjustments in §5.4):**
- **No grade history exists.** There is no score-entry timestamp, and `updated_at` changes on any edit. A true "grade over time" cannot be built. The only honest ordering is **graded assignments by `due_at`**. That shows how performance changed across the term's assessments, not when grades were entered. The UI must label it that way.
- **Late-submission eligibility is not stored anywhere.** That sub-factor is treated as *unknown* for every assignment.
- **Assessment type exists** (`assignment_type`), but it is free text.
- **Study availability exists in the schema but is never set** (no row, no API, no UI).
- **Calendar commitments exist**, but subtracting them from a user-stated *study* availability would double-count, and the backend can't expand course meetings.
- **No credit hours and no GPA scale.**

---

## 3. Execution Strategy

- **Agents:** `backend`, `frontend`.
- **Mode:** parallel. The contract in §4 is complete enough for the frontend to build against fixture JSON while the backend implements. The two halves are both sizable and share no files (§9).
- **Order and dependencies:**
  1. Backend: migration + model/schema goal fields → `PATCH /auth/me` and course create/update goal fields → pure `academic_risk.py` + self-check → `academic_health.py` (DB) → router → validation.
  2. Frontend (in parallel): API module → nav entries → overview page → detail page → account goals section → edit-course fields. Build against the §4 example payloads first.
  3. Frontend final verification runs **after** the backend is running locally (§10).
- **Prerequisite:** this branch's working tree has uncommitted Google Calendar sync changes that touch `backend/app/main.py`, `backend/app/api/v1/courses.py`, `backend/app/models/user.py`, and `frontend/src/app/account/page.js`, plus a new migration `6741eb44b186`. Merge that work first, or deliberately base this feature on it (§13 R1).

---

## 4. API Contract

JSON in and out. Errors use the existing FastAPI `{"detail": "..."}` shape. All endpoints need a Bearer token (`get_current_user`). Datetimes for assignments (`due_at`, `generated_at`) are **naive wall-clock ISO strings with no offset**, as `due_at` is today.

### 4.1 `GET /api/v1/academic-health?semester_id=<uuid, optional>`

Covers all of the user's courses, or only those with `Course.semester_id == semester_id`. An unknown or foreign `semester_id` just returns zero courses, the same way `/dashboard` behaves.

Response `200`:
```json
{
  "generated_at": "2026-12-25T10:00:00",
  "semester_id": "6f1c…",
  "counts": { "on_track": 2, "needs_attention": 1, "at_risk": 1, "critical": 0, "insufficient_data": 1 },
  "gpa": {
    "target_gpa": 3.5,
    "projected_gpa": 3.42,
    "projection_unavailable_reason": null
  },
  "courses": [
    {
      "course_id": "…",
      "course_name": "Data Structures",
      "course_code": "CS 201",
      "color": "#3b82f6",
      "current_percent": 84.6,
      "target_percent": 90.0,
      "target_source": "course",
      "minimum_percent": 73.0,
      "minimum_source": "account",
      "risk_score": 41,
      "classification": "needs_attention",
      "insufficient_reason": null,
      "trend": "declining",
      "top_reasons": [
        { "code": "target_requires_high", "factor": "standing", "message": "You need about 95% on remaining work to reach 90%." }
      ]
    }
  ],
  "upcoming_high_impact": [
    {
      "assignment_id": "…", "course_id": "…", "course_name": "Data Structures", "color": "#3b82f6",
      "title": "Midterm 2", "assignment_type": "exam",
      "due_at": "2027-01-04T14:00:00", "days_left": 10, "impact_percent": 20.0
    }
  ],
  "recommendations": [
    { "code": "target_requires_high", "message": "…", "course_id": "…", "assignment_id": null }
  ],
  "alerts": [
    { "course_id": "…", "classification": "at_risk", "risk_score": 58 }
  ]
}
```

Field rules:
- `classification` ∈ `on_track | needs_attention | at_risk | critical | insufficient_data`.
- `risk_score` is an integer 0–100. It is `null` **if and only if** `classification == "insufficient_data"`.
- `insufficient_reason` ∈ `no_grading_categories | no_graded_work | low_graded_coverage | null`.
- `trend` ∈ `improving | stable | declining | null`. It is `null` when the trend factor isn't available.
- `target_source` ∈ `course | account | null`. `minimum_source` ∈ `course | account | fallback | null` (see §5.4 goal resolution).
- `top_reasons`: at most 3, sorted by weighted contribution, highest first. `factor` ∈ `standing | overdue | upcoming | trend | workload`.
- `courses` are sorted by `risk_score` descending, with insufficient-data courses last, then by `course_name`.
- `upcoming_high_impact`: at most 5, sorted by `due_at` ascending. `impact_percent` may be `null` (unknown weight).
- `recommendations`: at most 5.
- `alerts` is `[]` when `academic_risk_alerts_enabled` is false. Otherwise it lists courses whose classification is at or above `academic_risk_alert_threshold`.
- `gpa.projection_unavailable_reason` ∈ `missing_credit_hours | insufficient_data | no_courses | null`. `projected_gpa` is `null` whenever a reason is set. `target_gpa` echoes the user setting (may be `null`).

### 4.2 `GET /api/v1/academic-health/courses/{course_id}`

Response `200`: every `courses[]` field from 4.1, **plus**:
```json
{
  "reasons": [ { "code": "…", "factor": "…", "message": "…" } ],
  "factors": [
    { "key": "standing", "label": "Grade standing and target feasibility", "weight": 0.40, "effective_weight": 0.50, "score": 40.0, "available": true, "unavailable_reason": null },
    { "key": "overdue",  "label": "Overdue and missing assignments", "weight": 0.25, "effective_weight": 0.3125, "score": 0.0, "available": true, "unavailable_reason": null },
    { "key": "upcoming", "label": "Upcoming assessment pressure", "weight": 0.15, "effective_weight": 0.1875, "score": 22.5, "available": true, "unavailable_reason": null },
    { "key": "trend",    "label": "Grade performance trend", "weight": 0.10, "effective_weight": 0.0, "score": null, "available": false, "unavailable_reason": "not_enough_graded_work" },
    { "key": "workload", "label": "Workload and available time", "weight": 0.10, "effective_weight": 0.0, "score": null, "available": false, "unavailable_reason": "availability_not_configured" }
  ],
  "feasibility": {
    "remaining_weight_percent": 50.0,
    "max_possible_percent": 92.5,
    "min_possible_percent": 42.5,
    "required_average_for_target": 95.0,
    "required_average_for_minimum": 61.0,
    "target_achievable": true,
    "minimum_achievable": true
  },
  "categories": [ { "id": "…", "name": "Exams", "weight_percent": 40.0, "percent": 81.0, "points_earned": 81.0, "points_possible": 100.0, "graded_count": 1, "total_count": 3 } ],
  "uncategorized_graded_count": 0,
  "trend_points": [ { "assignment_id": "…", "title": "HW 1", "due_at": "2026-09-05T23:59:00", "percent": 92.0 } ],
  "overdue_missing": [ { "assignment_id": "…", "title": "HW 6", "due_at": "2026-12-20T23:59:00", "days_overdue": 5, "impact_percent": 2.5 } ],
  "upcoming": [ { "assignment_id": "…", "course_id": "…", "course_name": "…", "color": "…", "title": "…", "assignment_type": "quiz", "due_at": "…", "days_left": 3, "impact_percent": 5.0 } ],
  "workload": { "window_days": 7, "known_minutes": 240, "unknown_effort_count": 2, "available_minutes": null, "calibration_ratio": 1.2 },
  "recommendations": [ { "code": "…", "message": "…", "course_id": "…", "assignment_id": "…" } ]
}
```
- `factors` always lists all five keys in this order. `effective_weight` sums to 1.0 across available factors, or all are 0.0 when insufficient.
- `unavailable_reason` ∈ `insufficient_data | not_enough_graded_work | availability_not_configured | null`.
- `feasibility` fields are `null` when insufficient. `required_average_*` is `null` when that goal is unset or when `remaining_weight_percent == 0`. Values may be > 100 or < 0. The UI interprets them as in the grade calculator.
- `categories` is `compute_course_grade(...).categories`, unchanged.
- `trend_points`: graded assignments that have `due_at` and `points > 0`, ordered by `due_at`, `percent = score_earned/points*100`. Returned even when there are too few for the trend factor.
- `upcoming` uses a 14-day window.
- Errors: `404 {"detail": "Course not found"}` when the course doesn't exist or isn't owned (via `get_owned_course`). `422` for a malformed UUID.

### 4.3 Changes to existing endpoints (additive only)

**`GET/PATCH /api/v1/auth/me`.** `UserResponse` gains these fields, and `UserUpdate` accepts them as optional:

| Field | Type | Default | Validation |
|---|---|---|---|
| `default_target_percent` | float \| null | null | 0–100 |
| `default_minimum_percent` | float \| null | null | 0–100 |
| `target_semester_gpa` | float \| null | null | 0.0–4.0 |
| `academic_risk_alerts_enabled` | bool | false | — |
| `academic_risk_alert_threshold` | `"at_risk"` \| `"critical"` | `"at_risk"` | Literal |

- The three nullable fields are applied when present in `model_fields_set`, so an explicit `null` clears them (same as `favorite_semester_id`). The two non-nullable fields are applied when not `None`.
- After merging with stored values, if both the default minimum and default target are set and minimum > target → `400 {"detail": "Minimum acceptable grade cannot be higher than the target grade"}`.

**`POST /api/v1/courses`, `PUT /api/v1/courses/{id}`, `GET` course responses.** `CourseBase`/`CourseUpdate`/`CourseResponse` gain:

| Field | Type | Default | Validation |
|---|---|---|---|
| `target_percent` | float \| null | null | 0–100 |
| `minimum_percent` | float \| null | null | 0–100 |
| `credit_hours` | float \| null | null | > 0 and ≤ 12 |

- Same merged min ≤ target check on the course's own values → `400`, same detail text.

**Compatibility:** all new fields are optional and nullable, or have defaults. Existing clients that don't send them behave the same. `PUT /courses/{id}` uses `exclude_unset`, so omitting the fields leaves them unchanged.

---

## 5. Backend Implementation — Required: **Yes**

### 5.1 Models + migration
- `backend/app/models/user.py`: add the five columns from §4.3 using `Mapped`/`mapped_column`. `Float` nullable for the three numbers. `Boolean` with `nullable=False, default=False, server_default="false"`. `String(20)` with `nullable=False, default="at_risk", server_default="at_risk"`.
- `backend/app/models/course.py`: add `target_percent`, `minimum_percent`, `credit_hours` (`Float`, nullable).
- One migration from `backend/`: `alembic revision --autogenerate -m "add academic goals"`. Run `alembic heads` first. There must be a single head, and `down_revision` must be that head (expected `6741eb44b186` if the Google Calendar migration is present). Review the autogenerated file and keep only these 8 columns.

### 5.2 Schemas
- `backend/app/schemas/user.py`: extend `UserResponse` and `UserUpdate` per §4.3. Use `Field(ge=..., le=...)` for ranges.
- `backend/app/schemas/course.py`: extend `CourseBase` (inherited by `CourseCreate` and `CourseResponse`) and `CourseUpdate`, with the same validator style already in the file.
- `backend/app/schemas/academic_health.py` (new): Pydantic v2 models matching §4.1 and §4.2 exactly. Reuse `CategoryGradeResponse` for `categories`.

### 5.3 Endpoint edits
- `backend/app/api/auth.py` `update_me`: apply the new fields as described in §4.3, then run the merged min ≤ target check **before** `db.commit()`.
- `backend/app/api/v1/courses.py`:
  - `create_course`: pass the three new fields into the `Course(...)` constructor.
  - `create_course` and `update_course`: merged min ≤ target check (in `update_course`, merge `update_data` over the current course values) → 400.
  - No other changes. Leave the existing `schedule_sync` calls alone.

### 5.4 Risk engine (pure) — `backend/app/services/academic_risk.py` (new)

**Rules:** no DB session, no SQLAlchemy queries, no imports from `gemini_*`, `planner_ai`, `rag`, or `generation`. Inputs are plain values or already-loaded `Assignment`/`GradingCategory` objects plus a `CourseGradeResponse`. Keep functions small. Put every constant below at module top so it can be tuned.

**Goal resolution** (done by the caller, passed in):
- `target = course.target_percent ?? user.default_target_percent`. `target_source` is `course`, `account`, or `null`.
- `minimum = course.minimum_percent ?? user.default_minimum_percent`.
- If **both** target and minimum resolve to null, use `minimum = FALLBACK_MINIMUM_PERCENT = 70.0` with `minimum_source = "fallback"`. There is **no fallback target** (do not assume an A). (§13 D2)

**Assignment impact** (percentage points of the final course grade; `None` = unknown):
- Assignment has `category_id`, the course `weight_sum > 0`, and `assignment.points > 0`: `impact = (category.weight_percent / weight_sum * 100) * (assignment.points / Σ points of that category's assignments that have points > 0)`.
- Otherwise, if `assignment.weight_percent` is not None: `impact = assignment.weight_percent`.
- Otherwise `None`. **Never guess.** Unknown-impact items still count in count-based terms but not in weight-based terms.

**Coverage / Insufficient Data.** Normalized category weight `w_c = weight_percent / weight_sum`. For each category, the remaining fraction `r_c` is:
- `1.0` if the category has no assignments with `points > 0`.
- Otherwise `Σ points of ungraded (score_earned is None) assignments / Σ points of all assignments`, using only assignments with `points > 0`.

Then compute:
- `E = Σ w_c * p_c * (1 - r_c)`, where `p_c` is the category percent; the term is 0 when `p_c` is None.
- `R = Σ w_c * r_c`.

A course is **Insufficient Data** when the first matching condition applies:
1. It has no grading categories, or `weight_sum <= 0` → `no_grading_categories`.
2. `overall_percent is None` → `no_graded_work`.
3. `1 - R < MIN_GRADED_COVERAGE = 0.10` → `low_graded_coverage`.

When insufficient: `risk_score = null`, every factor `available=false` with `unavailable_reason="insufficient_data"`, and `effective_weight = 0`. Lists (`overdue_missing`, `upcoming`, `trend_points`, `categories`) are still returned. Reasons and recommendations may still include overdue/upcoming items.

**Final weights (adjusted from the request's proposal; see the rationale below):**

| Factor | Proposed | **Final** | Available when |
|---|---:|---:|---|
| F1 Grade standing and target feasibility | 35% | **40%** | course not insufficient (always, otherwise) |
| F2 Overdue and missing assignments | 25% | **25%** | always (score 0 if none) |
| F3 Upcoming assessment pressure | 15% | **15%** | always (score 0 if none) |
| F4 Grade performance trend | 15% | **10%** | ≥ `TREND_MIN_GRADED = 4` trend points |
| F5 Workload and available time | 10% | **10%** | the user has a `planner_preferences` row |

- **Rationale:** there is no real grade history (§2), so F4 is built from due-date ordering and is noisy with few data points. Its 5 points move to F1, which rests entirely on real stored scores and weights.
- **Redistribution:** `risk_score = round(Σ weight_i * score_i / Σ weight_i)` over available factors, clamped to 0–100. `effective_weight_i = weight_i / Σ weight_available` (0 for unavailable).
- **Consequence:** F5 is unavailable for every user until D5 is decided, so in practice the active weights are 40/25/15/10 renormalized over 90 (or 40/25/15 over 80).
- The weights must sum to 1.0 (asserted in the self-check).

**Classification:** 0–24 `on_track`, 25–49 `needs_attention`, 50–74 `at_risk`, 75–100 `critical`, applied to the rounded integer score.

**F1 — Standing and feasibility (0–100).**
- `max_possible = E + 100*R` and `min_possible = E`, both in percent.
- If `R > 0`: `required(X) = (X - E) / R`. `difficulty(X) = required(X) - current_percent`.
- `band(d) = clamp((d + 10) / 35, 0, 1)`. Meaning: needing 10+ points *less* than current performance is 0, and needing 25+ points *more* is 1.
- `min_component` (only if a minimum exists):
  - 100 if `max_possible < minimum`.
  - Else, if `R > 0`: `100 * band(difficulty(minimum))`.
  - Else (`R == 0`): 100 if `current < minimum`, otherwise 0.
- `target_component` (only if a target exists):
  - `TARGET_MISS_CAP = 70` if `max_possible < target`.
  - Else, if `R > 0`: `70 * band(difficulty(target))`.
  - Else: 70 if `current < target`, otherwise 0.
- `F1 = max(min_component, target_component)`. Missing a minimum is weighted more heavily than missing a target, by design.
- `target_achievable = max_possible >= target`. `minimum_achievable = max_possible >= minimum`.
- Reasons: `minimum_unreachable`, `target_unreachable`, `below_minimum` (current < minimum but still reachable), `target_requires_high` (`required(target) > current + 5`).
- Worked example (must be a self-check case): current 85, target 90, minimum 70, E 42.5, R 0.5 → required(90) = 95, d = 10, band = 0.571, target_component = 40.0; required(70) = 55, min_component = 0 → **F1 = 40.0**.

**F2 — Overdue and missing (0–100).**
- Missing means: `due_at < now AND is_completed == False AND score_earned is None`.
  - Overdue but **graded** (has `score_earned`) is not missing.
  - Overdue but **completed** counts as submitted, so it is not missing.
- Late eligibility is not stored, so do **not** assume a zero or that late submission is possible. Impact counts as "at stake". Messages say "worth ~X% of your grade; check whether it can still be submitted".
- `count_part = 40 * min(n, 5) / 5`. `stake_part = 60 * min(Σ known impact / 10, 1)`. `F2 = count_part + stake_part`.
- Reason: `missing_assignments` (n ≥ 1).

**F3 — Upcoming pressure (0–100).** Window: `now ≤ due_at ≤ now + 14 days`, `is_completed == False`, `score_earned is None`.
- `days_left = (due_at.date() - now.date()).days` (same as `planner_scoring`). `u = 1 / (1 + 0.3 * days_left)`.
- `weight_part = 70 * min(Σ(known impact * u) / 15, 1)`.
- **Major** assessment: `assignment_type` (lowercased) ∈ `{"exam", "project"}`, or `impact ≥ 10`.
- `cluster_part`: let `k` = the largest number of major assessments **across all courses in the current semester scope** whose due dates fall in any 7-day window inside the 14-day horizon, where that window includes at least one of this course's major assessments. `cluster_part = 30 * min(max(k - 1, 0) / 3, 1)`.
- `F3 = weight_part + cluster_part`.
- Reasons: `high_stakes_upcoming` (a major assessment due within 7 days), `assessment_cluster` (k ≥ 3).
- Quizzes count in `weight_part` through their impact. They are not "major" unless impact ≥ 10.

**F4 — Trend (0–100), available only when `len(trend_points) ≥ 4`.**
- `recent` = the last `min(3, n // 2)` points by `due_at`; `prior` = the rest. `delta = mean(recent) - mean(prior)` (unweighted percent).
- `decline_part = 70 * clamp(-delta / 15, 0, 1)`.
- `category_part = 30 * clamp((ref - p_weak) / 20, 0, 1)`, where `ref = target ?? minimum` and `p_weak` is the lowest `percent` among categories with `weight_percent / weight_sum ≥ 0.15` that have a graded percent. It is 0 if there are none.
- `F4 = decline_part + category_part`.
- `trend` label: `improving` if `delta ≥ 5`, `declining` if `delta ≤ -5`, else `stable`.
- Reasons: `declining_trend`, `weak_category`.
- **Do not interpolate, extrapolate, or synthesize points.**

**F5 — Workload and available time (0–100), available only if the user has a `planner_preferences` row.**
- Window: the next 7 days, incomplete assignments, **all courses in scope** (workload belongs to the user, not the course).
- Per assignment, known minutes = `estimated_minutes` if set, else `EFFORT_MINUTES[effort]` if `effort` is set (import from `planner_scoring`). Otherwise the minutes are **unknown**: count them in `unknown_effort_count` and add **nothing** to demand. **Unknown effort is never counted as 0 minutes of risk, and never imputed** (§13 T1).
- Calibration: across the user's `TaskTimeLog` rows with `estimated_minutes > 0`, if there are ≥ 3 such rows, `ratio = clamp(Σ actual / Σ estimated, 0.5, 2.0)`. Otherwise `ratio = None` and 1.0 is used. Multiply demand by the ratio.
- `available = daily_available_minutes * 7`. `load = demand / available`.
- Overload score `= 100 * clamp((load - 0.8) / 0.7, 0, 1)`. **F5 for a course** = the overload score if that course has ≥ 1 known-minutes item in the window, else 0.
- When there is no `planner_preferences` row: F5 is unavailable (`availability_not_configured`). **Unspecified availability is not treated as zero or as a default budget.** The planner's `DAILY_BUDGET_MINUTES` constant is not a user setting, so it must not be used here.
- **Calendar commitments: excluded** from scoring in this spec. `daily_available_minutes` already means study time, so subtracting events would double-count, and the backend has no course-meeting expansion. Recorded as §13 D5.
- Reason: `workload_exceeds_availability` (load > 1.0).

**Reasons.** Each reason is `{code, factor, message}`. `top_reasons` = the 3 reasons whose factors contribute the most (`effective_weight * score`), at most one reason per factor first, then fill. Messages are deterministic f-strings with rounded numbers (1 decimal for percents, whole days).

**Recommendations (rule-based; no LLM).** One template per reason code:

| Code | Template (example) | Links |
|---|---|---|
| `minimum_unreachable` | "Even perfect scores on the remaining work entered for {code} can't reach your minimum of {M}%. Consider talking to your instructor." | course |
| `target_unreachable` | "Your {T}% target in {code} is out of reach (max {max}%). You can adjust it in course settings." | course |
| `below_minimum` / `target_requires_high` | "You need about {req}% on remaining work in {code} to reach {goal}%." | course |
| `missing_assignments` | "Check whether '{title}' (~{impact}% of your grade) can still be submitted." Use the highest-impact item; unknown impact sorts last. | assignment |
| `high_stakes_upcoming` | "Start preparing for '{title}' (~{impact}%), due in {d} days." | assignment |
| `assessment_cluster` | "{k} major assessments fall within 7 days starting {date}. Plan ahead." | course |
| `declining_trend` | "Recent scores in {code} are {abs(delta)} points below your earlier work." | course |
| `weak_category` | "{category} is your weakest area in {code} ({p}%)." | course |
| `workload_exceeds_availability` | "This week's work (~{h} h) exceeds your available study time (~{a} h)." | none |

- Course detail: all applicable recommendations.
- Overview: sort courses by risk score descending and take each course's top recommendation, then the next ones, up to 5. De-duplicate the workload recommendation.

**GPA (display only; not part of any risk score).**
- `GPA_SCALE` is a 4.0 scale constant with these thresholds:

  | Min % | Points |
  |---:|---:|
  | 93 | 4.0 |
  | 90 | 3.7 |
  | 87 | 3.3 |
  | 83 | 3.0 |
  | 80 | 2.7 |
  | 77 | 2.3 |
  | 73 | 2.0 |
  | 70 | 1.7 |
  | 67 | 1.3 |
  | 63 | 1.0 |
  | 60 | 0.7 |
  | below 60 | 0.0 |

- `projected_gpa = Σ(points(current_percent) * credit_hours) / Σ credit_hours` over non-insufficient courses in scope, rounded to 2 decimals.
- Reason codes: `no_courses` when the scope has no courses. `insufficient_data` when every course is insufficient. `missing_credit_hours` when any non-insufficient course lacks `credit_hours`.
- Only meaningful when a semester is selected. With "All Semesters", it is still computed over all courses. The UI labels it "across selected courses". (§13 D7)

### 5.5 DB layer — `backend/app/services/academic_health.py` (new)
- `build_overview(db, user, semester_id) -> dict` and `build_course_detail(db, user, course) -> dict`. These return data shaped like the §4 schemas.
- Fetch:
  - courses: `Course.user_id == user.id` (+ `semester_id` filter)
  - per course: `compute_course_grade(db, course.id)` (**reuse; do not reimplement**), plus the course's `GradingCategory` and `Assignment` rows (needed for impact and r_c)
  - the user's `TaskTimeLog` rows
  - `user.planner_preference`
- All queries are ownership-scoped through `Course.user_id == user.id` (or `TaskTimeLog.user_id == user.id`).
- `now = current_wall_clock_time()` from `app.api.v1.assignments`.
- The cross-course cluster count (F3) and workload (F5) need all in-scope assignments. The detail endpoint therefore loads the in-scope course set for its `semester_id`: the detail uses the **course's own semester** as scope, or all courses when the course has none.
- Query cost: about 3 queries per course plus a constant, which is fine at semester scale. Note it with a `# shortcut:` comment if you don't batch.

### 5.6 Router — `backend/app/api/v1/academic_health.py` (new)
- `APIRouter(prefix="/academic-health", tags=["Academic Health"])`.
- `GET ""` → overview. `GET "/courses/{course_id}"` → `get_owned_course(course_id, db, current_user)`, then the detail.
- Include it in `backend/app/main.py` with `prefix="/api/v1"`.

### 5.7 Security
- Every new endpoint uses `get_current_user`. Another user's course returns 404 (not 403), matching `get_owned_course`.
- No new write paths beyond the validated goal fields. No PII or LLM calls. No external network calls.

### 5.8 Backend validation
There is no pytest suite, so do not set one up.
- `ruff check .` from `backend/` is clean for new and modified files.
- Migration round-trip: `alembic upgrade head` → `alembic downgrade -1` → `alembic upgrade head`.
- **Assert-based self-check** (a script in the scratchpad, not committed), run with `PYTHONPATH=. python <script>` from `backend/`. It uses fake `SimpleNamespace` assignments/categories and a fake `CourseGradeResponse`, and must cover at least:
  1. The weights sum to 1.0. Classification boundaries: 24→on_track, 25→needs_attention, 49, 50, 74, 75, 100.
  2. The F1 worked example in §5.4 (= 40.0). Minimum unreachable → 100. Target unreachable only → 70. R == 0 with goals met → 0.
  3. Impact: points-based share. `weight_percent` fallback. Neither → None.
  4. Insufficient rules, each of the three reasons. An insufficient course has `risk_score is None`.
  5. F2: a graded overdue item and a completed overdue item are excluded. An unknown-impact item adds to the count part only.
  6. F3: cluster `k` across courses. A quiz with impact < 10 is not major.
  7. F4: unavailable with 3 points. A decline of 15 points → decline_part 70. Labels at ±5.
  8. F5: unavailable without preferences. Unknown-effort items add 0 minutes and increment `unknown_effort_count`. Calibration needs ≥ 3 logs and is clamped.
  9. Redistribution: with F4 and F5 unavailable, the effective weights are 0.5/0.3125/0.1875.
  10. Goal resolution: course override beats account. Fallback minimum only when both are unset.
  11. GPA: the scale mapping at the boundaries. `missing_credit_hours`.
- `curl` both endpoints with a real JWT and paste the responses in the report. Also `PATCH /auth/me` with min > target → 400, and `PUT /courses/{id}` with `target_percent: 120` → 422.
- Confirm the module has no LLM imports: `grep -nE "gemini|genai|planner_ai|ollama" backend/app/services/academic_risk.py backend/app/services/academic_health.py` returns nothing.

---

## 6. Frontend Implementation — Required: **Yes**

The frontend is JavaScript (`.js`/`.jsx`), not TypeScript. Follow existing files. Read the relevant guide in `frontend/node_modules/next/dist/docs/` before using any Next.js API (per `frontend/AGENTS.md`), in particular for the dynamic `[courseId]` route params.

### 6.1 `frontend/src/lib/academic-health-api.js` (new)
Follow `planner-api.js`:
- `fetchAcademicHealth(token, semesterId)` → `GET /api/v1/academic-health` (`?semester_id=` only when set).
- `fetchCourseAcademicHealth(courseId, token)` → `GET /api/v1/academic-health/courses/{courseId}`. The argument order matches `fetchCourseGrade(courseId, token)`.

Goal saves reuse the existing `updateProfile` (`auth-api.js`) and `updateCourse` (`courses-api.js`). Do not edit those modules.

### 6.2 Navigation
- `app-dock.js` `MAIN_NAV_ITEMS`: add `{ href: "/academic-health", label: "Academic Health", icon: HeartPulseIcon, match: (p) => p === "/academic-health" || p.startsWith("/academic-health/") }` after Grade Calculator. If `HeartPulseIcon` isn't exported by the installed `lucide-react`, use `ActivityIcon`.
- `actions-catalog.js`: add `{ id: "global:go-academic-health", pageKey: GLOBAL_PAGE_KEY, label: "Academic Health", icon: <same icon>, defaultSlot: 14 }`.
- `global-wheel-actions.jsx` `NAV_SHORTCUT_IDS`: add `"/academic-health": "global:go-academic-health"`.
- Check the mobile dock still fits at 375px width (§13 R6).

### 6.3 Overview page — `frontend/src/app/academic-health/page.js` (new, `"use client"`)
- Token/redirect handling, `401/403` handling, and the semester pattern are copied from `frontend/src/app/courses/page.js`: `useFavoriteSemester`, local `selectedSemesterId` seeded from the favorite, and `SemesterHeading` with `onToggleFavorite`. Refetch when `selectedSemesterId` changes.
- Layout, top to bottom (keep it uncluttered):
  1. Header: `SemesterHeading` and the subtitle "Academic Health".
  2. If `alerts.length`: a single bordered banner listing the alerted courses (name + classification text), each linking to its detail page.
  3. Status strip: 5 compact count tiles (label + number). Zero counts are shown muted.
  4. Two columns at `lg` and up, one column below:
     - Left (wider): course cards in API order. Each card is a `Link` to `/academic-health/{course_id}` showing:
       - a course color accent (left border via `courseAccentColor(color, intensityFactor)`, as other pages do)
       - name and code
       - `current_percent` / `target_percent` (show "—" for null; show "Target not set" when no target)
       - a risk badge (score + classification text)
       - a trend arrow icon with a text label (hidden when null)
       - the first `top_reasons` message
       - insufficient courses show the `insufficient_reason` explained in plain words instead of a score
     - Right: "Upcoming high-impact" (≤ 5 rows: title linking to `/assignments/{id}`, course dot, relative due text using the existing `dashboard-shared.js` `getDueMeta` if it fits, impact "~X%" or "weight unknown"). Below it, "Recommendations" (≤ 5, linking to the assignment or course detail when ids are present).
  5. If GPA `target_gpa` or `projected_gpa` is present: one small line, "Projected GPA 3.42 · Target 3.5", or the unavailable reason in plain words (e.g. "Add credit hours to your courses to see a GPA projection").
  6. Empty state when there are no courses: reuse `EmptyState` from `dashboard-shared.js`.
  7. If no goals are configured at all (every course has `target_source == null` and `minimum_source == "fallback"`): a one-line hint linking to `/account#academic-goals`.
- Loading: `Skeleton` blocks. Errors: text message.

### 6.4 Shared bits — `frontend/src/components/academic-health/` (new folder)
- `risk-status-badge.js`: maps classification → label and color classes (on_track emerald, needs_attention blue, at_risk amber, critical red, insufficient muted; these match `grade-gauge.js` hues). **It always renders the text label**, so color is never the only signal. Score text is appended when not null.
- `course-health-card.js`: the overview card from 6.3.
- No other new components unless a file would grow past about 250 lines.

### 6.5 Course detail — `frontend/src/app/academic-health/[courseId]/page.js` (new)
- Uses `PageBreadcrumb` (Academic Health → course name), the course color accent, and `GradeGauge` with `current_percent` (when not null).
- Sections (cards):
  1. **Summary:** risk badge, target/minimum with source text ("from course settings" / "account default" / "default minimum 70%"), and an "Edit goals" button. The button fetches the course via `fetchCourses`/the existing course fetch used by `courses/[courseId]/page.js`, opens the existing `EditCourseDialog`, and refetches on `onUpdated`.
  2. **Feasibility:** sentences that mirror the grade calculator's wording, e.g. "You need about 95% on the remaining 50% of the course to reach 90%." Handle > 100 ("not reachable with the remaining work") and ≤ 0 ("already secured"). Add the caveat "Based on assignments entered in DueBoard."
  3. **Why this score:** `factors` as rows: label, `Progress` bar for `score` (0–100), and "x% of score" from `effective_weight`. Unavailable factors are shown muted with a plain-language reason ("Not enough graded work for a trend", "Set study availability to include workload").
  4. **Score history** (only if `trend_points.length`): a simple list or an inline SVG sparkline with no new library. Label it "Scores by due date". Show the `trend` label when present.
  5. **Categories:** `categories` name, weight, percent, and graded/total.
  6. **Overdue & missing** and **Upcoming (14 days)** lists, linking to `/assignments/{id}`.
  7. **Workload:** "~X h of estimated work in the next 7 days", plus "N items have no estimate" when `unknown_effort_count > 0`, and availability text or "Study availability not set".
  8. **Recommendations.**
- 404 → "Course not found" with a link back to `/academic-health`.

### 6.6 Account goals — `frontend/src/components/account/academic-goals-settings.jsx` (new) + `frontend/src/app/account/page.js`
- Add `{ id: "academic-goals", label: "Academic goals" }` to `NAV_SECTIONS` after `planner`, and a matching `<section id="academic-goals" ref={registerSection("academic-goals")} className="py-10 scroll-mt-6">` with heading and description, rendering `<AcademicGoalsSettings />`.
- The component follows `google-calendar-settings.jsx` structure. It loads with `getCurrentUser` and shows:
  - number inputs for default target % and default minimum % (0–100, step 0.1, empty = not set)
  - target semester GPA (0–4, step 0.01, empty = not set)
  - an alerts on/off control
  - a threshold `Select` ("At Risk or worse" / "Critical only"), disabled when alerts are off
  - Save → `updateProfile(token, {...})`, sending `null` for emptied fields
- Validation happens client-side as well (ranges, min ≤ target), and server `detail` messages are shown. Use the account page's existing `Loader2Icon` spinner pattern.
- Helper text: "Course settings override these defaults. Alerts appear on the Academic Health page."

### 6.7 Course goal fields — `frontend/src/components/courses/edit-course-dialog.js`
- Extend `courseSchema` with optional nullable `target_percent`, `minimum_percent` (0–100), `credit_hours` (> 0, ≤ 12), and a refinement for min ≤ target. Add them to `defaultValues`/`form.reset` from `course`, and to `courseData` (empty → `null`).
- Render them in an "Academic goals" group below the existing fields. Placeholders say "Uses account default" for the two percent fields.
- Do not change `create-course-dialog.js`.

### 6.8 Accessibility and UX
- Real links and buttons. Visible focus rings (existing classes). Each course card has an accessible name that includes the course and classification.
- Status is always text plus color. Trend arrows have `aria-label`s. The alert banner uses `role="status"`.
- Works in light and dark themes (use theme tokens like `text-muted-foreground` and `bg-card`, not hard-coded grays). Responsive at 375px, md, and lg.

### 6.9 Frontend validation
- `npm run lint` and `npm run build` pass.
- Manual check against the running backend: semester switching, overview → detail → back, editing course goals updates the detail after saving, account goals round-trip, alerts banner on and off, insufficient-data course rendering, and the mobile dock at 375px.

---

## 7. Database Changes

- **`users`** (5 columns): `default_target_percent FLOAT NULL`, `default_minimum_percent FLOAT NULL`, `target_semester_gpa FLOAT NULL`, `academic_risk_alerts_enabled BOOLEAN NOT NULL DEFAULT false`, `academic_risk_alert_threshold VARCHAR(20) NOT NULL DEFAULT 'at_risk'`.
- **`courses`** (3 columns): `target_percent FLOAT NULL`, `minimum_percent FLOAT NULL`, `credit_hours FLOAT NULL`.
- No new tables, no indexes, no data backfill. Range checks are enforced in the Pydantic schemas, not as DB CHECK constraints (the repo has none for similar fields).
- **Rollback:** downgrade drops the 8 columns and loses saved goals. That is acceptable.
- One migration, single head; `down_revision` = current `alembic heads` output. The prod entrypoint applies it on boot.

---

## 8. Infrastructure Changes

None. No new dependencies (backend or frontend), env vars, Docker, or CI changes. No chart library.

---

## 9. File Ownership

| File | Owner | Action |
|---|---|---|
| `backend/app/models/user.py` | backend | modify (5 columns) |
| `backend/app/models/course.py` | backend | modify (3 columns) |
| `backend/alembic/versions/<new>_add_academic_goals.py` | backend | create |
| `backend/app/schemas/user.py` | backend | modify |
| `backend/app/schemas/course.py` | backend | modify |
| `backend/app/schemas/academic_health.py` | backend | create |
| `backend/app/api/auth.py` | backend | modify (`update_me` only) |
| `backend/app/api/v1/courses.py` | backend | modify (`create_course`, `update_course` only) |
| `backend/app/services/academic_risk.py` | backend | create (pure) |
| `backend/app/services/academic_health.py` | backend | create (DB) |
| `backend/app/api/v1/academic_health.py` | backend | create |
| `backend/app/main.py` | backend | modify (import + include) |
| `frontend/src/lib/academic-health-api.js` | frontend | create |
| `frontend/src/app/academic-health/page.js` | frontend | create |
| `frontend/src/app/academic-health/[courseId]/page.js` | frontend | create |
| `frontend/src/components/academic-health/risk-status-badge.js` | frontend | create |
| `frontend/src/components/academic-health/course-health-card.js` | frontend | create |
| `frontend/src/components/navigation/app-dock.js` | frontend | modify (one nav item) |
| `frontend/src/components/action-wheel/actions-catalog.js` | frontend | modify (one entry + icon import) |
| `frontend/src/components/action-wheel/global-wheel-actions.jsx` | frontend | modify (one map entry) |
| `frontend/src/components/account/academic-goals-settings.jsx` | frontend | create |
| `frontend/src/app/account/page.js` | frontend | modify (NAV_SECTIONS + one section) |
| `frontend/src/components/courses/edit-course-dialog.js` | frontend | modify |
| `docs/features/academic-health-risk-analysis.md` | planner | read-only for both agents |

Read-only for everyone: `grade_calculation.py`, `planner_scoring.py`, `planner_engine.py`, `planner_ai.py`, `assignments.py`, `dashboard.py`, `calendar_*`, `grade-calculator/page.js`, `grading-tab.js`, `auth-api.js`, `courses-api.js`. No overlapping ownership.

---

## 10. Integration Plan

1. The backend finishes §5.1–5.3 first (migration and goal fields) and shares a real `GET /auth/me` and `GET /courses/{id}` response, so the frontend can confirm the field names.
2. The frontend builds §6 against the §4 example JSON in parallel. **Do not change field names**; raise a coordination request instead.
3. The backend merges first and pastes real `curl` output for both new endpoints in its report. The output is checked field by field against §4: enum values, null rules, ordering, and list caps.
4. The frontend runs §6.9 against the merged backend, then merges.
5. Joint check: one seeded account with at least these courses:
   - (a) no categories
   - (b) categories but nothing graded
   - (c) on track
   - (d) target unreachable
   - (e) 2 missing overdue items (one graded overdue item that must not count)
   - (f) ≥ 4 graded items with a declining trend
   - plus 3 exams within one week across courses

   Expected UI: (a)/(b) Insufficient Data with the right reason; (c) On Track; (d) a `target_unreachable` reason; (e) a `missing_assignments` reason; (f) a "Declining" trend; plus an `assessment_cluster` reason.
6. If either agent finds the contract unworkable, stop and escalate.

---

## 11. Testing Strategy

- **Unit (backend, assert-based):** the §5.8 self-check list. This is the main correctness gate for the engine.
- **Lint/build:** `ruff check .` (backend); `npm run lint` and `npm run build` (frontend).
- **Migration:** upgrade → downgrade → upgrade.
- **Contract:** `curl` with a JWT for: overview with and without `semester_id`; detail for an owned course, a foreign course (→ 404), and a bad UUID (→ 422); `PATCH /auth/me` clearing a nullable field with `null`; min > target → 400; out-of-range values → 422.
- **Ownership:** with two accounts, user B's overview never includes user A's courses, and B gets 404 on A's course detail.
- **Determinism:** two consecutive overview calls with no data changes return identical bodies apart from `generated_at`.
- **Regression:**
  - `GET /dashboard`, `GET /planner/today`, `GET /courses/{id}/grade`, and the grade calculator page behave the same.
  - Creating and editing a course without the new fields still works, including the semester wizard (`frontend/src/app/semesters/[semesterId]/courses/new/page.js` calls `updateCourse`).
  - Account page sections and the action wheel still work.
- **E2E (manual):** the §10 step 5 scenario, plus light/dark theme and the 375px mobile check.

---

## 12. Acceptance Criteria

- [ ] "Academic Health" appears in the desktop sidebar, the mobile dock, and the action wheel's configurable global shortcuts, and opens `/academic-health`.
- [ ] The page follows the semester selector (seeded from the favorite semester). Switching semesters refetches and only shows that semester's courses.
- [ ] Status counts equal the number of course cards in each classification, including Insufficient Data.
- [ ] Each course card shows current %, target % (or "Target not set"), risk score + classification text, trend (when available), and its top reason.
- [ ] A course with no grading categories, no graded work, or < 10% graded coverage shows **Insufficient Data** with the matching reason and no score.
- [ ] Risk is relative to goals: with all else equal, raising a course's target from 80 to 95 does not lower its score, and with no goals set, the default minimum of 70% is used and labeled.
- [ ] A course override beats the account default (visible in `target_source`/`minimum_source` and in the UI text).
- [ ] An overdue assignment that has a score or is marked complete is not listed as missing and doesn't raise F2.
- [ ] An assignment with no estimate and no effort never adds minutes to workload and is reported in `unknown_effort_count`. Without study availability, the workload factor shows as unavailable rather than zero.
- [ ] With fewer than 4 graded, dated, pointed assignments, the trend shows as unavailable and no trend label is displayed.
- [ ] The course detail page shows the factor breakdown whose `effective_weight`s sum to 100% across available factors, feasibility numbers matching the §5.4 formulas, and working links to assignments.
- [ ] Account goals and course goals save, reload correctly, can be cleared, and reject min > target with a visible message.
- [ ] With alerts on and threshold "At Risk", every At Risk or Critical course appears in the banner. With alerts off, there is no banner.
- [ ] GPA line shows a projection only when every scored course has credit hours. Otherwise it shows the reason in plain words.
- [ ] No LLM call is made anywhere in this feature (grep check in §5.8 passes). Results are identical across repeated calls.
- [ ] `ruff check .`, the self-check script, the migration round-trip, `npm run lint`, and `npm run build` all pass.

---

## 13. Risks and Open Questions

### T0 — REQUEST TRUNCATED (read first)
The feature request stopped mid-sentence in §4 "Workload and Available Time": *"Do not treat unknown effort estimates or unspecified availability as…"*. Everything after that point was never received. **This spec plans only what was received, and nothing has been invented for the missing part.**

What is probably missing, inferred from the request's stated objective ("recover from poor performance… prioritize their coursework") and its section numbering. These are guesses, not requirements:
- the end of the workload sub-factor rules
- a **recovery planning** section (e.g. score-needed plans, recovery steps)
- how **recommendations** are generated (Gemini or not; see D1)
- **notification** behavior and delivery (D6)
- **dashboard / planner integration** (e.g. a widget, feeding risk into planner priority)
- explicit **API, privacy, performance, or testing** requirements

Spec sections likely to need revision once the rest arrives:
- §1 scope/exclusions
- §4 contract (new fields or endpoints)
- §5.4 (F5 rules, recommendation generation, possibly weights)
- §6 (dashboard widget, recovery UI)
- §7 (if snapshots or notification tables are requested)
- §8 (if delivery infrastructure or LLM config is needed)
- §9–§12 accordingly

**Recommendation:** get the full request and re-review this spec before implementation starts.

### T1 — Assumption: the cut-off sentence
The spec assumes the sentence ends "…as zero". Unknown effort adds no minutes and is not imputed (it is surfaced as `unknown_effort_count`). Unspecified availability makes F5 *unavailable*, so its weight is redistributed. It is not scored as zero capacity, and no default budget is substituted. **Confirm** this assumption.

### Decisions needing human approval
- **D1 — Recommendations method.** Proposed: deterministic templates (§5.4), no LLM. If the missing part asks for Gemini phrasing, it would go through `GeminiClientPool`, rephrase only, and fall back to templates, like `planner_ai.py` does. That is not included now.
- **D2 — Defaults when no goals are set.** Proposed: no default target. A fallback minimum of 70% applies only when both target and minimum are unset, and it is labeled in the UI. Alternatives: no fallback (such courses become Insufficient Data), or a different value.
- **D3 — Grade history.** There is no score-entry history, so the trend uses due-date order. Alternative: add a `course_grade_snapshots` table written on score changes, for a true "grade over time" trend later. Its value would only build up from launch onward. Not included now.
- **D4 — Late-submission eligibility.** Not stored. Proposed: treat it as unknown everywhere and word messages as "check whether it can still be submitted". Alternative: add a nullable `assignments.late_submission_allowed` boolean plus an edit-dialog field, and let F2 discount items known to be non-submittable. Not included now.
- **D5 — Study availability and calendar commitments.** `planner_preferences.daily_available_minutes` exists but has no API or UI, so F5 is effectively off for every user at launch. Options: (a) leave as-is; (b) add a small `GET/PUT /planner/preferences` endpoint and a field in the account's "Daily planner" section (small change; activates F5); (c) also subtract CalendarEvent minutes, which needs defining what availability means to avoid double-counting. Proposed: (a) now, (b) as a follow-up.
- **D6 — Risk notifications.** There is no notification infrastructure (no worker, scheduler, email, or push). Proposed: store the settings, and show alerts only as the `alerts` array and the banner on the Academic Health page. Real delivery depends on the truncated requirements.
- **D7 — GPA scale and credit hours.** Schools differ (plus/minus, 4.0 vs 4.33, A+ handling). Proposed: a fixed standard 4.0 plus/minus scale (§5.4), credit hours per course, display-only projection, and the target GPA is not part of risk scoring. Alternatives: a configurable scale (much more scope), or store target GPA per semester on `semesters`.
- **D8 — Weight adjustment.** Final weights 40/25/15/10/10 (trend −5, standing +5), with redistribution when a factor is unavailable. Approve, or keep the original 35/25/15/15/10.
- **D9 — Target expressed as percent.** Goals are stored and entered as percentages, not letter grades. Letter display is not included.

### Risks
- **R1 — Branch overlap.** Uncommitted Google Calendar sync work modifies `main.py`, `courses.py`, `user.py`, and `account/page.js`, and adds migration `6741eb44b186`. Building on top of it before it's merged risks conflicts and a migration with two heads. Merge it first.
- **R2 — Feasibility depends on entered assignments.** `r_c` only knows about assignments already in DueBoard. If future homework hasn't been entered, a category looks "finished", so feasibility is overconfident and a course can look safer or riskier than it is. The UI caveat is required. A later improvement could use semester `end_date` or the syllabus.
- **R3 — Free-text `assignment_type`.** Manual types like "Midterm" or "Final" won't match `exam`, so those items count as major only via impact ≥ 10. Normalizing types is out of scope.
- **R4 — Fixed Eastern "now".** `current_wall_clock_time()` hard-codes America/New_York, ignoring `Course.schedule.timezone`. This is pre-existing and reused here for consistency. Do not fix it here. The pre-existing `normalize_due_at` UTC/wall-clock issue in `assignment_processing.py` can also shift extracted due dates, which affects overdue and upcoming windows.
- **R5 — `compute_course_grade` ignores `Assignment.weight_percent` and uncategorized work.** Risk inherits this. Uncategorized graded work is surfaced via `uncategorized_graded_count` and not counted. Do not change the grade calculation.
- **R6 — Mobile dock width.** The dock already holds 6 links + 2 buttons. A 7th link may overflow at 375px. If it does, report it rather than redesigning the dock.
- **R7 — Score calibration.** The F1–F5 constants are first-pass heuristics with no real-user data behind them. Expect tuning. All constants are module-level for that reason.
- **R8 — Performance.** About 3 queries per course per request, recomputed on every load (no caching). Fine for typical semesters (≤ 8 courses). Revisit only if it proves slow.
