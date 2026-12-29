---
feature_id: semesters-new-suspense-build-fix
feature_name: Fix production build failure on /semesters/new (useSearchParams outside Suspense)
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

# Fix production build failure on /semesters/new

## Agent Coordination Rules (all agents)

- Read this whole spec before you change anything.
- Do only the work assigned to you. If your role is not required, stop without modifying files.
- Treat this spec and the API contract as read-only.
- If you need a change outside your scope, stop and ask for coordination.
- Make no unrelated changes. No refactors, no restyling, no logic changes in the page.
- Never weaken a test or lint rule to make the build pass.
- When done, report: tasks done, files changed, commands run with their real output, and any blockers.

## Why the build fails (plain language)

`npm run build` (Next 16.3.1, Turbopack) stops with:

```
useSearchParams() should be wrapped in a suspense boundary at page "/semesters/new".
Error occurred prerendering page "/semesters/new".
Export encountered an error on /semesters/new/page: /semesters/new, exiting the build.
```

This also happens on unmodified `HEAD` (3bb6b05). It is an existing bug, not something the current uncommitted work caused.

Here is what goes wrong:

1. **`/semesters/new` is a static route.** The path has no `[param]` segment, and the page does not read cookies, headers, or `connection()`. So `next build` tries to **prerender** it: it renders the page once at build time and saves the result as HTML.
2. **Query strings don't exist at build time.** The page calls `useSearchParams()` to read `?semesterId=` and `?courseId=`. During the build there is no incoming request, so there is no query string to read.
3. **Next's rule for this case.** The installed docs (`frontend/node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md`, "Prerendering") say that on a prerendered route, `useSearchParams` makes "the Client Component tree up to the closest `Suspense` boundary" render on the client only. Next leaves out that part of the HTML and renders it in the browser.
4. **This page has no boundary.** `NewSemesterPage` calls the hook at the top of the page, and nothing above it wraps it in `<Suspense>`. So the "client-only" part would be the whole page. The same doc says: "During production builds, a static page that calls `useSearchParams` from a Client Component must be wrapped in a `Suspense` boundary, otherwise the build fails." Next treats this as an error rather than quietly shipping an empty page.

**Why `next dev` doesn't show it.** In development, pages are rendered when they are requested, and a real request has a real URL. Nothing is prerendered, so the hook never needs a boundary. The same doc says: "In development, routes are rendered on-demand, so `useSearchParams` doesn't suspend and things may appear to work without `Suspense`." That is why the page works locally while the build fails.

**Why it blocks production deploys.** `scripts/start.sh` runs `docker compose -f docker-compose.prod.yml up --build`. Building the frontend image runs `next build` (`output: 'standalone'` in `frontend/next.config.mjs`). When the build exits non-zero, the image is not built and the stack does not come up. `scripts/bounce.sh` calls `start.sh`, so it fails the same way.

## 1. Feature Overview

- **Goal:** make `npm run build` finish by putting a Suspense boundary around the `useSearchParams` call on `/semesters/new`.
- **Expected behavior:** no visible change. The page still reads `semesterId` and `courseId` from the query string and still has its create and resume/edit modes.
- **Out of scope:** any change in behavior, layout, or copy. No `connection()` or `force-dynamic` conversion. No `loading.js`. No changes to other pages unless the build shows they are also failing (see section 13).

## 2. Existing Architecture

- `frontend/src/app/semesters/new/page.js`: a `"use client"` page. `NewSemesterPage` (line 19) calls `usePageBreadcrumb`, `useRouter`, and `useSearchParams` (line 23) at the top, then renders the whole form.
- **Pattern to copy** (already applied, not yet committed): `frontend/src/app/grade-calculator/page.js` lines 62-72. The default export `GradeCalculatorPage` only returns `<Suspense fallback={null}><GradeCalculator /></Suspense>`. All hooks, including `useSearchParams`, live in `GradeCalculator`. `Suspense` is imported from `react`.
- **Every `useSearchParams` call in `frontend/src`** (not counting `.next` build output):

| File | Route type | Suspense? | Fails the build? |
|---|---|---|---|
| `src/app/semesters/new/page.js:23` | static | no | **Yes**. This is the failing page. |
| `src/app/grade-calculator/page.js:72` | static | yes (uncommitted fix) | No, once the uncommitted fix is in. This spec's build run is the first full check of that fix. |
| `src/app/semesters/[semesterId]/courses/new/page.js:98` | dynamic segment, no `generateStaticParams` | no | **No.** See below. |

**Why the dynamic route is not affected:** `next.config.mjs` does not turn on `cacheComponents`. With that setting off, a `[semesterId]` route without `generateStaticParams` is rendered per request, not at build time. The use-search-params doc ("Dynamic Rendering") says that in this case "`useSearchParams` will be available on the server during the initial server render", so there is nothing to bail out of. **Recommendation: leave it alone** to keep the diff small. Wrap it only if the build proves otherwise, or if `cacheComponents` is turned on later. The dynamic-routes doc says params then become runtime data that need Suspense.

## 3. Execution Strategy

One frontend agent with one file and one task. No parallel work and no dependencies.

## 4. API Contract

No API changes.

## 5. Backend Implementation

**Required: No.** The backend agent must exit without modifying files.

## 6. Frontend Implementation

**Required: Yes.**

File: `frontend/src/app/semesters/new/page.js`

1. Add `Suspense` to the existing `react` import (`import { Suspense, useEffect, useState } from "react";`).
2. Rename the current component body to a non-exported function, e.g. `NewSemesterForm`. Keep every hook and all JSX inside it unchanged, including `usePageBreadcrumb`, `useRouter`, and `useSearchParams`.
3. Add a default export `NewSemesterPage` that only returns `<Suspense fallback={null}><NewSemesterForm /></Suspense>`, the same as grade-calculator.
4. Do not change logic, effects, handlers, classes, or copy.

**Fallback choice: `null`.** What the fallback does:
- Only the fallback is prerendered into the HTML. With `null`, the static HTML for this page contains the app layout and no form. The form shows up as soon as the client JS hydrates, which is a few milliseconds on this route.
- A skeleton fallback would only matter if the page loaded slowly. It doesn't: the form renders right away, and only resume mode fetches data, inside a `useEffect`, after mount. Auth is checked on the client through `localStorage`, so there is nothing useful to show to a visitor who isn't logged in either.
- `null` matches grade-calculator. The user has also turned down skeleton work before (see `docs/features/grade-calculator-autoselect-course.md`). So: `null`, no skeleton.
- Accessibility: no change. The fallback renders nothing, and the real form is the same as before.

**Tests:** there is no frontend test suite. Validation is in section 11.

## 7. Database Changes

None.

## 8. Infrastructure Changes

None. No new dependencies, and no changes to Docker, env, or CI.

## 9. File Ownership

| File | Owner |
|---|---|
| `frontend/src/app/semesters/new/page.js` | frontend |

All other files, including `grade-calculator/page.js` and `semesters/[semesterId]/courses/new/page.js`, are read-only for this task.

## 10. Integration Plan

There is one agent and one merge. The uncommitted grade-calculator changes on `ui-overhaul` are in the same working tree, so the build run below checks both. Do not commit. The user commits.

## 11. Testing Strategy

From `frontend/`:

1. `npm run build` must exit 0, and the route table should list `/semesters/new` as static (`○`). Paste the real output tail.
2. `npx eslint src/app/semesters/new/page.js` must show no new errors. Run `npm run lint` if you want to check the whole project. Report any errors that were already there, but don't fix them.
3. Manual check (`npm run dev`, logged in):
   - `/semesters/new`: the form renders, "Create semester" shows, and steps 2 and 3 are disabled.
   - `/semesters/new?semesterId=<existing id>`: fields fill in from the API, and the button reads "Save and continue".
   - With `&courseId=<id>` added, submitting goes to `/semesters/<id>/courses/new?courseId=<id>`.
   - Optionally, check the same flows with `npm run start` after the build, because that is the code path being fixed.
4. Regression: `/grade-calculator?courseId=<id>` still selects that course.

## 12. Acceptance Criteria

- [ ] `npm run build` in `frontend/` finishes with exit code 0 and no `missing-suspense-with-csr-bailout` error for any route.
- [ ] `semesters/new/page.js` has a default export that wraps the form component in `<Suspense fallback={null}>`, and `useSearchParams` is called only inside the wrapped component.
- [ ] ESLint shows no new errors in the touched file.
- [ ] Create mode and resume mode (`?semesterId`, `?courseId`) work exactly as before.
- [ ] Only `frontend/src/app/semesters/new/page.js` is modified.

## 13. Risks and Open Questions

- **More failures may show up once this one is fixed.** The build log only reports `/semesters/new`. If another static route fails after the fix, stop and report it. Do not widen the scope on your own. A failing `semesters/[semesterId]/courses/new` would contradict the analysis above, and the planner should look at it again.
- **Small change in when the breadcrumb registers:** `usePageBreadcrumb` now runs inside the Suspense child. It still runs on mount, and the page is client-only, so there is no visible difference.
- **No decisions need human approval.** Using a `null` fallback and leaving the dynamic route untouched are recommendations. The user can override either.
