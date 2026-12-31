# Quelto profile: {{PROJECT_NAME}}

Personal to {{OWNER}}. Written by /quelto:init on {{DATE}}. Edit freely. Never committed.

## Product
- What it is: {{ONE_LINE}}
- Who uses it: {{USERS}}
- Live customer data: {{yes | no}} (yes = data-safety rules are strict on every environment)
- Tenant field: {{for example company_id | none}}
- Parts that turn on principles sections: AI features (LLM): {{yes | no}} | Money and billing: {{yes | no}} |
  Real-time paths: {{yes | no}} | User interface: {{yes | no}}

## Owner
- Name: {{OWNER}}
- The owner runs: git changes, migrations, data changes.

## Stack
- Languages and frameworks: {{...}}
- Package manager: {{npm | pnpm | yarn | pip | poetry | bundler | composer | ...}}
- Database and ORM: {{...}}
- Migration tool: {{...}}
- Schema files: {{path}}
- Apply a migration (the owner runs it): `{{command}}`
- Client generation after a migration (if any): `{{command | none}}`
- Guard stack packs on: {{list, same as guard.json}}

## Commands
| Purpose | Folder | Command |
|---|---|---|
| Dev server ({{name}}) | {{dir}} | `{{command}}` (port {{port}}) |
| Typecheck | {{dir}} | `{{command}}` |
| Lint | {{dir}} | `{{command}}` |
| Unit tests (one file) | {{dir}} | `{{command}}` |
| Browser tests (one file) | {{dir}} | `{{command}}` |

## Tests
- Unit test location and naming: {{for example next to the code, <file>.spec.ts}}
- Browser journeys: {{folder, one file per feature | none yet}}
- Test env file (names only, never values here): {{path}}
- Test account and test data marker: {{for example an "[e2e]" name prefix in the test company}}
- Test login: {{how browser tests log in | ask the owner on the first run}}
- Browser for journeys: {{installed Chrome or Edge | bundled}}
- Full suite is fast enough to run: {{yes | no}}

## UI (if any)
- Component kit folder: {{path | none}}
- Design tokens: {{path | none}}

## Machine
- Low on RAM: {{yes | no}}
- Check caps (only when low on RAM): typecheck {{MB}}, tests {{MB}}, start level {{MB}} free

## Notes from runs
- {{facts learned during runs, one line each}}
