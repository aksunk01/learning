# Multi-agent development workflow

This repo is set up so you interact mainly with the **orchestrator** agent, which plans, delegates, integrates, tests, reviews, and repairs feature work using the other agents in `.claude/agents/`.

## Agents

| Agent | Model | Role |
|---|---|---|
| `orchestrator` | opus | Talks to you. Delegates planning, gets your approval, spawns the right agents, coordinates branches/worktrees, drives integration → test → review → repair, prepares PRs only when you authorize it. Never writes application code itself. |
| `planner` | opus | Turns a feature request into a spec at `docs/features/<feature-id>.md` with YAML frontmatter and the required sections (overview, architecture, contract, ownership, testing, acceptance criteria, risks). Never implements. |
| `frontend` | sonnet | Implements the approved frontend section of a spec, in `frontend/` only. Returns SKIPPED if not required. |
| `backend` | sonnet | Implements the approved backend/database section of a spec, in `backend/` only. Returns SKIPPED if not required. |
| `fullstack` | sonnet | Implements small features spanning both layers alone, when parallel agents aren't worth the overhead. |
| `integration` | sonnet | Merges completed branches in the spec's `merge_order`, validates the API contract and migrations, runs lint/build/ruff. Never merges into `main`. |
| `reviewer` | opus | Read-only review of the integrated branch against the spec. Returns APPROVED or CHANGES_REQUIRED. |
| `repair` | sonnet | Fixes a specific reported failure (test, integration, or review finding) with the smallest reliable change. Limited to 3 attempts per feature. Never weakens a test to pass it. |

## Launching the orchestrator

Start a session and either name the agent directly or just describe the feature/bug — the orchestrator is the natural agent for any non-trivial, multi-step request:

```
claude --agent orchestrator
```

or, inside an existing session, ask Claude to use the `orchestrator` agent.

## Invoking individual agents

Each agent can also be dispatched directly for a narrower task, e.g. asking Claude to "use the `reviewer` agent on branch `feature/foo`" or "use `repair` on this failing migration." Internally this uses Claude Code's Agent tool with `subagent_type: <name>`, matching the `name:` in each `.claude/agents/*.md` file.

## Agent Teams vs. ordinary subagents

This project enables the experimental Agent Teams feature project-wide, via `.claude/settings.json`:

```json
{
  "env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1" },
  "teammateMode": "tmux"
}
```

- **Ordinary subagents** (the Agent tool without teams): run inside the calling session, return a result, and don't persist. Use these for short, isolated tasks — most single-agent and sequential work.
- **Teammates** (Agent Teams, on by this setting): separate Claude Code sessions with their own context window, a shared task list, and a mailbox to message each other and the lead session directly. With `teammateMode: "tmux"`, each teammate gets a visible tmux pane.
- **While this flag is on, any subagent spawned with a `name` becomes a teammate**, not an ordinary subagent. This is a real behavior change for every session opened in this repo, not just the orchestrator's. If you want a one-off ordinary-subagent session instead, set `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=0` for that session (env var or `--settings`).
- Teams require an interactive session — they are not spawned under `claude -p`/non-interactive/Agent SDK use.
- Limits (as of Claude Code 2.1.352): one team per session, no nested teams, the lead session is fixed.

The orchestrator defaults to ordinary subagents for short isolated tasks and uses teammates mainly for genuinely parallel, longer-running work (e.g. simultaneous `frontend`/`backend` implementation) where cross-agent messaging about blockers is useful.

## Worktrees and branches

- **Simple feature:** one branch `feature/<feature-id>`, one worktree, one agent (`fullstack`, or a single `backend`/`frontend`).
- **Complex/parallel feature:**
  1. Create `feature/<feature-id>` from the base branch (usually `main`).
  2. Commit the approved spec (and API contract) to that branch.
  3. Create `feature/<feature-id>-frontend` and `feature/<feature-id>-backend` from that same commit.
  4. `git worktree add` a separate directory per branch; assign exactly one agent per worktree.
  5. `integration` merges them back in the spec's `merge_order`.
- Repair attempts on an already-integrated feature use `repair/<feature-id>-<attempt>` if a separate branch is useful; most of the time `repair` works directly on the integration branch.
- Never point two agents at the same worktree at once. The orchestrator verifies each agent's working directory and branch before dispatching it.

## How specs are generated

`planner` reads `CLAUDE.md`/`AGENTS.md` and the existing code, then writes `docs/features/<feature-id>.md`. See `docs/features/google-calendar-assignment-sync.md` for a fully worked example of the expected depth and sections. The orchestrator presents this to you for approval before any implementation agent starts.

## Testing, review, and repair

- Backend checks: `ruff check .` from `backend/` (venv active, `PYTHONPATH=.`); `alembic upgrade head` / `alembic downgrade -1` round-trip for migrations; ad-hoc `python -c "..."` assert checks for new non-trivial logic. There is no pytest suite in this repo (see `CLAUDE.md`) — don't add one unless asked.
- Frontend checks: `npm run lint` and `npm run build` from `frontend/`.
- `integration` runs the above after merging, plus any contract checks (e.g. `curl` against real endpoints) the spec calls for.
- `reviewer` then checks the result against the spec's acceptance criteria and looks independently for bugs, security issues (ownership/auth bypass, injection, secret leakage), and Dueboard-specific pitfalls: ownership boundaries via `get_current_user`, the wall-clock-time rule for `Course.schedule`/due dates, the deterministic-vs-generative split, and not mixing up the Gemini/Ollama backends.
- `repair` is capped at 3 attempts per feature; past that, the orchestrator stops and reports to you rather than looping indefinitely.

## Monitoring teammates

- `claude agents` lists active and (with `--all`) completed background sessions.
- `claude attach <id>` opens a background session's terminal; `claude logs <id>` prints its recent output without attaching.
- Inside a session, `/list-agents` (alias `/peers`) shows reachable sessions you can message.
- With `teammateMode: "tmux"`, each live teammate also has a visible tmux pane for direct observation.

## Recovering from an interrupted session

- A stopped background session's conversation is kept: `claude --resume` lists it, and `claude attach <id>` (if not yet removed) reopens it.
- `claude rm <id>` removes a finished session from the active list without deleting its conversation history.
- If a worktree was left behind by an interrupted run, check `git worktree list`, confirm nothing uncommitted is needed, then `git worktree remove <path>` yourself — agents should not be relied on to clean up after a crash.

## Cleaning up

- Stop teammates you spawned once their work is captured: `claude stop <id>` (or let the orchestrator do this as its last step).
- Remove worktrees no longer needed: `git worktree remove <path>`.
- Delete feature-scoped branches only after they're merged or abandoned, and only with explicit confirmation — per `AGENTS.md`, branch deletion is not done automatically.

## Known limitations

- Agent Teams is an experimental Claude Code feature (flagged via `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`); its documented behavior could change in a future CLI release independent of this repo's configuration.
- Teams require an interactive session; they won't spawn under `-p`/non-interactive or Agent SDK invocations of these agents.
- One team per session, no nested teams — the orchestrator can't recursively spawn a sub-team of its own teammates.
- There is still no automated backend test suite (see `CLAUDE.md`); `integration` and `reviewer` rely on lint/build/migration checks and any ad-hoc/contract checks a spec defines, not a regression test suite.
- This setup does not create a PR pipeline, CI config, or external orchestration service — it is Claude Code configuration only, run locally by whoever opens the repo.
