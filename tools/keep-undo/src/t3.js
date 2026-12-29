'use strict';
// T3 Code threads, through its own `t3 thread` command: no login or port of ours, and T3 may be absent or closed.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { git } = require('./git');

let custom = '';
const setPath = (p) => { custom = p || ''; };
const command = () => custom || ['.local/bin/t3', '.t3/bin/t3'].map((p) => path.join(os.homedir(), p)).find((p) => fs.existsSync(p)) || 't3';

function t3(args, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile(command(), args, { timeout: 20000, maxBuffer: 64 * 1024 * 1024 }, (err, out, stderr) =>
      (err ? reject(new Error((stderr || err.message).trim().split('\n')[0])) : resolve(out)));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const show = async (id, messages) => JSON.parse(await t3(['thread', 'show', id, '--messages', String(messages), '--json']));
const turnOf = (runId) => Number(/:ordinal:(\d+)$/.exec(runId || '')?.[1] || 0);

// The list doesn't say which checkout a thread works in, so each one is looked up again only after it changed.
const places = new Map(); // id -> { updatedAt, worktree }
async function place(t) {
  const known = places.get(t.threadId);
  if (known && known.updatedAt === t.updatedAt) return known.worktree;
  const worktree = (await show(t.threadId, 1)).thread.worktreePath || null;
  places.set(t.threadId, { updatedAt: t.updatedAt, worktree });
  return worktree;
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

// Open threads of the project this checkout belongs to, newest first. `here`: the thread works in this very checkout.
async function threads(root) {
  const main = (await git(root, ['worktree', 'list', '--porcelain', '-z'])).toString().split('\0')[0].replace(/^worktree /, '');
  const all = JSON.parse(await t3(['thread', 'list', '--project', main, '--json']));
  const open = all.filter((t) => !t.settled && !t.parentThreadId);
  return Promise.all(open.map(async (t) => {
    const worktree = await place(t).catch(() => null);
    return {
      id: t.threadId, title: t.title, status: t.waitingForInput ? 'waiting' : t.status, turn: turnOf(t.latestRunId),
      worktree, here: real(worktree || main) === real(root),
    };
  }));
}

// T3 saves the whole checkout as a hidden commit after each turn (0: before the first). Returns { turn: ref }.
const refDir = (id) => {
  const hash = crypto.createHash('sha256').update(`checkpoint-scope:thread:${encodeURIComponent(id)}:name:root`).digest('hex').slice(0, 32);
  return `refs/t3/orchestration-v2/checkpoints/${Buffer.from(hash).toString('base64url')}/ordinal/`;
};
async function snapshots(root, id) {
  const refs = (await git(root, ['for-each-ref', '--format=%(refname)', refDir(id)])).toString().split('\n').filter(Boolean);
  return Object.fromEntries(refs.map((r) => [Number(r.slice(r.lastIndexOf('/') + 1)), r]));
}

// What was asked in each turn: { turn: first line of the prompt }.
async function prompts(id) {
  const out = {};
  for (const m of (await show(id, 200)).messages) {
    const n = turnOf(m.runId);
    if (m.role === 'user' && n && !out[n]) out[n] = String(m.text || '').trim().split('\n')[0].slice(0, 100);
  }
  return out;
}

const send = (id, text) => t3(['thread', 'send', id, '-'], text);
const openApp = (root) => t3(['app', root]);

module.exports = { setPath, threads, snapshots, prompts, send, openApp, refDir };
