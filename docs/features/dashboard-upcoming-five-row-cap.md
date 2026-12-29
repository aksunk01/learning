---
feature_id: dashboard-upcoming-five-row-cap
feature_name: Dashboard Upcoming Assignments Five-Row Cap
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

# Dashboard Upcoming Assignments Five-Row Cap

Branch: `ui-overhaul`.

## Agent Coordination Rules (all agents)

- Read this whole spec before you change anything.
- Do only the work assigned to you. If your role is not required, stop without modifying files.
- Treat this spec and the API contract as read-only.
- If you need a change outside your scope, ask for coordination. Do not make the change yourself.
- Do not make unrelated changes.
- Never weaken tests or lint rules to get an implementation to pass.
- When you finish, report the tasks you completed, the files you modified, your lint and build results, and any blockers.

## 1. Feature Overview

**Objective:** On the standard dashboard, the "Upcoming assignments" card shows at most 5 rows. If there are more than 5, the list scrolls. If there are fewer than 5, the card is only as tall as its content.

**User request:** "For the dashboard I want the upcoming assignments to only extend as far as the first 5 assignments, and if there are more than 5 assignments it should be scrollable, if there are less than 5 assignments then it should be sized to that."

**Expected behavior:**
- **More than 5 items** (after the type filter): the list's visible height is exactly the height of the first 5 rows, measured from the DOM. The remaining rows are reached by scrolling inside the list. The card's header (title, count badge, type filter, "Sorted by urgency") does not scroll.
- **Exactly 5 items:** all 5 rows are visible. The list does not scroll and the card is sized to them.
- **1 to 4 items:** the card is sized to its header plus those rows. It no longer stretches to the bottom of the viewport.
- **0 items:** the card is sized to its header plus the existing "No assignments to show" message.
- **Type filter changes** (All / Assignments / Exams / Projects): the cap is recalculated from the new filtered list, so the card grows or shrinks to match.
- **Mixed row heights:** a row is taller when it has the course-name pill. A row has no pill when `getCourseName` returns `null`, meaning the course is not in `course_summaries`. A long course name can also wrap. The cap is always the real rendered height of rows 1 to 5, never a guessed constant.
- **Short viewport:** if the 5-row card would be taller than the space available in the row, the card is still capped to the row height and the list scrolls. This matches the current behavior.
- The count badge still shows the total filtered count, not 5.
- Row content, sort order, click behavior, and styling do not change.
- The right column (`TodayClassesCard` + `AiPlannerCard`) keeps its current behavior and still stretches to the full row height.

**Out of scope:**
- `frontend/src/components/dashboard/original-dashboard.js` and every non-"standard" layout. The user's wording refers to the "Upcoming assignments" card in the current default (standard) layout.
- A "show more" / "view all" control. Changes to the data limit or the API. Changes to `frontend/src/app/dashboard/page.js`.
- Making the 5-row limit configurable.

## 2. Existing Architecture

- `frontend/src/components/dashboard/standard-dashboard.js`
  - Lines 67-78: `sortedItems` / `filteredItems` (overdue + upcoming, sorted by due date, then filtered by `typeFilter`). These stay as they are.
  - Line 132: row container `flex w-full min-h-0 flex-1 items-stretch gap-4`.
  - Line 133: card `flex min-w-0 flex-1 flex-col rounded-[14px] border border-border bg-card`. Because the row uses `items-stretch`, the card stretches to the full row height.
  - Line 161: list `w-full min-h-0 flex-1 overflow-y-auto border-t border-border`. `flex-1` makes the list fill the card.
  - Lines 162-200: empty-state `<p>`, or one `<button>` per row (`py-3`, title line, optional course pill). Rows are the direct children of the list div.
  - Lines 204-211: right column `flex w-[416px] shrink-0 flex-col gap-2.5`.
- `frontend/src/app/dashboard/page.js` line 465: the standard layout is rendered inside `h-dvh ... overflow-hidden`, so the dashboard fills the viewport and the row at line 132 gets a definite height. Do not modify this file.
- No new dependencies are needed. Use React `useRef` / `useLayoutEffect` and the browser `ResizeObserver`.

## 3. Execution Strategy

- One agent: `frontend`. Single execution. No parallel work.
- No dependencies on other agents.

## 4. API Contract

No API changes are required. The data source and the response shape stay the same.

## 5. Backend Implementation

**Required: No.** The backend agent must exit without modifying any files.

## 6. Frontend Implementation

**Required: Yes.** All changes go in `frontend/src/components/dashboard/standard-dashboard.js`.

### Why measure instead of using a fixed max-height

Rows with and without the course pill differ in height (roughly 44px vs. 70px), and long course names can wrap. A constant like `max-h-[350px]` would show about 8 rows when no row has a pill, or cut off part of a row. Making every row the same height would change the design. Measuring the 5th row's bottom edge is the smallest approach that stays correct.

### Tasks

1. **Constant:** add `const VISIBLE_ROW_LIMIT = 5;` near `TYPE_FILTERS`.

2. **Card stops stretching (line 133):** add `self-start max-h-full` to the card's classes.
   - `self-start` sizes the card to its content. The sibling right column keeps the row's default `items-stretch` behavior.
   - `max-h-full` keeps the card from growing past the row on short viewports.
   - Keep `flex-1` (width) and `min-w-0`.

3. **List sizing (line 161):** remove `flex-1` and keep `min-h-0 overflow-y-auto`. Add `relative` so the rows' `offsetTop` is measured from the list. The list should then be content-height, and still able to shrink and scroll when the card hits `max-h-full`.

4. **Measured cap:**
   - Attach a `listRef` to the list div.
   - In a `useLayoutEffect` that depends on `filteredItems`:
     - Define `measure()`:
       - `el = listRef.current`.
       - If `el.children.length > VISIBLE_ROW_LIMIT`, take `row = el.children[VISIBLE_ROW_LIMIT - 1]` and set `el.style.maxHeight = \`${row.offsetTop + row.offsetHeight + el.clientTop}px\``. `clientTop` accounts for the 1px `border-t`, because Tailwind uses `border-box`.
       - Otherwise set `el.style.maxHeight = ""`.
     - Call `measure()` once.
     - Create a `ResizeObserver(measure)` that observes `el` and the first `VISIBLE_ROW_LIMIT` children. This handles window width changes that wrap a course pill and late font loading.
     - Disconnect the observer in the cleanup.
   - Setting `style.maxHeight` directly avoids a state update and re-render. A `useState` + inline `style` version is also acceptable if it is preferred for readability. If you use state, guard against setting the same value again so you do not create a resize loop.
   - The empty state is a single child, so it gets no cap. This needs no special case.

5. **Scroll position on filter change (optional, one line):** if the list is scrolled when the filter changes, setting `el.scrollTop = 0` in the same effect is acceptable. Do not add anything else.

### UX and accessibility

- Nothing is hidden from keyboard users. All rows stay in the DOM and remain reachable with Tab. The list scrolls focused rows into view natively.
- Do not add `overflow-hidden` to the card. It would clip focus rings.

### Frontend tests

There is no frontend test suite. Validate with lint, build, and the manual checks in section 11.

## 7. Database Changes

None.

## 8. Infrastructure Changes

None. No dependencies, environment variables, Docker, or CI changes.

## 9. File Ownership

| File | Owner |
|---|---|
| `frontend/src/components/dashboard/standard-dashboard.js` | frontend |

Nothing else should be modified. `frontend/AGENTS.md` churn from `next dev` is expected. Do not include it in this change.

## 10. Integration Plan

- Single agent, single file. Merge order: frontend.
- No contract validation is needed.

## 11. Testing Strategy

**Commands (from `frontend/`):**
- `npm run lint`: must pass with no new errors or warnings in `standard-dashboard.js`.
- `npm run build`: must succeed.

**Manual checks** (standard layout, `npm run dev`, desktop width):
1. More than 5 items under "All": exactly 5 full rows are visible with no partial 6th row, and the list scrolls to show the rest. The header stays fixed.
2. Switch to a filter with 1 to 4 items: the card shrinks to fit those rows. Switch back: the card returns to the 5-row height.
3. A filter with 0 items: the card is the header plus "No assignments to show".
4. Exactly 5 items: no scrollbar.
5. If possible, test with a mix of rows with and without the course pill. The cap still ends exactly at the bottom of row 5.
6. Shrink the window height until the card would overflow: the card stays within the row and the list scrolls.
7. The right column (Today's classes + AI planner) looks and behaves the same as before.

**Regression:** row click still opens the assignment, the type filter still works, and the count badge still shows the full filtered count.

## 12. Acceptance Criteria

- [ ] With more than 5 filtered items, the list's visible height equals the bottom edge of row 5 (within 1px) and the list scrolls.
- [ ] With 5 or fewer filtered items, the list has no max-height and does not scroll. The card height equals header + rows.
- [ ] With 0 items, the card height equals header + the empty-state message.
- [ ] Changing the type filter recalculates the card height.
- [ ] The cap is correct whether or not rows show the course pill.
- [ ] On a short viewport the card does not overflow the dashboard row.
- [ ] The right column is unchanged.
- [ ] Only `frontend/src/components/dashboard/standard-dashboard.js` is modified.
- [ ] `npm run lint` and `npm run build` pass in `frontend/`.

## 13. Risks and Open Questions

- **Empty space below the card (layout change, needs approval):** when the card shrinks, the area below it in the left column becomes empty page background, while the right column still reaches the bottom of the viewport. This is the expected result of "sized to that". If the user wants something else there, or wants the right column to match the card height, that is a separate request.
- **Overdue items count toward the 5:** the list mixes overdue and upcoming items (lines 67-74), and the cap applies to the combined list. Assumption: "upcoming assignments" means this card's list as it is now, not only items that are not yet due.
- **Mobile/narrow widths:** the row is always horizontal (the right column is `w-[416px]`). This change does not affect that existing behavior.
- **`self-start` + `max-h-full`:** this depends on the row having a definite height. It does today, through `h-dvh` → `flex-1 min-h-0` in `page.js` and the component. If that parent chain changes later, `max-h-full` may stop capping on short viewports.
- No blockers.
