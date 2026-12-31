# Quelto

**The founding engineer for your startup.** A Claude Code plugin.

Quelto plans, builds, tests and reviews every feature the way a careful founding engineer would: it keeps the code
simple, it never puts your data at risk, and it learns how you decide. It is built for **growing startups**, not
enterprises: low complexity, yet scalable, secure and managed. Use it to build from scratch or on top of an existing
repo.

```
/plugin marketplace add sidharth-graffersid/quelto
/plugin install quelto@quelto
```

Then build a feature:

```
/quelto:build add refunds to the orders page
```

The first run in a project sets Quelto up first (6 short questions), then starts the feature.

---

## Why Quelto

Most AI coding workflows help you write code faster. Quelto is about **not breaking what already works** while you
grow.

- **Data safety first.** Quelto never runs a migration, never deletes or changes existing rows, and never suggests a
  "wipe and re-apply" fix. It writes migrations by hand and gives you the exact command to run. Every plan proves that
  the saved data shape will hold the **next 2 releases** without a breaking migration.
- **Review rounds enforced by code, not by hope.** Every plan, phase and the final feature go through a fresh-eyes
  **challenger** ("can it be simpler, without a compromise?") and a **reviewer** ("gaps, missed cases, edge
  cases?"). A hook enforces the order, so Claude cannot skip a round or stop with a half-done one.
- **A guard on dangerous commands.** In a Quelto project, git changes, database migrations, destructive SQL, Docker
  volume removal and recursive deletes outside temp folders are blocked. Claude gives you the command instead.
- **It decides like you.** A decider agent answers open questions from your principles and your recorded decisions,
  with a source and a confidence for each answer. Only the low-confidence questions come to you, each with a
  recommendation.
- **It learns your rules.** At the end of a run, Quelto offers new rules it noticed about how you decide, one line
  each. It adds them only when you say yes.
- **Docs that hold the state.** Each feature gets `feature.md`, `plan.md`, `tests.md` and `decisions.md`. Any commit
  shows where the work is, so the next developer (or the next chat) can take over.
- **Personal by design.** Your profile, rules and guard settings live on your machine, not in the team repo.

## How a run works

`/quelto:build <feature>` runs the whole feature. You stay in control at 5 stops; between them, Quelto works on its
own.

| Stop | When |
|---|---|
| S1 Start | The final plan: understanding, phases, DB impact per phase, files, rewrites, test cases. You approve once. |
| S2 Migration | A migration gets its own talk: what it does to existing rows, locks, teammates, and how to undo it. You run it. |
| S3 Blocker | A question that your principles and decisions cannot answer. |
| S4 Wide impact | A change that can affect another feature, or a new dependency. |
| S5 Handover | The feature is done and tested. You test and approve. |

Each stage is built in versions. A round is a challenger call, then a reviewer call (the handover gets 4 lenses:
scope and data, security and money, rules and consistency, user and UI). Plans and phases get up to 2 rounds, the
handover up to 5. Every feature gets full rigor. There is no shortcut mode.

**Cost:** a full run uses many subagent calls (up to 40 in the handover alone). That is the price of the review
depth. Expect a run to cost more tokens than a single-prompt workflow.

## Setup: `/quelto:init`

The first `/quelto:build` in a project runs the setup on its own. Run `/quelto:init` yourself to set up early, or
again after your stack changes. It:

1. Checks that Node 18+ is installed (the hooks need it).
2. Scans your repo (read-only): stack, database and migration tool, test setup, dev servers, existing rules. For a
   new project, it asks what you are building and recommends a simple stack.
3. Asks 6 short questions: the product, live data, the tenant field, product parts (LLM, billing, real-time), your
   machine, and your name and reply style.
4. Writes guard rules for your database tools and proves each one against the real guard: a changing command must
   be blocked and a read-only command must pass.
5. Shows a one-screen summary. On your OK, it writes your personal files.

### Where your files live

| File | Where | Shared with the team? |
|---|---|---|
| Profile, your rules, doc conventions, guard settings, run state | `~/.quelto/<project>-<hash>/` | No |
| Quelto rules block | `CLAUDE.local.md` in the project root, excluded from git through `.git/info/exclude` | No |
| Feature docs (`docs/features/<feature>/`) | In the repo, committed with the code | Yes, like any doc |

Edit any of your files at any time.

## The guard

The guard is active only in projects that Quelto has set up. In every other project it does nothing.

Always on:
- git commands that change the repository (read-only git is fine)
- SQL `DROP`, `TRUNCATE`, `ALTER`, `DELETE FROM`, `UPDATE ... SET`, `CREATE INDEX`
- Docker commands that remove volumes (`down -v`, `volume rm`, `system prune --volumes`)
- recursive deletes outside temp, build-output and test-output folders

Stack packs (turned on by `/quelto:init` for the stack it finds). Read-only commands stay allowed.

| Stack | Blocked (examples) |
|---|---|
| Prisma | `migrate dev/deploy/reset`, `db push`, client `deleteMany` |
| Drizzle | `drizzle-kit push/migrate/drop` |
| TypeORM | `migration:run/revert`, `schema:drop/sync` |
| Knex | `migrate:latest/rollback`, `seed:run` |
| Sequelize | `db:migrate`, `db:migrate:undo:all`, `db:drop` |
| Django | `manage.py migrate/flush/loaddata` |
| Alembic | `alembic upgrade/downgrade/stamp` |
| Rails | `db:migrate`, `db:reset`, `db:drop` |
| Laravel | `artisan migrate:fresh`, `db:wipe`, `db:seed` |
| Supabase | `supabase db reset/push` |

Any other stack (Go, Java, .NET, Elixir, Rust, and more): setup writes a rule for each database or migration tool it
finds, for example Flyway, Liquibase, goose, golang-migrate, Atlas, EF Core, Ecto, Diesel or SQLx. Each rule is
proven before it is saved, and every `/quelto:build` runs the proof again. When a new tool shows up in the project,
Quelto proposes its rule.

You can add your own rules (for example a `db:deploy` script) in `guard.json`. On a machine that is low on RAM,
`/quelto:init` also turns on single-worker rules for Jest, Vitest and Playwright, and Quelto runs heavy checks one at
a time through `scripts/safe-run.js` (memory cap, low priority, free-RAM watchdog).

## Requirements

- [Claude Code](https://code.claude.com) with plugin support
- Node.js 18 or later (for the hooks)
- Windows, macOS or Linux

## How Quelto differs from other workflows

Tools like Superpowers, Spec Kit, GSD and BMAD are excellent at structured planning and execution. Quelto shares their
plan-then-build shape and adds what a growing startup with live customers needs most:

- data safety rules that are enforced (hand-written migrations, no data loss, the next-2-releases shape test)
- review rounds whose order is enforced by hooks
- a decider that answers from your own principles, which grow with every run
- a personal setup that does not change your team's files

## Uninstall

```
/plugin uninstall quelto@quelto
```

Your personal files stay in `~/.quelto/`. Delete that folder and the Quelto block in `CLAUDE.local.md` to remove
everything.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
