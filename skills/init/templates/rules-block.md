<!-- quelto:start - written by /quelto:init. Edit freely; running /quelto:init again updates only this block. -->
## Quelto rules (personal, for this project)

### Git
- Never run a git command that changes the repository (commit, push, add, checkout, reset, stash, merge, rebase,
  branch create or delete, remote changes). Read-only git (status, diff, log, show) is allowed.
- If the current branch is the main branch, stop before you edit a file: give {{OWNER}} the exact command to create a
  branch and wait.

### Database and data
- You may edit the schema files of the project ({{SCHEMA}}).
- You must not run any migration or command that changes the database or the schema. After a schema change, stop and
  give {{OWNER}} the exact command, for example: `{{MIGRATE_COMMAND}}`. Wait for the confirmation, then check the
  result. Never run it yourself.
- Never suggest anything that loses data, in any database (local, staging or live): no reset, no dropping or
  truncating tables or columns, no deleting rows, no "wipe and re-apply" as a fix. When a database is in a bad state,
  propose only steps that keep every row, and say plainly if no such step exists.

### Plan, discuss, execute
- For every task: lay out the approach, discuss it and resolve the edge cases, and write code only after {{OWNER}}
  approves.
- Never rename an existing variable, function, class, type or constant without {{OWNER}}'s OK.
- Minimal footprint: prefer new functions over changing existing code inline; keep call site changes small; never
  refactor surrounding code unless that is the task. Flag a change to an existing function before you make it.
- Flag errors, inconsistencies and red flags that you notice, even when they are not part of the task.

### Feature docs
- Each main feature has one folder, `docs/features/<feature>/`, with `feature.md`, `plan.md`, `tests.md` and
  `decisions.md`. The rules and templates are in `{{CONVENTIONS_PATH}}`. Read it before you touch a feature folder.
- Before a change: read the feature's `plan.md` (Now block first), then the parts of the other files that the change
  affects. During the work: keep the `plan.md` Now block current after every step. After a change: update
  `feature.md` (Planned to Built) and mark the affected `tests.md` cases Needs rerun.
- Record a team member's decision in `decisions.md` in the same turn, with `By: <name>`. Your own decisions get
  `By: Claude (<principle>)` and are listed to {{OWNER}} for confirmation or veto.

### Verification
- A significant design, schema or implementation is verified in repeated passes, each with a different lens
  (consistency, contracts, code reality, logic walk, user scenarios), until a pass finds nothing new. Later passes use
  fresh eyes (independent subagents). Every finding is fixed or parked with {{OWNER}}'s OK.
- In a `/quelto:build` run, the round rules of the build skill apply.

### Writing
- No em-dashes in code, comments, commit messages, UI copy or docs. Use a plain hyphen, a colon or parentheses.
  Use `...` not the ellipsis character, and straight quotes.
<!-- quelto:end -->
