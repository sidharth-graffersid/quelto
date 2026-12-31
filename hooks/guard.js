#!/usr/bin/env node
// Quelto guard. PreToolUse hook: runs BEFORE every Bash / PowerShell command.
// Active only in a project that ran /quelto:init (it has a profile, see profile.js). In any other project every
// command passes through, so installing the plugin never blocks work in other repos.
//
// Denies the commands that only the owner may run:
//  1. git commands that change the repository (read-only git is allowed),
//  2. database migrations and schema or data changes of the stacks in guard.json ("stacks"),
//  3. SQL that deletes or modifies data or changes the schema,
//  4. Docker commands that remove volumes (the local database lives there),
//  5. only with "lowResource": true, Jest / Vitest / Playwright runs without a single-worker limit,
//  6. recursive deletes outside temp, scratchpad, build-output and test-output folders,
//  7. the project's own extra rules in guard.json ("extraDeny": [{ "pattern": "<regex>", "reason": "<text>" }]),
//     which /quelto:init writes for project scripts and for database tools that have no stack pack.
// Everything else passes through untouched.
// CLI: node guard.js --test <cases.json> [--config <guard.json>]   proves the rules (see runTests).
const path = require('path');
const { projectDirOf, hasProfile, readGuardConfig } = require('./profile');

// Stack packs: commands that change or wipe a database. Read-only forms (status, diff, check) stay allowed.
const STACK_PACKS = {
  prisma: [
    { re: /prisma(?:[\\/]build[\\/]index\.js)?\s+migrate\s+(?!status\b|diff\b)[a-z]/i, label: 'prisma migrate changes the database' },
    { re: /prisma(?:[\\/]build[\\/]index\.js)?\s+db\s+(?:push|execute|seed)\b/i, label: 'prisma db push/execute/seed changes the database' },
    {
      test: (cmd) => /prisma|PrismaClient/i.test(cmd) && /\.(?:delete|deleteMany|update|updateMany|upsert|\$executeRaw\w*)\s*\(/.test(cmd),
      label: 'a Prisma client call deletes or modifies data',
    },
  ],
  drizzle: [{ re: /drizzle-kit\s+(?:push|migrate|drop)\b/i, label: 'drizzle-kit push/migrate/drop changes the database' }],
  typeorm: [
    { re: /typeorm(?:-ts-node-\w+)?(?:\.js)?\s+(?:migration:(?:run|revert)|schema:(?:drop|sync)|query)\b/i, label: 'typeorm migration/schema command changes the database' },
  ],
  knex: [{ re: /knex\s+(?:migrate:(?:latest|up|down|rollback|unlock)|seed:run)\b/i, label: 'knex migrate/seed changes the database' }],
  sequelize: [
    { re: /sequelize(?:-cli)?\s+db:(?:migrate(?::undo(?::all)?)?|seed(?::all|:undo(?::all)?)?|drop|create)(?![\w:])/i, label: 'sequelize db command changes the database' },
  ],
  django: [{ re: /(?:manage\.py|django-admin)\s+(?:migrate|flush|sqlflush|loaddata)\b/i, label: 'django migrate/flush/loaddata changes the database' }],
  alembic: [{ re: /alembic\s+(?:upgrade|downgrade|stamp)\b/i, label: 'alembic upgrade/downgrade/stamp changes the database' }],
  rails: [
    { re: /(?:rails|rake)\s+db:(?:migrate(?::(?:up|down|redo|reset))?|rollback|reset|drop|setup|seed(?::replant)?|schema:load|purge|prepare|truncate_all)(?![\w:])/i, label: 'rails db command changes the database' },
  ],
  laravel: [{ re: /artisan\s+(?:migrate(?!:status\b)(?::\w+)?|db:(?:wipe|seed))\b/i, label: 'artisan migrate/db:wipe/db:seed changes the database' }],
  supabase: [{ re: /supabase\s+(?:db\s+(?:reset|push)|migration\s+(?:up|repair|squash))\b/i, label: 'supabase db reset/push or migration command changes the database' }],
};

// Returns the reasons to deny one command under one guard config (an empty list = the command is allowed).
function reasonsFor(cmd, config) {
  const reasons = [];

  // 1. git: allow only read-only subcommands.
  //    A heredoc body that is only text (written to a file, shown with cat, fed to node or python) is not a git
  //    command, so it is left out. A body fed to a shell (bash, sh, ssh, sudo ..., also through a pipe) still counts.
  const SHELL_WORD = String.raw`(?:^|[\s;&|(])(?:bash|sh|zsh|dash|ksh|pwsh|powershell|ssh|sudo)(?:\.exe)?\b`;
  const SHELL_BEFORE = new RegExp(SHELL_WORD, 'i');
  const SHELL_AFTER = new RegExp(String.raw`\|\s*` + SHELL_WORD.replace(String.raw`(?:^|[\s;&|(])`, ''), 'i');
  const gitText = cmd.replace(
    /([^\n]*?)<<-?\s*(['"]?)(\w+)\2([^\n]*)\n[\s\S]*?\n\s*\3[ \t]*(?=\n|$)/g,
    (all, before, _q, tag, after) => (SHELL_BEFORE.test(before) || SHELL_AFTER.test(after) ? all : `${before}<<${tag}${after}`)
  );
  const GIT_READ_ONLY = new Set([
    'status', 'diff', 'log', 'show', 'blame', 'ls-files', 'ls-tree', 'rev-parse',
    'grep', 'shortlog', 'describe', 'cat-file', 'branch', 'check-ignore', 'merge-base', 'remote',
  ]);
  const GIT_RE =
    /(?:^|[\s;&|(`'"])git(?:\.exe)?((?:\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|-c\s+\S+|--no-pager|--git-dir=\S+|--work-tree=\S+))*)\s+([A-Za-z][\w-]*)([^;&|\n]*)/g;
  for (const m of gitText.matchAll(GIT_RE)) {
    const sub = m[2].toLowerCase();
    const rest = m[3] || '';
    if (!GIT_READ_ONLY.has(sub)) {
      reasons.push(`git ${sub} changes the repository`);
    } else if (sub === 'branch') {
      // Only listing forms are read-only; a bare name or -d/-m/-c/-f etc. changes branches.
      const tokens = rest.trim().split(/\s+/).filter(Boolean);
      const listFlags = /^(--show-current|-a|--all|-r|--remotes|-v|-vv|--verbose|--list|-l|--no-color|--color(=\S+)?)$/;
      if (tokens.some((t) => !listFlags.test(t))) reasons.push('git branch with arguments changes branches');
    } else if (sub === 'remote') {
      // Only listing forms are read-only: `git remote`, `-v`, `get-url`, `show`. add, remove, rename, set-url,
      // set-head, prune and update change the remotes.
      const tokens = rest.trim().split(/\s+/).filter(Boolean);
      const first = tokens.find((t) => !/^(-v|--verbose)$/.test(t));
      if (first && !/^(get-url|show)$/.test(first)) reasons.push(`git remote ${first} changes the remotes`);
    }
  }

  // 2. The stack packs that /quelto:init turned on for this project.
  for (const stack of Array.isArray(config.stacks) ? config.stacks : []) {
    for (const rule of STACK_PACKS[String(stack).toLowerCase()] || []) {
      if (rule.re ? rule.re.test(cmd) : rule.test(cmd)) reasons.push(rule.label);
    }
  }

  // 3. SQL that deletes or modifies data, or changes the schema (any stack).
  const SQL_PATTERNS = [
    { re: /\b(?:DROP|TRUNCATE)\s+(?:TABLE|SCHEMA|DATABASE|INDEX|VIEW|TYPE|COLUMN|MATERIALIZED)\b/i, label: 'DROP/TRUNCATE' },
    { re: /\bTRUNCATE\s+["\w.]+/i, label: 'TRUNCATE' },
    { re: /\bDELETE\s+FROM\b/i, label: 'DELETE FROM' },
    { re: /\bUPDATE\s+["\w.]+\s+SET\b/i, label: 'UPDATE ... SET' },
    { re: /\bALTER\s+(?:TABLE|TYPE|DATABASE|SCHEMA|INDEX)\b/i, label: 'ALTER' },
    { re: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i, label: 'CREATE INDEX' },
  ];
  for (const { re, label } of SQL_PATTERNS) {
    if (re.test(cmd)) reasons.push(`SQL ${label} changes data or the schema`);
  }

  // 4. Docker: never remove volumes (the local database lives there).
  //    Matches only docker used as a command, so text that only mentions Docker is not blocked.
  const DOCKER_FLAGS = String.raw`(?:\s+-{1,2}[\w-]+(?:[=\s]+[^\s-]\S*)?)*`;
  const DOCKER_CMD = String.raw`(?:^|[\s;&|(` + '`' + String.raw`'"])docker(?:-compose|\.exe)?` + DOCKER_FLAGS + String.raw`(?:\s+compose` + DOCKER_FLAGS + String.raw`)?`;
  const DOCKER_VOLUME_RE = new RegExp(DOCKER_CMD + String.raw`\s+(?:volume\s+(?:rm|prune)|system\s+prune\b[^;&|\n]*--volumes)\b`, 'i');
  const DOCKER_DOWN_V_RE = new RegExp(DOCKER_CMD + String.raw`\s+(?:down|rm)\b[^;&|\n]*(?:\s-v\b|\s--volumes\b)`, 'i');
  if (DOCKER_VOLUME_RE.test(cmd) || DOCKER_DOWN_V_RE.test(cmd)) {
    reasons.push('this docker command removes volumes, which can wipe the local database');
  }

  // 5. Resources (only for a low-resource machine): test runners default to one worker per CPU core.
  //    Only a command that RUNS them counts: the words inside heredoc text, quoted strings or file paths do not.
  const safeRun = /safe-run\.js/i.test(cmd);
  if (config.lowResource) {
    const bare = cmd
      .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2[ \t]*(?=\n|$)/g, ' ') // heredoc bodies
      .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, ' '); // quoted strings
    const runsJest =
      /(?:^|[\s;&|(])(?:npx\s+|node_modules[\\/]\.bin[\\/])?jest(?=\s|$)/i.test(bare) ||
      /\bnpx\s+jest(?=\s|$|['"])/i.test(cmd) ||
      /(?:^|[\s;&|(])npm\s+(?:run\s+)?test(?=\s|$)/i.test(bare);
    const jestOneWorker = /(?:^|\s)(?:-w\s*1|--maxWorkers[=\s]1|--runInBand|-i)(?:\s|$)/.test(cmd);
    if (runsJest && !safeRun && !jestOneWorker && !/--listTests/.test(cmd)) {
      reasons.push('jest without a single-worker limit (use safe-run.js, or -w 1)');
    }
    const runsVitest = /(?:^|[\s;&|(])(?:npx\s+)?vitest(?=\s|$)/i.test(bare) || /\bnpx\s+vitest(?=\s|$|['"])/i.test(cmd);
    if (runsVitest && !safeRun && !/--(?:maxWorkers|max-workers)[=\s]1\b|--no-file-parallelism/.test(cmd)) {
      reasons.push('vitest without a single-worker limit (use safe-run.js, or --maxWorkers=1)');
    }
    const runsPlaywright = /(?:^|[\s;&|(])(?:npx\s+)?playwright\s+test\b/i.test(bare) || /\bnpx\s+playwright\s+test\b/i.test(cmd);
    if (runsPlaywright && !safeRun && !/--workers[=\s]1\b/.test(cmd)) {
      reasons.push('playwright test without --workers=1 (use safe-run.js)');
    }
  }

  // 6. Recursive deletes: only inside temp, scratchpad, build-output and test-output folders.
  //    Simple variables set in the same command (S="..." in bash, $S = "..." in PowerShell) are expanded first, so
  //    rm -rf "$S" is judged by its real path. A variable that is not set here stays as text and is blocked.
  const vars = {};
  for (const m of cmd.matchAll(/(?:^|[\s;&|(])\$?([A-Za-z_]\w*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|"']+))/g)) {
    vars[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  const expanded = cmd.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (all, name) => (name in vars ? vars[name] : all));
  const SAFE_DELETE =
    /(scratchpad|[\\/]temp[\\/]|AppData[\\/]Local[\\/]Temp|(?:^|[\s"'])\/tmp\/|quelto-safe-run|test-results|playwright-report|blob-report|coverage|node_modules|\.next|\.turbo|\.cache|(?:^|[\s"'\\/])dist(?:[\s"'\\/]|$))/i;
  const recursiveDelete = [
    /\brm\s+(?:-[a-zA-Z]*[rR][a-zA-Z]*\s+)+(\S+)/g,
    /\bRemove-Item\b[^;&|\n]*-Recurse[^;&|\n]*/gi,
    /\brmdir\s+\/s\b[^;&|\n]*/gi,
    /\bdel\s+\/s\b[^;&|\n]*/gi,
  ];
  for (const re of recursiveDelete) {
    for (const m of expanded.matchAll(re)) {
      if (!SAFE_DELETE.test(m[0])) reasons.push(`recursive delete outside temp folders: "${m[0].trim()}"`);
    }
  }

  // 7. The project's own extra rules.
  for (const rule of Array.isArray(config.extraDeny) ? config.extraDeny : []) {
    try {
      if (rule && rule.pattern && new RegExp(rule.pattern, 'i').test(cmd)) reasons.push(rule.reason || `matches the project rule /${rule.pattern}/`);
    } catch {
      // A broken pattern in guard.json never blocks work.
    }
  }
  return reasons;
}

// Test mode: node guard.js --test <cases.json> [--config <guard.json>]
// Proves the rules before they are saved: /quelto:init and the build drift check write the cases to a file, so the
// test commands never pass through the shell (where this guard would block them).
// cases.json: [{ "command": "<command>", "expect": "deny" | "allow" }, ...]
// Without --config, the guard.json of the current project's profile is used. Exit 0 = every case passed.
function runTests(argv) {
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const fs = require('fs');
  const casesPath = opt('--test');
  const configPath = opt('--config');
  let cases;
  let config;
  try {
    cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
    config = configPath ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : readGuardConfig(projectDirOf());
  } catch (e) {
    console.log(`cannot read the cases or the config: ${e.message}`);
    process.exit(2);
  }
  if (!Array.isArray(cases) || cases.length === 0) {
    console.log('usage: guard.js --test <cases.json> [--config <guard.json>]; cases.json is a non-empty list of { "command", "expect": "deny" | "allow" }');
    process.exit(2);
  }
  let failed = 0;
  // A broken pattern is ignored in hook mode, so it would protect nothing: report it as a failure here.
  for (const rule of Array.isArray(config.extraDeny) ? config.extraDeny : []) {
    try {
      new RegExp(rule.pattern, 'i');
      if (!rule.pattern) throw new Error('empty pattern');
    } catch (e) {
      failed++;
      console.log(`FAIL broken extraDeny pattern ${JSON.stringify(rule && rule.pattern)}: ${e.message}`);
    }
  }
  let asExpected = 0;
  for (const c of cases) {
    const expect = String((c && c.expect) || '').toLowerCase();
    const reasons = reasonsFor(String((c && c.command) || ''), config);
    const got = reasons.length ? 'deny' : 'allow';
    const ok = (expect === 'deny' || expect === 'allow') && got === expect;
    if (ok) asExpected++;
    else failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} expect ${expect || '?'}, got ${got}: ${c && c.command}${reasons.length ? ` (${[...new Set(reasons)].join('; ')})` : ''}`);
  }
  console.log(`${asExpected} of ${cases.length} cases as expected, ${failed} failure(s)`);
  process.exit(failed ? 1 : 0);
}

if (process.argv.includes('--test')) runTests(process.argv);

// Hook mode.
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let input = {};
  try {
    input = JSON.parse(raw);
  } catch {
    process.exit(0);
  }
  const cmd = String((input.tool_input || {}).command || '');
  if (!cmd) process.exit(0);
  const projectDir = projectDirOf(input);
  if (!hasProfile(projectDir)) process.exit(0);
  const config = readGuardConfig(projectDir);
  const owner = config.owner || 'the owner';
  const reasons = reasonsFor(cmd, config);

  if (reasons.length === 0) process.exit(0);

  const safeRunPath = path.join(__dirname, '..', 'scripts', 'safe-run.js');
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `QUELTO GUARD: this command is blocked. Reasons: ${[...new Set(reasons)].join('; ')}. ` +
          `Only ${owner} runs git changes, migrations and data changes: give the exact command and wait.` +
          (config.lowResource ? ` Run heavy checks one at a time through: node "${safeRunPath}" -- <command>.` : '') +
          ' To search code for these words, use the Grep tool.',
      },
    })
  );
});
