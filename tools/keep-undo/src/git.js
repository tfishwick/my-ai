'use strict';
// Everything that touches git. No vscode imports, so it can be tested with plain node.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let gitPath = 'git';
const setGitPath = (p) => { if (p) gitPath = p; };

function once(cwd, args, input, okCodes, extra) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_LITERAL_PATHSPECS: '1', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...extra };
    const child = execFile(gitPath, args, { cwd, env, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }, (err, out, stderr) => {
      if (!err || okCodes.includes(err.code)) return resolve(out);
      reject(new Error(`git ${args[0]}: ${stderr.toString().trim() || err.message}`));
    });
    child.stdin.on('error', () => {}); // git exited early; its exit code says why
    child.stdin.end(input);
  });
}

// Another git (the editor's own, or an agent) may hold the index for a moment.
async function git(cwd, args, { input = '', okCodes = [], env = {} } = {}) {
  for (let tries = 0; ; tries++) {
    try { return await once(cwd, args, input, okCodes, env); } catch (e) {
      if (tries >= 15 || !/index\.lock/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

const zsplit = (buf) => buf.toString('utf8').split('\0').filter(Boolean);
const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) || []; // each line keeps its line ending

// The text of a buffer, or null when it isn't UTF-8 text (then only whole-file actions are offered).
function asText(buf) {
  if (buf.includes(0)) return null;
  const text = buf.toString('utf8');
  return Buffer.from(text, 'utf8').equals(buf) ? text : null;
}

function lstat(file) { try { return fs.lstatSync(file); } catch { return null; } }

// Files with unstaged changes: [{ rel, added, removed, kind: 'M' | 'D' | 'U' | '!' }]
// added / removed are null for binary files; 'U' is untracked, '!' is a merge conflict.
async function list(root) {
  const [stat, conflicts, others] = await Promise.all([
    git(root, ['diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--ignore-submodules=all']),
    git(root, ['diff', '--name-only', '-z', '--diff-filter=U', '--no-ext-diff', '--ignore-submodules=all']),
    git(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const files = new Map();
  for (const row of zsplit(stat)) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
    if (!m) continue;
    const n = (v) => (v === '-' ? null : Number(v));
    files.set(m[3], { rel: m[3], added: n(m[1]), removed: n(m[2]), kind: lstat(path.join(root, m[3])) ? 'M' : 'D' });
  }
  for (const rel of zsplit(conflicts)) files.set(rel, { rel, added: null, removed: null, kind: '!' });
  await Promise.all(zsplit(others).map(async (rel) => {
    if (rel.endsWith('/')) return; // a nested repository
    const st = lstat(path.join(root, rel));
    if (!st) return;
    let added = null;
    if (st.isFile() && st.size < 5 * 1024 * 1024) {
      const text = asText(await fs.promises.readFile(path.join(root, rel)).catch(() => Buffer.alloc(0)));
      if (text !== null) added = lines(text).length;
    }
    files.set(rel, { rel, added, removed: 0, kind: 'U' });
  }));
  return [...files.values()].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

// Files that differ between two snapshots, or between a snapshot and the files on disk when `to` is null.
// Same shape as list(); 'A' is a new file. Never touches the real index.
async function between(root, from, to) {
  const flags = ['--no-renames', '--no-ext-diff', '--ignore-submodules=all', '-z'];
  const run = async (revs, env) => {
    const [stat, names] = await Promise.all([git(root, ['diff', '--numstat', ...flags, ...revs], { env }), git(root, ['diff', '--name-status', ...flags, ...revs], { env })]);
    const kinds = new Map(), parts = zsplit(names);
    for (let i = 0; i + 1 < parts.length; i += 2) kinds.set(parts[i + 1], parts[i][0]);
    return zsplit(stat).map((row) => {
      const [, a, d, rel] = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
      const n = (v) => (v === '-' ? null : Number(v));
      return { rel, added: n(a), removed: n(d), kind: kinds.get(rel) || 'M' };
    });
  };
  if (to) return run([from, to]);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'keep-undo-'));
  try {
    // A copy of the index that also knows the untracked files, or git would call them deleted.
    const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
    const index = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'index'])).toString().trim());
    await fs.promises.copyFile(index, env.GIT_INDEX_FILE).catch((e) => { if (e.code !== 'ENOENT') throw e; });
    await git(root, ['add', '--intent-to-add', '--', '.'], { env });
    return await run([from], env);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

// A file as it was in a snapshot; empty when it wasn't there, null when it isn't text.
async function textAt(root, ref, rel) {
  if (!(await git(root, ['ls-tree', '-z', ref, '--', rel])).length) return '';
  return asText(await git(root, ['cat-file', '--filters', `${ref}:${rel}`]));
}

// The staged version, as it would look on disk (line endings and filters applied).
// { tracked, mode, text } where text is null for a non-text file.
async function staged(root, rel) {
  const m = /^(\d+) [0-9a-f]+ 0\t/.exec((await git(root, ['ls-files', '-s', '-z', '--', rel])).toString());
  if (!m) return { tracked: false, mode: null, text: '' };
  if (m[1] === '120000' || m[1] === '160000') return { tracked: true, mode: m[1], text: null };
  return { tracked: true, mode: m[1], text: asText(await git(root, ['cat-file', '--filters', `:0:${rel}`])) };
}

// The version on disk; text is null when it's missing, a link or not text.
function onDisk(root, rel) {
  const file = path.join(root, rel);
  const st = lstat(file);
  return st && st.isFile() ? asText(fs.readFileSync(file)) : null;
}

// Changed blocks between two texts: [{ os, oc, ns, nc }], 0-based first line and line count, old and new.
async function chunks(oldText, newText) {
  if (oldText === newText) return [];
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'keep-undo-')); // created 0700
  try {
    await Promise.all([fs.promises.writeFile(path.join(dir, 'a'), oldText), fs.promises.writeFile(path.join(dir, 'b'), newText)]);
    const out = await git(dir, ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', 'diff', '--no-index', '--text', '-U0', '--inter-hunk-context=0',
      '--no-color', '--no-ext-diff', '--no-textconv', '--diff-algorithm=histogram', 'a', 'b'], { okCodes: [1] });
    const found = [];
    // Count lines through each hunk, so file content that looks like a header is never taken for one.
    const rows = out.toString('utf8').split('\n');
    for (let i = 0; i < rows.length; i++) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(rows[i]);
      if (!m) continue;
      const oc = m[2] === undefined ? 1 : Number(m[2]);
      const nc = m[4] === undefined ? 1 : Number(m[4]);
      // With a count of 0 git names the line before the gap.
      found.push({ os: Number(m[1]) - (oc ? 1 : 0), oc, ns: Number(m[3]) - (nc ? 1 : 0), nc });
      i += oc + nc;
    }
    return found;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

// The staged text with one chunk taken from the new text.
function withChunk(oldText, newText, c) {
  const a = lines(oldText);
  return [...a.slice(0, c.os), ...lines(newText).slice(c.ns, c.ns + c.nc), ...a.slice(c.os + c.oc)].join('');
}

// The old lines of a chunk.
const oldLines = (oldText, c) => lines(oldText).slice(c.os, c.os + c.oc).join('');

async function stageText(root, rel, mode, text) {
  const sha = (await git(root, ['hash-object', '-w', '--stdin', `--path=${rel}`], { input: text })).toString().trim();
  await git(root, ['update-index', '--cacheinfo', `${mode},${sha},${rel}`]);
}

const stageFiles = (root, rels) =>
  git(root, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: rels.join('\0') });

// Put the staged version back on disk.
const restoreFile = (root, rel) => git(root, ['checkout-index', '--force', '--', rel]);

module.exports = { setGitPath, git, list, between, textAt, staged, onDisk, chunks, withChunk, oldLines, stageText, stageFiles, restoreFile, lines };
