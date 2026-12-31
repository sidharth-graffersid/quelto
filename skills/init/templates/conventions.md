# Feature documentation conventions

Each main feature has its own folder, `docs/features/<feature>/`, with exactly four files. These docs are the source
of truth for **what** a feature does, **how** it is built, **where the work is** and **why**, so future work never
has to reverse-engineer the code. Read this file before writing or updating any feature folder.

---

## The four files

| File | Holds | Never holds |
|------|-------|-------------|
| `feature.md` | The latest version of the feature: purpose, flow, key variables, key functions, edge cases, dependencies. Each part is marked **Planned** or **Built**. | The reasons behind choices (those are in `decisions.md`); test cases; work status |
| `plan.md` | The live plan and progress: the current state (Now block), the understanding, what the code looks like today, the phases (scope, files, DB impact, edge cases, tests, review summary, status), what is left or deferred | The reasons behind choices (link to `decisions.md`); test cases |
| `tests.md` | Approved test scenarios, one table per area, each with an ID, what it covers, Auto or Manual, and the expected result | Test code (it lives in the code) |
| `decisions.md` | The feature's decisions: Chose / Why / Over, each with who made it (`By: <name>` or `By: Claude (<principle>)`) | Build details, history, dated logs |

A fifth file needs the owner's OK.

The docs can be shared by a team. A decision by a team member wins over a decision by Claude. If two team members'
decisions conflict, flag it and do not choose; the owner decides.

## When to create or update a folder

**Create a folder** only for a **main feature of the product** (new pages, endpoints, flows or a new system
capability), when it is designed or built. Never one folder for each change. If unsure, ask with a recommendation.

**Consolidate.** Extend an existing test case, feature part or decision where it fits. Add a new one only if none
fits. Each time you edit or review a doc, replace and merge before you add: rewrite outdated text in place, merge
repeated text, shrink Done phases. A doc grows only when the feature grows. Merging never drops a fact, a decision
or its `By:` marker.

**Update the folder** after every change to the feature: flip Planned to Built, update the flow and functions, mark
the affected test cases Needs rerun, record new decisions. `plan.md` is the only status and plan file: no other
status, progress or plan files. Update its Now block after every step, not only at the end, so that any commit
shows the true state and the next developer can take over. After every change, also check whether other feature
folders need an update.

**No folder for:** pure refactors with no behaviour change, dependency bumps, typo or copy fixes, style-only changes.

**No doc of its own for a one-off** (a bug fix, a log change, a shared helper with one user, a one-time data fill):
it gets a line in the folder of the feature it touches (`feature.md` Edge Cases, or a part of it for a helper). A
one-time deploy step goes in that release's temporary deploy file (`docs/deploy-release-<yyyy-mm>.md`), deleted once
every environment has run it. Its title starts with "TEMPORARY - delete after deploy:" and its first line gives the
created and last-updated dates.

## File naming

- Folder: `kebab-case`, named after the feature, not the branch or PR (`order-refunds/`, not `feat-refund-rework/`).
- Files: always `feature.md`, `plan.md`, `tests.md`, `decisions.md`.

---

## Template: `feature.md`

```markdown
# Feature: <name>

> Status: Planned | Partly built | Built. Other files in this folder: `decisions.md` (why), `tests.md` (test cases).

## Purpose
What this feature does and why it exists.

## Flow
Step N - <what happens> -> `path/to/file` -> `functionName` [Planned | Built]

## Key Variables
| Variable | Type | Role | Set At | Read At |
|----------|------|------|--------|---------|

## Key Functions
| Function | File | Role | Status |
|----------|------|------|--------|

## Edge Cases
- <case>: how it is handled. [Planned | Built]

## Dependencies
Other features, services or external systems this touches.
```

## Template: `plan.md`

```markdown
# <Feature> - Plan

## Now
Overwritten after every step. A reader sees the current state first.
- Stage: <feature plan | phase N plan | phase N execution | handover | done>
- Next: <the next step>
- Open: <open findings, blockers, questions>
- Updated: <date>, <who>

## Understanding
What we build and why. In scope, out of scope. Answers to the open questions (reasons go in `decisions.md`).

## Code today
What exists, from reading the code: files and functions, data flow, what is reused, what is rewritten (with the
gain), what is broken or outdated.

## Phases

### Phase N - <name> [Not started | In progress | Done]
- Scope: <what this phase delivers>
- Files and functions: <file + function, call sites>
- DB impact: <none | schema change, migration name, applied or not>
- Edge cases: <case: how it is handled>
- Tests: <tests.md case IDs>
- Review: <rounds run, main findings fixed, findings left open>
- Deferred / exceptions: <item: reason>

## Left / deferred (whole feature)
- <item: reason, link to decisions.md if a decision was made>
```

- Write the final behaviour of an edge case in `feature.md` Edge Cases when it is built. `plan.md` keeps which phase
  handles it.
- A phase that is Done shrinks to its scope, files, review summary and deferred items.

## Template: `tests.md`

```markdown
# <Feature> - Test Cases

Before changing an area, read its cases. After a change, set every case whose Covers names a changed function to
Needs rerun with a dated note. IDs are never reused; an approved Expected changes only with the approver's OK.

## <Area>
| ID | Scenario | Covers (file + function) | Run (Auto: test file / Manual) | Expected | Approved by | Status |
|----|----------|--------------------------|--------------------------------|----------|-------------|--------|
| AREA-1 | ... | ... | ... | ... | <name> | Not run / Pass / Fail / Needs rerun (date: reason) |
```

## Template: `decisions.md`

```markdown
# <Feature> - Decisions

What was chosen, why, what it was chosen over, and who made it. Only decisions live here.

## <Area>

**<Decision title>** [<date>]
- Chose: <the decision>
- Why: <the reason, in the decider's words where possible>
- Over: <alternatives turned down, or the earlier choice it replaced>
- By: <team member name> | Claude (<principle used>)
```

- Record a team member's decision in the same turn, without being asked, and say "Recorded in decisions.md: <entry>".
- Search the file first and update the entry in place. Never a second entry for the same decision, never a dated log.
- A `By: Claude` decision stays until a team member confirms it (the marker then changes to their name) or vetoes it
  (the entry changes).

---

## What to write well

- **Write for AI readability.** Another AI must understand the full picture without reading the source code.
- **Point to names, never line numbers.** Line numbers go stale after every edit. Every Flow step and every Set At /
  Read At names the file plus the function, method, class or section heading.
- **Current state only.** A doc holds what is true today and the know-how to work with it. No history, no dated
  logs, no "was / used to" text: git holds the history. Text that a change makes stale is replaced in the same change.
- **Be terse.** Bullets over prose; a reader should scan a file in a minute.
- **One place per fact.** Reasons go in `decisions.md`, behaviour in `feature.md`, expected results in `tests.md`.
- **No em-dashes.** Use a plain hyphen, a colon or parentheses.

## What NEVER to include

These are committed to git and may be seen by other developers:

- API keys, tokens, secrets of any kind
- Passwords or credentials
- `.env` values or environment variable contents
- Database connection strings with credentials
- Private URLs that expose internal infrastructure
- Customer data or PII (real names, emails, phone numbers, payment details)
- Internal-only stakeholder names tied to sensitive context

When in doubt, leave it out. To reference a config value, use a placeholder like `<API_KEY>` or `process.env.FOO`.

---

## For AI assistants reading this

When pointed at a feature folder to fix a bug or extend the feature:
1. Read this file first.
2. Read `plan.md` (Now block first: where the work is), then the parts of `decisions.md` (why it is built this
   way), `feature.md` and `tests.md` that the change affects (use Grep). Read a file whole when the change needs it.
3. During the change: keep the `plan.md` Now block and phase status current after every step.
4. After the change: update `feature.md`, mark affected cases in `tests.md` as Needs rerun (with a dated note) and
   list those IDs in the reply, add cases for new behaviour, and record every new decision in `decisions.md` with its
   `By:` marker. List your own (`By: Claude`) decisions to the user for confirmation or veto.
