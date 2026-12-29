---
feature_id: grade-calculator-autoselect-course
feature_name: Grade Calculator Auto-Select First Course
complexity: simple
execution_mode: single
required_agents:
  - frontend
frontend_required: true
backend_required: false
database_migration_required: false
api_contract_update_required: false
infrastructure_changes_required: false
merge_order:
  - frontend
status: draft
---

# Grade Calculator Auto-Select First Course

This spec replaces the dropped `grade-calculator-empty-skeleton` spec. Do not build a skeleton.

## Agent Coordination Rules (all agents)

- Read this whole spec before you change anything.
- Do only the work assigned to you. If your role is not required, stop without modifying files.
- Treat this spec and the API contract as read-only.
- If you need a change outside your scope, ask for coordination. Do not make the change yourself.
- Do not make unrelated changes.
- Never weaken tests or lint rules to get an implementation to pass.
- When you finish, report the tasks you completed, the files you modified, your lint and test results, and any blockers.

## 1. Feature Overview

**Objective:** When the grade calculator page opens, select the first course in the course dropdown automatically, so the user does not start on an empty page.

**Expected behavior:**
- After the course list loads, if no course is selected and the user has at least one course, the page selects the first course. The grade data for that course then loads through the existing `courseId` effect.
- The user can still switch courses with the dropdown.
- If the user has zero courses, or the course fetch fails, nothing is selected. The existing hint "Select a course to load its grading categories." stays on screen.
- A course that is already selected is never replaced by the auto-select.

**Out of scope:** skeleton or placeholder UI, remembering the last selected course (localStorage or URL), changing course ordering, any backend change, and changing other `CourseSelect` callers.

## 2. Existing Architecture

- `frontend/src/app/grade-calculator/page.js`
  - Line 65: `const [courseId, setCourseId] = useState(null)`.
  - Line 225: `<CourseSelect token={token} value={courseId} onChange={setCourseId} />`.
  - Lines 84-131: an effect keyed on `[token, courseId, router]` loads the grade and assignments for the selected course. Auto-selecting the course triggers this effect, so no new loading code is needed.
  - Lines 247-249: the `!courseId` hint text.
  - Nothing on the page sets `courseId` back to `null`.
- `frontend/src/components/courses/course-select.js`: fetches courses with `fetchCourses(token)` (from `@/lib/courses-api`) into internal `courses` state. On error, `courses` becomes `[]`. Current props are `token`, `value`, `onChange`, `allowNone`, and `noneLabel`. Options are rendered in the order the API returns them.
- Other `CourseSelect` callers, which must not change behavior:
  - `frontend/src/components/assignments/create-assignment-dialog.js`
  - `frontend/src/components/calendar/create-event-dialog.js`
  - `frontend/src/components/calendar/edit-event-dialog.js`
  - `frontend/src/components/courses/upload-course-material-dialog.js`

  None of them pass the new prop, so they keep their current behavior. Several of them rely on an empty or "No course" starting value.
- Backend ordering, read only: `GET /courses` in `backend/app/api/v1/courses.py` (lines 106-108) runs `db.query(Course).filter(Course.user_id == current_user.id).all()` with **no `ORDER BY`**. "First" therefore means whatever order Postgres returns. In practice this is usually insertion order, but it is not guaranteed. See section 13.

### Approach decision

| Option | Pros | Cons |
|---|---|---|
| **A. Opt-in `autoSelectFirst` prop on `CourseSelect` (chosen)** | One fetch. About 6 lines in one component. Other callers are unaffected because the prop defaults to `false`. | Adds a small behavior flag to a shared component. |
| B. Page calls `fetchCourses` itself and sets `courseId` | No change to the shared component. | Fetches the same course list twice, and the page and dropdown can disagree on which course is first. |

Option A is chosen.

## 3. Execution Strategy

One frontend agent works on its own. No parallel or sequential coordination is needed.

## 4. API Contract

No API changes. The page uses the existing `GET /courses` endpoint as it is.

## 5. Backend Implementation

**Required: No.** The backend agent should exit without modifying files.

## 6. Frontend Implementation

**Required: Yes.**

### Task 1: `frontend/src/components/courses/course-select.js`

- Add the prop `autoSelectFirst = false`.
- After courses load, when `autoSelectFirst` is true, `value` is empty, and `courses.length > 0`, call `onChange(courses[0].id)`. Do this **once** per mount, guarded by a `useRef` flag, so the component never re-selects after the user has made a choice.
- Suggested shape: a separate `useEffect` keyed on `[autoSelectFirst, courses, value, onChange]`, guarded by the ref flag. Other shapes are fine if they meet the same rules.
- If `npm run lint` flags a parent state update inside an effect (`react-hooks/set-state-in-effect`), defer the call with `Promise.resolve().then(...)`, as `page.js` already does on lines 81 and 86. Do not disable the lint rule.
- Do not change the fetch, the error handling, or the rendering.

### Task 2: `frontend/src/app/grade-calculator/page.js`

- On line 225, pass `autoSelectFirst` to `CourseSelect`. Make no other changes. Keep the hint on lines 247-249 for the zero-courses and fetch-error cases.

**UX and accessibility:** no new UI. The hint may show briefly while the course list loads; this is acceptable. The dropdown stays fully keyboard and screen-reader usable through the existing shadcn `Select`.

**Tests:** the frontend has no automated test suite. Validate with lint and the manual checks below.

## 7. Database Changes

None.

## 8. Infrastructure Changes

None. No new dependencies, environment variables, Docker, or CI changes.

## 9. File Ownership

| File | Owner |
|---|---|
| `frontend/src/components/courses/course-select.js` | frontend |
| `frontend/src/app/grade-calculator/page.js` | frontend |

## 10. Integration Plan

This is a single frontend change with no contract changes. The merge order is frontend only.

## 11. Testing Strategy

- Run `cd frontend && npm run lint`. It must pass with no new errors or warnings in the two touched files.
- Manual checks, with `scripts/dev-up.sh` running:
  1. For a user with 2 or more courses, opening `/grade-calculator` shows the first dropdown course already selected, and its categories load.
  2. Switching to another course works and stays switched. It does not snap back to the first course.
  3. For a user with 0 courses, the dropdown is empty, the hint text shows, and there are no console errors.
  4. With the course fetch failing (for example, backend stopped), the hint text shows, nothing is selected, and the page does not crash.
  5. Regression: open the create-assignment, create-event, edit-event, and upload-material dialogs. Their course selects start in the same state as before, with no auto-selection.

## 12. Acceptance Criteria

- [ ] On load, the grade calculator selects the first course returned by `GET /courses` and loads its grade data, with no user action.
- [ ] A course the user picks is never overridden by the auto-select.
- [ ] With zero courses or a failed fetch, nothing is selected and "Select a course to load its grading categories." is shown.
- [ ] The course list is fetched only once per page load (the existing `CourseSelect` fetch).
- [ ] The other four `CourseSelect` callers behave the same as before.
- [ ] `npm run lint` passes.

## 13. Risks and Open Questions

- **Course order is not deterministic.** `GET /courses` has no `ORDER BY`, so "first" is whatever Postgres returns. It is usually insertion order but can change, for example after updates or a vacuum. The fix would be a backend `order_by` (by name or created_at), but that is a backend change and is **out of scope**. It needs a human decision if a stable "first" matters.
- There is a brief flash of the hint text before the auto-select runs. This is accepted. Hiding it would bring back the dropped loading or skeleton work.
- Assumption: the page never resets `courseId` to `null`. The once-per-mount ref guard keeps the component correct even if that changes later.
