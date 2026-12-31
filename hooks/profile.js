#!/usr/bin/env node
// Where Quelto keeps a user's personal files for one project: ~/.quelto/<folder name>-<8-char hash of the path>/
//   profile.md            project facts from /quelto:init (stack, commands, test setup, owner)
//   principles.local.md   the user's own rules (grow over time, with the user's OK)
//   conventions.md        how the feature docs are written
//   guard.json            guard settings: { "owner", "stacks": [...], "lowResource", "extraDeny": [{ "pattern", "reason" }] }
//   guard-tests.json      the proof cases of the guard rules: [{ "command", "expect": "deny" | "allow" }]
//                         (node hooks/guard.js --test guard-tests.json --config guard.json)
//   run/state.json        the round gate state of the current /quelto:build run
// Nothing here is shared with the team. QUELTO_HOME overrides ~/.quelto (used by the tests).
// CLI: node profile.js [project dir]   prints the profile folder of the project (default: CLAUDE_PROJECT_DIR or cwd).
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

function projectDirOf(input) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || (input && input.cwd) || process.cwd());
}

function profileDir(projectDir) {
  const abs = path.resolve(projectDir);
  // Windows paths are not case-sensitive: D:\Work and d:\work are the same project.
  const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 8);
  const name = path.basename(abs).replace(/[^A-Za-z0-9._-]/g, '-') || 'project';
  return path.join(process.env.QUELTO_HOME || path.join(os.homedir(), '.quelto'), `${name}-${hash}`);
}

function hasProfile(projectDir) {
  return fs.existsSync(path.join(profileDir(projectDir), 'profile.md'));
}

function readGuardConfig(projectDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(profileDir(projectDir), 'guard.json'), 'utf8'));
  } catch {
    return {};
  }
}

module.exports = { projectDirOf, profileDir, hasProfile, readGuardConfig };

if (require.main === module) {
  console.log(profileDir(process.argv[2] || projectDirOf()));
}
