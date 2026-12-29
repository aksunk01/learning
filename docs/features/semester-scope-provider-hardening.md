---
feature_id: semester-scope-provider-hardening
feature_name: Semester scope provider hardening (effective-semester default, login re-sync, assistant scoping, CourseSelect preference, wizard draft validation)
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
depends_on:
  - semester-scoping-audit (F1, F2, A3 only; shipped separately on ui-overhaul)
status: approved
---

# Semester scope provider hardening

> **APPROVED FOR IMPLEMENTATION WITH ACCEPTED KNOWN LIMITATIONS.** The final (third) Codex plan review round left 3 High and 3 Medium findings unresolved. On 2026-12-29 a human accepted all six as known limitations of this first version and approved implementation as is. See "Accepted known limitations" directly below.

## Accepted known limitations (round-3 Codex findings; human decision recorded 2026-12-29)

**Status: ACCEPTED, NOT BLOCKING.** The 3-round cap for this feature's Codex plan review was reached. The human chose option (a): accept the findings below as documented known limitations of a first version, and proceed to implementation now. In the human's words: "I will accept these as known limitations and will iterate off of it later."

What this means for agents:
- Implement the spec as written. Do not try to fix these findings in this pass, and do not treat them as blockers.
- Do not hide them either. Where a manual test step below predicts a finding will reproduce, report whether it did (section 11).
- These findings are the starting backlog for a later hardening pass. Each one stays listed with enough detail to act on.

Findings (reproduced from the round-3 review; the section and task references are to this spec). Each is a known limitation, accepted for v1, to revisit later:

1. **HIGH (known limitation, accepted for v1): the dashboard Retry button can be unreachable.** If the initial scope load fails, `loadDashboardData` never runs, because the gate blocks it. The loading skeleton then stays up forever instead of showing the error/Retry UI. `courses/page.js` has the same loading-before-error ordering problem. Separately, `refreshSemesterScope()` always passes `keepKnownGood: true`, so a manual retry from `"error"` status never goes back through `"loading"`.
2. **HIGH (known limitation, accepted for v1): the wizard's resume validation (`validatedCourseIdRef`) has no cancellation guard for in-flight requests.** Suppose the URL's course id changes while an earlier validation request is still in flight. The slower, stale response can arrive after the newer one and set `draftCourseId` back to the wrong course. Cancel or Save would then act on that course.
3. **HIGH (known limitation, accepted for v1): the distinction between `undefined` ("not resolved yet") and `null` ("All Semesters on purpose") breaks in three traced paths:**
   - **(A)** During a login navigation, the dashboard's sync effect can read the logged-out provider state (still `"ready"`, value `null`) before the provider's own pathname effect sees the new token. That contradicts the login re-sync requirement.
   - **(B)** Unfavoriting a semester that is also the date-derived "current" semester leaves `effectiveSemesterId` unchanged. The sync effect's dependencies don't fire, so the local selection can get stuck.
   - **(C)** The dashboard has several "silent" reload callbacks: those triggered by the create-course, create-assignment, upload-material and create-event dialogs, plus two `onDataChanged` callbacks. They call `loadDashboardData` directly and skip the gated effect entirely, so they can fire while the semester selection is still unresolved (`undefined`).
4. **MEDIUM (known limitation, accepted for v1): a reverse-order race that the three-counter staleness scheme doesn't catch.** The sequence:
   1. A is the favorite. A PATCH to B starts.
   2. A refresh starts and captures the pre-mutation generation.
   3. The refresh's own GET reads A, because the PATCH has not committed yet.
   4. The PATCH resolves and sets B.
   5. The refresh settles afterwards. Its captured generation still matches, so it restores A over B.

   The load path also needs to record whether a mutation was pending when the load started. Checking that the generations are equal is not enough.
5. **MEDIUM (known limitation, accepted for v1): deleting a semester and then failing the provider refresh leaves the provider confirmed stale.** The deleted semester stays in the cached list and as the favorite. Nothing retries automatically, because the status stays `"ready"`.
6. **MEDIUM (known limitation, accepted for v1): `effectiveSemesterId`'s `useMemo` depends only on `[favoriteSemesterId, semesters]`.** A browser tab left open past local midnight with no navigation never recomputes "today". It can keep showing yesterday's date-derived current semester as the default.

---

## Agent Coordination Rules (all agents)

- Read this whole spec before changing anything, including the accepted known limitations section above. A human cleared that section on 2026-12-29 by accepting the findings as known limitations, so implementation may proceed.
- Do only the tasks assigned to your role (section 9). If your role is not required, exit without modifying files.
- Treat this spec and its API contract (section 4) as read-only. If you need a change outside your scope, stop and ask for coordination. Do not make the change yourself.
- Make no unrelated changes: no refactors, renames or formatting churn.
- Never weaken a check or a test to get an implementation to pass.
- When you finish, report: tasks completed, files modified, the commands you ran with their real output, and any blockers.
- **Dependency on F1/F2/A3.** This spec builds on `docs/features/semester-scoping-audit.md` tasks F1 (AI planner `semesterId` threading), F2 (`fetchAssignmentsInRange` `semesterId` + "Due today" scoping) and A3 (the dashboard load race guard). Those ship separately on `ui-overhaul`. This branch must be rebased on, or merged with, the branch where they landed before implementation. The tasks here assume the following already exist: `AiPlannerCard`/`PlannerPanel` accept `semesterId`; `fetchAssignmentsInRange` accepts `{ semesterId }`; `GET /api/v1/assignments` accepts `semester_id`; and `loadDashboardData` has a request-counter plus latest-semester-ref guard. If they are missing, stop and report.
- Line numbers below were read on `ui-overhaul` at `9e736d0`, **before** F1/F2/A3 landed. They will drift. Find code by the quoted identifiers, not by line number alone.

## 1. Feature Overview

**User principle (applies to every task):** the app should not show unscoped (all-semesters) data when it does not need to. Wherever an "effective semester" (defined in Q1) is available, call sites use it instead of sending no `semester_id`. A call site may be unscoped only in these cases:
- The documented last-resort case in Q1. It applies only after scope resolution has **succeeded** and found nothing to scope to.
- The user explicitly picks "All Semesters" on the original dashboard layout.
- The product decisions Q2 (the calendar is time-based) and Q3 (Today's classes is unchanged), recorded in the parent spec.

**A failed fetch is never a reason to go unscoped.**

**Objective:**
1. **Q1:** when no favorite semester is set, default to the semester whose date range contains today. Compute this once, in a shared place, with an inclusive end date (Q12), and use it at every scoped call site.
2. **Q5:** scope the AI assistant (task context, document retrieval, keyword course matching) to the effective semester. Fix the `/ask/stream` UUID serialization bug on the path Q5 exercises (A21).
3. **Q6:** `CourseSelect` auto-selection prefers a course in the effective semester.
4. **Q8:** logging in or out without a full page reload re-syncs the favorite-semester state and the topbar switcher immediately. Stale responses from earlier sessions or earlier mutations are never applied.
5. **Q9:** the course-setup wizard resumes a course only if it is a draft (`code === "TBD"`) **and** belongs to the semester in its URL. It treats a confirmed 404 differently from a transient failure.
6. **Q11:** after a semester is created, edited or deleted, the shared semester list and the effective semester refresh. The dashboard and courses page read the semester list from the provider instead of fetching their own.
7. **Q12:** fix the end-date off-by-one in the "current semester" predicate.

**How "active semester" works today** (verified by reading the code):
- The global active semester is `User.favorite_semester_id` (`backend/app/models/user.py:48-50`, FK `ondelete="SET NULL"`).
  - The frontend exposes it through `FavoriteSemesterProvider` (`frontend/src/components/providers/favorite-semester-provider.jsx`). It is mounted once in the root layout (`frontend/src/app/layout.js:54`) and wraps `Topbar` (`layout.js:60`) and every page.
  - The topbar switcher (`topbar.js:118`) sets it.
- `frontend/src/app/dashboard/page.js` copies `favoriteSemesterId` into its local `selectedSemesterId` (lines 124-129; initial value `null`, line 43). It sends that value as `?semester_id=` to `GET /api/v1/dashboard` (line 107).
- On the backend, every query helper in `backend/app/api/v1/assignments.py` follows the same convention:
  - The signature takes `semester_id: UUID | None = None`.
  - The helper applies `if semester_id is not None: query = query.filter(Course.semester_id == semester_id)`.
  - **`None` means "all of this user's semesters."**
- Courses belong to semesters through `Course.semester_id` (FK, `ondelete="SET NULL"`, `backend/app/models/course.py:41-43`). Assignments belong to courses.

**Cross-user isolation (scoped claim):**
- These are the query paths this spec touches:
  - `RetrievalService.search_user` (`backend/app/services/retrieval.py:56`)
  - `RAGService._match_course_by_keyword` (`backend/app/services/rag.py:82`)
  - `RAGService._build_task_context`, which calls `query_overdue_assignments` and `query_upcoming_assignments` in `backend/app/api/v1/assignments.py`
- All of them filter on `Course.user_id == user_id`. An unowned or unknown `semester_id` is combined with that filter using AND. It returns an empty result and never another user's data.
- This is not a claim about the rest of the backend. The separate `category_id` ownership gap has its own spec, `docs/features/assignment-category-ownership-check.md`.

**In scope:** Q1, Q5 (with A21), Q6, Q8, Q9, Q11 (minimal), Q12, and the `PlannerPanel` `scopeReady` gate (R4-7), which becomes necessary once the dashboard has an "unresolved" state.

**Out of scope:**
- F1, F2 and A3. They ship separately (see the dependency note).
- The calendar page (Q2) and Today's classes (Q3). No change.
- Making unowned `semester_id` values return 404 (Q7, undecided).
- Scoping the conversations list or history (Q10, Q13; human decision needed).
- Filtering dialog course lists (Q6b).
- The `category_id` ownership gap (separate spec).

## 2. Existing Architecture

### 2.1 Reuse (do not reinvent)
- The optional-parameter pattern `semester_id: UUID | None = None` comes from `get_dashboard` (`dashboard.py:106`) and `get_today_plan` (`planner.py:34`). For JSON bodies, the equivalent is a Pydantic field `semester_id: uuid.UUID | None = None`, as `AskRequest.course_id` already does (`backend/app/schemas/rag.py:9`).
- `query_upcoming_assignments(..., semester_id=...)` (`assignments.py:58`) and `query_overdue_assignments(..., semester_id=...)` (`assignments.py:85`) already filter by semester. Q5 only threads the parameter through.
- The `isCancelled` effect-cleanup pattern is already used in `dashboard/page.js` (lines 152-168, 197-214).
- **`formatDateKey(date)`** (`frontend/src/lib/date-helpers.js:4-9`) returns a local-time `YYYY-MM-DD` string. Q12 uses it to compare whole calendar days.
- The existing "current semester" date match at `dashboard/page.js:448-451` moves into one helper (Q1-2). Its end-of-range check is corrected (Q12).
- `fetchSemesters(token)` (`frontend/src/lib/semesters-api.js:24`) and `getCurrentUser(token)` / `updateProfile` (`frontend/src/lib/auth-api.js`) are already used by the provider and the topbar.
- For "resource exists but is not yours", the backend returns **404 "Course not found"** (`get_owned_course`, `backend/app/api/v1/courses.py:24-40`; `get_course`, lines 112-118). Q9 mirrors that convention on the frontend.
- **The draft-course convention (verified):**
  - A course the wizard creates as a placeholder has `code: "TBD"` (`frontend/src/app/semesters/[semesterId]/courses/new/page.js:216`).
  - Resume blanks `"TBD"` back to empty (`:150`).
  - The semester hub decides whether to show "Continue setup" with `const isDraft = course.code === "TBD"` (`frontend/src/app/semesters/[semesterId]/courses/page.js:91`).
- How fetch errors carry status:
  - `fetchCourses` sets `error.status` (`courses-api.js:16-19`), and so does `handleResponse` (`api-helpers.js:14-15`).
  - **`fetchCourse` does not** (`courses-api.js:42-46`).
  - A network failure makes `fetch` reject with a `TypeError` and no `status`.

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
         -> fetchDashboard, fetchAssignmentsInRange      (already scoped by A3/F2)
         -> StandardDashboard -> AiPlannerCard           (already scoped by F1)
         -> PlannerPanel (scopeReady gate)               (R4-7)
    -> courses/page.js visible-course filter            (Q1 principle)
    -> CourseSelect auto-select                          (Q6)
    -> assistant/page.js -> askQuestionStream semesterId (Q5)
  callers of refreshSemesterScope: account delete, semesters/new create/update,
    dashboard SemesterHeading edit, dashboard error Retry       (Q11, R4-2)
```

### 2.3 Audit rows covered by this spec

These rows come from the parent audit, `docs/features/semester-scoping-audit.md` section 2.3. Rows F1, F2, A1, A3-A6, A8, A11, A12, A16 and A18 stay in the parent spec.

| # | Location | Accepts semester scope? | Enforced server-side? | Falls through to other semesters? | Action |
|---|---|---|---|---|---|
| **A2** | No favorite set: `selectedSemesterId` stays `null`, every fetch is unscoped, but `activeSemester` (dashboard lines 446-451) names the date-derived semester | n/a | n/a | **Yes (UI and data mismatch)** | **Fix: Q1** |
| **A7** | Assistant task answers: `RAGService._build_task_context` (`rag.py:163-175`) calls `query_overdue_assignments` and `query_upcoming_assignments` without `semester_id` | No | No | "What's due?" covers every semester | **Fix: Q5** |
| **A9** | `CourseSelect` `autoSelectFirst` (`course-select.js:37-41`). Its only caller, the grade calculator (`grade-calculator/page.js:234`), picks `courses[0]` from every semester | No | n/a | Yes | **Fix: Q6** |
| A10 | The courses page filters client-side by `favoriteSemesterId` (`courses/page.js:37,166-172`) | Client-side | n/a | Only when no favorite is set | **Fix under the Q1 principle** (task Q1-4) |
| **A13** | `FavoriteSemesterProvider` (`favorite-semester-provider.jsx:14-31`, empty deps) and the topbar semester list (`topbar.js:50-62`, empty deps) only initialize on mount. Login at `app/page.js:54` / `auth/magic-callback/page.js:13` is a client-side `router.push`/`router.replace`, so the root-layout provider never re-mounts. A failed `getCurrentUser` is silently swallowed (`favorite-semester-provider.jsx:24-26`). `setFavoriteSemester` (`:33-43`) applies its `updateProfile` result with no session check | n/a | n/a | **Yes (unscoped until refresh; stale writes possible)** | **Fix: Q8 (R4-2, R4-3)** |
| **A14** | RAG retrieval: `search_user` (`retrieval.py:56-88`) and `_match_course_by_keyword` (`rag.py:90`) filter only by `Course.user_id` | No | No | Yes | **Fix: Q5** |
| A15 | The `CourseSelect` lists in the create-assignment (`create-assignment-dialog.js:157`), upload-material (`upload-course-material-dialog.js:154`), create-event (`create-event-dialog.js:190`) and edit-event (`edit-event-dialog.js:294`) dialogs show every semester's courses. None of them use `autoSelectFirst` | No | n/a | List only; nothing auto-selected | Q6 changes selection only; list filtering is open (Q6b) |
| **A17** | The course-setup wizard (`semesters/[semesterId]/courses/new/page.js:104,115,139-195`) resumes `?courseId=` without checking `course.semester_id` or the draft marker. On any resume failure `draftCourseId` stays set (line 115), so **Save** (`updateCourse`, line 324) and **Cancel** (`deleteCourse`, line 292) act on that course. Cancel could delete a completed course in the right semester. `hasResumedRef` (line 105) is a plain boolean, so a `courseId` change while the page is mounted is never re-validated | No | No (frontend only; the backend ownership check holds) | Yes | **Fix: Q9 (R4-4, R4-5)** |
| A19 | The assistant's course-pin dropdown (`assistant/page.js:24,218-233`) lists every semester's courses | No | n/a | List only | Not changed; open (Q6b) |
| A20 | The conversations list (`conversations.py:37-44`) and per-conversation history (`rag.py:408-418`) are not semester-aware. `Conversation` has no `semester_id` column | No | No | The list spans semesters; history from a prior semester feeds the LLM prompt | **Open: Q10 (list), Q13 (history)** |
| **A21** | In the `/ask/stream` task branch, a pinned `course_id` with no tasks yields `"course_id": course_id` (a raw `UUID`, `rag.py:476-481`). `assistant.py:130` calls `json.dumps(event)` with no converter. The resulting `TypeError` is caught at `:133-134` and turned into an `error` event (HTTP 200), and the turn is never recorded (`:132`) | n/a | n/a | n/a (correctness bug) | **Fix in B2 (R4-10)** |
| **A22** | Duplicate semester lists: `dashboard/page.js:152-168`, `courses/page.js:81-92`, `semester-heading.js:43-59`, `account/page.js:143-150` and `semester-select.js:25` each call `fetchSemesters`. Creating, editing or deleting a semester (`semesters/new/page.js:90,97,128`; `semester-heading.js:88`; `account/page.js:283`) never tells the provider. After a deletion the server sets `favorite_semester_id` and `Course.semester_id` to NULL, but the provider's cached `favoriteSemesterId` still points at the deleted semester | n/a | n/a | Stale scope | **Fix: Q11 (minimal); the rest is documented** |
| **A23** | The "current" predicate uses `now <= parseWallClockDate(end_date)`, and `parseWallClockDate` returns local **midnight at the start** of that day (`date-helpers.js:11-19`), so the semester's last day stops counting as current at 00:00 | n/a | n/a | Wrong default on a semester's last day | **Fix: Q12** |

## 3. Execution Strategy

- **Agents:** `backend` and `frontend`, **in parallel**. They own disjoint files (section 9), and the contract in section 4 is fixed up front.
- **Why parallel is safe:** `AskRequest` is a plain Pydantic `BaseModel` with no `extra="forbid"` (`schemas/rag.py:5-9`), so an older backend ignores an extra `semester_id`. The A21 fix is internal to the backend.
- **Merge order:** backend first, then frontend.
- **Prerequisite:** F1/F2/A3 have landed and this branch includes them (see the coordination rules).
- **Order inside the frontend agent** (the provider underpins most other tasks; finish it and self-check it first):
  1. The Q1-2 helper (with the Q12 fix), then the Q1-1/Q8-1 provider (status, generations, refresh).
  2. Q8-2, the topbar.
  3. Q1-3 on the dashboard (the `undefined` vs `null` selection, the `PlannerPanel` gate, Retry).
  4. Q1-4 on the courses page, then Q6 in `CourseSelect`.
  5. Q5-3/Q5-4 in the assistant.
  6. The Q11 refresh call sites (account, `semesters/new`).
  7. The Q9 wizard (with the `fetchCourse` status fix).
- **Do not split the frontend across two agents.** The provider change underpins almost every frontend task.

## 4. API Contract

### 4.1 `POST /api/v1/assistant/ask` and `POST /api/v1/assistant/ask/stream`: new optional body field (Q5)

`AskRequest` (`backend/app/schemas/rag.py:5-9`) gains:

| Field | Type | Required | Behavior |
|---|---|---|---|
| `semester_id` | UUID \| null | No (default `null`) | When present **and `course_id` is null**, the structured task context, keyword course matching and cross-course document retrieval only consider courses with `Course.semester_id == semester_id`. When `course_id` is present, `course_id` wins and `semester_id` is ignored (already ownership-checked by `get_owned_course`, `assistant.py:71-72,100-101`). When absent, behaviour is unchanged. |

- **Auth:** unchanged (`get_current_user`). Every query keeps its `Course.user_id` filter.
- **Validation:** a malformed UUID returns `422`. An unknown or unowned well-formed ID raises no error: the results come back empty, and the existing empty answers apply. There is no ownership 404 (Q7).
- **Response schemas:** unchanged (`AskResponse`, and the NDJSON event shape in `assistant.py:107-134`).
- **Serialization fix (A21):** in the stream's task-branch `answer` event, `course_id` becomes a string or `null`, the same as the existing `sources` event (`rag.py:484`). The shape is unchanged. Before the fix this case produced an `error` event, so no client depends on the old behaviour.
- **Not changed:** `Conversation` rows do not store `semester_id`, and the conversations endpoints are unchanged.

### 4.2 No other endpoint changes
Q9 uses the existing `GET /api/v1/courses/{course_id}` response (`CourseResponse.semester_id`, `CourseResponse.code`; `backend/app/schemas/course.py:87,117`) and its existing 404. `GET /api/v1/assignments?semester_id=` belongs to the parent spec (F2/B1).

## 5. Backend Implementation

**Required: Yes** (B2 only)

### Task B2 (Q5 + A21): assistant semester scoping
1. `backend/app/schemas/rag.py` `AskRequest`: add `semester_id: uuid.UUID | None = None`.
2. `backend/app/api/v1/assistant.py`:
   - In both `ask` (lines 79-86) and `ask_stream` (lines 114-121), pass `semester_id=request.semester_id` to `service.ask(...)` / `service.ask_stream(...)`.
   - Do not change `_get_or_create_conversation`, `_record_turn` or the `json.dumps` call at line 130.
   - Do not add a semester ownership check (Q7).
3. `backend/app/services/rag.py`:
   - In `ask` (line 420) and `ask_stream` (line 468), add `semester_id: UUID | None = None`. Compute `scope_semester_id = semester_id if course_id is None else None` once at the top of each, and use it below.
   - `_build_task_context` (line 163): add `semester_id: UUID | None = None` and pass `semester_id=semester_id` to both `query_overdue_assignments` and `query_upcoming_assignments` (line 175). Keep the existing `course_id` post-filter (lines 177-178). The call sites at lines 424 and 473 pass `scope_semester_id`.
   - `_build_context` (line 262): add `semester_id: UUID | None = None`. Pass it to `_match_course_by_keyword` (line 292) and to `self.retrieval_service.search_user` (line 305). Do **not** pass it to `search_course` (lines 282, 295). The call sites at lines 447 and 498 pass `scope_semester_id`.
   - `_match_course_by_keyword` (line 82): add `semester_id: UUID | None = None`. When it is not `None`, add `Course.semester_id == semester_id` to the query at line 90. Keep `Course.user_id == user_id`.
   - The sticky course (`_get_sticky_course_id`, line 61; used at 327-337) needs no change. It only wins if the sticky course is in `course_stats`, which now contains only in-semester courses.
   - `_build_history_messages` (line 408): **no change** (see Q13).
   - **A21 fix:** in `ask_stream`'s task branch, change the empty-tasks `answer` event (lines 476-481) from `"course_id": course_id` to `"course_id": str(course_id) if course_id else None`. That is the same pattern as the `sources` event at line 484. Do not change the non-stream `ask` return (lines 427-431).
4. `backend/app/services/retrieval.py` `search_user` (line 56): add `semester_id: UUID | None = None`. When it is not `None`, add `Course.semester_id == semester_id` next to the existing `Course.user_id == user_id` filter (line 79). Do not change `search_course`.

**Business rule (Q5):** when a semester scope is applied, courses with `semester_id IS NULL` are excluded, including those orphaned by a semester deletion (A22).

**Security:** each change adds one AND filter to a query already scoped by `Course.user_id`. Do not remove or reorder the user filter. Use `semester_id` only to narrow results.

**Validation (no pytest suite exists; do not add one):** use throwaway scripts in the session scratchpad, run from `backend/` with `PYTHONPATH=. python <script>`.

*Route threading:*
- With `fastapi.testclient.TestClient(app.main.app)`, override `get_current_user` and `get_db` through `app.dependency_overrides`.
- Monkeypatch `app.api.v1.assistant.RAGService` with a fake that records the kwargs of `ask` / `ask_stream`.
- Assert that `POST /ask` and `/ask/stream` with `{"question": "x", "semester_id": "<uuid>"}` pass that UUID, that omitting it passes `None`, and that `"not-a-uuid"` returns `422`.
- `get_db` may use a session inside an outer transaction that is rolled back at the end.

*Service filtering (dev Postgres, rolled-back transaction):* seed user U with semester A (course CA, one upcoming assignment, one material with one `DocumentChunk`) and semester B (course CB, the same). Then check:
1. `_build_task_context(db, U.id, None, semester_id=A)` mentions CA's assignment and not CB's. With `None` it mentions both.
2. `_match_course_by_keyword(db, U.id, "<CB code> question", semester_id=A)` returns `None`. With `B` it returns CB.
3. `search_user`: monkeypatch `embedding_service.embed_query` to return a fixed vector of the dimension on `DocumentChunk.embedding` (`backend/app/models/document_chunk.py:38`), and seed both chunks with that vector.
   - With `semester_id=A`, only CA's chunk comes back.
   - Without `semester_id`, both come back.
   - For a second user with `semester_id=A`, the result is `[]`.
4. `ask(...)` with `course_id=CB` and `semester_id=A`: a monkeypatched `_build_task_context` / `_build_context` receives `semester_id=None`.
- If `RAGService()` construction needs the network, report it and use `RAGService.__new__(RAGService)` plus the attributes the method needs.

*A21 regression:*
- With the rolled-back DB, create CA for U with no assignments.
- Monkeypatch `_detect_task_query` to return `True` and `_build_task_context` to return `None`.
- `POST /ask/stream` with `{"question": "what's due", "course_id": "<CA>", "semester_id": "<B>"}`. Assert that:
  - (a) no line has `"type": "error"`;
  - (b) one line is an `answer` with `"course_id": "<CA string>"`;
  - (c) the conversation has 2 new messages.
- Run this **before** the fix too, and report the "Object of type UUID is not JSON serializable" failure.

Also run `PYTHONPATH=. python -c "import app.main"`.

**Lint:** run `ruff check app/api/v1/assistant.py app/services/rag.py app/services/retrieval.py app/schemas/rag.py` before and after. The requirement is no new diagnostics. Report the diff.

## 6. Frontend Implementation

**Required: Yes**

**Stale-response rule (applies to every fetch this spec adds or gates):** apply a response only if the semester (and token) it was requested for is still current. In effects, use the `isCancelled` cleanup pattern. Reloads triggered outside an effect read the semester to request from a latest-semester ref at call time, and compare both the request counter and `requestedSemesterId === latestSemesterRef.current` before calling `setState`. The F1/A3 race mitigations from the parent spec must be preserved.

### Q1 + Q8: shared effective semester (do these first)

**Decision: compute the default once, centrally, in `FavoriteSemesterProvider`.** It is mounted once at the root, every page already reads from it, and it already calls `getCurrentUser`. Recomputing per page was rejected: that would mean four copies of the predicate and four separate `fetchSemesters` calls.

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
- Import `formatDateKey` from `@/lib/date-helpers`.
- The start check is unchanged in effect. **The end check is the Q12 fix.**
- Verify the actual `SemesterResponse` date format and report it.
- If several semesters overlap today, the first in `fetchSemesters` order wins. There is no tie-breaking.

**Q1-1 + Q8-1 (provider).** In the same file. **See round-3 findings 1, 3A, 4, 5 and 6: this design is known to be incomplete.**

*State:*
- `favoriteSemesterId` (existing, initial `null`)
- `semesters` (new, `[]`)
- `semesterScopeStatus` (new, `"loading" | "ready" | "error"`, initial `"loading"`)
- Refs: `loadedTokenRef` (`useRef(undefined)`), `sessionGenRef`, `loadGenRef` and `favoriteGenRef` (each `useRef(0)`)

*Why three counters (R4-3):* a single counter bumped by both loads and mutations would make an in-flight initial load drop its `semesters` result when the user clicks the switcher, leaving the status stuck at `"loading"`.

| Counter | Bumped when | Checked by |
|---|---|---|
| `sessionGenRef` | Every token change (login, logout, user switch, 401 removal) | Load results and mutation results |
| `loadGenRef` | Every load start | Load results: only the latest load applies |
| `favoriteGenRef` | Every `setFavoriteSemester` call | Mutation results: only the latest mutation applies. A load that started before a mutation must not overwrite `favoriteSemesterId` |

Do not compare token strings for staleness. Use `loadedTokenRef` only to detect a token change on navigation.

*`runLoad({ keepKnownGood })`:* this is also exposed as `refreshSemesterScope = () => runLoad({ keepKnownGood: true })`. Round-3 finding 1: a manual retry from `"error"` therefore never goes back through `"loading"`.
1. Read `token = localStorage.getItem("access_token")`.
2. Capture the generations: `loadGen = ++loadGenRef.current`, `sessionGen = sessionGenRef.current`, `favGenAtStart = favoriteGenRef.current`.
3. If there is no token: set `favoriteSemesterId` to `null`, `semesters` to `[]` and the status to `"ready"`, then return.
4. If `!keepKnownGood`, set the status to `"loading"`.
5. Run `Promise.allSettled([getCurrentUser(token), fetchSemesters(token)])`.
6. On settle, if `loadGen !== loadGenRef.current || sessionGen !== sessionGenRef.current`, return.
7. If both calls fulfilled:
   - Call `setSemesters(...)`.
   - If `favoriteGenRef.current === favGenAtStart`, also call `setFavoriteSemesterId(user?.favorite_semester_id ?? null)`. Round-3 finding 4: this check misses a PATCH that was already pending when the load started.
   - Set the status to `"ready"`.
8. If either call rejected, do **not** clear `favoriteSemesterId` or `semesters`.
   - If this session already reached ready (track it with a ref, for example `readySessionGenRef.current === sessionGen`), keep the existing values and the status `"ready"`. Round-3 finding 5: after a deletion this leaves the provider confirmed stale, with no retry.
   - Otherwise, set the status to `"error"`.
   - Partial success is treated as failure.

*Load effect (replaces the mount-only effect at lines 14-31):*
- Deps: `[pathname]`, from `usePathname()`.
- If `token !== loadedTokenRef.current`:
  - Set `loadedTokenRef.current = token` and `++sessionGenRef.current`.
  - Reset `favoriteSemesterId` to `null` and `semesters` to `[]`.
  - Call `runLoad({ keepKnownGood: false })`.
- Else if the status is `"error"` (read through a ref mirror), call `runLoad({ keepKnownGood: false })`. This is the navigation retry, and it must not loop.
- Otherwise do nothing.
- Do **not** use an `isCancelled` cleanup here. The generation checks replace it.
- Why this trigger: login (`app/page.js:54-55`), the magic link (`auth/magic-callback/page.js:13-14`) and logout (`app-dock.js:99`, `account/page.js:182`) are each followed by a client-side route change. No edits to those files are needed. `storage` events don't fire in the same tab.
- Round-3 finding 3A: the dashboard sync effect can consume the stale logged-out `"ready"`/`null` state before this effect runs on the post-login pathname.

*`setFavoriteSemester` (lines 33-43), rewritten with guards:*
- At call start: `const sessionGen = sessionGenRef.current; const favGen = ++favoriteGenRef.current;`.
- Apply `setFavoriteSemesterId(updated.favorite_semester_id ?? null)` only if `sessionGen === sessionGenRef.current && favGen === favoriteGenRef.current`.
- On failure, keep the existing silent behaviour.
- Keep the early return when there is no token.

*Derived value (R4-11):*
```js
const favoriteIsListed = favoriteSemesterId != null && semesters.some((s) => s.id === favoriteSemesterId);
const effectiveSemesterId = favoriteIsListed ? favoriteSemesterId : (findCurrentSemester(semesters)?.id ?? null);
```
- `useMemo` on `[favoriteSemesterId, semesters]`. Round-3 finding 6: it is not recomputed across local midnight.
- Consumers trust `effectiveSemesterId` only when `semesterScopeStatus === "ready"`.

*Context value:* `{ favoriteSemesterId, setFavoriteSemester, semesters, effectiveSemesterId, semesterScopeStatus, refreshSemesterScope }`. Update the `createContext` default (lines 6-9) with these keys.

*The last-resort unscoped fallback (the only one):* this applies when the status is `"ready"`, there is no listed favorite, and no semester contains today. Then `effectiveSemesterId` is `null`. When the status is `"loading"` or `"error"`, call sites must not issue semester-scopable requests.

**Q8-2 (topbar).** `frontend/src/components/navigation/topbar.js`:
- Remove the mount-only `fetchSemesters` effect (lines 50-62), the `semesters` state (line 29) and the `fetchSemesters` import (line 15).
- Read `semesters` and `effectiveSemesterId` from `useFavoriteSemester()` (line 28).
- Line 69: find the displayed semester by `effectiveSemesterId`.
- On `"error"` with an empty list, the label falls through to "Select semester".
- `onSelect={() => setFavoriteSemester(semester.id)}` (line 118) stays.

### Q1-3: dashboard uses the effective semester (R4-6, R4-7)

`frontend/src/app/dashboard/page.js` (on top of F1/F2/A3). **See round-3 findings 1 and 3.**
- **Selection state:** `useState(null)` (line 43) becomes `useState(undefined)`.
  - `undefined` means not resolved yet: issue no request.
  - `null` means All Semesters on purpose, either the provider's last-resort result or the explicit `SemesterHeading` pick (`semester-heading.js:123`).
  - A UUID means scoped.
- Read `effectiveSemesterId`, `semesterScopeStatus`, `semesters` and `refreshSemesterScope` from `useFavoriteSemester()` (line 53).
- **Sync effect** (lines 124-129): `if (semesterScopeStatus === "ready") setSelectedSemesterId(effectiveSemesterId);`, with deps `[semesterScopeStatus, effectiveSemesterId]`. Keep the eslint-disable comment. Round-3 finding 3B: an unchanged `effectiveSemesterId` after unfavoriting does not re-fire this effect.
- **Gate** the dashboard load effect (lines 131-135) and the today-assignments effect on `selectedSemesterId !== undefined` (comment: "undefined = scope not resolved yet"), plus the existing `token` / `userLoaded` conditions. Round-3 finding 3C: the silent `loadDashboardData` reload callbacks from the dialogs and `onDataChanged` bypass this gate.
- **`PlannerPanel` gate (R4-7):** in `frontend/src/components/planner/planner-panel.js`, add a `scopeReady` prop. The fetch effect returns early when `!open || !token || !scopeReady`, with deps `[open, token, semesterId, scopeReady]`. Pass `scopeReady={selectedSemesterId !== undefined}` and `semesterId={selectedSemesterId ?? null}` at all four `<PlannerPanel>` render sites (lines 417, 435, 484, 554).
- **Scope error:** when the status is `"error"` and `selectedSemesterId === undefined`, set `error` to "Couldn't load your semesters.". Render a shadcn `Button` "Retry" next to the error text (lines 423-439) that calls `refreshSemesterScope()` and clears the error. Do not fall back to an unscoped fetch. Round-3 finding 1: as specified, the skeleton can render ahead of this error, so Retry is unreachable.
- **Single semester list (Q11):**
  - Remove the page's `fetchSemesters` effect (lines 152-168), the `semesters` state (line 44) and the import (line 8).
  - Use the provider's `semesters`.
  - The `SemesterHeading` `onSemesterUpdated` handler (lines 500-504) becomes `() => refreshSemesterScope()`.
- **`activeSemester`** (lines 446-451): `selectedSemesterId ? semesters.find((s) => s.id === selectedSemesterId) : null`. There is no date fallback for `null` (A2). Remove the `parseWallClockDate` import only if lint reports it unused.
- **Assumption:** the dashboard unmounts across a session change. If an agent finds otherwise, reset `selectedSemesterId` to `undefined` when the status goes to `"loading"`, and report it.

### Q1-4: courses page

`frontend/src/app/courses/page.js`:
- Read `effectiveSemesterId`, `semesterScopeStatus` and `semesters` from `useFavoriteSemester()` (line 36).
- Line 37: `const selectedSemesterId = effectiveSemesterId;`.
- While the status is not `"ready"`, fold it into the existing `isLoading` render. On `"error"`, show "Couldn't load your semesters." Round-3 finding 1 covers the same loading-before-error ordering problem here.
- **Q11:** remove the page's `fetchSemesters` effect (lines 81-92), the `semesters` state (line 39) and the import (line 7). `activeSemester` (line 164) reads the provider's list.

### Q6: CourseSelect prefers the effective semester

`frontend/src/components/courses/course-select.js`. Change only the auto-select effect (lines 37-41):
- Read `effectiveSemesterId` and `semesterScopeStatus` from `useFavoriteSemester()`.
- Return early while the status is not `"ready"`. On `"error"`, nothing is auto-selected.
- Pick `courses.find((c) => c.semester_id === effectiveSemesterId)` when the effective semester is set. Otherwise fall back to `courses[0]` (Q6c).
- Add both values to the deps. Keep `hasAutoSelected` and the `value` short-circuit, so a `?courseId=` deep link (`grade-calculator/page.js:74`) still wins.
- Do not change the list, the markup, `allowNone` or any caller.

### Q5: assistant passes the effective semester

- `frontend/src/lib/assistant-api.js` `askQuestionStream` (lines 1-25): add `semesterId = null` to the options, and `semester_id: semesterId` to the JSON body next to `course_id` (line 22).
- `frontend/src/app/assistant/page.js` `handleSendMessage` (lines 124-194):
  - Read `effectiveSemesterId`, `semesterScopeStatus` and `refreshSemesterScope`.
  - Next to the `isGenerating` guard (line 126): on `"loading"`, return. On `"error"`, call `refreshSemesterScope()` and return.
  - Pass `semesterId: effectiveSemesterId` (line 167).
  - Do not change the course dropdown, the conversation list or conversation loading.

### Q11: refresh after semester create/edit/delete (minimal)

Call `refreshSemesterScope()` after each successful mutation, before any navigation:
- `frontend/src/app/account/page.js` `handleDeleteSemester` (lines 276-294), after `deleteSemester` succeeds (line 283). The page keeps its own management list. See round-3 finding 5.
- `frontend/src/app/semesters/new/page.js`: after `updateSemester` (line 90), `createSemester` (line 97) and `updateSemester` in `handleStepClick` (line 128).
- The `SemesterHeading` edit is covered by Q1-3. Do not modify `semester-heading.js`.

### Q9: the course-setup wizard verifies the resumed draft (R4-4, R4-5)

**See round-3 finding 2: the design below has no in-flight cancellation guard.**

1. `frontend/src/lib/courses-api.js` `fetchCourse` (lines 25-49) only: before throwing (lines 42-46), attach `error.status = response.status`, as `fetchCourses` does (lines 16-19). Keep the message. Network failures still reject with no `status`.
2. `frontend/src/app/semesters/[semesterId]/courses/new/page.js`:
   - **No unvalidated draft id.** Change `useState(resumeCourseId || null)` (line 115) to `useState(null)`. `draftCourseId` is set only after validation passes.
   - **Validation keyed on `courseId`:**
     - Replace `hasResumedRef` (line 105) with `validatedCourseIdRef = useRef(null)`.
     - The resume effect (lines 139-195) returns early when `!resumeCourseId || !token || validatedCourseIdRef.current === resumeCourseId`. Otherwise it sets the ref and validates.
     - Add a `resumeAttempt` counter to the deps. Retry resets the ref and increments the counter.
     - Clear `draftCourseId` to `null` when `resumeCourseId` changes.
   - **Validation:** wrap `fetchCourse` and the checks in their own `try`. A course is a valid resumable draft only if `course.semester_id === semesterId` (from `useParams()`, line 96) **and** `course.code === "TBD"`.
   - **Outcome A (confirmed not a valid draft):** `fetchCourse` threw with `err.status === 404`, or the course failed a check.
     - Leave `draftCourseId` as `null`.
     - `setError("Course not found")`.
     - `setStep("upload")`.
     - `router.replace(`/semesters/${semesterId}/courses/new`)`.
     - Fetch no materials, metadata or file.
   - **Outcome B (transient failure):** any other status, or no status.
     - `setError("Couldn't load your draft. Check your connection and try again.")`.
     - Show a shadcn "Retry" `Button` next to the `FieldError`.
     - Keep `courseId` in the URL.
     - `draftCourseId` stays `null`, so Cancel (`handleCancel`, line 290) only navigates. In `handleSave` (line 312), return early when `!draftCourseId`, with `setError("Your draft hasn't loaded yet. Retry first.")`.
     - `setStep("review")`.
   - **Outcome C (valid draft):** `setDraftCourseId(resumeCourseId)`, then continue with the existing logic unchanged.
   - `handleStepClick` (line 304) forwards `draftCourseId ?? resumeCourseId` to `/semesters/new`.
   - No backend change.

**Do not change:**
- `calendar/page.js`
- `today-classes-card.js` / `courseMeetingsByDay`
- `planner-api.js`
- `conversations-api.js`
- The login, magic-callback and logout code
- `semester-heading.js`, `semester-select.js`
- The four course dialogs
- Empty-state copy

**UX:**
- With no favorite, the topbar shows the date-derived semester.
- While the scope is loading, pages show their existing loading states. On failure, the dashboard and courses page show "Couldn't load your semesters." (the dashboard adds Retry), and the assistant does not send.
- In Q9, a mismatch shows "Course not found" on the upload step. A transient failure shows a retryable error on the review step.
- The only new UI is two shadcn `Button` instances.

**Accessibility:** both Retry buttons are real `<button>` elements with visible labels.

**Validation:**
- Run `cd frontend && npm run lint` before and after. Lint already fails on unrelated lines (for example `kanban-columns-provider.jsx`). Require no new diagnostics on touched lines, and report the diff.
- `npm run build` must succeed, or fail identically before and after.
- **Provider self-check:** a throwaway Node script in the scratchpad exercising `findCurrentSemester`:
  - (a) `end_date` at 00:00 and 23:59 counts as current.
  - (b) the day after `end_date` does not.
  - (c) `start_date` at 00:00 does.
  - (d) the day before `start_date` does not.
  - (e) missing dates never match.
  - Paste the output.

## 7. Database Changes

None. `Course.semester_id` already exists. Q10/Q13 would need a migration; they are out of scope.

## 8. Infrastructure Changes

None.

## 9. File Ownership

| File | Owner | Tasks |
|---|---|---|
| `backend/app/schemas/rag.py` (`AskRequest` only) | backend | B2 |
| `backend/app/api/v1/assistant.py` (`ask`, `ask_stream` call sites only) | backend | B2 |
| `backend/app/services/rag.py` | backend | B2 (incl. A21) |
| `backend/app/services/retrieval.py` (`search_user` only) | backend | B2 |
| `frontend/src/components/providers/favorite-semester-provider.jsx` | frontend | Q1-1, Q1-2, Q8-1, Q12 |
| `frontend/src/components/navigation/topbar.js` | frontend | Q8-2 |
| `frontend/src/app/dashboard/page.js` | frontend | Q1-3, Q11 |
| `frontend/src/components/planner/planner-panel.js` (`scopeReady` gate only) | frontend | R4-7 |
| `frontend/src/app/courses/page.js` (lines 7, 36-39, 81-92, loading/error render) | frontend | Q1-4, Q11 |
| `frontend/src/components/courses/course-select.js` (auto-select effect only) | frontend | Q6 |
| `frontend/src/lib/assistant-api.js` (`askQuestionStream` only) | frontend | Q5 |
| `frontend/src/app/assistant/page.js` (`handleSendMessage` only) | frontend | Q5 |
| `frontend/src/app/account/page.js` (`handleDeleteSemester` + hook read) | frontend | Q11 |
| `frontend/src/app/semesters/new/page.js` (submit / `handleStepClick` success paths + hook read) | frontend | Q11 |
| `frontend/src/lib/courses-api.js` (`fetchCourse` only) | frontend | Q9 |
| `frontend/src/app/semesters/[semesterId]/courses/new/page.js` (resume effect, `draftCourseId` init, `handleSave` guard, `handleStepClick`, Retry) | frontend | Q9 |
| `docs/features/semester-scope-provider-hardening.md` | planner (read-only for dev agents) | n/a |

No file is shared between agents. Validation scripts live in the scratchpad and are not committed.

## 10. Integration Plan

1. **Gate:** this branch contains F1/F2/A3. (The round-3 findings gate is cleared: a human accepted them as known limitations on 2026-12-29.)
2. The backend and frontend agents run in parallel against section 4.
3. The backend reports the B2 validation output, including the A21 runs before and after the fix.
4. The frontend reports lint and build before and after, plus the `findCurrentSemester` self-check.
5. Merge the backend, then the frontend.
6. **Contract check:** `askQuestionStream` sends `semester_id` in the JSON body, matching section 4.
7. **Manual integration test** on the dev stack (`scripts/dev-up.sh`). Set up one user with two semesters: A (contains today, with assignments and an embedded syllabus) and B (empty, not current).
   - **Q1:** clear the favorite. The topbar shows A, the dashboard data is A's, and the network tab shows **no** unscoped `GET /dashboard`, `/planner/today` or `/assignments`.
   - **Q1 last resort:** with no favorite and no semester containing today, the dashboard shows all semesters and the topbar shows "Select semester".
   - **Q12:** with A's `end_date` set to today, A stays effective all day.
   - **R4-6:** pick "All Semesters" in the original layout. The dashboard fetches unscoped data, does not hang, and `SemesterProgress` is hidden. Pick A again and it is scoped.
   - **R4-2 (failed resolution):** block `GET /api/v1/semesters` (or `/auth/me`), then hard-reload `/dashboard`.
     - Expect "Couldn't load your semesters." with Retry, and no scopable requests. Round-3 finding 1 predicts this step fails as specified.
     - Opening the Planner panel makes no `/planner/today` request.
     - Unblocking and then clicking Retry, or navigating away and back, recovers.
     - `/courses` never shows the full list while blocked.
     - `/assistant` does not send.
   - **R4-2 (failed refresh):** with A effective, block `/semesters` and edit a semester. The scope stays A.
   - **Q8:** log out, then log in as a different user without a reload. The topbar immediately shows the new user's data, with no previous-user or unscoped data. Repeat through the magic link. Round-3 finding 3A predicts a possible unscoped window.
   - **R4-3:** throttled B then A in quick succession gives a final favorite of A. Throttled click, then logout and login as another user: the new user's favorite is not overwritten.
   - **Q11:** creating a semester covering today (with no favorite) is used without a reload. Deleting the favorite on `/account` moves to the date-derived semester without a reload.
   - **Q6:** the grade calculator with no `courseId` auto-selects a course in the effective semester. A `?courseId=` deep link still wins.
   - **Q5:**
     - With B effective, "what's due?" gives the empty answer, and an A content question has no A sources.
     - With A effective, both work.
     - Pinning A's course while B is effective answers from A.
     - **A21:** pin a course with no assignments and ask "what's due?" in the streamed UI. You get the empty answer, not an error, and the turn is persisted.
   - **Q9:**
     - `/semesters/<B>/courses/new?courseId=<A course>` shows "Course not found", returns to the upload step, drops `courseId`, and Cancel does not delete.
     - The same holds for a non-TBD course in A.
     - A correct draft link loads.
     - With the backend stopped: a retryable error, `courseId` kept, Cancel non-destructive, Save blocked, and Retry recovers after restart.
8. **Risk tier: High.** B2 adds filters to queries scoped by user ownership. Q8 changes auth-adjacent client state. Q9 guards a destructive action (`deleteCourse`). Review runs `reviewer` + `codex-code-reviewer` + `codex-security-auditor` in parallel, then `reviewer` consolidation. An INCOMPLETE or ERROR result from `codex-security-auditor` leaves the security gate unresolved.

## 11. Testing Strategy

- **Backend:** the section 5 route-threading, service-filtering, course-pin precedence and A21 before/after checks. There is no pytest suite; do not create one.
- **Frontend helper self-check:** the `findCurrentSemester` boundary cases.
- **Lint:** a before/after baseline for both. **Build:** `npm run build`.
- **Manual end-to-end:** section 10 step 7.
- **Regression:**
  - The calendar page is unchanged.
  - Today's classes is unchanged.
  - With a favorite set, behaviour equals the shipped F1/F2/A3 behaviour.
  - Completing a planner item still refreshes the card, panel and dashboard.
  - The `SemesterHeading` local selection (including All Semesters) still re-scopes.
  - The topbar switch still sets the favorite.
  - The assistant works with a pinned course and with no semesters.
  - The wizard's fresh, skip, upload and correct-resume flows are unchanged, and the step-1 round trip keeps `courseId`.
  - Semester create, edit and delete still work.
- **Cross-user:** the B2 `search_user` second-user step. Q8 and R4-3 confirm that no previous-user state survives a re-login.
- **Round-3 findings:** the human picked option (a) (known limitations), so the agent reports which of findings 1-6 reproduce during the manual test, so the limitations are confirmed rather than assumed.

## 12. Acceptance Criteria

Q1/Q12:
- [ ] With no favorite and a semester containing today, every dashboard fetch carries that `semester_id`, and the header, pulse banner, topbar and data agree.
- [ ] The courses page filters to that semester and never shows the unscoped list while loading.
- [ ] With no favorite and no semester containing today (after a successful load), behaviour is exactly today's unscoped behaviour.
- [ ] A semester whose `end_date` is today counts as current all day (self-check output shown).
- [ ] The date predicate exists in one place (`findCurrentSemester`).

Q8 / scope resolution:
- [ ] After login (password or magic link) without a reload, the topbar and dashboard are scoped to the user's effective semester.
- [ ] After logout, the provider holds no previous-user data.
- [ ] If `getCurrentUser` or `fetchSemesters` fails, no scopable request (`/dashboard`, `/planner/today`, `/assignments`, `/ask/stream`) goes out unscoped. The dashboard shows a reachable Retry, and Retry or navigation recovers.
- [ ] A failed refresh keeps the previous known-good scope.
- [ ] A `setFavoriteSemester` response from an earlier session or an earlier rapid click is never applied.
- [ ] Opening the Planner panel before resolution fires no `GET /planner/today`.
- [ ] "All Semesters" fetches unscoped data and never hangs. An unresolved scope never fetches.

Q11:
- [ ] Creating, editing or deleting a semester is reflected in the topbar and dashboard without a reload. A deleted favorite never leaves the dashboard scoped to a nonexistent semester.
- [ ] The dashboard and courses page no longer call `fetchSemesters` themselves.

Q5 / A21:
- [ ] `POST /assistant/ask[/stream]` accepts an optional `semester_id`. A malformed value returns `422`; omitting it leaves behaviour unchanged.
- [ ] With `semester_id` and no `course_id`, task context, keyword matching and `search_user` use only that semester's courses.
- [ ] With `course_id` set, `semester_id` is ignored.
- [ ] A pinned course with no tasks on `/ask/stream` returns the empty `answer` event and records the turn (output before and after the fix shown).
- [ ] The assistant page sends the effective semester, and does not send while the scope is loading or has failed.

Q6:
- [ ] The grade calculator auto-selects a course in the effective semester if one exists, and otherwise the first course. A `courseId` deep link still wins.

Q9:
- [ ] A `courseId` with a different `semester_id`, a non-`"TBD"` code, or a 404 shows "Course not found", returns to the upload step and drops `courseId`. Save and Cancel cannot modify or delete it.
- [ ] A transient failure shows a retryable error, keeps `courseId`, leaves Cancel non-destructive and Save blocked, and Retry recovers.
- [ ] Changing `courseId` while mounted re-validates, and a stale in-flight validation never sets `draftCourseId` (round-3 finding 2).

General:
- [ ] The calendar page, Today's classes and the four course dialogs behave as before.
- [ ] `ruff check` and `npm run lint` show no new diagnostics, and `npm run build` succeeds (outputs shown).
- [ ] Every round-3 finding is either fixed or explicitly accepted by a human as a known limitation, with the decision recorded in this spec.

## 13. Risks and Open Questions

**Accepted known limitations (not blocking):** the round-3 Codex findings at the top of this spec. On 2026-12-29 a human chose option (a): all six are accepted as known limitations for v1, to be iterated on in a later hardening pass.

**Data isolation (scoped):** on the paths in section 1, every query filters on `Course.user_id`. If an agent finds a path that returns another user's data, **stop and escalate it as High-risk**.

**Related separate spec:** the `category_id` ownership gap in `create_assignment` / `update_assignment` is tracked in `docs/features/assignment-category-ownership-check.md`. It is not addressed here.

**> Q13 (needs a human decision, prominent): assistant conversation history is not semester-scoped.**
- Q5 scopes the **structured task data and retrieval**. However, `_build_history_messages` (`rag.py:408-418`) sends the last N messages of the open conversation to the LLM on every turn (`rag.py:421,470`), with no semester filter, and `Conversation` has no `semester_id`.
- If the user switches semesters mid-conversation, earlier answers about the previous semester stay in the prompt and can bias new answers.
- **Options:**
  - (a) Accept cross-semester continuity (the current spec).
  - (b) Start a new conversation or drop history when the effective semester differs. This needs `Conversation.semester_id` and a migration, shared with Q10.
  - (c) Frontend only: clear the selected conversation when the effective semester changes.
- None of these is implemented.

**Resolved decisions (recorded from the user and the prior review rounds):**
- **Q1:** when there is no favorite, default to the date-derived current semester. Go unscoped only as a last resort **after a successful load**. Implemented in Q1-1 to Q1-4.
- **Q5:** the assistant is semester-scoped. Implemented in B2 and Q5. A21 is fixed in B2.
- **Q6:** course pickers prefer the effective semester. Implemented for auto-selection.
- **Q8:** login re-syncs immediately, with explicit status, retry and generation guards. Implemented in Q8-1 and Q8-2, subject to round-3 findings 3A and 4.
- **Q9:** the wizard verifies the resumed draft's semester **and** its draft status, and tells a 404 apart from a transient error. Implemented in Q9, subject to round-3 finding 2.
- **Q12:** the end-date boundary is fixed with an inclusive calendar-day comparison. Before Q1 this predicate only drove a label; it now drives data scoping.
- **Q2 / Q3** (context, owned by the parent spec): the calendar stays time-based, and Today's classes is unchanged.

**Still open (need a human decision; not implemented):**
- **Q13:** conversation history scoping (above).
- **Q7: semester ownership.** Should `semester_id` params (including the new assistant field) return 404 when the user does not own the semester (`validate_semester_ownership`, `courses.py:42`)? Today this is not a leak; the result is empty.
- **Q6b: course list filtering.** The user wrote that `CourseSelect` "should be using the favorite semester's courses". As directed, only auto-selection changes. Should the dropdown *list* also be restricted to, or sorted by, the effective semester in the create-assignment, upload-material and event dialogs (A15) and in the assistant course-pin dropdown (A19)? Restricting it would hide other semesters' courses there.
- **Q6c:** if the effective semester has no courses, auto-select falls back to `courses[0]`, which is in another semester. The alternative is to select nothing. The spec keeps the fallback.
- **Q10: conversations list.** It is not semester-scoped (A20). Scoping it needs a migration and a rule for conversations with no course. Should a follow-up be approved? Related to Q13.
- **Q11 (partially fixed):**
  - *Fixed here:*
    - The provider's `semesters` is the scoping source of truth.
    - The dashboard and courses page read it.
    - The create, edit and delete paths call `refreshSemesterScope()`.
    - A favorite that is not in the list is ignored.
  - *Remaining, not fixed:*
    - `SemesterHeading` (`semester-heading.js:43-59`), `account/page.js:143-150` and `semester-select.js:25` keep their own display lists, which can go stale until they remount.
    - Multi-tab changes are not seen until a navigation retry or a reload.
    - After a deletion, `ON DELETE SET NULL` on `Course.semester_id` (`course.py:43`) leaves that semester's courses semester-less. They appear only in unscoped views and are excluded from every scoped view, including the assistant. Is that acceptable, or should deletion block or reassign courses?
    - See also round-3 finding 5.
- **TBD draft marker robustness (Q9):** a real course deliberately saved with the code "TBD" would look like a resumable draft, so Cancel could delete it via a crafted URL. This is accepted. An `is_draft` column would remove it, but needs a migration and is not proposed.

**Assumptions to verify during implementation:**
- `null` `semester_id` meaning "all semesters" is intended and kept.
- Constructing `RAGService()` does not need the network (see the section 5 fallback).
- `SemesterResponse` dates serialize so that the first 10 characters are `YYYY-MM-DD`.
- The dashboard unmounts across a session change.
- The provider's navigation retry does not loop on repeated failure.
- Other root providers (`KanbanColumnsProvider`, `ActionWheelPreferencesProvider`) may have the same mount-only issue as A13. They are not audited here.
- A pinned assistant conversation keeps its `course_id` pin across semesters. That is intended.
- F1/F2/A3, as shipped on `ui-overhaul`, match the parent spec's description (the `semesterId` props, the `fetchAssignmentsInRange` option, and the counter + ref guard). If they diverge, stop and report before implementing Q1-3.
