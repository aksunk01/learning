---
feature_id: grade-calculator-course-link-and-editable-score
feature_name: Grade Calculator Course Deep Link and Editable Category What-If Score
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

# Grade Calculator Course Deep Link and Editable Category What-If Score

Builds on the uncommitted, approved `autoSelectFirst` work on `ui-overhaul` (see `docs/features/grade-calculator-autoselect-course.md`). Do not revert or rework that change.

## Agent Coordination Rules (all agents)

- Read this whole spec before you change anything.
- Do only the work assigned to you. If your role is not required, stop without modifying files.
- Treat this spec and the API contract as read-only.
- If you need to change something outside your scope, ask for coordination first.
- Do not make unrelated changes.
- Never weaken tests to get an implementation to pass.
- When you finish, report the tasks you completed, the files you modified, your test/lint results, and any blockers.

## 1. Feature Overview

**Objective.** Two small fixes to the grade calculator:

1. **Course deep link.** The "Open Grade Calculator" button on a course's Grading tab should open the calculator with that course already selected and loaded.
2. **Editable category what-if score.** The "WHAT IF" score input for a category is currently disabled when the category has assignments. Make it editable for every category.

**Expected behavior.**

- Clicking "Open Grade Calculator" on course X navigates to `/grade-calculator?courseId=X`. The calculator shows X in the course dropdown and loads X's categories. It does not auto-select the first course.
- Opening `/grade-calculator` with no `courseId` behaves as it does today: it auto-selects the first course (`autoSelectFirst`).
- Users can type in any category's WHAT IF input, including categories with assignments. The projected grade and "What do I need?" update right away.
- If the user later edits an assignment score or points in that category, the category score is re-derived from the assignments and replaces the typed value. This is the existing behavior of `handleAssignmentChange`.
- "Reset scenario" restores all rows, including typed overrides, to the loaded values. This is existing behavior.

**Out of scope.** No backend or API changes. The selected course is not synced back into the URL when the user changes the dropdown. The calculator does not persist what-if values. The other links to `/grade-calculator` (the dock and the action wheel) are not changed. There is no new "override" indicator or lock UI.

## 2. Existing Architecture

- `frontend/src/components/courses/grading-tab.js` (`GradingTab({ courseId, token, onGradeChange })`): line 184-190 has `<Link href="/grade-calculator">`. `courseId` is already a prop.
- `frontend/src/app/grade-calculator/page.js` (client page, `GradeCalculatorPage`):
  - line 65: `const [courseId, setCourseId] = useState(null);`
  - line 84-131: the load effect runs on `[token, courseId]` and calls `fetchCourseGrade` and `fetchCourseAssignments`. On 401/403 it redirects to login. Any other error goes to `setError(err.message || ...)` and `setRows([])`, rendered at line 245.
  - line 139-156: `handleAssignmentChange` re-derives `row.score` via `computeCategoryScoreFromAssignments`.
  - line 158-160: `handleReset` restores from `initialRowsRef`.
  - line 225: `<CourseSelect ... value={courseId} onChange={setCourseId} autoSelectFirst />`.
  - line 306-313: the WHAT IF `<Input>` with `disabled={hasAssignments}`.
- `frontend/src/components/courses/course-select.js`: the auto-select effect (line 37-41) returns early when `value` is truthy, and fires at most once per mount (`hasAutoSelected` ref).
- `useSearchParams` precedent: `frontend/src/app/semesters/new/page.js` (line 23) and `frontend/src/app/semesters/[semesterId]/courses/new/page.js` (line 98). Neither wraps the hook in `<Suspense>`, and nothing under `frontend/src/` uses `Suspense` today.
- Next.js version is `16.3.1`. `frontend/node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md` (lines 82-88, 180-181) says that if a static page calls `useSearchParams` from a Client Component outside a `<Suspense>` boundary, **production builds fail** ("Missing Suspense boundary with useSearchParams"). Dev mode does not show this. `/grade-calculator` has no dynamic segment, so it is a static route, and it needs a Suspense boundary. Do not copy the semester pages' unwrapped pattern here.
- Backend (read-only, verified): `backend/app/api/v1/grading.py:190-193` `get_course_grade` calls `get_owned_course(course_id, db, current_user)`, which returns 404 for a course the user does not own or that does not exist. A non-UUID `courseId` fails FastAPI path validation with a 422. `fetchCourseAssignments` is owner-scoped in the same way. `frontend/src/lib/api-helpers.js:14-20` builds `"<failureMessage>: <status> - <detail>"`, so the existing error path shows a readable message. No backend change is needed.

## 3. Execution Strategy

One frontend agent, one pass. There are no dependencies and nothing to parallelize.

## 4. API Contract

No API changes. The existing endpoints are `GET /api/v1/courses/{course_id}/grade` and the course assignments list. Both are already owner-scoped.

## 5. Backend Implementation

**Required: No.** Backend agent: exit without modifying files.

## 6. Frontend Implementation

**Required: Yes.**

### Task A: Pass the course id from the Grading tab

`frontend/src/components/courses/grading-tab.js` line 185: change the `href` to `` `/grade-calculator?courseId=${courseId}` ``. Course ids are UUIDs, so they need no encoding. Change nothing else in this file.

### Task B: Initialize `courseId` from the query param

In `frontend/src/app/grade-calculator/page.js`:

1. Import `useSearchParams` from `next/navigation` and `Suspense` from `react`.
2. Rename the current component to a non-exported `function GradeCalculator()`. Inside it, add:
   ```js
   const searchParams = useSearchParams();
   const [courseId, setCourseId] = useState(() => searchParams.get("courseId"));
   ```
   This replaces `useState(null)`. `get` returns `null` when the param is absent, so the no-param behavior is unchanged.
3. Add a new default export:
   ```js
   export default function GradeCalculatorPage() {
     return (
       <Suspense fallback={null}>
         <GradeCalculator />
       </Suspense>
     );
   }
   ```
   A `null` fallback is fine. The page renders nothing useful until the token loads anyway.

**Why there is no race with `autoSelectFirst`:** `courseId` is non-null from the first render, so it is set before `CourseSelect`'s `fetchCourses` (which waits for the token) resolves. The auto-select effect returns early on a truthy `value` every time it runs. `CourseSelect` never emits `null` without `allowNone`, so `value` cannot become empty later in the mount. No change to `course-select.js` is needed. Do not modify that file.

**Invalid or foreign `courseId`:** no special handling. The existing load effect shows the API error message (for example "...: 404 - Course not found") through the existing `error` paragraph, and rows stay empty. The dropdown trigger shows its placeholder because the id matches no item. The user can pick a course from the dropdown, which clears the error (`setError("")` at the start of `loadGrade`). Do not add a fallback to the first course. That would mask the bad link.

Do not write the dropdown selection back into the URL.

### Task C: Make the category WHAT IF input editable

In `frontend/src/app/grade-calculator/page.js` line 310, remove `disabled={hasAssignments}`. Leave everything else as it is:

- Typing calls the existing `handleRowChange(row.id, "score", value)`, so the typed value becomes `row.score` and feeds `result`.
- `handleAssignmentChange` keeps overwriting `row.score` with the derived value when the assignments give a computable score. This is intended: the last edit wins.
- `handleReset` is unchanged.

`hasAssignments` is still used for the expand toggle and the assignment list, so keep the variable.

### Accessibility

No change from today. Removing `disabled` makes the input focusable and editable by keyboard.

### Frontend tests

There is no frontend test suite. Validation is lint plus manual checks (section 11).

## 7. Database Changes

None.

## 8. Infrastructure Changes

None. No new dependencies or environment variables.

## 9. File Ownership

| File | Owner |
|---|---|
| `frontend/src/components/courses/grading-tab.js` | frontend |
| `frontend/src/app/grade-calculator/page.js` | frontend |

`frontend/src/components/courses/course-select.js` is read-only for this feature.

## 10. Integration Plan

Single agent and single merge. There is no contract to validate. The changes stack on the uncommitted `autoSelectFirst` changes in `page.js` and `course-select.js` on `ui-overhaul`. Keep those changes intact.

## 11. Testing Strategy

From `frontend/`:

- `npx eslint src/app/grade-calculator/page.js src/components/courses/grading-tab.js`: must pass with no new errors.
- `npm run build`: recommended. This confirms the Suspense boundary satisfies the static-prerender check, which dev mode does not exercise. If the build fails for reasons unrelated to these files, report that and do not fix it.

Manual checks (`npm run dev`):

1. On course B (not the first course in the dropdown), go to the Grading tab and click "Open Grade Calculator". The URL is `/grade-calculator?courseId=<B>`, the dropdown shows B, and B's categories load. It never flashes or loads the first course.
2. Open `/grade-calculator` from the dock. The first course is auto-selected, as before.
3. Open `/grade-calculator?courseId=<random-uuid>`. The error message shows and there is no crash. Picking a course from the dropdown loads it and clears the error.
4. Open `/grade-calculator?courseId=not-a-uuid`. The error message shows (422) and there is no crash.
5. For a category with assignments, type in WHAT IF. The value changes, and the projected grade and required average update.
6. Then expand that category and edit an assignment score. The category WHAT IF is re-derived from the assignments.
7. Click "Reset scenario". All category and assignment values return to their loaded values.
8. Regression: categories without assignments are still editable, weights are still editable, and the target input still works.

## 12. Acceptance Criteria

- [ ] The Grading tab button links to `/grade-calculator?courseId=<that course id>`.
- [ ] The calculator opened with `courseId` shows and loads that course, and does not auto-select the first course.
- [ ] The calculator opened without `courseId` still auto-selects the first course.
- [ ] An invalid or foreign `courseId` shows the existing error message, no data from another user, and no crash. The dropdown can still recover.
- [ ] The WHAT IF input is enabled for every category, including those with assignments.
- [ ] Typed WHAT IF values drive the projected grade and the "What do I need?" result.
- [ ] Editing an assignment re-derives and overwrites that category's WHAT IF score.
- [ ] Reset restores all loaded values.
- [ ] `useSearchParams` is inside a `<Suspense>` boundary. ESLint passes on the touched files.
- [ ] Only `grading-tab.js` and `grade-calculator/page.js` are modified. No backend files change.

## 13. Risks and Open Questions

- **Open question: how an override and assignment edits interact.** The spec uses "last edit wins": a typed category score is overwritten the next time an assignment in that category is edited. The alternative is a sticky override. Once the user types a category score, assignment edits stop changing it until Reset, or until the user clears the field. That needs a per-row `scoreOverridden` flag and slightly more logic. It is more predictable if the user types and then tweaks assignments, but the assignment list then silently stops affecting the total. Confirm which one you want. The default is last-edit-wins.
- **Risk: dropdown can drift from the URL.** After a deep link, changing the dropdown does not update `?courseId=`. A reload returns to the linked course. This is acceptable for now. URL sync was deliberately left out.
- **Risk: Suspense requirement.** Without the boundary, `next build` fails, but dev works. The existing semester pages call `useSearchParams` without Suspense. They may already break prod builds, or they may be dynamic for another reason. That is out of scope here, but flag it if `npm run build` reports them.
- **Assumption:** the user can see the WHAT IF value changing. No visual "overridden" marker is added.
