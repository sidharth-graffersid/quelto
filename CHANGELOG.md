# Changelog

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
