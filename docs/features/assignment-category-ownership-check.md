---
feature_id: assignment-category-ownership-check
feature_name: Assignment category_id ownership check
complexity: simple
execution_mode: single
required_agents: [backend]
frontend_required: false
backend_required: true
database_migration_required: false
api_contract_update_required: false
infrastructure_changes_required: false
merge_order: [backend]
status: draft
risk_tier: high
---

# Assignment category_id ownership check

This spec follows up on a finding from the `semester-scoping-audit` Codex review. The user asked for it as a separate spec.

## Agent Coordination Rules

- Read this whole spec before you change anything.
- Do only the work assigned to your role. Only the `backend` agent is required. A frontend agent, if one is launched, must exit without modifying files.
- Treat this spec and the API contract as read-only.
- If you need to change something outside your scope, stop and ask for coordination.
- Do not make unrelated changes. That includes the pre-existing items in section 13.
- Never weaken a check or a test to make the implementation pass.
- When done, report the tasks you completed, the files you modified, the exact command output from validation, and any blockers.

## 1. Feature Overview

**Objective:** Close an ownership gap. Today `create_assignment` and `update_assignment` attach any existing `GradingCategory` id to an assignment, even when the category belongs to a different course or to a different user.

**Confirmed bug (verified against current code on `ui-overhaul`):**

- `backend/app/api/v1/assignments.py:242-275` `create_assignment` checks that `course_id` belongs to `current_user` (lines 250-263). It then builds `Assignment(course_id=course_id, **assignment_data.model_dump(exclude_unset=True))`, which passes the client-supplied `category_id` straight through.
- `backend/app/api/v1/assignments.py:674-702` `update_assignment` checks that the assignment's course belongs to `current_user` (lines 678-692). It then runs `setattr` for every field in `assignment_update.model_dump(exclude_unset=True)`, and that includes `category_id`.
- `category_id: UUID | None = None` is present on both `AssignmentUpdate` (`backend/app/schemas/assignment.py:37`) and `AssignmentCreate` (`:169`).
- `Assignment.category_id` (`backend/app/models/assignment.py:64-69`) is a plain FK to `grading_categories.id` with `ondelete="SET NULL"`. The database only checks that the row exists. It does not check course or user.
- `GradingCategory.course_id` (`backend/app/models/grading_category.py:20-25`) is the only link from a category to its course, and through the course to its owner. Neither endpoint compares it to the assignment's course.

**What is exposed:** `AssignmentResponse` (`backend/app/schemas/assignment.py:230-267`) and `AssignmentDetailResponse` (`:120-159`) both serialize `category: GradingCategoryResponse | None`. That is the `Assignment.category` relationship (`models/assignment.py:169-172`). `GradingCategoryResponse` (`backend/app/schemas/grading_category.py:56-67`) returns the category's `id`, `course_id`, `material_id`, `name`, `weight_percent`, `created_at` and `updated_at`. The leak is not limited to the create/update response. It persists: every later list or detail read of that assignment (`GET /courses/{id}/assignments`, `GET /assignments`, `/upcoming`, `/overdue`, `/assignments/{id}`) keeps returning the foreign category.

**Cross-user leakage is possible (re-verified, not assumed).** No query in either path filters categories by `Course.user_id`, and the FK accepts any existing row. If user A submits the UUID of a category in user B's course, the assignment saves and the response contains B's category name, weight, course UUID and material UUID. See section 13 for how severe this is.

**Expected behavior after the fix:**

- If `category_id` is non-null, it must reference a `GradingCategory` whose `course_id` equals the assignment's course, and that course must be owned by `current_user`. Otherwise the request returns `404 {"detail": "Grading category not found"}` and nothing is created or changed.
- `category_id` omitted, or set to an explicit `null` (meaning uncategorize), behaves exactly as it does today.

**Out of scope:** Cleaning up existing rows. The URL `course_id` that `update_assignment` ignores (section 13). The frontend. Any other endpoint.

## 2. Existing Architecture

- **Pattern to reuse:** `_get_owned_category(course_id, category_id, db, current_user)` in `backend/app/api/v1/grading.py:34-52`. It joins `GradingCategory` to `Course`, filters on `GradingCategory.id == category_id`, `GradingCategory.course_id == course_id` and `Course.user_id == current_user.id`, and raises `404 "Grading category not found"`. It checks exactly what this fix needs, so **import and call it**. Do not write a parallel query.
- **Import safety (checked):** `grading.py` imports only `app.api.auth`, `app.api.v1.courses`, models, schemas, `services.grade_calculation` and `services.grading_processing`. None of these import `app.api.v1.assignments`, so `from app.api.v1.grading import _get_owned_category` in `assignments.py` creates no cycle. There is precedent for importing across router modules: `grading.py` and `assistant.py` both import `get_owned_course` from `courses.py`.
- **Where the course comes from:**
  - In `create_assignment`, use the `course_id` path parameter, which the function has already verified as owned.
  - In `update_assignment`, use `assignment.course_id`. The router prefix is `/courses/{course_id}/assignments`, but `update_assignment` does not declare `course_id`, so FastAPI ignores the URL value. It must not be used.
- **Frontend (no change needed, verified):**
  - `frontend/src/components/assignments/create-assignment-dialog.js:65-75` fills the category dropdown from `fetchGradingCategories(courseId)` for the same `courseId` it posts to (line 100).
  - `edit-assignment-dialog.js:91-101` loads categories for `assignment.course_id` and patches that same course (line 130).
  - Both send `category_id: data.categoryId || null`.
  - No legitimate client sends a category from another course, so the fix does not break compatibility.
- **No other writer:** a grep shows nothing else in `backend/app` assigns `category_id` (extraction services do not set it).

## 3. Execution Strategy

One `backend` agent, single mode. It edits one file. Nothing can run in parallel.

## 4. API Contract

No new endpoints and no schema changes. The only behavior change is a new error response on two existing endpoints:

| Endpoint | New condition | Response |
|---|---|---|
| `POST /api/v1/courses/{course_id}/assignments` | `category_id` non-null and not a category of `course_id` owned by the caller | `404 {"detail": "Grading category not found"}` |
| `PATCH /api/v1/courses/{course_id}/assignments/{assignment_id}` | `category_id` present, non-null, and not a category of the assignment's course owned by the caller | `404 {"detail": "Grading category not found"}` |

- **Auth:** unchanged (`get_current_user`).
- **Why 404:** it reuses the existing helper's status and message. It also gives the same response for "does not exist", "other course" and "other user's", so the endpoint does not reveal whether a UUID exists. Note that `link_assignment_materials` uses 400 for its cross-course check. This spec deliberately follows the grading-category helper, because that helper is the convention for categories.
- **Error precedence:** the existing course/assignment 404 still fires first. Pydantic 422 validation is unchanged.
- **Compatibility:** backward compatible for every legitimate caller (section 2). It only rejects requests that should never have succeeded. The iOS client contract does not change.

## 5. Backend Implementation

**Required: Yes**

File: `backend/app/api/v1/assignments.py` only.

1. Add `from app.api.v1.grading import _get_owned_category` to the imports.
2. In `create_assignment`, after the `course is None` check and before the `Assignment(...)` construction:
   ```python
   if assignment_data.category_id is not None:
       _get_owned_category(course_id, assignment_data.category_id, db, current_user)
   ```
3. In `update_assignment`, after `update_data = assignment_update.model_dump(exclude_unset=True)` and before the `setattr` loop:
   ```python
   if update_data.get("category_id") is not None:
       _get_owned_category(assignment.course_id, update_data["category_id"], db, current_user)
   ```
   The check must come before any `setattr`. That way a rejected request leaves the ORM object unchanged and nothing gets committed.
4. Do not change the `category_id: None` path. Uncategorizing must still work.
5. Do not rename, move or duplicate `_get_owned_category`. Do not touch `grading.py`.

**Security requirements:**

- Validate the course from the server-side owned record (`course_id` already verified, or `assignment.course_id`). Never trust the URL `course_id` in `update_assignment`.
- Raise before `db.add` or `setattr`.

**Validation (there is no pytest suite; do not add one to the repo):**

1. Lint from `backend/`: run `ruff check app/api/v1/assignments.py` before and after the change. The change must add no new diagnostics.
2. Import check: `PYTHONPATH=. python -c "import app.main; from app.api.v1.assignments import create_assignment, update_assignment; print('ok')"`.
3. In-process request check. This is required and uses the same approach as `docs/features/semester-scoping-audit.md` section 5.
   - Write the script in the session scratchpad, not in the repo, and run it from `backend/` with `PYTHONPATH=. python <script>`.
   - Build the client with `fastapi.testclient.TestClient(app.main.app)`.
   - Override `app.db.dependencies.get_db` with a session bound to a connection inside an outer transaction that is rolled back at the end, against dev Postgres.
   - Override `app.api.auth.get_current_user` to return user A.
   - Seed:
     - user A with courses A1 and A2, category `cA1` in A1 and `cA2` in A2
     - user B with course B1 and category `cB1`
     - an assignment `x` in A1 with `category_id = cA1`

     Fill every non-null column the models require (`app/models/user.py`, `course.py`, `grading_category.py`).
   - Assert each of the following:
     1. `POST /api/v1/courses/{A1}/assignments` with `category_id = cB1` returns 404 `"Grading category not found"`, and A1's assignment count is unchanged.
     2. The same POST with `category_id = cA2` (same user, other course) returns 404, and the count is unchanged.
     3. The same POST with `category_id = <random uuid4>` returns 404.
     4. The same POST with `category_id = cA1` returns 201, and `body["category"]["id"] == cA1`.
     5. The same POST with no `category_id`, and with `category_id: null`, returns 201 and `category_id is None`.
     6. `PATCH /api/v1/courses/{A1}/assignments/{x}` with `category_id = cB1` returns 404. After `db.expire_all()`, `x.category_id == cA1` still holds. Repeat with `cA2`.
     7. `PATCH /api/v1/courses/{A2}/assignments/{x}` with `category_id = cA2` returns 404. This checks that the URL course is not used.
     8. `PATCH` on `x` with `{"category_id": null}` returns 200 and `category_id is None`. Then PATCH with `cA1` returns 200.
     9. `PATCH` on `x` with only `{"title": "t"}` returns 200, and the category is unaffected.
   - Paste the script's output into the report. If dev Postgres is not running, report this check as BLOCKED. Do not claim it passed.

## 6. Frontend Implementation

**Required: No.** The frontend agent must exit without modifying files. The dialogs already send only same-course categories (section 2).

## 7. Database Changes

None. The fix is validation only, with no migration. An optional read-only audit query for the operator is in section 13.

## 8. Infrastructure Changes

None.

## 9. File Ownership

| File | Owner | Access |
|---|---|---|
| `backend/app/api/v1/assignments.py` | backend | modify |
| `backend/app/api/v1/grading.py` | none | read-only (import only) |
| `backend/app/schemas/assignment.py`, `backend/app/models/*` | none | read-only |
| `frontend/**` | none | do not touch |

## 10. Integration Plan

1. The backend agent implements section 5 and runs all three validation steps.
2. Review is **High** risk tier under AGENTS.md, because the change touches ownership and data isolation. Run `reviewer`, `codex-code-reviewer` and `codex-security-auditor` in parallel, then run `reviewer` consolidation. If `codex-security-auditor` returns INCOMPLETE or ERROR, the security gate stays unresolved.
3. Manual smoke test: open the create and edit assignment dialogs on a course page, pick a category, save, and confirm it persists. Then set it back to "Uncategorized".

## 11. Testing Strategy

- **Contract and security:** section 5 step 3, which covers cross-user, cross-course, nonexistent, valid and null cases for both endpoints, and confirms nothing is persisted on rejection.
- **Regression:**
  - Create and edit without `category_id` still work (5.3.5 and 5.3.9).
  - Uncategorize still works (5.3.8).
  - The frontend dialogs still work (10.3).
- **Lint:** `ruff check`, comparing before and after.
- No frontend build is needed because the frontend does not change.

## 12. Acceptance Criteria

- [ ] `POST .../courses/{A1}/assignments` with a category from another user's course returns 404 and creates no row.
- [ ] `POST` with a category from another of the caller's own courses returns 404 and creates no row.
- [ ] `PATCH .../assignments/{x}` with a foreign category (cross-user or cross-course) returns 404, and `x.category_id` is unchanged in the database.
- [ ] `PATCH` validates against `assignment.course_id`, not the URL `course_id`.
- [ ] A same-course category is accepted on both endpoints, and the response's `category.id` matches it.
- [ ] Omitting `category_id`, or sending `null`, behaves as before.
- [ ] Only `backend/app/api/v1/assignments.py` is modified. `_get_owned_category` is reused, not duplicated.
- [ ] `ruff check` reports no new diagnostics. The import check prints `ok`. The request-check output is included in the report.

## 13. Risks and Open Questions

1. **Primary concern: cross-user read exposure (confirmed possible).**
   - **Exposure:** user A can attach user B's category to A's own assignment. A then reads B's category `name`, `weight_percent`, `course_id` and `material_id` through every assignment response, and keeps reading them until the category is deleted.
   - **Mitigation:** category ids are random `uuid4` values (`grading_category.py:16`), so A must already know the UUID. In practice that limits the attack to UUIDs leaked some other way.
   - **No write path into B's data was found:**
     - `compute_course_grade` (`services/grade_calculation.py:10-21`) selects assignments by `course_id`, so B's grade is unaffected.
     - Nothing reads `category.assignments` (verified by grep).
     - Deleting B's category only nulls A's FK (`SET NULL`).
   - **Framing:** read-only cross-tenant metadata disclosure, plus an existence oracle on category UUIDs (save succeeds vs. FK error). It is not data modification.
2. **Same-user cross-course integrity.** Today an assignment can point at another course's category. `compute_course_grade` and the RAG grade lookup (`services/rag.py:231-234`) then silently drop it: it counts as neither categorized nor "uncategorized graded" (`grade_calculation.py:83`). After the fix, new bad links can no longer be created.
3. **Existing bad rows (decision needed).** The fix does not repair rows that already exist. The operator can count them with this optional read-only query: `SELECT a.id FROM assignments a JOIN grading_categories g ON g.id = a.category_id WHERE g.course_id <> a.course_id;`. If it returns anything, a human must decide whether to null those `category_id` values, through a reviewed one-off script or migration under a separate approval. This spec does not do it.
4. **Pre-existing, out of scope:** `update_assignment` sits under `/courses/{course_id}/...` but ignores `course_id`, so a PATCH with a mismatched URL course still updates the assignment. Ownership is still enforced through the assignment's course, so this is not a security hole. The fix deliberately does not rely on the URL value. Should a separate follow-up make the URL course authoritative? Human decision.
5. **Importing a `_`-prefixed helper** across modules is a small convention stretch. The alternative is duplicating the query. Reuse was chosen to keep one source of truth. If a reviewer objects, renaming it public is a two-file change and would need approval.
6. **Status code:** 404 (matching the helper) rather than 400 (matching `link_assignment_materials`). Approve or override before implementation.
