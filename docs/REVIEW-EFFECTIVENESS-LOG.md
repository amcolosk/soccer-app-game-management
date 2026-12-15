# Review Effectiveness Log

Step 8 of `docs/COORDINATOR-WORKFLOW-EVALUATION.md` §6: a lightweight record of
how the dev-pipeline's reviewer stages actually perform, so the Tier 2
high-risk glob list and the loop caps in `.claude/skills/dev-pipeline/SKILL.md`
get revisited against real data instead of staying permanent guesses.

**When to add a row:** after any Tier 2 (high-risk) change, or any Tier 1
change that got escalated to Tier 2 mid-review. Not required for Tier 0/1
changes that stayed Tier 1 — the point is tracking the expensive path, not
logging every PR.

**What to record:** per reviewer, how many rounds it took, and whether it
caught something a different reviewer wouldn't have (i.e. earned its separate
charter rather than duplicating another reviewer's finding).

## Log

| PR | Tier | Reviewer rounds | Major/Critical findings | Notes |
|----|------|------------------|--------------------------|-------|
| #240 | 2 | validation: 1 | 1 (sign-out slide-over left stale router state, reopened the slide-over on next sign-in) | Caught by validation-reviewer during Stage 5; architecture/security found nothing additional. |
| #241 | 2 | validation: 1 | 1 (coding-agent skipped the plan's shared-component extraction and hand-reimplemented forms inline, silently dropping 5 real features: focus-trap/keyboard contract, Preferred Positions checkboxes, Roster/Positions toggle, Sport/Game Format fields, Standard Templates option) | Validation-reviewer's plan-vs-diff comparison is what caught this — a reviewer without the original plan in context likely wouldn't have. |
| #243/#244 | 2 (CSS/layout) | ui-reviewer: 2+ rounds across both PRs | 1 (width-overflow root cause misdiagnosed twice via browser-screenshot reasoning; only resolved by building an isolated Playwright repro outside the normal review tools) | Signal that `ui-reviewer`'s browser-only toolset (no Bash/Playwright) has a real blind spot for layout bugs that need an isolated repro to root-cause — see the escalation note added to `ui-reviewer.md`. |

## Review cadence

Revisit this log, the Tier 2 glob list, and the loop caps together, roughly
quarterly (or whenever a Tier 2 change takes an unusual number of rounds) —
see `.claude/skills/dev-pipeline/SKILL.md`'s "Loop caps" section.
