---
feature_id: semester-scoping-audit
feature_name: Semester scoping audit, AI daily planner fix, effective-semester default, assistant scoping
complexity: complex
execution_mode: parallel
risk_tier: high
required_agents:
  - backend
  - frontend
frontend_required: true
backend_required: true
database_migration_required: false
api_contract_update_required: true
infrastructure_changes_required: false
merge_order:
  - backend
  - frontend
status: draft
---

# Semester scoping audit, AI daily planner fix, effective-semester default, assistant scoping

## Agent Coordination Rules (all agents)

- Read this whole spec before you change anything.
- Do only the tasks assigned to your role (see section 9). If your role is not required, exit without modifying files.
- Treat this spec and its API contract (section 4) as read-only. If you need a change outside your scope, stop and ask for coordination. Do not make the change yourself.
- Make no unrelated changes: no refactors, no renames, no formatting churn.
- Never weaken a check or a test to get an implementation to pass.
- When you finish, report: tasks completed, files modified, the commands you ran and their real output, and any blockers.
- `frontend/src/app/dashboard/page.js`, `frontend/src/components/dashboard/standard-dashboard.js` and `frontend/src/components/navigation/topbar.js` already have **uncommitted changes** on `ui-overhaul` (from `docs/features/dashboard-upcoming-five-row-cap.md`). Build on top of those changes. Do not revert or overwrite them. **`topbar.js` is touched by this spec (task Q8-2)**; keep its pre-existing edits.
- Line numbers below were read on `ui-overhaul` before any of this spec's changes. They will drift as tasks land. Find code by the quoted identifiers, not by line number alone.

**Revision note (round 4).** This round addresses a second Codex plan review of the round-3 Q1/Q8/Q9 work. F1, F2, A3 and the core of Q5/Q6 are unchanged. What changed:
- The provider now has an explicit `semesterScopeStatus` and never treats a failed fetch as "no favorite".
- Session and mutation generation counters stop stale writes.
- The dashboard tells "scope not resolved yet" apart from "user chose All Semesters".
- `PlannerPanel` is gated on scope.
- The wizard requires the `code === "TBD"` draft marker and treats a 404 differently from a transient error.
- The end-date off-by-one (Q12) is fixed.
- The `/ask/stream` UUID serialization bug is fixed (B2).
- Semester-list freshness and deletion (Q11) get a minimal fix.
- A new open question, Q13, asks about conversation history.

The reviewer's finding labels are shown below as `R4-n`. Spec task labels (`Q8-1`, `Q8-2`, and so on) keep their old meaning.

---

## 1. Feature Overview

**Bug report:** "When in a semester with no assignments I can see assignments from other semesters in the AI daily planner."

**User principle (applies to every task):** the app should not show unscoped (all-semesters) data when it does not need to. Wherever an "effective semester" (defined in Q1) is available, call sites use it instead of sending no `semester_id`. A call site may still be unscoped only in these cases:
- The documented last-resort case in Q1. This applies only after scope resolution has **succeeded** and found nothing to scope to.
- The user explicitly picks "All Semesters" on the original dashboard layout.
- Product decisions Q2 and Q3 below.

**A failed fetch is never a reason to go unscoped.**

**Objective:**
1. Fix the confirmed AI daily planner bug (F1).
2. Fix the scoping of the "Due today" tile and the day schedule sidebar (F2).
3. Close the dashboard load race (A3).
4. **Q1:** when no favorite semester is set, default to the semester whose date range contains today. Compute this once, in a shared place, with an inclusive end date (Q12), and use it at every scoped call site.
5. **Q5:** scope the AI assistant (task context, document retrieval, keyword course matching) to the effective semester. Fix the `/ask/stream` UUID serialization bug on the path Q5 exercises.
6. **Q6:** `CourseSelect` auto-selection prefers a course in the effective semester.
7. **Q8:** logging in or out without a full page reload re-syncs the favorite-semester state and the topbar switcher immediately. Stale responses from earlier sessions or earlier mutations are never applied.
8. **Q9:** the course-setup wizard only resumes a course that is a draft (`code === "TBD"`) **and** belongs to the semester in its URL. It treats a confirmed 404 differently from a transient failure.
9. **Q11:** after a semester is created, edited or deleted, the shared semester list and effective semester refresh. The dashboard and courses page read the semester list from the provider instead of fetching their own.
10. Keep the audit list (section 2.3) current.

**How "active semester" works today** (verified by reading the code):
- The global active semester is `User.favorite_semester_id` (`backend/app/models/user.py:48-50`, FK `ondelete="SET NULL"`).
  - The frontend exposes it through `FavoriteSemesterProvider` (`frontend/src/components/providers/favorite-semester-provider.jsx`). The provider is mounted once in the root layout (`frontend/src/app/layout.js:54`) and wraps `Topbar` (`layout.js:60`) and every page.
  - The topbar switcher (`topbar.js:118`) sets it.
- `frontend/src/app/dashboard/page.js` copies `favoriteSemesterId` into its local `selectedSemesterId` (lines 124-129; initial value `null`, line 43). It sends that value as `?semester_id=` to `GET /api/v1/dashboard` (line 107).
- On the backend, every query helper in `backend/app/api/v1/assignments.py` follows the same convention:
  - The signature takes `semester_id: UUID | None = None`.
  - The helper applies `if semester_id is not None: query = query.filter(Course.semester_id == semester_id)`.
  - **`None` means "all of this user's semesters."**
- Courses belong to semesters through `Course.semester_id` (FK, `ondelete="SET NULL"`, `backend/app/models/course.py:41-43`). Assignments belong to courses.

**Root cause of the reported bug (confirmed):**
- The backend is already correct. `GET /api/v1/planner/today` accepts `semester_id` (`backend/app/api/v1/planner.py:34`). It passes it to `planner_engine.build_daily_plan` (`backend/app/services/planner_engine.py:62-65`). That passes it to `query_overdue_assignments` and `query_upcoming_assignments`, and both filter by `Course.semester_id`.
- `fetchTodayPlan(token, semesterId)` in `frontend/src/lib/planner-api.js` already supports the parameter.
- **The callers never pass it.**
  - `frontend/src/components/dashboard/ai-planner-card.js:15` calls `fetchTodayPlan(token)`.
  - `frontend/src/components/planner/planner-panel.js:34` calls `fetchTodayPlan(activeToken)`.
  - Because `semester_id` is omitted, the backend takes the `None` branch and returns overdue and upcoming work from every semester.
- `AiPlannerCard` re-fetches only when `[token]` changes (line 20), so switching semesters does not refresh it either.
- `backend/app/services/planner_ai.py` (Gemini) is **not** involved. Its only caller is `assignments.py:36`, for subtask suggestions. `build_daily_todolist` does not exist in the current code.

**Cross-user isolation (scoped claim):**
- These are the query paths this spec audited and touches:
  - `query_upcoming_assignments`, `query_overdue_assignments` and `query_assignments_in_range` (all in `backend/app/api/v1/assignments.py`)
  - `backend/app/services/planner_engine.py`
  - `backend/app/api/v1/dashboard.py`
  - `RetrievalService.search_user` and `search_course` (`backend/app/services/retrieval.py:25,56`)
  - `RAGService._match_course_by_keyword` (`backend/app/services/rag.py:82`)
- Every one of these queries filters on `Course.user_id == user_id`. An unowned or unknown `semester_id` is combined with that filter using AND. It returns an empty result and never another user's data.
- This is **not** a claim about the rest of the backend. One separate, pre-existing ownership gap was found elsewhere (section 13).

**In scope:**
- F1, F2 and A3 (unchanged from the endorsed round-2 plan; round 4 adds only the race note in section 6).
- Q1, Q5, Q6, Q8, Q9 and Q11 (minimal), plus the Q12 fix.
- The audit list in section 2.3.

**Decided, no change (document only):**
- **Q2:** the calendar page stays time-based (all semesters in the visible date range). `calendar/page.js` and `GET /api/v1/calendar-events` are not touched.
- **Q3:** "Today's classes" (`courseMeetingsByDay`, `TodayClassesCard`) stays as it is, including the A18 start-date behaviour.

**Out of scope:**
- Making unowned `semester_id` values return 404 (Q7, still undecided).
- Scoping the conversations list or conversation history by semester (Q10 and Q13; both need a human decision).
- The `category_id` ownership gap in `create_assignment` / `update_assignment`. **The user approved this for its own separate spec**, not this one.

## 2. Existing Architecture

### 2.1 Reuse (do not reinvent)
- These helpers in `backend/app/api/v1/assignments.py` already support semester filtering: `query_assignments_in_range(..., semester_id=...)` (line 109), `query_upcoming_assignments(..., semester_id=...)` (line 58) and `query_overdue_assignments(..., semester_id=...)` (line 85). F2 and Q5 only thread the parameter through.
- The optional-parameter pattern `semester_id: UUID | None = None` comes from `get_dashboard` (`dashboard.py:106`) and `get_today_plan` (`planner.py:34`). For JSON bodies, the equivalent is a Pydantic field `semester_id: uuid.UUID | None = None`, as `AskRequest.course_id` already does (`backend/app/schemas/rag.py:9`).
- `fetchTodayPlan(token, semesterId)` in `planner-api.js` already supports the parameter.
- The URL-building pattern in `fetchDashboard` (`dashboard-api.js:8`) uses `encodeURIComponent`.
- The `isCancelled` effect-cleanup pattern is already used in `dashboard/page.js` (lines 152-168 and 197-214).
- **`formatDateKey(date)`** (`frontend/src/lib/date-helpers.js:4-9`) returns a local-time `YYYY-MM-DD` string. Q12 uses it to compare whole calendar days.
- The existing "current semester" date match at `dashboard/page.js:448-451` moves into one helper (Q1-2). Its end-of-range check is corrected (Q12).
- `fetchSemesters(token)` (`frontend/src/lib/semesters-api.js:24`) and `getCurrentUser(token)` / `updateProfile` (`frontend/src/lib/auth-api.js`) are already used by the provider and topbar.
- For "resource exists but is not yours", the backend returns **404 "Course not found"** (`get_owned_course`, `backend/app/api/v1/courses.py:24-40`; `get_course`, lines 112-118). Q9 mirrors that convention on the frontend.
- **The draft-course convention (verified):**
  - A course created by the wizard as a placeholder has `code: "TBD"` (`frontend/src/app/semesters/[semesterId]/courses/new/page.js:216`).
  - Resume blanks `"TBD"` back to empty (`:150`).
  - The semester hub decides whether to show "Continue setup" with `const isDraft = course.code === "TBD"` (`frontend/src/app/semesters/[semesterId]/courses/page.js:91`).
  - (Correction: Codex had cited `courses/page.js:87-93`. That range in `frontend/src/app/courses/page.js` is the page's `fetchSemesters` effect, not a TBD check. The real TBD check is in the **semester hub** page cited above.)
- How fetch errors carry status:
  - `fetchCourses` sets `error.status` (`courses-api.js:16-19`), and so does `handleResponse` (`api-helpers.js:14-15`).
  - **`fetchCourse` does not** (`courses-api.js:42-46`). It throws a bare `Error` whose only signal is the message text.
  - A network failure makes `fetch` itself reject (a `TypeError` with no `status`).

### 2.2 Data flow after this spec
```
FavoriteSemesterProvider (root layout)
  favoriteSemesterId          (User.favorite_semester_id)
  semesters                   (fetchSemesters) <- single shared list
  semesterScopeStatus         "loading" | "ready" | "error"
  effectiveSemesterId         (only meaningful when status === "ready")
  refreshSemesterScope()      (retry / refresh after semester create/edit/delete)
    -> Topbar switcher label + list                     (Q8)
    -> dashboard/page.js selectedSemesterId             (Q1; undefined = not resolved yet)
         -> fetchDashboard, fetchAssignmentsInRange      (A3, F2)
         -> StandardDashboard -> AiPlannerCard           (F1)
         -> PlannerPanel (scopeReady gate)               (F1, R4-7)
    -> courses/page.js visible-course filter            (Q1 principle)
    -> CourseSelect auto-select                          (Q6)
    -> assistant/page.js -> askQuestionStream semesterId (Q5)
  callers of refreshSemesterScope: account delete, semesters/new create/update,
    dashboard SemesterHeading edit, dashboard error Retry       (Q11, R4-2)
```

### 2.3 Audit results (prioritized)

| # | Location | Accepts semester scope? | Enforced server-side? | Falls through to other semesters? | Action |
|---|---|---|---|---|---|
| **F1** | `ai-planner-card.js:15`, `planner-panel.js:34` -> `GET /planner/today` | Yes (backend and api lib) | Yes | **Yes. The caller omits the param.** | **Must fix (confirmed bug)** |
| **F2** | `dashboard/page.js:203` `fetchAssignmentsInRange(today, today)` -> `GET /api/v1/assignments` (`get_all_assignments`, `assignments.py:280`). Feeds the "Due today" `StatTile` (`standard-dashboard.js:66,151`) and `DayScheduleSidebar` (original layout) | **No.** The route does not expose it, though the helper supports it | No | **Yes** | **Should fix** |
| A1 | `GET /api/v1/dashboard` (`dashboard.py:106`) | Yes | Yes, on every sub-query | Only when `semester_id` is null | None |
| **A2** | No favorite set: `selectedSemesterId` stays `null`, every fetch is unscoped, but `activeSemester` (lines 446-451) names the date-derived semester | n/a | n/a | **Yes (UI and data mismatch)** | **Fix: Q1** |
| **A3** | Dashboard load race: the first `loadDashboardData` can run unscoped, then scoped; no stale-response guard | n/a | n/a | Yes | **Must fix** (section 6, task 7) |
| A4 | `calendar/page.js:102-104` | No | No | All semesters in the visible range | **Decided Q2: keep time-based, no change** |
| A5 | `GET /api/v1/calendar-events` (`calendar_events.py:192`) | No | n/a | Same as A4 | **Decided Q2: no change** |
| A6 | `courseMeetingsByDay` (`dashboard/page.js:269-279`) -> `TodayClassesCard` | No | n/a | Real-world classes today | **Decided Q3: no change** |
| **A7** | Assistant task answers: `RAGService._build_task_context` (`rag.py:163-175`) calls `query_overdue_assignments` and `query_upcoming_assignments` without `semester_id` | No | No | "What's due?" covers every semester | **Fix: Q5** |
| A8 | `GET /api/v1/assignments/upcoming` and `/overdue` (`assignments.py:300-312`) | No | No | Yes, if called | No frontend caller found. Leave unchanged |
| **A9** | `CourseSelect` `autoSelectFirst` (`course-select.js:37-41`). Its only caller, the grade calculator (`grade-calculator/page.js:234`), picks `courses[0]` from every semester | No | n/a | Yes | **Fix: Q6** |
| A10 | Courses page filters client-side by `favoriteSemesterId` (`courses/page.js:37,166-172`) | Client-side | n/a | Only when no favorite is set | **Fix under Q1 principle** (task 9) |
| A11 | Grading, course detail, assignment detail, materials: scoped by `course_id` with ownership checks | n/a | Ownership yes | No | None |
| A12 | `planner_engine` workload / `build_daily_workload` (`dashboard.py:23`) | Uses scoped `due_next_7_days` | Yes | No | None |
| **A13** | `FavoriteSemesterProvider` (`favorite-semester-provider.jsx:14-31`, empty deps) and the topbar semester list (`topbar.js:50-62`, empty deps) only initialize on mount. Login at `app/page.js:54` / `auth/magic-callback/page.js:13` is a client-side `router.push`/`router.replace`, so the root-layout provider never re-mounts. A failed `getCurrentUser` is silently swallowed (`favorite-semester-provider.jsx:24-26`). `setFavoriteSemester` (`:33-43`) applies its `updateProfile` result with no session check | n/a | n/a | **Yes (unscoped until refresh; stale writes possible)** | **Fix: Q8 (R4-2, R4-3)** |
| **A14** | RAG retrieval: `search_user` (`retrieval.py:56-88`) and `_match_course_by_keyword` (`rag.py:90`) filter only by `Course.user_id` | No | No | Yes | **Fix: Q5** |
| A15 | The `CourseSelect` lists in the create-assignment (`create-assignment-dialog.js:157`), upload-material (`upload-course-material-dialog.js:154`), create-event (`create-event-dialog.js:190`) and edit-event (`edit-event-dialog.js:294`) dialogs show every semester's courses. None of them use `autoSelectFirst` | No | n/a | List only; nothing auto-selected | Q6 changes selection only; list filtering is an open question (Q6b) |
| A16 | Courses page fetches grades and assignments for every course (`courses/page.js:94-120`) | Client-side | n/a | No (keyed by course id) | None |
| **A17** | Course-setup wizard (`frontend/src/app/semesters/[semesterId]/courses/new/page.js:104,115,139-195`) resumes `?courseId=` without checking `course.semester_id` or the draft marker. On any resume failure `draftCourseId` stays set (line 115), so **Save** (`updateCourse`, line 324) and **Cancel** (`deleteCourse`, line 292) act on that course. A completed course in the right semester could be deleted by Cancel. `hasResumedRef` (line 105) is a plain boolean, so a `courseId` change while mounted is never re-validated | No | No (frontend-only; the backend ownership check holds) | Yes | **Fix: Q9 (R4-4, R4-5)** |
| A18 | "Today's classes" never checks the start date | No | n/a | Future semester classes may show early | **Decided Q3: no change** |
| A19 | Assistant course-pin dropdown (`assistant/page.js:24,218-233`) lists every semester's courses | No | n/a | List only | Not changed; open question (Q6b) |
| A20 | Conversations list (`conversations.py:37-44`) and per-conversation history (`rag.py:408-418`) are not semester-aware. `Conversation` has no `semester_id` column (`backend/app/models/conversation.py`) | No | No | List spans semesters; history from a prior semester feeds the LLM prompt | **Open: Q10 (list), Q13 (history, prominent)** |
| **A21 (new)** | `/ask/stream` task branch with a pinned `course_id` and no tasks yields `"course_id": course_id` (a raw `UUID`, `rag.py:476-481`). `assistant.py:130` runs `json.dumps(event)` with no converter, so the `TypeError` is caught at `:133-134` and turned into an `error` event (HTTP 200). The turn is never recorded (`:132`) | n/a | n/a | n/a (correctness bug) | **Fix in B2 (R4-10)** |
| **A22 (new)** | Duplicate semester lists: `dashboard/page.js:152-168`, `courses/page.js:81-92`, `semester-heading.js:43-59`, `account/page.js:143-150` and `semester-select.js:25` each call `fetchSemesters` themselves. Creating, editing or deleting a semester (`semesters/new/page.js:90,97,128`; `semester-heading.js:88`; `account/page.js:283`) never tells the provider. After a deletion the server sets `favorite_semester_id` and `Course.semester_id` to NULL, but the provider's cached `favoriteSemesterId` still points at the deleted semester, so every scoped query returns empty until reload | n/a | n/a | Stale scope | **Fix: Q11 (minimal), rest documented** |
| **A23 (new)** | The "current" predicate uses `now <= parseWallClockDate(end_date)`, and `parseWallClockDate` returns local **midnight at the start** of that day (`date-helpers.js:11-19`). The semester's last day stops counting as current at 00:00 | n/a | n/a | Wrong default on a semester's last day | **Fix: Q12** |

## 3. Execution Strategy

- **Agents:** `backend` and `frontend`, **in parallel**. They own disjoint files (section 9), and the contract in section 4 is fixed up front.
- **Why parallel is safe:** both backend additions are additive, and an older backend ignores them.
  - `GET /api/v1/assignments` ignores unknown query params.
  - `AskRequest` is a plain Pydantic `BaseModel` with no `extra="forbid"` (`schemas/rag.py:5-9`), so it ignores an extra `semester_id` body field.
  - The A21 fix is backend-internal.
  - The frontend can be built, linted and build-checked without the backend landing first.
- **Merge order:** backend first, then frontend, so that F2/Q5 scoping is live as soon as the frontend ships.
- **Order inside the frontend agent** (the provider underpins most other tasks; finish it and self-check it first):
  1. Q1-2 helper (with the Q12 fix), then Q1-1/Q8-1 provider (status, generations, refresh).
  2. Q8-2 topbar.
  3. F1, F2, A3, Q1-3 (the dashboard group, including the `undefined` vs `null` selection and the `PlannerPanel` gate).
  4. Q1-4 courses page, then Q6 `CourseSelect`.
  5. Q5-3/Q5-4 assistant.
  6. Q11 refresh call sites (account, `semesters/new`).
  7. Q9 wizard (with the `fetchCourse` status fix).
- **Order inside the backend agent:** B1 (F2), then B2 (Q5 plus the A21 fix).
- **Do not split the frontend across two agents.** The provider change underpins almost every other frontend task, and the dashboard files carry pre-existing uncommitted edits.

## 4. API Contract

Both changes are additive and backward-compatible.

### 4.1 `GET /api/v1/assignments` (`get_all_assignments`) — unchanged from round 2

| Param | Type | Required | Behavior |
|---|---|---|---|
| `semester_id` | UUID (query) | No | When present, return only assignments whose course has `Course.semester_id == semester_id`. When absent, behaviour is unchanged (all of this user's semesters). |

- The existing params `course_id`, `start`, `end` and `include_completed` are unchanged.
- **Auth:** unchanged (`get_current_user`). The `Course.user_id == current_user.id` filter stays.
- **Validation:** a malformed UUID returns `422`. An unknown or unowned well-formed ID returns `200 []`. This matches `GET /dashboard` and `GET /planner/today` (see Q7).
- **Response schema:** unchanged (`list[AssignmentResponse]`).

### 4.2 `POST /api/v1/assistant/ask` and `POST /api/v1/assistant/ask/stream` — new optional body field (Q5)

`AskRequest` (`backend/app/schemas/rag.py:5-9`) gains:

| Field | Type | Required | Behavior |
|---|---|---|---|
| `semester_id` | UUID \| null | No (default `null`) | When present **and `course_id` is null**, the assistant's structured task context, keyword course matching and cross-course document retrieval only consider courses with `Course.semester_id == semester_id`. When `course_id` is present, `course_id` wins and `semester_id` is ignored (the pin is more specific and is already ownership-checked by `get_owned_course`, `assistant.py:71-72,100-101`). When absent, behaviour is unchanged. |

- **Auth:** unchanged (`get_current_user`). Every query keeps its `Course.user_id` filter.
- **Validation:** a malformed UUID returns `422` (Pydantic). An unknown or unowned well-formed ID raises no error: retrieval and task context come back empty, so the existing empty answers apply ("You don't have any overdue or upcoming assignments tracked right now." / "I could not find any relevant course material for this question"). There is no ownership 404, consistent with Q7.
- **Response schemas:** unchanged (`AskResponse`, and the NDJSON event stream shape in `assistant.py:107-134`).
- **Serialization fix (A21):** in the stream's task-branch `answer` event, `course_id` is now a string or `null`, the same as the existing `sources` event (`rag.py:484`). The shape and field names are unchanged. Before the fix, this case produced an `error` event, so no client could depend on the old behaviour.
- **Not changed:** `Conversation` rows do not store `semester_id`. `GET /api/v1/conversations` and `GET /api/v1/conversations/{id}` are unchanged.

### 4.3 No other endpoint changes
`GET /api/v1/planner/today` and `GET /api/v1/dashboard` already accept `semester_id`. Q9 uses the existing `GET /api/v1/courses/{course_id}` response (`CourseResponse.semester_id`, `CourseResponse.code`; `backend/app/schemas/course.py:87,117`) and its existing 404.

## 5. Backend Implementation

**Required: Yes** (B1 for F2, B2 for Q5 and A21)

### Task B1 (F2) — `backend/app/api/v1/assignments.py`, `get_all_assignments` (line 280)
- Add `semester_id: UUID | None = None` to the signature.
- Pass `semester_id=semester_id` to `query_assignments_in_range(...)`.
- Change nothing else in this file. Do not touch `/upcoming`, `/overdue`, `create_assignment` or `update_assignment`.

### Task B2 (Q5 + A21) — assistant semester scoping
1. `backend/app/schemas/rag.py` `AskRequest`: add `semester_id: uuid.UUID | None = None`.
2. `backend/app/api/v1/assistant.py`:
   - In both `ask` (lines 79-86) and `ask_stream` (lines 114-121), pass `semester_id=request.semester_id` to `service.ask(...)` / `service.ask_stream(...)`.
   - Do not change `_get_or_create_conversation`, `_record_turn` or the `json.dumps` call at line 130. The A21 fix goes at the source, in `rag.py`.
   - Do not add a semester ownership check (Q7).
3. `backend/app/services/rag.py`:
   - `ask` (line 420) and `ask_stream` (line 468): add `semester_id: UUID | None = None`. At the top of each, compute `scope_semester_id = semester_id if course_id is None else None` once, and use it below.
   - `_build_task_context` (line 163): add `semester_id: UUID | None = None` and pass `semester_id=semester_id` to both `query_overdue_assignments` and `query_upcoming_assignments` (line 175). Keep the existing `course_id` post-filter (lines 177-178) unchanged.
   - Call sites at lines 424 and 473: pass `scope_semester_id`.
   - `_build_context` (line 262): add `semester_id: UUID | None = None`. Pass it to `_match_course_by_keyword` (line 292) and to `self.retrieval_service.search_user` (line 305). Do **not** pass it to `search_course` (lines 282, 295), because a course already belongs to one semester. Call sites at lines 447 and 498: pass `scope_semester_id`.
   - `_match_course_by_keyword` (line 82): add `semester_id: UUID | None = None`. When it is not `None`, add `Course.semester_id == semester_id` to the query at line 90. Keep `Course.user_id == user_id`.
   - Sticky course (`_get_sticky_course_id`, line 61; used at 327-337): no change needed. It only wins if the sticky course is in `course_stats`, which now only contains in-semester courses.
   - `_build_history_messages` (line 408): **no change in this spec.** See the new open question **Q13** (section 13). History from a prior semester can still bias answers.
   - **A21 fix:** in `ask_stream`'s task branch, the empty-tasks `answer` event (lines 476-481) changes `"course_id": course_id` to `"course_id": str(course_id) if course_id else None`. This is the exact pattern the `sources` event three lines below already uses (line 484). Change nothing else in that event. Do not change the non-stream `ask` return (lines 427-431). It goes through the Pydantic `AskResponse` model, which serializes UUIDs.
4. `backend/app/services/retrieval.py` `search_user` (line 56): add `semester_id: UUID | None = None`. When it is not `None`, add `Course.semester_id == semester_id` alongside the existing `Course.user_id == user_id` filter (line 79). Do not change `search_course`.

**Business rule (Q5):** courses with `semester_id IS NULL` are excluded when a semester scope is applied. That matches the dashboard and planner behaviour. This includes courses orphaned by a semester deletion (A22).

**Security:**
- Each change adds one more AND filter to a query already scoped by `Course.user_id`.
- Do not remove or reorder the user filter.
- Use `semester_id` only to narrow results. Do not trust it for anything else.

**Validation (no pytest suite exists; do not add one to the repo):**

Write throwaway scripts in the session scratchpad, not in the repo. Run them from `backend/` with `PYTHONPATH=. python <script>`.

*B1 request check (unchanged from round 2):*
- Build a client with `fastapi.testclient.TestClient(app)`, where `app` is `app.main.app`.
- Override `app.api.auth.get_current_user` and `app.db.dependencies.get_db` through `app.dependency_overrides`.
- **Preferred (dev Postgres running):** `get_db` yields a session bound to a connection inside an outer transaction that is rolled back at the end. Create a user; semester A with a course and an assignment due today; and an empty semester B. Assert:
  1. `GET /api/v1/assignments?start=<today>&end=<today>` returns the semester A assignment.
  2. `&semester_id=<B>` returns `[]`.
  3. `&semester_id=<A>` returns only the semester A assignment.
  4. `&semester_id=not-a-uuid` returns `422`.
  5. With `get_current_user` overridden to a second user, `&semester_id=<A>` returns `[]`.
- **Fallback (no database):** monkeypatch `app.api.v1.assignments.query_assignments_in_range` with a fake that filters an in-memory list by the `semester_id` kwarg, and assert the threading. Report that this proves only route threading.

*B2 checks:*
- **Route threading:**
  - With `TestClient`, monkeypatch `app.api.v1.assistant.RAGService` with a fake whose `ask` / `ask_stream` record their kwargs and return or yield a minimal valid result.
  - Assert that `POST /api/v1/assistant/ask` and `/ask/stream` with `{"question": "x", "semester_id": "<uuid>"}` pass that exact UUID.
  - Assert that omitting it passes `None`.
  - Assert that `"semester_id": "not-a-uuid"` returns `422`.
  - `get_db` can use the rolled-back transaction from above. The conversation row is created and then rolled back.
- **Service filtering (dev Postgres):** in the same rolled-back transaction, seed user U with semester A (course CA, one upcoming assignment, one material with one `DocumentChunk`) and semester B (course CB, the same). Then:
  1. `RAGService()._build_task_context(db, U.id, None, semester_id=A)` mentions CA's assignment and not CB's. With `semester_id=None` it mentions both.
  2. `RAGService()._match_course_by_keyword(db, U.id, "<CB code> question", semester_id=A)` returns `None`. With `semester_id=B` it returns CB.
  3. `search_user`:
     - Monkeypatch the service's `embedding_service.embed_query` to return a fixed vector of the dimension declared on `DocumentChunk.embedding` (`backend/app/models/document_chunk.py:38`), and seed both chunks with that same vector.
     - `RetrievalService().search_user(db, U.id, "q", semester_id=A)` returns only CA's chunk.
     - Without `semester_id` it returns both.
     - For a second user with `semester_id=A` it returns `[]`.
  4. Call `ask(...)` with both `course_id=CB` and `semester_id=A`. Use a monkeypatched `_build_task_context` / `_build_context` that records its args, and assert that the `semester_id` reaching them is `None`.
  - `RAGService.__init__` may construct an Ollama-backed generation service. Constructing it must not need the network. If it does, report that, and call the methods on an instance built with `RAGService.__new__(RAGService)` plus the attributes the method uses.
- **A21 regression (stream, pinned course, no tasks):**
  - With `TestClient` and the rolled-back DB, create course CA for user U with no assignments.
  - Monkeypatch `RAGService._detect_task_query` to return `True` and `RAGService._build_task_context` to return `None`, so no Ollama call is made.
  - `POST /api/v1/assistant/ask/stream` with `{"question": "what's due", "course_id": "<CA>", "semester_id": "<B>"}`.
  - Parse each NDJSON line and assert:
    - (a) no line has `"type": "error"`;
    - (b) one line has `"type": "answer"` with `"course_id": "<CA as string>"`;
    - (c) after the response, the conversation has 2 new messages (the turn was recorded).
  - Run it **before** the fix as well, and report that it failed with "Object of type UUID is not JSON serializable".
- Report which variants ran and paste the output.

Supplementary quick check (not sufficient on its own):
- `PYTHONPATH=. python -c "import app.main"` imports cleanly.

**Lint:**
- Run `ruff check app/api/v1/assignments.py app/api/v1/assistant.py app/services/rag.py app/services/retrieval.py app/schemas/rag.py` **before and after** the change.
- `assignments.py` already has about 45 pre-existing ruff errors.
- The requirement is **no new** diagnostics. Compare the two outputs and report the diff.

## 6. Frontend Implementation

**Required: Yes**

**Stale-response rule (applies to every fetch in tasks 1, 3, 6 and 7):**
- Apply a response to state only if the semester (and token) it was requested for is still the current one.
- For effects, use the existing `isCancelled` cleanup pattern.
- For reloads triggered outside an effect (after marking an item complete):
  - Capture the requested `semesterId` and compare it with the latest value before calling `setState`. Keep the latest value in a `useRef` that stays in sync with the prop or state.
  - The reload must also **read the semester to request from that ref**, not from a render-time closure (see the race note below).
- Drop stale responses silently.

**Known race limitation (F1/A3, R4-8). The implementing agent must verify this explicitly.**
- A request counter alone only stops a *late* response from being applied. It does not stop a *newer request for the wrong semester*. Codex traced this sequence:
  1. A completion handler is created while semester A is selected. Its closure, `onDataChanged={() => loadDashboardData({ silent: true })}` (`dashboard/page.js:481,535`) or `AiPlannerCard`'s `load()` (`ai-planner-card.js:13-18,28`), captured A.
  2. The user switches to B, which starts request #N for B.
  3. The completion resolves, and the stale closure starts request #N+1 **for A**.
  4. #N+1 is now the newest, so the counter guard lets A's data "win" while B is selected.
- Required mitigation:
  - (a) The reload paths (`loadDashboardData` silent reloads, `AiPlannerCard.handleComplete`'s reload, and `PlannerPanel.finishCompletion`'s reload) read the semester to request from the latest-semester ref at **call time**, not from the closure.
  - (b) Every response check compares **both** the request counter and `requestedSemesterId === latestSemesterRef.current`.
  - (c) The semester-switch path (the effect that reacts to a `selectedSemesterId` / `semesterId` change) bumps the **same** counter the reload checks.
- Residual risk: a ref updated in an effect is assigned after the render commits. A completion handler that runs in the window between `setSelectedSemesterId(B)` and that effect could still read A. Update the ref in the same handler that changes the selection where possible (for example, in `handleToggleFavorite` and the `SemesterHeading` `onChange`). Otherwise document the remaining window.
- The agent must trace this ordering in their report. A throttled-network manual check is required (section 10, step 6, F1/F2 bullet). The agent must not just assert that the race is fixed.

### Q1 + Q8: shared effective semester (do these first)

**Decision: compute the default once, centrally, in `FavoriteSemesterProvider`.**
- The provider is already mounted once at the root (`layout.js:54`). Every page already reads from it (`useFavoriteSemester`), and it already calls `getCurrentUser`.
- Adding the semester list, the status and the derived `effectiveSemesterId` there means the topbar, dashboard, courses page, `CourseSelect` and assistant all read one value and cannot diverge.
- Recomputing per page was rejected: it would mean four copies of the predicate and four separate `fetchSemesters` calls.

**Q1-2 (helper, with the Q12 fix).** In `frontend/src/components/providers/favorite-semester-provider.jsx`, export:
```js
export function findCurrentSemester(semesters, now = new Date()) {
  // Compare whole calendar days so the semester's last day still counts as current.
  const todayKey = formatDateKey(now);
  return semesters.find((semester) => {
    if (!semester.start_date || !semester.end_date) return false;
    return semester.start_date.slice(0, 10) <= todayKey && todayKey <= semester.end_date.slice(0, 10);
  }) ?? null;
}
```
- Import `formatDateKey` from `@/lib/date-helpers`. `YYYY-MM-DD` strings compare correctly as plain strings.
- The start check is unchanged in effect: the old `now >= midnight(start)` was already inclusive. **The end check is the fix (Q12):** the old `now <= midnight(end_date)` excluded the entire last day (`date-helpers.js:11-19` builds `new Date(y, m-1, d, 0, 0)`).
- `.slice(0, 10)` tolerates a datetime string. Verify the actual `SemesterResponse` date format during implementation and report it.
- If several semesters overlap today, the first in `fetchSemesters` order wins, as it does today. Do not add nearest-semester or any other tie-breaking.

**Q1-1 + Q8-1 (provider).** In the same file.

*State:*
- `favoriteSemesterId`: existing, initial value `null`.
- `semesters`: new, initial value `[]`.
- `semesterScopeStatus`: new, one of `"loading" | "ready" | "error"`. The initial value is `"loading"`.
- Refs: `loadedTokenRef` (`useRef(undefined)`), `sessionGenRef` (`useRef(0)`), `loadGenRef` (`useRef(0)`), `favoriteGenRef` (`useRef(0)`).

*Why three counters instead of one (R4-3):* a single counter bumped by both loads and favorite mutations would make an in-flight initial load drop its `semesters` result when the user clicks the switcher. That would leave the status stuck at `"loading"`. Each counter guards exactly one kind of stale write:

| Counter | Bumped when | Checked by |
|---|---|---|
| `sessionGenRef` | Every token change (login, logout, user switch, 401 removal), detected as described below | Load results and favorite mutation results |
| `loadGenRef` | Every load start (initial or refresh) | Load results: only the latest load applies |
| `favoriteGenRef` | Every `setFavoriteSemester` call | Mutation results: only the latest mutation applies. A load that started before a mutation must not overwrite `favoriteSemesterId` with the server's older value |

Do not compare token strings to detect staleness. A token string could in principle reappear. `loadedTokenRef` is used **only** to detect that the token changed on navigation.

*`runLoad({ keepKnownGood })`:* an internal function, also exposed as `refreshSemesterScope = () => runLoad({ keepKnownGood: true })`.
1. Read `token = localStorage.getItem("access_token")`.
2. Capture the generations: `const loadGen = ++loadGenRef.current`, `const sessionGen = sessionGenRef.current`, `const favGenAtStart = favoriteGenRef.current`.
3. If there is no token: set `favoriteSemesterId` to `null`, `semesters` to `[]`, and `semesterScopeStatus` to `"ready"` (positively logged out; nothing to scope), then return.
4. If `!keepKnownGood`, set `semesterScopeStatus` to `"loading"`.
5. Run `Promise.allSettled([getCurrentUser(token), fetchSemesters(token)])`.
6. On settle, if `loadGen !== loadGenRef.current || sessionGen !== sessionGenRef.current`, return without touching state.
7. If **both** calls fulfilled:
   - `setSemesters(semestersResult)`.
   - If `favoriteGenRef.current === favGenAtStart`, also call `setFavoriteSemesterId(user?.favorite_semester_id ?? null)`.
   - `setSemesterScopeStatus("ready")`.
8. If **either** call rejected: **do not** set `favoriteSemesterId` to `null` or `semesters` to `[]`.
   - If there is known-good state for this session (the status was already `"ready"` in this session, so this was a refresh), keep the existing values and leave the status `"ready"`. The data is stale but known-good.
   - Otherwise, set `semesterScopeStatus` to `"error"`.
   - Both calls are needed: without the user you cannot know the favorite, and without the semesters you cannot compute the current semester. Partial success is treated as failure.
   - Track "was ready in this session" with a ref (for example, `readySessionGenRef.current === sessionGen`). Do not read the state value inside the async callback, because it would be stale.

*Load effect (replaces the mount-only effect at lines 14-31):*
- Dependency: `usePathname()` from `next/navigation`, with deps `[pathname]`.
- Read `token = localStorage.getItem("access_token")`.
- If `token !== loadedTokenRef.current`, this is a session change:
  - Set `loadedTokenRef.current = token` and `++sessionGenRef.current`.
  - Reset `favoriteSemesterId` to `null` and `semesters` to `[]`, so a previous user's data is cleared from memory.
  - Call `runLoad({ keepKnownGood: false })`.
- Else if `semesterScopeStatus === "error"`, **retry**: `runLoad({ keepKnownGood: false })`. This is the automatic retry trigger: the next navigation retries a failed load. Read the status through a ref mirror, or add it to the deps and keep the early-return logic correct. The effect must not loop when the retry fails again: a failed retry sets `"error"`, which does not change `pathname`.
- Otherwise do nothing. Ordinary navigation does not refetch.
- Do **not** use an effect-cleanup `isCancelled` flag here. The generation checks replace it. A pathname change during a fetch would cancel it, while the next effect run returns early for the same token, leaving the provider stuck.
- **Why this trigger:** each of these is followed by a client-side route change, which changes `pathname` in the root-layout provider:
  - Login sets the token at `frontend/src/app/page.js:54`, then calls `router.push("/dashboard")` (line 55).
  - The magic link sets it at `frontend/src/app/auth/magic-callback/page.js:13`, then calls `router.replace("/dashboard")` (line 14).
  - Logout removes it at `frontend/src/components/navigation/app-dock.js:99` (also at `account/page.js:182`), then calls `router.push("/")`.
  - No edits to the login, magic-callback or logout code are needed. `storage` events do not fire in the same tab, so they are not used.

*`setFavoriteSemester` (lines 33-43), rewritten with guards:*
- At call start: `const sessionGen = sessionGenRef.current; const favGen = ++favoriteGenRef.current;`.
- After `await updateProfile(...)` resolves, apply `setFavoriteSemesterId(updated.favorite_semester_id ?? null)` **only if** `sessionGen === sessionGenRef.current && favGen === favoriteGenRef.current`.
- On failure, keep the existing silent behaviour (the star does not update). Never apply a failure from a stale generation either.
- This stops two problems: a PATCH from a previous session overwriting the next session's favorite, and an out-of-order response to a rapid double-switch overwriting the user's final choice.
- Keep the early return when there is no token.

*Derived value (R4-11, deleted semester):*
- Compute this with `useMemo` on `[favoriteSemesterId, semesters]`:
  ```js
  const favoriteIsListed = favoriteSemesterId != null && semesters.some((s) => s.id === favoriteSemesterId);
  const effectiveSemesterId = favoriteIsListed ? favoriteSemesterId : (findCurrentSemester(semesters)?.id ?? null);
  ```
- Treat a favorite that is not in the loaded list (for example, a semester that was just deleted, where the server already set the favorite to NULL) as "no favorite".
- Consumers must only trust `effectiveSemesterId` when `semesterScopeStatus === "ready"`.

*Context value:*
- `{ favoriteSemesterId, setFavoriteSemester, semesters, effectiveSemesterId, semesterScopeStatus, refreshSemesterScope }`.
- Update the `createContext` default (lines 6-9) with the same keys: `semesters: []`, `effectiveSemesterId: null`, `semesterScopeStatus: "loading"`, `refreshSemesterScope: () => {}`.

*The last-resort unscoped fallback (the only one):* this applies only when `semesterScopeStatus === "ready"`, there is no listed favorite, **and** no semester's date range contains today. Then `effectiveSemesterId` is `null`, and call sites keep today's unscoped (all-semesters) behaviour.
- When the status is `"loading"` or `"error"`, call sites **must not issue** semester-scopable requests (see each task below).
- **A fetch failure never produces the unscoped fallback.**

**Q8-2 (topbar).** `frontend/src/components/navigation/topbar.js`:
- Remove the component's own mount-only `fetchSemesters` effect (lines 50-62) and its `semesters` state (line 29). Read `semesters` and `effectiveSemesterId` from `useFavoriteSemester()` (line 28) instead. Remove the now-unused `fetchSemesters` import (line 15).
- Line 69: find the displayed semester by `effectiveSemesterId`, not `favoriteSemesterId`. With no favorite, the switcher then shows the date-derived semester rather than "Select semester".
- While `semesterScopeStatus === "error"` and the list is empty, the label falls through to the existing "Select semester". No new UI.
- `onSelect={() => setFavoriteSemester(semester.id)}` (line 118) stays.
- Preserve every pre-existing uncommitted edit in this file.

### F1: planner scoping (must fix)

1. `frontend/src/components/dashboard/ai-planner-card.js`
   - Add a `semesterId` prop.
   - Call `fetchTodayPlan(token, semesterId)`.
   - Change the effect deps to `[token, semesterId]`.
   - Guard the initial fetch effect with `isCancelled` cleanup.
   - Guard the `handleComplete` reload (currently `load()` at line 28) under the race rule above: it reads the latest semester from a ref, and its result is applied only if that is still the current semester. The reload must still work when the semester has not changed.
   - Gating: `AiPlannerCard` is rendered only inside `StandardDashboard`, which the dashboard renders only after `dashboardData` exists (`dashboard/page.js:441-443`). With the Q1-3 gate, `dashboardData` only exists after scope resolution. The card is therefore implicitly gated and needs no extra prop.
2. `frontend/src/components/dashboard/standard-dashboard.js`
   - Accept a `semesterId` prop and pass it to `<AiPlannerCard semesterId={semesterId} ... />` (line 254).
3. `frontend/src/components/planner/planner-panel.js`
   - Add `semesterId` and **`scopeReady`** props (R4-7).
   - Call `fetchTodayPlan(activeToken, semesterId)`.
   - Fetch effect (lines 48-52): return early when `!open || !token || !scopeReady`, with deps `[open, token, semesterId, scopeReady]`. Opening the panel (for example, from the action wheel, `dashboard/page.js:147`) before the scope is resolved shows the existing loading state and fires no request. The fetch runs as soon as `scopeReady` turns true while the panel is open.
   - Guard the fetch with `isCancelled` cleanup, including the `setIsLoading` / `setError` updates.
   - Guard the `finishCompletion` reload (line 68) under the race rule.
4. `frontend/src/app/dashboard/page.js`
   - Pass `semesterId={selectedSemesterId ?? null}` to `StandardDashboard` (line 467).
   - Pass `semesterId={selectedSemesterId ?? null}` and `scopeReady={selectedSemesterId !== undefined}` to **all four** `<PlannerPanel>` render sites (lines 417, 435, 484, 554).
   - The post-completion reload path (`onDataChanged`, lines 481 and 535) is covered by task 7 and the race rule.

### F2: "Due today" and day schedule scoping — unchanged

5. `frontend/src/lib/assignments-api.js` `fetchAssignmentsInRange` (line 56)
   - Extend the options object to `{ includeCompleted = false, semesterId } = {}`.
   - Add `semester_id` to the `URLSearchParams` only when `semesterId` is truthy.
   - Existing callers (the calendar page, `calendar/page.js:102`) must keep working unchanged.
6. `frontend/src/app/dashboard/page.js`, the "today assignments" effect (lines 197-214)
   - Pass `{ includeCompleted: true, semesterId: selectedSemesterId }`.
   - Change the deps to `[token, selectedSemesterId]`, and add the Q1-3 gate.
   - Keep the existing `isCancelled` cleanup.
   - **Clear on switch:** reset `todayAssignments` to `[]` before fetching. On failure it stays empty.

### A3: dashboard load race

7. `frontend/src/app/dashboard/page.js`, `loadDashboardData` (lines 102-122) and its callers
   - Add a stale-response guard: a request counter **plus** a latest-semester ref, per the race rule above. Capture both at call start, read the semester to request from the ref, and skip `setDashboardData`, `setError` and the `setIsLoading(false)` in `finally` if a newer call has started or the semester changed.
   - Keep the existing 401/403 redirect behaviour.
   - Do not change what is fetched, only whether a response is applied. (Q1-3 adds a gate on *when* the effect fires; that is a separate task.)

### Q1-3: dashboard uses the effective semester (R4-6: unresolved vs. intentional "All Semesters")

8. `frontend/src/app/dashboard/page.js`
   - **Selection state:** change `useState(null)` (line 43) to `useState(undefined)`. The three values now mean:
     - `undefined`: "not resolved yet; issue no data request".
     - `null`: "intentionally all semesters". Only the provider's positive last-resort result or the user's explicit "All Semesters" pick (`semester-heading.js:123`, `onChange(null)`) can produce it.
     - A UUID: "scoped to that semester".
   - Line 53: also read `effectiveSemesterId`, `semesterScopeStatus`, `semesters` and `refreshSemesterScope` from `useFavoriteSemester()`.
   - **Sync effect** (lines 124-129) becomes:
     ```js
     if (semesterScopeStatus === "ready") setSelectedSemesterId(effectiveSemesterId);
     ```
     - Use deps `[semesterScopeStatus, effectiveSemesterId]`, and keep the existing eslint-disable comment.
     - Unlike today, this also syncs `null`. That is safe because `"ready"` means the `null` is a positive last-resort result, not a failure.
     - The user's local "All Semesters" or `SemesterHeading` choice (line 499) stays in place until the effective semester changes elsewhere (for example, the topbar switcher), which matches today's override behaviour.
   - **Gate both data effects**, the dashboard load effect (lines 131-135) and the today-assignments effect (task 6), on `selectedSemesterId !== undefined` (one-line comment: "undefined = scope not resolved yet"). Add the existing `token` / `userLoaded` conditions too.
     - This gate never freezes: once the provider is `"ready"`, the sync effect always assigns a non-`undefined` value, and an explicit user pick always assigns one.
     - It also never fires before resolution, because nothing assigns `selectedSemesterId` before then.
     - The old `effectiveSemesterId != null && selectedSemesterId == null` condition is removed.
   - **Scope error:**
     - When `semesterScopeStatus === "error"` and `selectedSemesterId === undefined`, set the existing `error` state to "Couldn't load your semesters."
     - Render a shadcn `Button` labelled "Retry" next to the existing error text (lines 423-439) that calls `refreshSemesterScope()` and clears the error.
     - This is the explicit retry trigger. Navigation also retries (Q8-1).
     - Keep the existing `isLoading` skeleton until then. Do not fall back to an unscoped fetch.
   - **Single semester list (Q11):**
     - Remove the page's own `fetchSemesters` effect (lines 152-168), its `semesters` state (line 44) and the now-unused `fetchSemesters` import (line 8). Use the provider's `semesters`.
     - Replace the `SemesterHeading` `onSemesterUpdated` handler (lines 500-504), which currently does a local `setSemesters`, with `() => refreshSemesterScope()`.
   - **`activeSemester`** (lines 446-451) becomes:
     ```js
     const activeSemester = selectedSemesterId ? semesters.find((s) => s.id === selectedSemesterId) : null;
     ```
     - Do **not** keep a date-based fallback for `null`. With Q1-3, `null` now means "All Semesters" (chosen or last-resort), and naming the date-derived semester over all-semesters data is exactly the A2 mismatch.
     - In the last-resort case `findCurrentSemester` would return `null` anyway, so the only behaviour change is the explicit "All Semesters" pick, which no longer shows a single semester's progress or name.
     - `parseWallClockDate` may become unused in this file. Remove the import only if lint reports it unused.
   - `handleToggleFavorite` (lines 239-242) is unchanged apart from the race-rule ref update.
   - With no favorite and a date-matching semester, the header, pulse banner, `SemesterProgress` and all data now name and show that same semester.
   - **Assumption:** the dashboard page unmounts across a session change (login and logout both navigate away from `/dashboard`), so its local `selectedSemesterId` starts at `undefined` for each session. If an implementing agent finds a path where the token changes while the dashboard stays mounted, reset `selectedSemesterId` to `undefined` when `semesterScopeStatus` goes to `"loading"`, and report it.

### Q1-4: courses page

9. `frontend/src/app/courses/page.js`
   - Line 36: read `effectiveSemesterId`, `semesterScopeStatus` and `semesters` from `useFavoriteSemester()`.
   - Line 37: `const selectedSemesterId = effectiveSemesterId;`.
   - While `semesterScopeStatus !== "ready"`, treat the page as loading. Fold it into the existing `isLoading` render, so the full unscoped course list is never shown while the scope is unknown. When the status is `"error"`, show the existing `error` text "Couldn't load your semesters."
   - **Single semester list (Q11):** remove the page's own `fetchSemesters` effect (lines 81-92), its `semesters` state (line 39) and the unused import (line 7). `activeSemester` (line 164) reads the provider's `semesters`.
   - Nothing else in this file changes.

### Q6: CourseSelect prefers the effective semester

10. `frontend/src/components/courses/course-select.js`
    - Read `effectiveSemesterId` and `semesterScopeStatus` from `useFavoriteSemester()`.
    - Change the auto-select effect (lines 37-41) only:
      - Add `semesterScopeStatus !== "ready"` to the early-return condition, so it does not pick before the scope is known. On `"error"` nothing is auto-selected, and the user picks manually.
      - Pick `courses.find((course) => course.semester_id === effectiveSemesterId)` when `effectiveSemesterId` is set. Otherwise, or if no course matches, fall back to `courses[0]` (current behaviour; see Q6c).
      - Add `effectiveSemesterId` and `semesterScopeStatus` to the deps. Keep `hasAutoSelected` and the `value` short-circuit, so a deep-linked `?courseId=` (`grade-calculator/page.js:74`) still wins.
    - Do not change the fetched list, the `Select` markup, `allowNone` or any caller.

### Q5: assistant passes the effective semester

11. `frontend/src/lib/assistant-api.js` `askQuestionStream` (lines 1-25): add `semesterId = null` to the options object, and add `semester_id: semesterId` to the JSON body next to `course_id` (line 22).
12. `frontend/src/app/assistant/page.js` `handleSendMessage` (lines 124-194):
    - Read `effectiveSemesterId`, `semesterScopeStatus` and `refreshSemesterScope` from `useFavoriteSemester()`.
    - Next to the existing `isGenerating` guard (line 126):
      - If the status is `"loading"`, return without sending.
      - If it is `"error"`, call `refreshSemesterScope()` and return without sending. Trying to send acts as the retry trigger, and the user can send again once it succeeds.
      - Never send unscoped because of a failed load.
    - Pass `semesterId: effectiveSemesterId` to `askQuestionStream` (line 167). Keep `courseId` as is; the backend ignores `semester_id` when `courseId` is set.
    - Do not change the course dropdown, the conversation list or conversation loading. There is no new UI. The page has no error state today; Q13 may revisit this.

### Q11: refresh the shared list after semester create/edit/delete (minimal)

13. Call `refreshSemesterScope()` from `useFavoriteSemester()` after each successful semester mutation, before any navigation:
    - `frontend/src/app/account/page.js` `handleDeleteSemester` (lines 276-294): after `await deleteSemester(...)` succeeds (line 283). The page keeps its own `semesters` list for its management UI (lines 143-150, 285). That local list is not the scoping source.
    - `frontend/src/app/semesters/new/page.js`: after `updateSemester` (line 90), after `createSemester` (line 97), and after `updateSemester` in `handleStepClick` (line 128).
    - `SemesterHeading` edit: covered by task 8 (`onSemesterUpdated` now calls `refreshSemesterScope()`). Do not modify `semester-heading.js`.
    - The refresh uses `keepKnownGood: true`, so a failed refresh keeps the previous scope rather than going unscoped.

### Q9: course-setup wizard verifies the resumed draft (R4-4, R4-5)

14. `frontend/src/lib/courses-api.js` `fetchCourse` (lines 25-49) only:
    - Before throwing (lines 42-46), attach `error.status = response.status`, exactly as `fetchCourses` does (lines 16-19). Keep the message text unchanged.
    - Network failures keep rejecting with no `status`.
    - This is the only way the wizard can tell a 404 apart from a transient failure. Verified: today the two are indistinguishable except by parsing the message string.
    - Other callers of `fetchCourse` are unaffected: they gain a property and lose nothing.
15. `frontend/src/app/semesters/[semesterId]/courses/new/page.js`:
    - **No unvalidated draft id.** Change `useState(resumeCourseId || null)` (line 115) to `useState(null)`. `draftCourseId` is set **only** after validation passes. Save and Cancel act only on `draftCourseId`, so they can never act on an unvalidated course.
    - **Key validation on the `courseId`.**
      - Replace `hasResumedRef` (line 105) with `validatedCourseIdRef = useRef(null)`.
      - The resume effect (lines 139-195) returns early when `!resumeCourseId || !token || validatedCourseIdRef.current === resumeCourseId`. Otherwise it sets `validatedCourseIdRef.current = resumeCourseId` and validates.
      - If the URL's `courseId` changes while the page is mounted, this re-validates.
      - Add a `resumeAttempt` counter state to the deps, so that Retry can re-run the effect: Retry resets the ref and increments the counter.
      - When `resumeCourseId` changes, also clear `draftCourseId` to `null` before validating.
    - **Validation.** Wrap only the `fetchCourse` call and the checks in their own `try`. A course is a **valid resumable draft** only if both of these hold:
      - `course.semester_id === semesterId` (`semesterId` from `useParams()`, line 96), **and**
      - `course.code === "TBD"` (the draft marker; see section 2.1).
    - **Outcome A: confirmed not a valid draft.** This applies when `fetchCourse` throws with `err.status === 404`, or the course loads but fails either check. Mirror the backend's not-found convention:
      - Leave `setDraftCourseId` unset, so it stays `null`.
      - `setError("Course not found")`.
      - `setStep("upload")`, so the user starts a fresh draft in the URL's semester.
      - `router.replace(`/semesters/${semesterId}/courses/new`)` to drop the bad `courseId` from the URL.
      - Do not fetch materials, metadata or the syllabus file for that course.
    - **Outcome B: transient failure.** This applies when `fetchCourse` throws with any other status, or with no status (a network error, 5xx, 401/403 and so on):
      - `setError("Couldn't load your draft. Check your connection and try again.")`.
      - Show a "Retry" `Button` (shadcn) next to the existing `FieldError`. It resets `validatedCourseIdRef.current` to `null` and increments `resumeAttempt`.
      - **Do not** strip the `courseId` from the URL. It stays the source of truth for the in-progress draft, and dropping it could abandon a real draft because of a network blip.
      - `draftCourseId` stays `null` (unvalidated). As a result:
        - **Cancel** (`handleCancel`, line 290 already checks `if (draftCourseId)`) only navigates away. The draft survives on the server and can be resumed from the hub's "Continue setup".
        - **Save** must not call `updateCourse(null, ...)`. Add an early return in `handleSave` (line 312) when `!draftCourseId`, with `setError("Your draft hasn't loaded yet. Retry first.")`.
      - Step: `setStep("review")` (today's error step), so Retry and Cancel are reachable. Do not move to `"upload"`: it would invite the user to create a duplicate draft.
    - **Outcome C: valid draft.** Call `setDraftCourseId(resumeCourseId)`, then continue with the existing logic (`setForm`, materials, metadata, file) unchanged. Failures **after** validation keep today's behaviour (the error plus the `review` step with the valid draft).
    - `handleStepClick` (line 304) forwards `draftCourseId` to `/semesters/new`. Change it to forward `draftCourseId ?? resumeCourseId`, so a transient-failure state does not lose the param on the round trip. The id is re-validated when it comes back.
    - `frontend/src/app/semesters/new/page.js` only forwards `courseId` (lines 37, 66). Its Q9 behaviour is unchanged; it is edited only for task 13.
    - No backend change: the frontend uses the existing `CourseResponse.semester_id` and `CourseResponse.code`, and the existing 404.

**Do not change:**
- `calendar/page.js` (Q2)
- `today-classes-card.js` and `courseMeetingsByDay` (Q3)
- `planner-api.js` (it already supports `semesterId`)
- `conversations-api.js`
- Login, magic-callback and logout code (`app/page.js`, `auth/magic-callback/page.js`, `app-dock.js`)
- `semester-heading.js` and `semester-select.js` (they keep their own lists; see Q11 in section 13)
- `create-assignment-dialog.js`, `upload-course-material-dialog.js`, `create-event-dialog.js`, `edit-event-dialog.js`
- Empty-state copy

**UX:**
- In a semester with no work, the AI planner shows "Nothing on your plan yet." and the "Due today" tile shows `00` / "All clear".
- With no favorite, the topbar shows the date-derived semester's name.
- While the scope is loading, pages show their existing loading states. If loading fails, the dashboard and courses page show "Couldn't load your semesters." (the dashboard adds a Retry button), and the assistant does not send.
- In Q9, a confirmed mismatch shows "Course not found" on the upload step. A transient failure shows a retryable error on the review step.
- The only new UI elements are two shadcn `Button` instances (dashboard Retry, wizard Retry). There are no new components.

**Accessibility:** the two Retry buttons are real `<button>` elements with visible text labels, so keyboard and screen-reader access come for free. There are no other markup changes beyond the topbar label text.

**Validation:**
- Run `cd frontend && npm run lint` **before and after**.
  - Lint already fails on unrelated lines (for example, `dashboard/page.js:133` `react-hooks/set-state-in-effect`, and `kanban-columns-provider.jsx`).
  - Requirement: **no new** diagnostics on touched lines. Compare the two outputs and report the diff.
- `npm run build` must succeed, or fail identically before and after for unrelated reasons. Report both.
- **Provider self-check (required, since there is no frontend test runner):**
  - Write a throwaway Node script in the session scratchpad, not in the repo, that exercises `findCurrentSemester`.
  - Copy the function body, or import it if ESM resolution allows. Assert these cases:
    - (a) `now` on `end_date`, at 00:00 and at 23:59, counts as current.
    - (b) the day after `end_date` does not.
    - (c) `start_date` at 00:00 does.
    - (d) the day before `start_date` does not.
    - (e) a semester with missing dates never matches.
  - Paste the output.
  - For the generation guards, record the manual checks from section 10 (Q8, R4-2, R4-3).

## 7. Database Changes

None. `Course.semester_id` already exists, so no migration is needed. Scoping conversations would need one (Q10/Q13), but that is out of scope.

## 8. Infrastructure Changes

None. There are no dependency, environment variable, Docker or CI changes.

## 9. File Ownership

| File | Owner | Tasks |
|---|---|---|
| `backend/app/api/v1/assignments.py` (`get_all_assignments` only) | backend | B1 |
| `backend/app/schemas/rag.py` (`AskRequest` only) | backend | B2 |
| `backend/app/api/v1/assistant.py` (`ask`, `ask_stream` call sites only) | backend | B2 |
| `backend/app/services/rag.py` | backend | B2 (including the A21 fix) |
| `backend/app/services/retrieval.py` (`search_user` only) | backend | B2 |
| `frontend/src/components/providers/favorite-semester-provider.jsx` | frontend | Q1-1, Q1-2, Q8-1, Q12 |
| `frontend/src/components/navigation/topbar.js` | frontend (pre-existing uncommitted edits; preserve) | Q8-2 |
| `frontend/src/app/dashboard/page.js` | frontend (pre-existing uncommitted edits; preserve) | F1, F2, A3, Q1-3, Q11 |
| `frontend/src/components/dashboard/standard-dashboard.js` | frontend (pre-existing uncommitted edits; preserve) | F1 |
| `frontend/src/components/dashboard/ai-planner-card.js` | frontend | F1 |
| `frontend/src/components/planner/planner-panel.js` | frontend | F1 |
| `frontend/src/lib/assignments-api.js` (`fetchAssignmentsInRange` only) | frontend | F2 |
| `frontend/src/app/courses/page.js` (lines 7, 36-39, 81-92, loading/error render only) | frontend | Q1-4, Q11 |
| `frontend/src/components/courses/course-select.js` (auto-select effect only) | frontend | Q6 |
| `frontend/src/lib/assistant-api.js` (`askQuestionStream` only) | frontend | Q5 |
| `frontend/src/app/assistant/page.js` (`handleSendMessage` only) | frontend | Q5 |
| `frontend/src/app/account/page.js` (`handleDeleteSemester` + hook read only) | frontend | Q11 |
| `frontend/src/app/semesters/new/page.js` (submit / `handleStepClick` success paths + hook read only) | frontend | Q11 |
| `frontend/src/lib/courses-api.js` (`fetchCourse` only) | frontend | Q9 |
| `frontend/src/app/semesters/[semesterId]/courses/new/page.js` (resume effect, `draftCourseId` init, `handleSave` guard, `handleStepClick`, Retry button) | frontend | Q9 |
| `docs/features/semester-scoping-audit.md` | planner (read-only for dev agents) | — |

No file is shared between agents. Validation scripts live in the session scratchpad and are not committed.

## 10. Integration Plan

1. The backend and frontend agents run in parallel against section 4.
2. The backend reports the B1 and B2 validation output (section 5), including the A21 before/after run and which variants ran.
3. The frontend reports lint/build before and after, plus the `findCurrentSemester` self-check output.
4. Merge backend, then frontend.
5. **Contract check:** `fetchAssignmentsInRange` sends `semester_id` as a query param, and `askQuestionStream` sends `semester_id` in the JSON body. Both names match section 4 exactly.
6. **Manual integration test** on the dev stack (`scripts/dev-up.sh`). Set up a user with two semesters:
   - Semester A: its date range includes today, and it has assignments due today and overdue, plus an embedded syllabus.
   - Semester B: empty, and not current.

   Then check each of the following:
   - **F1/F2:**
     - Select B in the topbar. The dashboard, AI planner card, "Due today" and the Planner panel are all empty.
     - Select A. All of them show A's data without a reload.
     - Switch quickly from A to B on a throttled network: no A data remains.
     - **Race (R4-8):** with A selected and the network throttled, mark a planner item complete, then switch to B immediately, before the reload returns. B's data must remain, with no A items. Repeat from the Planner panel and from the dashboard's `onDataChanged` path.
   - **A3/Q1:**
     - Hard-reload with a favorite set. The final data is the favorite's.
     - Clear the favorite (set `favorite_semester_id` to null through the profile `PATCH` or the DB). The topbar shows A's name, the dashboard data is A's, and the network tab shows **no** unscoped `GET /dashboard`, `GET /planner/today` or `GET /assignments` request.
   - **Q1 last resort:** with no favorite and dates such that no semester contains today, the dashboard shows all semesters (as it does today) and the topbar shows "Select semester".
   - **Q12:** set A's `end_date` to today. With no favorite, A is still the effective semester, all day.
   - **R4-6 ("All Semesters"):** in the original layout, pick "All Semesters". The dashboard fetches unscoped data, does not hang, and `SemesterProgress` is hidden. Pick A again: it is scoped.
   - **R4-2 (failed resolution):** in devtools, block `GET /api/v1/semesters` (or `/auth/me`), then hard-reload `/dashboard`.
     - The dashboard shows "Couldn't load your semesters." with Retry, and the network tab shows **no** `GET /dashboard`, `GET /planner/today` or `GET /assignments` request.
     - Open the Planner panel from the action wheel: no `GET /planner/today` request is made (R4-7).
     - Unblock and click Retry: scoped data loads. Repeat, but navigate to another page and back instead of clicking Retry.
     - On `/courses`, the full course list is never shown while the request is blocked.
     - On `/assistant`, sending does not issue `POST /ask/stream` while it is blocked.
   - **R4-2 (failed refresh keeps scope):** with A effective, block `/semesters` and edit a semester through `SemesterHeading`. The scope stays A and nothing goes unscoped.
   - **Q8:**
     - Log out, then log in as a different user without a reload. The topbar immediately lists the new user's semesters and the correct semester, and no data from the previous user or unscoped data is shown.
     - Repeat through the magic link.
   - **R4-3 (stale mutation):**
     - With the network throttled, click semester B in the topbar, then semester A quickly. The final favorite is A.
     - With the network throttled, click a semester, then log out and log in as another user before the PATCH returns. The new user's favorite is not overwritten in the UI.
   - **Q11:**
     - Create a new semester covering today (temporarily remove the favorite). After the wizard step, the topbar and dashboard use it without a reload.
     - Delete the current favorite semester on `/account`. The topbar and dashboard move to the date-derived semester (or the last resort) without a reload, and do not show an empty scoped dashboard for the deleted semester.
   - **Q6:**
     - Open the grade calculator with no `courseId`. The auto-selected course is in the effective semester.
     - With `?courseId=<a course in another semester>`, the deep link still wins.
   - **Q5:**
     - In the assistant with B effective, "what's due?" returns the empty-tasks answer, and a content question naming A's course returns no A sources.
     - With A effective, both work.
     - Pinning A's course while B is effective still answers from A.
     - **A21:** pin a course that has no assignments and ask "what's due?" through the streamed UI. You get the empty-tasks answer, not an error, and reopening the conversation shows the turn.
   - **Q9:**
     - Open `/semesters/<B>/courses/new?courseId=<a course in A>`. You see "Course not found" and the upload step, the URL drops `courseId`, and Cancel does **not** delete A's course.
     - Open `/semesters/<A>/courses/new?courseId=<a completed (non-TBD) course in A>`. The result is the same, and Cancel does not delete it.
     - A correct draft resume link still loads the draft.
     - With the backend stopped, open a correct draft resume link. You see the retryable error, the URL keeps `courseId`, Cancel navigates away without deleting, and Save shows "Your draft hasn't loaded yet." Restart the backend and click Retry: the draft loads.
7. **Risk tier: High.**
   - B1 and B2 add filters to queries scoped by `Course.user_id`, which meets the AGENTS.md High criterion.
   - Q8 changes auth-adjacent client state: clearing a previous user's favorite, and session-generation guards against cross-session writes.
   - Q9 guards a destructive action (`deleteCourse`).
   - Review runs `reviewer` + `codex-code-reviewer` + `codex-security-auditor` **in parallel**, followed by `reviewer` consolidation. An INCOMPLETE or ERROR result from `codex-security-auditor` leaves the security gate unresolved.

## 11. Testing Strategy

- **Backend request/service checks:** section 5 covers the B1 route check; the B2 route threading; `_build_task_context`, `_match_course_by_keyword` and `search_user`; course-pin precedence; and the A21 stream regression run before and after. There is no pytest suite; do not create one.
- **Frontend helper self-check:** the `findCurrentSemester` boundary cases (section 6, Validation), run as a throwaway script.
- **Lint (both):** a before/after baseline, with no new diagnostics on touched lines.
- **Build (frontend):** `npm run build`.
- **Manual end-to-end:** section 10 step 6, plus the original dashboard layout (`DayScheduleSidebar` shows only the effective semester's assignments due today).
- **Regression checks:**
  - The calendar page still shows every semester (Q2).
  - Today's classes is unchanged (Q3).
  - With a favorite set, behaviour equals the round-2 F1/F2/A3 behaviour.
  - Marking a planner item complete still refreshes the card, the panel and the dashboard when the semester has not changed.
  - The original-layout `SemesterHeading` local selection still re-scopes the dashboard, including "All Semesters".
  - The topbar semester switch still sets the favorite and re-scopes the dashboard.
  - The assistant still answers as before with a pinned course, and with no semesters at all (status `"ready"`, last resort).
  - Wizard: the fresh "Add a course", skip, upload and correct-resume flows are unchanged, and the step-1 round trip keeps `courseId`.
  - Semester create, edit and delete still work on their own pages.
- **Cross-user checks:**
  - B1 step 5 and the B2 `search_user` second-user step.
  - On the dev stack, `GET /api/v1/assignments?semester_id=<user 1's semester>` with user 2's token returns `[]`.
  - The Q8 and R4-3 manual steps confirm that no previous-user state survives a re-login and that no stale PATCH result is applied.

## 12. Acceptance Criteria

F1/F2/A3:
- [ ] With an empty semester selected, the AI daily planner card shows "Nothing on your plan yet." and no other-semester assignment.
- [ ] With an empty semester selected, the Planner side panel shows no other-semester items.
- [ ] With an empty semester selected, "Due today" shows `00`, and the original-layout day schedule sidebar lists no other-semester assignments.
- [ ] Switching the semester in the topbar re-fetches the AI planner card without a reload.
- [ ] After a switch, no previous-semester data remains in the AI planner card, Planner panel, "Due today", day schedule sidebar or dashboard cards. This holds when the new fetch fails, when the old fetch returns late, **and** when a post-completion reload started under the old semester completes after the switch (R4-8; the trace is included in the frontend report).
- [ ] On initial load with a favorite set, the dashboard never ends up showing the unscoped response.
- [ ] `GET /api/v1/assignments` without `semester_id` returns the same results as before. With it, it returns only matching assignments that belong to the current user (section 5 output).

Q1/Q12:
- [ ] With no favorite and a semester whose dates contain today, every dashboard fetch (`/dashboard`, `/planner/today`, `/assignments`) carries that semester's `semester_id`, and the header, pulse banner, topbar and data all refer to the same semester.
- [ ] The courses page filters to that semester and never shows the unscoped list while the scope is loading.
- [ ] With no favorite and no semester containing today (after a **successful** load), behaviour is exactly today's unscoped behaviour.
- [ ] A semester whose `end_date` is today counts as current for all of today (self-check output shown).
- [ ] The date predicate exists in one place (`findCurrentSemester`).

Q8 / scope resolution:
- [ ] After login (password or magic link) without a reload, the topbar shows the user's semesters and effective semester, and the dashboard is scoped, with no refresh.
- [ ] After logout, the provider holds no favorite, semesters or effective semester from the previous user.
- [ ] If `getCurrentUser` or `fetchSemesters` fails, no scopable request (`/dashboard`, `/planner/today`, `/assignments`, `/ask/stream`) is sent unscoped. The dashboard shows a Retry, and a retry (button or navigation) recovers.
- [ ] A failed refresh keeps the previous known-good scope.
- [ ] A `setFavoriteSemester` response from an earlier session, or from an earlier rapid click, is never applied.
- [ ] Opening the Planner panel before the scope is resolved fires no `GET /planner/today`.
- [ ] The dashboard's "All Semesters" choice fetches unscoped data and never hangs. An unresolved scope never fetches.

Q11:
- [ ] After creating, editing or deleting a semester, the topbar and dashboard reflect it without a reload. A deleted favorite never leaves the dashboard scoped to a nonexistent semester.
- [ ] The dashboard and courses page no longer call `fetchSemesters` themselves.

Q5 / A21:
- [ ] `POST /assistant/ask[/stream]` accepts an optional `semester_id`. A malformed value returns `422`; omitting it leaves behaviour unchanged.
- [ ] With `semester_id` and no `course_id`, task context, keyword course matching and `search_user` only use that semester's courses (section 5 output).
- [ ] With `course_id` set, `semester_id` is ignored.
- [ ] `/ask/stream` with a pinned course that has no tasks returns the empty-tasks `answer` event (no `error` event) and records the turn (before/after output shown).
- [ ] The assistant page sends the effective semester, and does not send while the scope is loading or has failed.

Q6:
- [ ] The grade calculator auto-selects a course in the effective semester when one exists, and otherwise falls back to the first course. A `courseId` deep link still wins.

Q9:
- [ ] A `courseId` whose `semester_id` differs from the URL's semester, or whose `code` is not `"TBD"`, or that returns 404, shows "Course not found", returns to the upload step and drops `courseId` from the URL. Save and Cancel cannot modify or delete that course.
- [ ] A transient `fetchCourse` failure shows a retryable error, keeps `courseId` in the URL, leaves Cancel non-destructive and Save blocked, and Retry recovers.
- [ ] Changing `courseId` while the wizard is mounted re-validates.

General:
- [ ] The calendar page, Today's classes and the four course dialogs behave as before.
- [ ] `ruff check` and `npm run lint` introduce no new diagnostics (before/after shown), and `npm run build` succeeds (output shown).
- [ ] The pre-existing uncommitted edits in `dashboard/page.js`, `standard-dashboard.js` and `topbar.js` are preserved.

## 13. Risks and Open Questions

**Data isolation (scoped):** on the paths listed in section 1, every query filters on `Course.user_id`, so no cross-user leak was found there. This is not a claim about the rest of the backend. If an implementing agent finds a path that returns another user's data, **stop and escalate it as a High-risk security issue**.

**Pre-existing security finding (High), approved for a separate spec:**
- `create_assignment` (`backend/app/api/v1/assignments.py:243`) and `update_assignment` (line 675) set `category_id` from `AssignmentCreate` / `AssignmentUpdate` after checking only that the user owns the assignment's **course**. Neither checks `GradingCategory.course_id == assignment.course_id`. **It is not fixed here.** The user has approved a separate spec for it (`docs/features/assignment-category-ownership-check.md`).

**> Q13 (NEW, needs a human decision, prominent): assistant conversation history is not semester-scoped.**
- Q5 correctly scopes the assistant's **structured task data and retrieval** to the effective semester.
- However, `_build_history_messages` (`backend/app/services/rag.py:408-418`) sends the last N messages of the open conversation to the LLM on every turn (`rag.py:421,470`), with no semester filter. `Conversation` has no `semester_id` (`backend/app/models/conversation.py`).
- So if a user switches semesters mid-conversation, earlier answers about the previous semester's assignments and courses are still in the prompt. They can **bias or contaminate new generative answers**, even though the newly retrieved data is correctly scoped. For example, the model may repeat a prior-semester assignment from history when asked "what's due?".
- **Decision needed:**
  - (a) Accept same-user, cross-semester conversation continuity as is (the current spec).
  - (b) Start a new conversation, or drop history, when the effective semester differs from the one the conversation was started under. This needs a `Conversation.semester_id` column and a migration, shared with Q10.
  - (c) Front-end only: when the effective semester changes, clear the selected conversation on the assistant page, so the next message starts a new thread.
- This spec implements none of these. It is not deferred silently: the user must choose.

**Resolved decisions (recorded):**
- Q1: default to the date-derived current semester when there is no favorite; go unscoped only as a last resort **after a successful load**. Implemented (Q1-1 to Q1-4).
- Q2: the calendar stays time-based. No change.
- Q3: Today's classes stays as it is. No change.
- Q4 (earlier draft): resolved; A3 is task 7.
- Q5: the assistant is semester-scoped. Implemented (B2, tasks 11-12). A21 is fixed in B2.
- Q6: course pickers prefer the effective semester. Implemented for auto-selection (task 10).
- Q8: login re-syncs immediately, with explicit status, retry and generation guards. Implemented (Q8-1, Q8-2).
- Q9: the wizard verifies the resumed draft's semester **and** its draft status, and tells a 404 apart from a transient error. Implemented (tasks 14-15).
- Q12: the end-date boundary is fixed with an inclusive calendar-day comparison (Q1-2). Before Q1, this predicate only drove a display label. It now drives data scoping, so keeping it verbatim was no longer acceptable.

**Still open (need a human decision; not implemented):**
- **Q13:** conversation history scoping. See the prominent entry above.
- **Q7: semester ownership.** Should `semester_id` params (including the new assistant field) return 404 when the user does not own the semester (`validate_semester_ownership`, `courses.py:42`)? Today this is not a leak: the result is empty.
- **Q6b: course list filtering.** The user wrote that `CourseSelect` "should be using the favorite semester's courses". As directed, this spec changes only the auto-selection. Should the dropdown *list* also be restricted to (or sorted by) the effective semester in the create-assignment, upload-material and event dialogs (A15) and in the assistant's course-pin dropdown (A19)? Restricting it would hide other semesters' courses from those dialogs.
- **Q6c:** if the effective semester has no courses, auto-select falls back to `courses[0]`, which is in another semester. The alternative is to select nothing. The current spec keeps the fallback.
- **Q10: conversations list.** The conversations list is not semester-scoped, and `Conversation` has no `semester_id` (A20). Scoping it needs a migration, and a rule for conversations with no course. Should a follow-up be approved? This is related to Q13.
- **Q11 (partially fixed; remaining gap documented precisely):**
  - *Fixed here:*
    - The provider's `semesters` is the scoping source of truth.
    - The dashboard and courses page read it instead of fetching their own list.
    - Semester create, edit and delete (`semesters/new/page.js:90,97,128`; `account/page.js:283`; dashboard `SemesterHeading` edit) call `refreshSemesterScope()`.
    - A favorite that is not in the list is ignored when deriving `effectiveSemesterId`.
  - *Remaining, not fixed (each is a display list, not a scoping source):*
    - `SemesterHeading` (`semester-heading.js:43-59`) keeps its own `fetchSemesters` list for its dropdown. After another tab or page creates or deletes a semester, its dropdown can be stale until it remounts.
    - `account/page.js:143-150` keeps its management list.
    - `semester-select.js:25` keeps its form picker list.
    - Moving them onto the provider list is a larger refactor of shared components. It is not done here.
  - *Multi-tab:* a semester change in another browser tab is not seen until a navigation that retries, or a reload. There is no `storage` / `BroadcastChannel` sync.
  - *Server-side side effects of deletion:* `ON DELETE SET NULL` on `Course.semester_id` (`course.py:43`) means a deleted semester's courses become semester-less. They then appear **only** in unscoped views (last resort, or "All Semesters") and are excluded from every scoped view, including the assistant (Q5 business rule). This is existing data-model behaviour, not changed here. Is it acceptable, or should deletion block or reassign courses?
- **TBD draft marker robustness (Q9):** the draft check relies on the existing convention that a draft has `code === "TBD"`. A user who deliberately saves a real course with the code "TBD" would make it look like a resumable draft, so Cancel in the wizard could delete it. This needs a crafted URL and a deliberate "TBD" code, and is accepted here. A dedicated `is_draft` column would remove it, but needs a migration and is not proposed.

**Assumptions / to verify during implementation:**
- `null` `semester_id` meaning "all semesters" is intended and kept.
- `planner_ai.py` (Gemini) does not feed the dashboard planner card (verified).
- Constructing `RAGService()` does not need network access. Verify this in the B2 validation; the fallback is described in section 5.
- The `SemesterResponse` `start_date` / `end_date` serialize as `YYYY-MM-DD` (or a string whose first 10 characters are the date). Verify this before relying on `.slice(0, 10)` (Q1-2).
- The dashboard unmounts across session changes (Q1-3 assumption). Verify this; the fallback is described in task 8.
- The residual race window in the R4-8 race note (a ref updated after commit) must be traced and reported by the frontend agent. It is not proven fixed by this spec.
- The provider's retry-on-navigation must not loop. Verify that a repeated failure does not re-trigger the effect without a navigation.
- Other root providers (`KanbanColumnsProvider`, `ActionWheelPreferencesProvider`) may have the same mount-only load issue as A13. They are not audited or changed here.
- A pinned assistant conversation created under one semester keeps its `course_id` pin when reopened under another. That is intended: an explicit pin wins.
