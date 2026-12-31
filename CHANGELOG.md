# Changelog

## 0.1.1 - 2026-12-31

- One command to start: the first `/quelto:build` in a project runs the setup (the `/quelto:init` steps), then
  starts the feature. `/quelto:init` stays for an early setup or a refresh.
- Any stack: setup writes a guard rule for each database or migration tool that has no stack pack (for example
  Flyway, Liquibase, goose, golang-migrate, Atlas, EF Core, Ecto, Diesel, SQLx, Aerich, migrate-mongo). Read-only
  commands stay allowed.
- Proven rules: `node hooks/guard.js --test <cases.json> [--config <guard.json>]` checks that each rule blocks a
  changing command and allows a read-only one. Setup proves every rule before it saves it, and keeps the cases in
  `guard-tests.json`.
- Every `/quelto:build` runs the proof again, and proposes a rule when a new database tool shows up.

## 0.1.0 - 2026-12-31

First public release.

- `/quelto:build <feature>`: plans, builds, tests, reviews and hands over a feature with 5 owner stops, versioned
  stages and challenger / reviewer rounds.
- `/quelto:init`: one-time project setup (repo scan or new-project questions, 6-question interview, personal profile).
- Agents: `quelto:challenger`, `quelto:reviewer`, `quelto:decider`.
- Round gate hook: enforces the round order and stops a turn from ending mid-round.
- Guard hook: blocks git changes, destructive SQL, Docker volume removal and unsafe recursive deletes, plus stack
  packs for Prisma, Drizzle, TypeORM, Knex, Sequelize, Django, Alembic, Rails, Laravel and Supabase.
- `scripts/safe-run.js`: runs one heavy check at a time with a memory cap and a free-RAM watchdog.
