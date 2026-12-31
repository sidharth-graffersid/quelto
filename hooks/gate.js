#!/usr/bin/env node
// Quelto round gate: makes the /quelto:build challenge-and-review rounds part of the setup, not only instructions.
// Active only during a /quelto:build run, only in the session that started it.
//
// A round in the handover is 8 helper calls in this order: C1 R1 C2 R2 C3 R3 C4 R4
//   (C = quelto:challenger, R = quelto:reviewer; 1 scope and data, 2 security and money, 3 rules and consistency, 4 user and UI).
// From handover round 2, the first prompt may carry "Lenses: 2, 4": the round is then only C2 R2 C4 R4. Without it, all 8.
// A round in every other stage (feature plan, phase plans, executions) is 2 calls: C then R, each with all 4 lenses.
// - PreToolUse  Agent: a challenger or reviewer call out of order is denied (the reason names the next step).
// - PostToolUse Agent: records the step. After R4 the round is complete and the work is clean.
// - PostToolUse Edit|Write|NotebookEdit: a change after a complete round makes the work dirty (a new version).
//   docs/features/<feature>/plan.md is work in the plan stages, but only progress in execution and handover (ignored there).
// - Stop: the main agent cannot end its turn while a round is half done, or while the work is dirty,
//   until the round cap of the stage is done (2 per plan or phase stage, 5 for the handover). Exempt stops: the last message contains [quelto-stop: S2], S3, S4, questions or user (the owner asked to stop).
//   After 3 blocks in a row with no progress, the stop goes through and is logged as "bypassed".
//   While a challenger or reviewer runs in the background (started, not yet finished, at most 30 minutes), a stop in
//   the middle of its round is allowed without a block: the main agent waits for the helper's report.
//   A stage that the owner closed early (`close`) counts as capped.
// - SubagentStop: a helper finished; the "helper running" mark is cleared.
// - UserPromptSubmit "/quelto:build ...": starts a run.
// Hooks of one message can run at the same time, so every read-change-write of state.json holds a lock file.
// The state lives in the user's profile folder (see profile.js), never in the repo.
// CLI: node gate.js start|end|status
//      record <C|R|C1..R4> "<stage>" [lenses]   a helper step that the hooks missed
//      skip <C|R|C1..R4> "<stage>" "<reason>"   a helper step that could not run (for example a rate limit)
//      close "<reason>"                         the owner closes the current stage early
const fs = require('fs');
const path = require('path');
const { projectDirOf, profileDir, hasProfile } = require('./profile');

const ORDER_HANDOVER = ['C1', 'R1', 'C2', 'R2', 'C3', 'R3', 'C4', 'R4'];
// Every other stage: one challenger and one reviewer, each covering all 4 lenses.
const ORDER_STAGE = ['C', 'R'];
const orderFor = (stage) => (stage === 'handover' ? ORDER_HANDOVER : ORDER_STAGE);
const GROUP_RE = /Group:\s*([CR][1-4]?)(?![A-Za-z0-9])/;
const LENSES_RE = /Lenses:\s*([1-4](?:\s*,\s*[1-4])*)/;
// From handover round 2, a round can run only the lens pairs that need it.
function orderForRound(state, stage, prompt) {
  if (stage !== 'handover' || !state.rounds.handover) return orderFor(stage);
  const lenses = (String(prompt || '').match(LENSES_RE) || [])[1];
  if (!lenses) return ORDER_HANDOVER;
  return [...new Set(lenses.match(/[1-4]/g))].sort().flatMap((n) => [`C${n}`, `R${n}`]);
}
// Round cap per stage: 2 for the feature plan and each phase stage, 5 for the whole-feature handover.
const MAX_ROUNDS = 2;
const MAX_ROUNDS_HANDOVER = 5;
const maxRounds = (stage) => (stage === 'handover' ? MAX_ROUNDS_HANDOVER : MAX_ROUNDS);
const MAX_BLOCKS = 3;
const STALE_MS = 24 * 60 * 60 * 1000;
const HELPERS = { 'quelto:challenger': 'C', 'quelto:reviewer': 'R' };
// Edits to these paths are not work output: they never make the work dirty.
const NOT_WORK = [/[\\/]\.quelto[\\/]/i, /scratchpad/i, /AppData[\\/]Local[\\/]Temp/i, /^\/tmp\//, /[\\/]\.claude[\\/]projects[\\/]/i, /CLAUDE\.local\.md$/i];
// The feature plan file holds progress (not work) in these stages.
const PLAN_FILE = /[\\/]docs[\\/]features[\\/][^\\/]+[\\/]plan\.md$/i;
const PROGRESS_STAGES = /execution|handover/i;

const HELPER_RUNNING_MS = 30 * 60 * 1000;
const LOCK_WAIT_MS = 2000;
const LOCK_STALE_MS = 10000;

const projectDir = projectDirOf();
const runDir = path.join(profileDir(projectDir), 'run');
const stateFile = path.join(runDir, 'state.json');
const lockFile = path.join(runDir, 'state.lock');

// Lock around load-change-save: parallel hooks of one message must not overwrite each other's step.
let lockHeld = false;
function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function acquireLock() {
  fs.mkdirSync(runDir, { recursive: true });
  const t0 = Date.now();
  while (Date.now() - t0 < LOCK_WAIT_MS) {
    try {
      fs.closeSync(fs.openSync(lockFile, 'wx'));
      lockHeld = true;
      return;
    } catch {
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_STALE_MS) fs.unlinkSync(lockFile); // left by a crashed hook
      } catch {}
      sleepMs(25);
    }
  }
  // Waited too long: go on without the lock (a hook must never hang the session).
}
function releaseLock() {
  if (!lockHeld) return;
  lockHeld = false;
  try {
    fs.unlinkSync(lockFile);
  } catch {}
}
process.on('exit', releaseLock);
const helperRunning = (state) =>
  !!state.helperRunningSince && Date.now() - new Date(state.helperRunningSince).getTime() < HELPER_RUNNING_MS;

function load() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
}
function save(state) {
  fs.mkdirSync(runDir, { recursive: true });
  state.lastActivity = new Date().toISOString();
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}
function log(state, text) {
  state.log.push(`${new Date().toISOString()} ${text}`);
}
function newRun(sessionId) {
  const state = { active: true, sessionId, startedAt: new Date().toISOString(), stage: null, seq: [], rounds: {}, dirty: false, blocks: 0, log: [] };
  log(state, 'run started');
  return state;
}
function isLive(state, sessionId) {
  if (!state || !state.active) return false;
  if (sessionId && state.sessionId && state.sessionId !== sessionId) return false;
  return Date.now() - new Date(state.lastActivity || state.startedAt).getTime() < STALE_MS;
}
// A round in progress keeps its own stage and order; a new round takes the stage (and lenses) of the call.
function nextStep(state, stage, prompt) {
  if (state.seq.length > 0) return (state.order || orderFor(state.stage))[state.seq.length];
  return orderForRound(state, stage ?? state.stage, prompt)[0];
}
function summary(state) {
  const rounds = Object.entries(state.rounds).map(([s, n]) => `${s}: ${n}`).join('; ') || 'none';
  return `stage "${state.stage ?? 'none'}", round in progress: ${state.seq.join(' ') || 'none'}, next step: ${nextStep(state)}, ` +
    `work dirty: ${state.dirty}, completed rounds: ${rounds}`;
}
function out(obj) {
  process.stdout.write(JSON.stringify(obj));
}
function lastAssistantText(transcriptPath) {
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const entry = JSON.parse(lines[i]);
      if (entry.type !== 'assistant') continue;
      const content = entry.message?.content;
      const text = Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : String(content ?? '');
      if (text.trim()) return text;
    }
  } catch {}
  return '';
}

// Adds one step (recorded or skipped) to the round, with the same order rule as the hooks. Returns an error text or null.
function addStep(state, group, stage, prompt, how) {
  const expected = nextStep(state, stage, prompt);
  if (state.seq.length > 0 && stage !== state.stage) return `finish the round of stage "${state.stage}" first (next step: ${nextStep(state)})`;
  if (group !== expected) return `out of order, the next step is ${expected}`;
  if (state.seq.length === 0) state.order = orderForRound(state, stage, prompt);
  const order = state.order || orderFor(stage);
  state.stage = stage;
  state.seq.push(group);
  state.blocks = 0;
  if (how) log(state, how);
  if (state.seq.length === order.length) {
    state.rounds[stage] = (state.rounds[stage] || 0) + 1;
    state.seq = [];
    state.dirty = false;
    delete state.order;
    log(state, `round ${state.rounds[stage]} complete: ${stage}${stage === 'handover' ? ` (${order.join(' ')})` : ''}`);
  }
  return null;
}

// CLI mode.
const cmd = process.argv[2];
if (cmd) {
  if (['start', 'record', 'skip', 'close', 'end'].includes(cmd)) acquireLock();
  const state = load();
  if (cmd === 'start') {
    const current = isLive(state) ? state : null;
    // A new run has no session yet: the first hook call claims it (the old run's session may be another chat).
    save(current ?? newRun(null));
    console.log(current ? 'run already active' : 'run started');
  } else if (cmd === 'record' || cmd === 'skip') {
    // record: a helper step that the hooks missed. skip: a helper step that could not run (logged for the S5 report).
    // Same order rule as the hooks.
    const group = process.argv[3];
    const stage = (process.argv[4] || '').trim();
    const extra = process.argv[5];
    const lenses = cmd === 'record' ? extra : null;
    const reason = cmd === 'skip' ? (extra || '').trim() : '';
    const prompt = `Group: ${group}\nStage: ${stage}\n${lenses ? `Lenses: ${lenses}` : ''}`;
    if (!state || !isLive(state)) {
      console.log('no active run');
      process.exit(1);
    }
    if (!stage || !GROUP_RE.test(`Group: ${group}`) || (cmd === 'skip' && !reason)) {
      console.log(cmd === 'skip' ? 'usage: skip <C|R|C1..R4> "<stage>" "<reason>"' : 'usage: record <C|R|C1..R4> "<stage>" [lenses]');
      process.exit(1);
    }
    const how = cmd === 'skip' ? `SKIPPED ${group} (${stage}): ${reason}` : `recorded ${group} (${stage}) by hand`;
    const error = addStep(state, group, stage, prompt, how);
    if (error) {
      console.log(`REFUSED: ${error}`);
      process.exit(1);
    }
    delete state.helperRunningSince;
    save(state);
    console.log(summary(state));
  } else if (cmd === 'close') {
    // The owner closes the current stage early: the round in progress ends, the stage counts as capped.
    const reason = (process.argv[3] || '').trim();
    if (!state || !isLive(state)) {
      console.log('no active run');
      process.exit(1);
    }
    if (!reason) {
      console.log('usage: close "<reason>"');
      process.exit(1);
    }
    const open = state.seq.length > 0 ? ` (round in progress: ${state.seq.join(' ')})` : '';
    state.seq = [];
    delete state.order;
    delete state.helperRunningSince;
    state.dirty = false;
    state.blocks = 0;
    state.closedStages = [...new Set([...(state.closedStages || []), state.stage])];
    log(state, `stage "${state.stage}" CLOSED by the owner${open}: ${reason}`);
    save(state);
    console.log(summary(state));
  } else if (cmd === 'end') {
    if (state) {
      state.active = false;
      log(state, 'run ended');
      save(state);
    }
    console.log('run ended');
  } else {
    console.log(state ? `${isLive(state) ? 'ACTIVE' : 'inactive'} | ${summary(state)}\n${state.log.slice(-10).join('\n')}` : 'no run');
  }
  process.exit(0);
}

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
  const event = input.hook_event_name;
  const sessionId = input.session_id;
  const startsRun = event === 'UserPromptSubmit' && /^\s*\/quelto:build(\s|$)/.test(String(input.prompt || ''));
  // No run in this project: nothing to do, and no folder is created (the hooks run in every project).
  if (!startsRun && !fs.existsSync(stateFile)) process.exit(0);
  if (event === 'UserPromptSubmit') {
    // A run starts here only in a project that has a profile. On a first run the build skill runs the setup first,
    // then starts the run itself with `gate.js start`.
    if (startsRun && hasProfile(projectDir)) {
      acquireLock();
      save(newRun(sessionId));
    }
    process.exit(0);
  }
  if (event !== 'PreToolUse') acquireLock(); // PreToolUse only reads
  let state = load();
  const toolInput = input.tool_input || {};
  const helper = HELPERS[toolInput.subagent_type];

  // One /quelto:build run per working tree: a new session id of the main agent (for example after an account switch or a
  // resume) takes the run over instead of silencing every hook. Only main-agent events take over (its Stop, or its
  // call of a challenger or reviewer), so a helper's own events never move the run. The change is logged.
  const mainAgentEvent = event === 'Stop' || (helper && (event === 'PreToolUse' || event === 'PostToolUse'));
  if (mainAgentEvent && state && sessionId && state.sessionId && state.sessionId !== sessionId && isLive(state)) {
    log(state, `session changed (${state.sessionId.slice(0, 8)} -> ${sessionId.slice(0, 8)}): run taken over`);
    state.sessionId = sessionId;
    save(state);
  }
  if (!isLive(state, sessionId)) process.exit(0);
  if (!state.sessionId) state.sessionId = sessionId;

  if (event === 'SubagentStop') {
    if (state.helperRunningSince) {
      delete state.helperRunningSince;
      save(state);
    }
    process.exit(0);
  }

  if (event === 'PreToolUse' && helper) {
    const group = (String(toolInput.prompt || '').match(GROUP_RE) || [])[1];
    const stage = (String(toolInput.prompt || '').match(/Stage:\s*([^\n]+)/) || [])[1]?.trim();
    const prompt = toolInput.prompt;
    const order = state.seq.length > 0 ? state.order || orderFor(state.stage) : orderForRound(state, stage, prompt);
    let reason = null;
    if (!group || group[0] !== helper) reason = `start the prompt with "Group: ${nextStep(state, stage, prompt)}" and "Stage: <stage>"`;
    else if (!stage) reason = 'add a "Stage: <stage>" line (feature plan / phase N plan / phase N execution / handover)';
    else if (state.seq.length > 0 && stage !== state.stage) reason = `finish the round of stage "${state.stage}" first (next step: ${nextStep(state)})`;
    else if (group !== nextStep(state, stage, prompt)) reason = `out of order: the next step is ${nextStep(state, stage, prompt)} (round order ${order.join(' ')})`;
    if (reason) {
      out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `QUELTO GATE: ${reason}.` } });
    }
    process.exit(0);
  }

  if (event === 'PostToolUse' && helper) {
    const prompt = String(toolInput.prompt || '');
    const group = (prompt.match(GROUP_RE) || [])[1];
    const stage = (prompt.match(/Stage:\s*([^\n]+)/) || [])[1]?.trim();
    if (group !== nextStep(state, stage, prompt)) process.exit(0);
    addStep(state, group, stage, prompt, null);
    // A background helper is still working when this hook runs: the main agent may stop and wait for its report.
    // A foreground helper has already finished.
    const background = toolInput.run_in_background === true || /async|launched|background/i.test(JSON.stringify(input.tool_response ?? ''));
    if (background) state.helperRunningSince = new Date().toISOString();
    else delete state.helperRunningSince;
    save(state);
    process.exit(0);
  }

  if (event === 'PostToolUse') {
    const file = String(toolInput.file_path || toolInput.notebook_path || '');
    const progressOnly = PLAN_FILE.test(file) && PROGRESS_STAGES.test(state.stage || '');
    if (file && !progressOnly && !NOT_WORK.some((re) => re.test(file))) {
      if (!state.dirty && state.seq.length === 0) log(state, `new version (changed ${path.basename(file)})`);
      state.dirty = true;
      save(state);
    }
    process.exit(0);
  }

  if (event === 'Stop') {
    const text = lastAssistantText(input.transcript_path);
    const exempt = (text.match(/\[quelto-stop:\s*(S2|S3|S4|questions|user)\]/i) || [])[1];
    const closed = (state.closedStages || []).includes(state.stage);
    const capped = state.stage && ((state.rounds[state.stage] || 0) >= maxRounds(state.stage) || closed) && state.seq.length === 0;
    // Waiting for a background helper's report is not a stop in the middle of a round.
    if (state.seq.length > 0 && helperRunning(state)) {
      state.blocks = 0;
      save(state);
      process.exit(0);
    }
    let reason = null;
    if (state.seq.length > 0) reason = `a round is half done (${state.seq.join(' ')}). Run the next step: ${nextStep(state)}`;
    else if (state.dirty && !capped) {
      const n = (state.rounds[state.stage] || 0) + 1;
      const lensNote = state.stage === 'handover' && n > 1 ? ', or only the lens pairs that need it with a "Lenses:" line' : '';
      reason = `the work changed after the last complete round. Run round ${n} (${orderFor(state.stage).join(' ')}${lensNote}) before you stop, ` +
        'or stop early only if the last round found nothing new and you made no change after it';
    }
    if (!reason || exempt) {
      if (exempt && reason) log(state, `exempt stop [${exempt}] while: ${reason}`);
      if (capped && state.dirty) log(state, `round cap reached for ${state.stage}: stop allowed`);
      state.blocks = 0;
      save(state);
      process.exit(0);
    }
    state.blocks += 1;
    if (state.blocks > MAX_BLOCKS) {
      log(state, `BYPASSED after ${MAX_BLOCKS} blocks: ${reason}`);
      state.blocks = 0;
      save(state);
      process.exit(0);
    }
    save(state);
    out({ decision: 'block', reason: `QUELTO GATE: ${reason}. Status: ${summary(state)}.` });
    process.exit(0);
  }
  process.exit(0);
});
