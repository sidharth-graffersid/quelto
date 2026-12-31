#!/usr/bin/env node
// Tests for hooks/gate.js and hooks/guard.js. Runs the hooks against a temporary project folder and a temporary
// QUELTO_HOME, so no real profile is touched. Run: node tests/hooks.test.js
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const GATE = path.join(__dirname, '..', 'hooks', 'gate.js');
const GUARD = path.join(__dirname, '..', 'hooks', 'guard.js');
const { profileDir } = require('../hooks/profile');
const homeOf = (dir) => path.join(dir, '.quelto-home');
const profileOf = (dir) => {
  const saved = process.env.QUELTO_HOME;
  process.env.QUELTO_HOME = homeOf(dir);
  const p = profileDir(dir);
  if (saved === undefined) delete process.env.QUELTO_HOME;
  else process.env.QUELTO_HOME = saved;
  return p;
};
let failed = 0;
let passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : ` | ${detail}`}`);
};

function tempProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quelto-hooks-test-'));
  fs.mkdirSync(path.join(profileOf(dir), 'run'), { recursive: true });
  return dir;
}
const env = (dir) => ({ ...process.env, CLAUDE_PROJECT_DIR: dir, QUELTO_HOME: homeOf(dir) });
const gateCli = (dir, ...args) => spawnSync('node', [GATE, ...args], { env: env(dir), encoding: 'utf8' });
const gateHook = (dir, input) => spawnSync('node', [GATE], { env: env(dir), input: JSON.stringify(input), encoding: 'utf8' });
const gateHookAsync = (dir, input) =>
  new Promise((resolve) => {
    const p = spawn('node', [GATE], { env: env(dir) });
    p.stdin.end(JSON.stringify(input));
    p.on('close', resolve);
  });
const state = (dir) => JSON.parse(fs.readFileSync(path.join(profileOf(dir), 'run', 'state.json'), 'utf8'));
const writeState = (dir, s) => fs.writeFileSync(path.join(profileOf(dir), 'run', 'state.json'), JSON.stringify(s));
const helperCall = (event, group, stage, sessionId, background = true) => ({
  hook_event_name: event,
  session_id: sessionId,
  tool_name: 'Agent',
  tool_input: { subagent_type: group.startsWith('C') ? 'quelto:challenger' : 'quelto:reviewer', prompt: `Group: ${group}\nStage: ${stage}\nBrief: x` },
  tool_response: background ? 'Async agent launched successfully.' : 'Final report.',
});
const stop = (sessionId) => ({ hook_event_name: 'Stop', session_id: sessionId, transcript_path: '' });
const blocked = (r) => /"decision":"block"/.test(r.stdout);

(async () => {
  // ---- Gate ----
  {
    const dir = tempProject();
    gateCli(dir, 'start');
    gateHook(dir, helperCall('PostToolUse', 'C', 'feature plan', 'S1'));
    let s = state(dir);
    check('gate: background helper is recorded and marked running', s.seq.join() === 'C' && !!s.helperRunningSince && s.sessionId === 'S1');
    check('gate: stop while the helper runs is allowed', !blocked(gateHook(dir, stop('S1'))));
    gateHook(dir, { hook_event_name: 'SubagentStop', session_id: 'S1' });
    check('gate: SubagentStop clears the running mark', !state(dir).helperRunningSince);
    check('gate: stop mid-round after the helper ended is blocked', blocked(gateHook(dir, stop('S1'))));
    const r = gateHook(dir, stop('S2'));
    s = state(dir);
    check('gate: a new main-agent session takes the run over', s.sessionId === 'S2' && s.log.some((l) => /session changed/.test(l)) && blocked(r));
    gateHook(dir, { hook_event_name: 'SubagentStop', session_id: 'S3' });
    check('gate: a helper event from another session does not move the run', state(dir).sessionId === 'S2');
  }
  {
    const dir = tempProject();
    gateCli(dir, 'start');
    gateHook(dir, helperCall('PostToolUse', 'C', 'feature plan', 'S1', false));
    check('gate: a foreground helper is not marked running', !state(dir).helperRunningSince);
  }
  {
    // Race: the Agent hook and an Edit hook of the same message run at the same time.
    let lost = 0;
    for (let i = 0; i < 8; i++) {
      const dir = tempProject();
      gateCli(dir, 'start');
      gateHook(dir, helperCall('PostToolUse', 'C', 'feature plan', 'S1'));
      const edit = { hook_event_name: 'PostToolUse', session_id: 'S1', tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'backend', 'x.ts') } };
      await Promise.all([gateHookAsync(dir, helperCall('PostToolUse', 'R', 'feature plan', 'S1')), gateHookAsync(dir, edit)]);
      const s = state(dir);
      if ((s.rounds['feature plan'] || 0) !== 1) lost++;
    }
    check('gate: parallel hooks do not lose a recorded step (8 tries)', lost === 0, `${lost} lost`);
  }
  {
    const dir = tempProject();
    gateCli(dir, 'start');
    gateHook(dir, helperCall('PostToolUse', 'C1', 'handover', 'S1'));
    const r = gateCli(dir, 'close', 'owner: close it');
    let s = state(dir);
    check('gate: close ends the round and marks the stage closed', r.status === 0 && s.seq.length === 0 && s.closedStages.includes('handover'));
    s.dirty = true;
    writeState(dir, s);
    check('gate: a closed stage counts as capped at stop', !blocked(gateHook(dir, stop('S1'))));
    check('gate: close needs a reason', gateCli(dir, 'close').status === 1);
  }
  {
    const dir = tempProject();
    gateCli(dir, 'start');
    gateHook(dir, helperCall('PostToolUse', 'C1', 'handover', 'S1'));
    let r = gateCli(dir, 'skip', 'R1', 'handover', 'rate limit');
    const s = state(dir);
    check('gate: skip adds the step and logs it', r.status === 0 && s.seq.join() === 'C1,R1' && s.log.some((l) => /SKIPPED R1 \(handover\): rate limit/.test(l)));
    r = gateCli(dir, 'skip', 'R2', 'handover', 'x');
    check('gate: skip out of order is refused', r.status === 1 && /REFUSED/.test(r.stdout));
    r = gateCli(dir, 'skip', 'C2', 'handover');
    check('gate: skip needs a reason', r.status === 1);
    r = gateCli(dir, 'record', 'C2', 'handover');
    check('gate: record still works', r.status === 0 && state(dir).seq.join() === 'C1,R1,C2');
  }

  {
    // Projects without a run: the gate creates nothing and starts nothing without a profile.
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'quelto-gate-fresh-'));
    const edit = { hook_event_name: 'PostToolUse', session_id: 'S1', tool_name: 'Edit', tool_input: { file_path: path.join(fresh, 'a.ts') } };
    gateHook(fresh, edit);
    gateHook(fresh, stop('S1'));
    check('gate: no run, an edit and a stop create no profile folder', !fs.existsSync(profileOf(fresh)));
    gateHook(fresh, { hook_event_name: 'UserPromptSubmit', session_id: 'S1', prompt: '/quelto:build add refunds' });
    check('gate: /quelto:build without a profile starts no run', !fs.existsSync(path.join(profileOf(fresh), 'run', 'state.json')));
    fs.mkdirSync(profileOf(fresh), { recursive: true });
    fs.writeFileSync(path.join(profileOf(fresh), 'profile.md'), '# test\n');
    gateHook(fresh, { hook_event_name: 'UserPromptSubmit', session_id: 'S1', prompt: '/quelto:build add refunds' });
    check('gate: /quelto:build with a profile starts a run', state(fresh).active === true && state(fresh).sessionId === 'S1');
  }

  // ---- Guard ----
  // A project with a profile: all 10 stack packs, low-resource rules and one extra project rule.
  const gdir = fs.mkdtempSync(path.join(os.tmpdir(), 'quelto-guard-test-'));
  const gprofile = profileOf(gdir);
  fs.mkdirSync(gprofile, { recursive: true });
  fs.writeFileSync(path.join(gprofile, 'profile.md'), '# test profile\n');
  fs.writeFileSync(
    path.join(gprofile, 'guard.json'),
    JSON.stringify({
      owner: 'Alex',
      stacks: ['prisma', 'drizzle', 'typeorm', 'knex', 'sequelize', 'django', 'alembic', 'rails', 'laravel', 'supabase'],
      lowResource: true,
      extraDeny: [{ pattern: 'npm\\s+run\\s+db:deploy\\b', reason: 'npm run db:deploy changes the database' }, { pattern: '([', reason: 'broken' }],
    })
  );
  const runGuard = (dir, command) =>
    spawnSync('node', [GUARD], { env: env(dir), input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' });
  const guard = (command) => /"permissionDecision":"deny"/.test(runGuard(gdir, command).stdout);
  const cases = [
    // Test runners (low-resource mode)
    ['allows grep on a log file whose name has jest', 'grep -c "Tests:" "/tmp/quelto-safe-run/jest-a-1.log"', false],
    ['allows an unquoted path with jest in it', 'tail -5 /tmp/quelto-safe-run/jest-a-1.log', false],
    ['allows the word Jest in heredoc text', "python - <<'EOF'\nprint('Jest 27/27 pass')\nEOF", false],
    ['allows the word jest in a quoted message', 'echo "run jest later"', false],
    ['blocks npx jest with no worker limit', 'npx jest src/a.spec.ts', true],
    ['blocks npx jest inside bash -c', 'bash -c "npx jest src"', true],
    ['blocks a bare jest command', 'cd api && jest src', true],
    ['blocks npm test', 'npm test', true],
    ['allows jest with -w 1', 'npx jest -w 1 src/a.spec.ts', false],
    ['allows jest through safe-run', 'node /x/quelto/scripts/safe-run.js -- npx jest src', false],
    ['blocks vitest with no worker limit', 'npx vitest run', true],
    ['allows vitest with one worker', 'npx vitest run --maxWorkers=1', false],
    ['blocks playwright test with no worker limit', 'npx playwright test e2e/a.spec.ts', true],
    // Recursive deletes
    ['allows rm -rf of a scratchpad variable', 'S="C:/Users/x/AppData/Local/Temp/claude/scratchpad/c"; rm -rf "$S"', false],
    ['allows rm -rf of a ${VAR} scratchpad variable', "S='/tmp/scratchpad/c'; rm -rf ${S}/old", false],
    ['allows rm -rf node_modules', 'rm -rf node_modules', false],
    ['allows rm -rf dist', 'rm -rf dist', false],
    ['blocks rm -rf of an unset variable', 'rm -rf "$OTHER"', true],
    ['blocks rm -rf of a variable outside temp', 'S="/home/u/app/src"; rm -rf "$S"', true],
    ['blocks rm -rf of a source folder', 'rm -rf src', true],
    // SQL
    ['blocks a DELETE inside a heredoc to psql', "psql <<'SQL'\nDELETE FROM orders;\nSQL", true],
    ['blocks DROP TABLE', 'psql -c "DROP TABLE users"', true],
    ['allows a SELECT', 'psql -c "SELECT count(*) FROM users"', false],
    ['still blocks a DELETE in a heredoc written to a file', "cat > q.sql <<'EOF'\nDELETE FROM t;\nEOF", true],
    // git
    ['blocks git commit', 'git commit -m "x"', true],
    ['blocks git push', 'git push origin main', true],
    ['allows git status', 'git status', false],
    ['allows git remote -v', 'git remote -v', false],
    ['allows a bare git remote', 'git remote', false],
    ['allows git remote get-url', 'git remote get-url origin', false],
    ['allows git remote -v before another command', 'git remote -v && git status', false],
    ['blocks git remote add', 'git remote add upstream https://example.com/r.git', true],
    ['blocks git remote set-url', 'git remote set-url origin https://example.com/r.git', true],
    ['blocks git remote remove', 'git remote -v remove origin', true],
    ['allows git words in a heredoc written to a file', "cat > /tmp/n.md <<'EOF'\nrun git remote add later\nEOF", false],
    ['allows git words in a heredoc fed to node', "node - <<'EOF'\nconsole.log('git commit')\nEOF", false],
    ['blocks git commit in a heredoc fed to bash', "bash <<'EOF'\ngit commit -m x\nEOF", true],
    ['blocks git push in a heredoc piped to sh', "cat <<'EOF' | sh\ngit push\nEOF", true],
    ['blocks git commit after a text heredoc', "cat > a.txt <<'EOF'\nhello\nEOF\ngit commit -m x", true],
    // Docker
    ['blocks docker compose down -v', 'docker compose down -v', true],
    ['blocks docker volume rm', 'docker volume rm app_pgdata', true],
    ['blocks docker system prune --volumes', 'docker system prune -a --volumes', true],
    ['allows docker compose up', 'docker compose up -d', false],
    ['allows docker compose down', 'docker compose down', false],
    ['allows docker start', 'docker start app-postgres-1', false],
    // Stack packs: one change command blocked and one read-only command allowed per stack
    ['prisma: blocks migrate dev', 'npx prisma migrate dev --name x', true],
    ['prisma: allows migrate status', 'npx prisma migrate status', false],
    ['prisma: blocks db push', 'npx prisma db push', true],
    ['drizzle: blocks push', 'npx drizzle-kit push', true],
    ['drizzle: allows generate', 'npx drizzle-kit generate', false],
    ['typeorm: blocks migration:run', 'npx typeorm migration:run -d src/ds.ts', true],
    ['typeorm: allows migration:show', 'npx typeorm migration:show -d src/ds.ts', false],
    ['knex: blocks migrate:latest', 'npx knex migrate:latest', true],
    ['knex: allows migrate:status', 'npx knex migrate:status', false],
    ['sequelize: blocks db:migrate', 'npx sequelize-cli db:migrate', true],
    ['sequelize: allows db:migrate:status', 'npx sequelize-cli db:migrate:status', false],
    ['django: blocks migrate', 'python manage.py migrate', true],
    ['django: blocks flush', 'python manage.py flush --noinput', true],
    ['django: allows showmigrations', 'python manage.py showmigrations', false],
    ['alembic: blocks upgrade', 'alembic upgrade head', true],
    ['alembic: allows current', 'alembic current', false],
    ['rails: blocks db:migrate', 'bin/rails db:migrate', true],
    ['rails: blocks db:reset', 'bundle exec rake db:reset', true],
    ['rails: allows db:migrate:status', 'bin/rails db:migrate:status', false],
    ['laravel: blocks migrate:fresh', 'php artisan migrate:fresh', true],
    ['laravel: blocks db:wipe', 'php artisan db:wipe', true],
    ['laravel: allows migrate:status', 'php artisan migrate:status', false],
    ['supabase: blocks db reset', 'supabase db reset', true],
    ['supabase: allows db diff', 'supabase db diff', false],
    // Project rules
    ['extra rule: blocks the project db:deploy script', 'npm run db:deploy', true],
    ['extra rule: a broken pattern blocks nothing', 'echo hello', false],
  ];
  for (const [name, command, deny] of cases) check(`guard: ${name}`, guard(command) === deny);
  const msg = runGuard(gdir, 'git commit -m x').stdout;
  check('guard: the deny message names the owner from guard.json', /Only Alex runs/.test(msg) && /QUELTO GUARD/.test(msg));

  // A project without a profile: the guard passes everything.
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'quelto-guard-plain-'));
  const plainDeny = (c) => /"permissionDecision":"deny"/.test(runGuard(plain, c).stdout);
  check('guard: no profile, git commit passes', !plainDeny('git commit -m x'));
  check('guard: no profile, DROP TABLE passes', !plainDeny('psql -c "DROP TABLE users"'));

  // A profile with no stacks and no low-resource mode: generic rules only.
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'quelto-guard-generic-'));
  fs.mkdirSync(profileOf(gen), { recursive: true });
  fs.writeFileSync(path.join(profileOf(gen), 'profile.md'), '# test\n');
  const genDeny = (c) => /"permissionDecision":"deny"/.test(runGuard(gen, c).stdout);
  check('guard: generic only, git commit is blocked', genDeny('git commit -m x'));
  check('guard: generic only, prisma migrate passes (pack off)', !genDeny('npx prisma migrate dev'));
  check('guard: generic only, npx jest passes (low-resource off)', !genDeny('npx jest src'));
  check('guard: generic only, the message says "the owner"', /Only the owner runs/.test(runGuard(gen, 'git push').stdout));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
