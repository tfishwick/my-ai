'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const g = require('../src/git');

function repo(t, files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ku-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't'); sh('config', 'commit.gpgsign', 'false');
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  for (const [k, v] of Object.entries(files)) write(k, v);
  sh('add', '-A'); sh('commit', '-qm', 'x', '--allow-empty');
  return { root, sh, write, read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8') };
}

async function keep(root, rel, i) {
  const base = await g.staged(root, rel), disk = g.onDisk(root, rel);
  const c = (await g.chunks(base.text, disk))[i];
  await g.stageText(root, rel, base.mode, g.withChunk(base.text, disk, c));
}

const ten = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n';

test('lists changed, new, deleted, binary and oddly named files', async (t) => {
  const r = repo(t, { 'a.txt': ten, 'gone.txt': 'x\n', 'bin': Buffer.from([0, 1]), '.gitignore': 'skip\n' });
  r.write('a.txt', ten.replace('b\n', 'B\nB2\n')); r.write('new dir/n é*.go', '1\n2'); r.write('bin', Buffer.from([0, 2])); r.write('skip', 'x');
  fs.rmSync(path.join(r.root, 'gone.txt'));
  assert.deepEqual(await g.list(r.root), [
    { rel: 'a.txt', added: 2, removed: 1, kind: 'M' },
    { rel: 'bin', added: null, removed: null, kind: 'M' },
    { rel: 'gone.txt', added: 0, removed: 1, kind: 'D' },
    { rel: 'new dir/n é*.go', added: 2, removed: 0, kind: 'U' },
  ]);
});

test('keeping one chunk stages only that chunk and leaves the file alone', async (t) => {
  const r = repo(t, { 'a.txt': ten });
  const changed = ten.replace('b\n', 'B\n').replace('e\n', '').replace('i\n', 'i\nnew\n');
  r.write('a.txt', changed);
  assert.equal((await g.chunks(ten, changed)).length, 3);
  await keep(r.root, 'a.txt', 1);
  assert.equal(r.sh('show', ':a.txt'), ten.replace('e\n', ''));
  assert.equal(r.read('a.txt'), changed);
  await keep(r.root, 'a.txt', 0); await keep(r.root, 'a.txt', 0);
  assert.equal(r.sh('show', ':a.txt'), changed);
  assert.deepEqual(await g.list(r.root), []);
});

test('files without a final newline', async (t) => {
  for (const [a, b] of [['a\nb', 'a\nb\nc'], ['a\nb\n', 'a\nb'], ['a', ''], ['x\ny\nz', 'X\ny\nz\n']]) {
    const r = repo(t, { f: a });
    r.write('f', b);
    while ((await g.list(r.root)).length) await keep(r.root, 'f', 0);
    assert.equal(r.sh('show', ':f'), b);
  }
});

test('content that looks like a diff header is not a chunk', async () => {
  const c = await g.chunks('a\nz\n', 'a\n@@ -1,1 +1,1 @@\n-- x\n++ y\nz\n');
  assert.deepEqual(c, [{ os: 1, oc: 0, ns: 1, nc: 3 }]);
});

test('keeps CRLF files and the executable bit', async (t) => {
  const r = repo(t, { '.gitattributes': '*.txt text eol=crlf\n', 'w.txt': 'a\r\nb\r\nc\r\nd\r\n', 'run.sh': ten });
  r.sh('update-index', '--chmod=+x', 'run.sh'); fs.chmodSync(path.join(r.root, 'run.sh'), 0o755);
  r.write('w.txt', 'A\r\nb\r\nc\r\nD\r\n'); r.write('run.sh', ten.replace('b', 'B').replace('i', 'I'));
  assert.equal((await g.chunks((await g.staged(r.root, 'w.txt')).text, g.onDisk(r.root, 'w.txt'))).length, 2);
  await keep(r.root, 'w.txt', 0); await keep(r.root, 'run.sh', 0);
  assert.equal(r.sh('show', ':w.txt'), 'A\nb\nc\nd\n');
  assert.match(r.sh('ls-files', '-s', 'run.sh'), /^100755/);
});

test('restores a file and stages deletions, touching nothing else', async (t) => {
  const r = repo(t, { 'a*.txt': 'one\n', 'ab.txt': 'two\n', 'c.txt': 'x\n' });
  r.write('a*.txt', 'changed\n'); r.write('ab.txt', 'changed\n'); fs.rmSync(path.join(r.root, 'c.txt'));
  await g.restoreFile(r.root, 'a*.txt');
  assert.equal(r.read('a*.txt'), 'one\n'); assert.equal(r.read('ab.txt'), 'changed\n');
  await g.stageFiles(r.root, ['c.txt']);
  assert.equal(r.sh('status', '--porcelain'), 'D  c.txt\n M ab.txt\n'.split('\n').filter(Boolean).sort((a, b) => a.slice(3) < b.slice(3) ? -1 : 1).join('\n') + '\n');
});

test('marks conflicts', async (t) => {
  const r = repo(t, { f: 'a\n' });
  r.sh('checkout', '-qb', 'other'); r.write('f', 'b\n'); r.sh('commit', '-qam', 'b');
  r.sh('checkout', '-q', '-'); r.write('f', 'c\n'); r.sh('commit', '-qam', 'c');
  assert.throws(() => r.sh('merge', 'other'));
  assert.deepEqual((await g.list(r.root)).map((f) => f.kind), ['!']);
});

test('waits for a busy index', async (t) => {
  const r = repo(t, { f: 'a\n' });
  r.write('f', 'b\n');
  const lock = path.join(r.root, '.git/index.lock');
  fs.writeFileSync(lock, ''); setTimeout(() => fs.rmSync(lock), 350);
  await g.stageFiles(r.root, ['f']);
  assert.equal(r.sh('show', ':f'), 'b\n');
});

test('random edits: keeping chunks in any order ends at the new file', async (t) => {
  let s = 7; const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
  const r = repo(t, { f: ten });
  for (let k = 0; k < 25; k++) {
    const a = Array.from({ length: rnd(30) }, () => 'xyz\r'[rnd(3)] + rnd(4) + '\n');
    const b = a.flatMap((l) => (rnd(4) === 0 ? [] : rnd(4) === 0 ? [l, 'n' + rnd(9) + '\n'] : [l]));
    let old = a.join(''); const now = b.join('');
    for (let c; (c = await g.chunks(old, now)).length;) old = g.withChunk(old, now, c[rnd(c.length)]);
    assert.equal(old, now);
  }
});
