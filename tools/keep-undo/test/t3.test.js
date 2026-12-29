'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const g = require('../src/git');
const t3 = require('../src/t3');

function repo(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ku-t3-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const write = (rel, text) => fs.writeFileSync(path.join(root, rel), text);
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't'); sh('config', 'commit.gpgsign', 'false');
  write('a', '1\n2\n'); write('gone', 'x\n'); sh('add', '-A'); sh('commit', '-qm', 'x');
  // The whole checkout as a commit, untracked files included, as T3 does it.
  const snap = (id, n) => {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(root, '.git', 'snap') };
    execFileSync('git', ['add', '-A'], { cwd: root, env });
    const tree = execFileSync('git', ['write-tree'], { cwd: root, env, encoding: 'utf8' }).trim();
    sh('update-ref', t3.refDir(id) + n, sh('commit-tree', tree, '-m', 's'));
  };
  return { root, sh, write, snap };
}

test('snapshot names match the ones T3 writes', () => {
  assert.equal(t3.refDir('00000000-0000-4000-8000-000000000000'), 'refs/t3/orchestration-v2/checkpoints/MGM5ZWE0YjZjNzMwODE5YzE1NjU0YTU3Y2NlYjNkNjg/ordinal/');
});

test('changes in a turn, and since one, with untracked, deleted and staged files', async (t) => {
  const r = repo(t);
  r.write('new', 'n\n'); r.snap('T', 0);
  r.write('a', '1\nTWO\n'); r.snap('T', 1);
  r.write('later', 'l\n'); r.sh('add', 'later'); r.write('new', 'n\nm\n'); fs.rmSync(path.join(r.root, 'gone'));
  const s = await t3.snapshots(r.root, 'T'), before = r.sh('status', '--porcelain');
  assert.deepEqual(Object.keys(s), ['0', '1']);
  assert.deepEqual(await g.between(r.root, s[0], s[1]), [{ rel: 'a', added: 1, removed: 1, kind: 'M' }]);
  assert.deepEqual((await g.between(r.root, s[1], null)).sort((a, b) => (a.rel < b.rel ? -1 : 1)), [
    { rel: 'gone', added: 0, removed: 1, kind: 'D' }, { rel: 'later', added: 1, removed: 0, kind: 'A' }, { rel: 'new', added: 1, removed: 0, kind: 'M' }]);
  assert.equal(r.sh('status', '--porcelain'), before);
  assert.equal(await g.textAt(r.root, s[0], 'a'), '1\n2\n');
  assert.equal(await g.textAt(r.root, s[0], 'later'), '');
});
