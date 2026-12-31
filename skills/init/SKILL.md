---
name: init
description: One-time Quelto setup for this project. Scans the repo (or asks what you are building), asks 6 short questions, and writes your personal profile, rules and proven guard rules for your stack. Nothing is shared with your team. /quelto:build runs it the first time on its own; run it yourself to set up early or to refresh.
---

# Quelto init

Set up Quelto for this project. Everything you write is personal to this user: it goes in the profile folder (outside
the repo) and in `CLAUDE.local.md` (kept out of git). Never edit team files (`CLAUDE.md`, `.gitignore`, code).
Every question has a recommendation. Write short sentences in active voice with simple words.

## 1. Check
1. Run `node --version`. Node 18 or later is needed (the Quelto hooks run on Node). If it is missing or older, tell
   the user how to install it and stop.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/profile.js"`. Call the printed path `<profile>`.
3. If `<profile>/profile.md` exists, this is a refresh: read the current files, do steps 2 to 4 below, and show only
   what changed (a short diff) before you write anything.

## 2. Detect
- **Existing repo:** the folder has source code (a package manifest, a source folder, or git history with commits).
- **New project:** the folder is empty or nearly empty. Ask what the product is, recommend a simple stack that fits a
  growing startup (low complexity, yet scalable and secure), and fill the profile from the agreed stack.

## 3. Scan an existing repo (read-only)
Use Glob, Grep and Read. Use 2 or 3 parallel Explore agents for a large repo (one area each). Find:
- Languages, frameworks, package manager, monorepo folders.
- Database, ORM, migration tool, schema files, the command that applies a migration, client generation.
  Match the guard stack packs: prisma, drizzle, typeorm, knex, sequelize, django, alembic, rails, laravel, supabase.
- Test frameworks, where tests live, how to run one test file, browser test setup, test env files (names only:
  never read or copy values from env files).
- Dev servers: the start commands and ports.
- Typecheck and lint commands.
- Component kit and design tokens (frontend).
- Existing rules: `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`. Note them; Quelto rules never repeat or fight them.
- Existing feature docs (`docs/features/` or similar).
- Project scripts that change the database (for example `npm run db:deploy`, `make migrate`): they become
  `extraDeny` rules.
- Database and migration tools that no stack pack covers (any language): they become `extraDeny` rules too. See
  "Guard rules for other tools" below.

### Guard rules for other tools
The guard is code: it blocks only what its rules match. For every tool found in the scan that can change a database
and has no pack, write one `extraDeny` rule. The rule blocks the commands that change the schema or the data, and
leaves the read-only commands (status, info, list, validate) allowed. Common tools:

| Tool | Block | Keep allowed |
|---|---|---|
| Flyway | `flyway migrate`, `clean`, `baseline`, `repair`, `undo` | `flyway info`, `validate` |
| Liquibase | `liquibase update*`, `rollback*`, `drop-all`, `dropAll`, `execute-sql`, `changelog-sync*` | `liquibase status`, `history`, `validate` |
| goose (Go) | `goose ... up`, `up-by-one`, `up-to`, `down`, `down-to`, `redo`, `reset` | `goose ... status`, `version` |
| golang-migrate | `migrate ... up`, `down`, `drop`, `force`, `goto` | `migrate ... version` |
| Atlas | `atlas schema apply`, `schema clean`, `migrate apply`, `migrate down` | `atlas migrate status`, `schema inspect` |
| EF Core (.NET) | `dotnet ef database update`, `database drop`, `migrations remove` | `dotnet ef migrations list` |
| Ecto (Elixir) | `mix ecto.migrate`, `ecto.rollback`, `ecto.drop`, `ecto.reset`, `ecto.setup` | `mix ecto.migrations` |
| Diesel (Rust) | `diesel migration run`, `revert`, `redo`, `diesel database reset`, `setup` | `diesel migration list` |
| SQLx (Rust) | `sqlx migrate run`, `revert`, `sqlx database drop`, `reset`, `setup` | `sqlx migrate info` |
| Aerich (Python) | `aerich upgrade`, `downgrade` | `aerich history`, `heads` |
| Mongo migrations | `migrate-mongo up`, `down` | `migrate-mongo status` |

For a tool not in the table, find its commands in its docs or `--help` output. If you are not sure which commands
change data, ask the owner in the interview.
- A pattern is a JavaScript regular expression, matched case-insensitive against the whole command. Match the tool
  name and the changing subcommand, for example `flyway(?:\.cmd)?\s+(?:-\S+\s+)*(?:migrate|clean|baseline|repair|undo)\b`.
- Never write a pattern that blocks every use of the tool. The read-only commands must stay allowed.
- The reason names the tool and says why, for example "flyway migrate changes the database".

### Prove the rules (before the summary)
Never send a test command through the shell: the guard would block it. Write files and run the test mode instead.
1. Write the draft guard settings (the format in step 5.4) to `<profile>/guard.draft.json`.
2. Write the proof cases to `<profile>/guard-tests.json`: a list of `{ "command": "<command>", "expect": "deny" |
   "allow" }`. For every `extraDeny` rule and every stack pack: at least one changing command (`deny`) and one
   read-only command of the same tool (`allow`). Add `{ "command": "git status", "expect": "allow" }` and
   `{ "command": "git commit -m x", "expect": "deny" }`.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/guard.js" --test "<profile>/guard-tests.json" --config "<profile>/guard.draft.json"`.
4. If a case fails or a pattern is broken, fix the rule and run it again. Show only rules that pass.

## 4. Interview (6 questions, one message, each with your recommendation from the scan)
1. **Product:** what it does in one line, and who uses it.
2. **Live data:** is there live customer data anywhere (production, or real data copied to local)? (Recommend yes
   if unsure: the rules stay strict.)
3. **Tenant:** if one database holds many customers, what field separates them (for example `company_id`)?
4. **Product parts:** does the product call an LLM, bill or take payments, have real-time paths (calls, streams,
   live updates)? Each yes turns on a principles section.
5. **Machine:** is the machine low on RAM (for example under 16 GB, or it freezes when tests run in parallel)? Yes
   turns on safe-run and single-worker test rules.
6. **You:** your name (for the rules and decision markers) and your reply style (default: short sentences, active
   voice, simple words, bullet points).
If an answer is unclear, ask once more. Then go on.

## 5. Write (after the user approves a one-screen summary)
First prove the guard rules (see "Prove the rules" above). Then show: the profile summary, the stack packs, the extra
deny rules with the proof result (for example "14 of 14 cases as expected"), and the exact `CLAUDE.local.md` block.
On approval, write:
1. `<profile>/profile.md` from `${CLAUDE_PLUGIN_ROOT}/skills/init/templates/profile.md`, filled in. Leave a field as
   "unknown" rather than guess.
2. `<profile>/principles.local.md` from `${CLAUDE_PLUGIN_ROOT}/skills/init/templates/principles.local.md`, with the
   reply style and any personal rule the user gave. On a refresh, keep every existing rule.
3. `<profile>/conventions.md`: copy `${CLAUDE_PLUGIN_ROOT}/skills/init/templates/conventions.md` (on a refresh, keep
   the user's edits).
4. `<profile>/guard.json`:
   `{ "owner": "<name>", "stacks": ["<pack>", ...], "lowResource": <true|false>, "extraDeny": [{ "pattern": "<regex>", "reason": "<text>" }] }`
   Patterns are JavaScript regular expressions, matched case-insensitive against the whole command.
   Write the proven content of `<profile>/guard.draft.json` (with any change the owner asked for, proved again), then
   delete the draft. Keep `<profile>/guard-tests.json`: each `/quelto:build` runs it again.
5. `CLAUDE.local.md` in the project root: the block from `${CLAUDE_PLUGIN_ROOT}/skills/init/templates/rules-block.md`
   with `{{OWNER}}`, `{{SCHEMA}}`, `{{MIGRATE_COMMAND}}` and `{{CONVENTIONS_PATH}}` (= `<profile>/conventions.md`)
   filled in. If the file exists, replace only the text between `<!-- quelto:start` and `<!-- quelto:end -->` (or
   add the block at the end). Never change the user's own text outside the block.
6. Keep `CLAUDE.local.md` out of git without a team file: if `.git/info/exclude` exists and does not list
   `CLAUDE.local.md`, add that line. (`.git/info/exclude` is local to this clone. Do not edit `.gitignore`.)

## 6. Finish
If `/quelto:build` started this setup, say in one line that the setup is done, then go back to the build skill and
continue its Start steps with the same feature. Do not ask the owner to type the command again.
Otherwise tell the user, in a few lines:
- Where the profile is (`<profile>`), and that it is personal and editable.
- What the guard now blocks in this project (git changes, migrations of the detected stack, destructive SQL, Docker
  volume removal, recursive deletes outside temp folders, the extra rules), and that it does nothing in other projects.
- How to start: `/quelto:build <feature in your own words>`.
- To refresh after the stack changes: `/quelto:init` again.
