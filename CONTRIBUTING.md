# Contributing to Quelto

Thank you for helping. Quelto is small on purpose: every change should keep it simple.

## Report a problem
Open an issue with:
- what you ran (the command or the prompt),
- what you expected and what happened,
- your OS, Node version and Claude Code version.
Never paste secrets, `.env` values or customer data.

## Change the code
1. Fork the repo and create a branch.
2. Keep the change small and focused. Match the style of the file you touch.
3. Hooks and scripts: add a test case to `tests/hooks.test.js` for every rule you add or change (one allowed and one
   blocked command for a guard rule).
4. Run the tests: `node tests/hooks.test.js`. All must pass.
5. Validate the plugin: `claude plugin validate .`
6. Open a pull request that says what changed and why.

## New guard stack pack
Add the pack to `STACK_PACKS` in `hooks/guard.js`, list it in `skills/init/SKILL.md` and in the README table, and
add tests for its change commands and its read-only commands.

## Writing style
Short sentences, active voice, simple words. No em-dashes.
