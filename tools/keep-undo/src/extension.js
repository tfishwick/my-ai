'use strict';
// Keep / Undo: review unstaged changes chunk by chunk.
// Keep stages a chunk, Undo puts the staged version back. The list is simply what git calls unstaged,
// so there is no state of our own to go stale.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const g = require('./git');
const t3 = require('./t3');
const { Panel } = require('./panel');
const { Box, available: boxes, plainColors, hideAgentBar } = require('./box');

const SCHEME = 'keep-undo'; // the left side of a review: the staged version ('empty' = a deleted file's right side)
const TURN = 'keep-undo-turn'; // either side of a turn diff: a file as T3 saved it. Never kept or undone.
const MAC = process.platform === 'darwin';

let api, panel, box;
let reviewed = null; // { doc, id, list }: the changes last drawn, for the box
let files = []; // [{ id (absolute path), root, rel, name, kind, added, removed }]
const t3s = new Map(); // root -> { threads, picked, range, files }; range is null (unstaged), 'last' or a turn number
let repo = null; // root of the one repository on show; All and Review never reach past it
const lensChanged = new vscode.EventEmitter();
const baseChanged = new vscode.EventEmitter();

const inRepo = (root) => files.filter((f) => f.root === root);
const byId = (id) => files.find((f) => f.id === id);
const baseUri = (f) => vscode.Uri.file(f.id).with({ scheme: SCHEME, query: JSON.stringify({ root: f.root, rel: f.rel }) });
const emptyUri = (f) => vscode.Uri.file(f.id).with({ scheme: SCHEME, query: 'empty' });
const noBom = (t) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);

// One action at a time; errors are shown, never swallowed.
let queue = Promise.resolve();
function act(fn) {
  const run = queue.then(fn);
  queue = run.catch((e) => { vscode.window.showErrorMessage(`Keep / Undo: ${e.message}`); });
  return queue;
}

// For T3 commands: they may wait on a question, so they must not hold up Keep and Undo.
const aside = (fn) => async () => { try { await fn(); } catch (e) { vscode.window.showErrorMessage(`T3: ${e.message}`); } };

// ---- the list ----

let refreshing = null, again = false;
function refresh() {
  if (refreshing) { again = true; return refreshing; }
  refreshing = (async () => {
    do {
      again = false;
      const found = await Promise.all(api.repositories.map(async (r) => {
        const root = r.rootUri.fsPath;
        try {
          return (await g.list(root)).map((f) => ({ ...f, root, id: path.join(root, f.rel), name: path.basename(f.rel) }));
        } catch (e) { console.error('keep-undo', e); return files.filter((f) => f.root === root); } // keep the last good list
      }));
      files = found.flat();
    } while (again);
  })().finally(() => { refreshing = null; });
  return refreshing.then(() => {
    loadThreads(repo);
    for (const t of reviews()) baseChanged.fire(t.input.original);
    lensChanged.fire();
    showActive();
  });
}

// Open review tabs, and the file each one shows.
const reviews = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs)
  .filter((t) => t.input instanceof vscode.TabInputTextDiff && t.input.original.scheme === SCHEME);
const reviewOf = (id) => reviews().find((t) => t.input.original.fsPath === id);

function activeId() {
  const t = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (t && t.input instanceof vscode.TabInputTextDiff && t.input.original.scheme === SCHEME) return t.input.original.fsPath;
  return null;
}

// ---- T3 threads and turns ----

const threadOf = (s) => s && s.threads && (s.threads.find((t) => t.id === s.picked) || s.threads.find((t) => t.here) || null);

// Ask T3 again, at most every few seconds however often git reports something.
async function loadThreads(root, now) {
  if (!root) return;
  const s = t3s.get(root) || {};
  t3s.set(root, s);
  if (s.loading) { s.again = s.again || now; return s.loading; }
  if (!now && s.at && Date.now() - s.at < 5000) return readTurn(root).then(showActive);
  s.loading = (async () => {
    try { s.threads = await t3.threads(root); } catch (e) { s.threads = null; s.error = e.message; } // no T3, not running, or no such project
    s.at = Date.now();
    await readTurn(root);
  })().finally(() => { s.loading = null; });
  await s.loading;
  showActive();
  if (s.again) { s.again = false; return loadThreads(root, true); }
  // T3 can't tell us when a turn ends, so look again while one is running and the panel is open.
  clearTimeout(loadThreads.timer);
  if (root === repo && panel.visible && ['running', 'starting', 'queued', 'preparing'].includes(threadOf(s)?.status)) {
    loadThreads.timer = setTimeout(() => loadThreads(root, true), 10000);
  }
}

// The two sides of what is on show: { from, to } with to = null for the files on disk.
async function sides(root, s) {
  const t = threadOf(s);
  if (!t || !t.here || s.range == null) return null;
  const snaps = await t3.snapshots(root, t.id);
  const turn = s.range === 'last' ? t.turn : s.range;
  const from = snaps[turn - 1], to = s.range === 'last' ? null : snaps[turn];
  return from && (to || s.range === 'last') ? { from, to } : null;
}

async function readTurn(root) {
  const s = t3s.get(root);
  if (!s) return;
  const range = s.range, at = await sides(root, s).catch(() => null);
  const found = at ? await g.between(root, at.from, at.to).catch((e) => { console.error('keep-undo', e); return []; }) : [];
  if (s.range !== range) return;
  if (range != null && !at) s.range = null; // the snapshot is gone, or another thread was picked
  s.sides = at;
  s.files = found.map((f) => ({ ...f, root, id: path.join(root, f.rel), name: path.basename(f.rel) })).sort((a, b) => (a.rel < b.rel ? -1 : 1));
}

const turnUri = (f, ref) => vscode.Uri.file(f.id).with({ scheme: TURN, query: JSON.stringify({ root: f.root, rel: f.rel, ref }) });

async function openTurn(f, s) {
  const { from, to } = s.sides, live = !to && f.kind !== 'D';
  const left = await g.textAt(f.root, from, f.rel), right = live ? g.onDisk(f.root, f.rel) : to ? await g.textAt(f.root, to, f.rel) : '';
  if (left === null || right === null) return live ? vscode.commands.executeCommand('vscode.open', vscode.Uri.file(f.id)) : vscode.window.showInformationMessage(`${f.name} is not a text file.`);
  const label = s.range === 'last' ? 'since last prompt' : `turn ${s.range}`;
  // An empty ref is an empty file: the right side of one that was deleted.
  await vscode.commands.executeCommand('vscode.diff', turnUri(f, from), live ? vscode.Uri.file(f.id) : turnUri(f, to || ''), `${f.name} (${label})`);
}

// What each dropdown offers, for the panel's menu and for the command palette alike.
// Each item: { label, note, group, on (the current one), pick }.
const choices = {
  async thread() {
    const root = repo, s = t3s.get(root), now = threadOf(s);
    if (!s || !s.threads) throw new Error(s && s.error ? s.error : 'No threads here.');
    return [...s.threads].sort((a, b) => b.here - a.here).map((t) => ({
      label: t.title, status: t.status, on: t === now, group: t.here ? 'This checkout' : 'Other checkouts',
      note: t.here ? '' : path.basename(t.worktree || 'main folder'),
      pick: async () => { Object.assign(s, { picked: t.id, range: null }); await readTurn(root); showActive(); },
    }));
  },

  async range() {
    const root = repo, s = t3s.get(root), t = threadOf(s);
    if (!t || !t.here) return [];
    const [snaps, asked] = await Promise.all([t3.snapshots(root, t.id), t3.prompts(t.id).catch(() => ({}))]);
    const item = (range, label, note, group) => ({
      label, note, group, on: (s.range ?? null) === range,
      pick: async () => { if (threadOf(s) !== t && threadOf(s)?.id !== t.id) return; s.range = range; await readTurn(root); showActive(); },
    });
    const items = [item(null, 'All unstaged', '', 'Keep and undo')];
    if (snaps[t.turn - 1]) items.push(item('last', 'Since last prompt', asked[t.turn], 'View only'));
    for (const n of Object.keys(snaps).map(Number).sort((a, b) => b - a)) {
      if (n && snaps[n - 1]) items.push(item(n, `Turn ${n}`, asked[n], 'View only'));
    }
    return items;
  },

  async repo() {
    return api.repositories.map((r) => r.rootUri.fsPath).map((root) => ({
      label: path.basename(root), note: `${inRepo(root).length} to review`, detail: root, on: root === repo,
      pick: async () => { repo = root; loadThreads(repo); showActive(); },
    }));
  },
};

async function choose(kind, placeHolder) {
  const items = [];
  let group;
  for (const c of await choices[kind]()) {
    if (c.group && c.group !== group) items.push({ label: group = c.group, kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: c.label, description: [c.note, c.status, c.on && 'current'].filter(Boolean).join(' · '), detail: c.detail, c });
  }
  if (!items.length) return;
  const pick = await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true, matchOnDetail: true });
  if (pick) await pick.c.pick();
}

// The panel's own menu. The page only gets the texts; it answers with the menu's number and the row.
let menu = { n: 0, items: [] };
async function openMenu(kind) {
  const n = menu.n + 1;
  menu = { n, items: [] };
  let items = [], error;
  try { items = await choices[kind](); } catch (e) { error = e.message; }
  if (menu.n !== n) return; // another menu was opened meanwhile
  menu.items = items;
  panel.menu({ n, kind, error, items: items.map(({ pick, ...c }) => c) });
}

// Send a message to the thread, with the file and selected lines, as /ide did.
async function sendToThread() {
  const e = vscode.window.activeTextEditor;
  const root = (e && e.document.uri.scheme === 'file' && api.getRepository(e.document.uri)?.rootUri.fsPath) || repo;
  if (!root) return;
  if (!t3s.get(root)?.threads) await loadThreads(root, true);
  const t = threadOf(t3s.get(root));
  if (!t) return vscode.window.showInformationMessage('No T3 thread is picked for this checkout. Choose one in the Keep / Undo panel.');
  let context = '';
  if (e && e.document.uri.scheme === 'file' && e.document.uri.fsPath.startsWith(root + path.sep)) {
    const { selection: sel, document: doc } = e, rel = path.relative(root, doc.uri.fsPath), code = doc.getText(sel);
    const last = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line : sel.end.line + 1;
    const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) || []).map((x) => x.length + 1)));
    context = code ? `${rel}:${sel.start.line + 1}-${last}\n${fence}\n${code.replace(/\n$/, '')}\n${fence}` : `${rel}:${sel.active.line + 1}`;
  }
  const text = await vscode.window.showInputBox({
    title: `Send to “${t.title}”`, prompt: context ? `Goes with ${context.split('\n')[0]}` : undefined, placeHolder: 'Message for the agent', ignoreFocusOut: true,
  });
  if (!text || !text.trim()) return;
  await t3.send(t.id, context ? `${text}\n\n${context}` : text);
  vscode.window.setStatusBarMessage(`$(check) Sent to “${t.title}”`, 4000);
  loadThreads(root, true);
}

// What the panel shows about T3, or null to leave it out.
function t3View() {
  const s = t3s.get(repo);
  if (!s || !s.threads || !s.threads.length) return null;
  const t = threadOf(s);
  if (!t) return { title: 'Choose a T3 thread', status: '' };
  const turn = s.range != null;
  return { id: t.id, title: t.title, status: t.status, ranges: t.here, turn, range: !turn ? 'All unstaged' : s.range === 'last' ? 'Last prompt' : `Turn ${s.range}` };
}

// Show the repository of the file being looked at. Files outside every repository change nothing.
function follow() {
  const id = activeId(), e = vscode.window.activeTextEditor;
  const uri = id ? vscode.Uri.file(id) : e && e.document.uri.scheme === 'file' ? e.document.uri : null;
  const found = uri && api.getRepository(uri);
  if (found && found.rootUri.fsPath !== repo) { repo = found.rootUri.fsPath; loadThreads(repo); }
  showActive();
}

// Two sets of Undo buttons is one too many, so Grok Build's bar is away while a review or a turn is the active tab.
let noBar = null;
function toggleAgentBar() {
  const t = vscode.window.tabGroups.activeTabGroup.activeTab;
  const ours = !!t && t.input instanceof vscode.TabInputTextDiff && [SCHEME, TURN].includes(t.input.original.scheme);
  if (ours && !noBar) noBar = hideAgentBar(); else if (!ours && noBar) { noBar.dispose(); noBar = null; }
}

function showActive() {
  toggleAgentBar();
  const id = activeId();
  const roots = api.repositories.map((r) => r.rootUri.fsPath);
  if (!roots.includes(repo)) repo = roots.find((r) => inRepo(r).length) || roots[0] || null;
  vscode.commands.executeCommand('setContext', 'keepUndo.active', !!(id && byId(id)));
  // A deleted file has no lines to put the box under, so it keeps the toolbar buttons.
  vscode.commands.executeCommand('setContext', 'keepUndo.box', !!(boxes && id && byId(id) && byId(id).kind !== 'D'));
  placeBox();
  const view = t3View(), tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (!view || !view.turn) return panel.update(inRepo(repo), id, repo, roots.length > 1, view);
  const shown = tab && tab.input instanceof vscode.TabInputTextDiff && tab.input.original.scheme === TURN ? tab.input.original.fsPath : null;
  panel.update(t3s.get(repo).files || [], shown, repo, roots.length > 1, view);
}

// ---- reviewing a file ----

const anchor = (c, count) => Math.min(c.ns, Math.max(count - 1, 0));
const holds = (c, line, count) => (c.nc ? line >= c.ns && line < c.ns + c.nc : line === anchor(c, count));

async function chunksOf(f, text) {
  const base = await g.staged(f.root, f.rel);
  return base.text === null ? [] : g.chunks(noBom(base.text), noBom(text));
}

function editorOf(id) {
  const e = vscode.window.activeTextEditor;
  return e && e.document.uri.scheme === 'file' && e.document.uri.fsPath === id ? e : null;
}

function goTo(editor, c) {
  const pos = new vscode.Position(anchor(c, editor.document.lineCount), 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

async function open(f) {
  const uri = vscode.Uri.file(f.id);
  if (f.kind === 'D') {
    return vscode.commands.executeCommand('vscode.diff', baseUri(f), emptyUri(f), `${f.name} (deleted)`, { preview: false });
  }
  // Conflicts, images and links open the normal way.
  const base = f.kind === '!' ? null : await g.staged(f.root, f.rel);
  if (!base || base.text === null || g.onDisk(f.root, f.rel) === null) return vscode.commands.executeCommand('vscode.open', uri);
  await vscode.commands.executeCommand('vscode.diff', baseUri(f), uri, f.name, { preview: false });
  const editor = editorOf(f.id);
  if (!editor) return;
  const [first] = await chunksOf(f, editor.document.getText());
  if (first) goTo(editor, first);
}

// After a file is done: close its review and open the next one down the list.
async function finish(id, before) {
  const tab = reviewOf(id);
  const at = before.findIndex((f) => f.id === id);
  const root = at < 0 ? repo : before[at].root;
  const next = [...before.slice(at + 1), ...before.slice(0, Math.max(at, 0))].filter((f) => f.root === root)
    .map((f) => byId(f.id)).find((f) => f && f.kind !== '!');
  if (tab) await vscode.window.tabGroups.close(tab, true);
  if (next) await open(next);
  else if (!inRepo(root).length) vscode.window.setStatusBarMessage('$(check) Everything reviewed', 4000);
}

async function saved(id) {
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath === id);
  if (doc && doc.isDirty && !(await doc.save())) throw new Error(`could not save ${path.basename(id)}`);
}

// Keep or undo one chunk. `link` is the chunk a clicked link stands for; otherwise the one at the cursor.
async function chunk(kind, link) {
  const id = link ? link.id : activeId();
  const f = id && byId(id);
  if (!f) return;
  if (f.kind === 'D') return whole(kind, f);
  if (link && !editorOf(id)) await open(f);
  const editor = editorOf(id);
  if (!editor) return;

  // Compare what was shown with what is there after saving (a formatter may run on save).
  const shown = await chunksOf(f, editor.document.getText());
  const count = editor.document.lineCount;
  const line = editor.selection.active.line;
  // The editor may show a link made before an earlier change was decided; its place in the file is what counts.
  const same = (a, b) => a.ns === b.ns && a.nc === b.nc;
  const i = link ? shown.findIndex((c) => same(c, link.c)) : shown.findIndex((c) => holds(c, line, count));
  if (i < 0) {
    // Never guess: move to the nearest change and let the next press act on it.
    const near = shown.find((c) => c.ns >= line) || shown[0];
    if (near) goTo(editor, near); else await refresh();
    return;
  }
  await saved(id);
  const base = await g.staged(f.root, f.rel);
  const disk = g.onDisk(f.root, f.rel);
  if (base.text === null || disk === null) throw new Error(`${f.name} is no longer a text file`);
  const now = await g.chunks(base.text, disk);
  if (now.length !== shown.length || now[i].os !== shown[i].os || now[i].oc !== shown[i].oc) {
    lensChanged.fire();
    vscode.window.setStatusBarMessage('The file changed while saving. Check the change and press again.', 5000);
    return;
  }
  const c = now[i];

  if (kind === 'keep') {
    if (now.length === 1) await g.stageFiles(f.root, [f.rel]);
    else await g.stageText(f.root, f.rel, base.mode, g.withChunk(base.text, disk, c));
  } else {
    if (!base.tracked) return whole(kind, f);
    const edit = new vscode.WorkspaceEdit(); // an ordinary edit, so Cmd+Z brings the change back
    edit.replace(editor.document.uri, new vscode.Range(c.ns, 0, c.ns + c.nc, 0), noBom(g.oldLines(base.text, c)));
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error('could not edit the file');
    await saved(id);
  }

  const before = files;
  await refresh();
  const left = byId(id) ? await chunksOf(f, editor.document.getText()) : [];
  if (!left.length) return finish(id, before);
  goTo(editor, left.find((x) => x.ns >= c.ns) || left[0]);
}

// Keep or undo a whole file. An undone version always goes to the Trash first.
async function wholeQuietly(kind, f) {
  await saved(f.id);
  if (kind === 'keep') return g.stageFiles(f.root, [f.rel]);
  const uri = vscode.Uri.file(f.id);
  const { tracked } = await g.staged(f.root, f.rel);
  if (!tracked) return vscode.workspace.fs.delete(uri, { useTrash: true });
  if (f.kind !== 'D') {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'keep-undo-'));
    const copy = vscode.Uri.file(path.join(dir, f.name));
    await vscode.workspace.fs.copy(uri, copy);
    await vscode.workspace.fs.delete(copy, { useTrash: true });
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
  await g.restoreFile(f.root, f.rel);
}

async function whole(kind, f) {
  const before = files, reviewing = activeId() === f.id;
  await wholeQuietly(kind, f);
  await refresh();
  if (reviewing) return finish(f.id, before);
  const tab = reviewOf(f.id);
  if (tab && !byId(f.id)) await vscode.window.tabGroups.close(tab, true);
}

async function all(kind, root) {
  await refresh();
  const mine = inRepo(root).filter((f) => f.kind !== '!'); // keeping a conflict would mark it resolved
  if (!mine.length) return;
  if (kind === 'undo') {
    const what = `${mine.length} ${mine.length === 1 ? 'file' : 'files'}`;
    const ok = await vscode.window.showWarningMessage(`Undo all changes in ${what} in ${path.basename(root)}?`, {
      modal: true, detail: 'This includes your own unstaged edits. The current versions go to the Trash. Staged changes are not touched.',
    }, 'Undo All');
    if (ok !== 'Undo All') return;
    for (const f of mine) await wholeQuietly('undo', f);
  } else {
    for (const f of mine) await saved(f.id);
    await g.stageFiles(root, mine.map((f) => f.rel));
  }
  await refresh();
  const done = reviews().filter((t) => !byId(t.input.original.fsPath));
  if (done.length) await vscode.window.tabGroups.close(done, true);
}

async function step(by, link) {
  const id = activeId();
  const editor = id && editorOf(id);
  if (!editor || !byId(id)) return;
  const list = await chunksOf(byId(id), editor.document.getText());
  if (!list.length) return;
  const line = editor.selection.active.line, count = editor.document.lineCount;
  let i = link ? list.findIndex((c) => c.ns === link.c.ns) : list.findIndex((c) => holds(c, line, count));
  if (i < 0) i = by > 0 ? list.findLastIndex((c) => c.ns < line) : Math.max(list.findIndex((c) => c.ns > line), 0);
  goTo(editor, list[(i + by + list.length) % list.length]);
}

// ---- the links above each change ----

// Thin marks in the scrollbar, in place of the diff editor's wide strip.
const mark = (color) => vscode.window.createTextEditorDecorationType({
  overviewRulerColor: new vscode.ThemeColor(`editorOverviewRuler.${color}Foreground`), overviewRulerLane: vscode.OverviewRulerLane.Right,
});
const marks = { added: mark('added'), deleted: mark('deleted') };

function showMarks(doc, list) {
  const at = (c) => new vscode.Range(anchor(c, doc.lineCount), 0, Math.max(c.ns + c.nc - 1, anchor(c, doc.lineCount)), 0);
  for (const e of vscode.window.visibleTextEditors.filter((x) => x.document === doc)) {
    e.setDecorations(marks.added, list.filter((c) => c.nc).map(at));
    e.setDecorations(marks.deleted, list.filter((c) => !c.nc).map(at));
  }
}

// Put the box under the change at the cursor, or the next one down.
function placeBox() {
  if (!boxes) return;
  const id = activeId(), editor = id && editorOf(id);
  if (!editor || !reviewed || reviewed.doc !== editor.document || !reviewed.list.length || !byId(id)) return box.hide();
  const { list } = reviewed, line = editor.selection.active.line, count = editor.document.lineCount;
  let i = list.findIndex((c) => holds(c, line, count));
  if (i < 0) i = list.findIndex((c) => c.ns > line);
  if (i < 0) i = list.length - 1;
  const c = list[i];
  box.show(editor, Math.min(c.ns + c.nc, count) - 1, { id, c }, i + 1, list.length);
}

const lenses = {
  onDidChangeCodeLenses: lensChanged.event,
  async provideCodeLenses(doc) {
    const f = byId(doc.uri.fsPath);
    if (!f || !reviewOf(f.id)) { showMarks(doc, []); return []; }
    const list = await chunksOf(f, doc.getText()).catch(() => []);
    showMarks(doc, list);
    if (activeId() === f.id) reviewed = { doc, id: f.id, list };
    placeBox();
    if (boxes) return [];
    return list.flatMap((c, i) => {
      const line = anchor(c, doc.lineCount);
      const at = new vscode.Range(line, 0, line, 0);
      const link = { id: f.id, c };
      const lens = (title, command) => new vscode.CodeLens(at, { title, command, arguments: [link] });
      const out = [lens(`$(discard) Undo ${MAC ? '⌘N' : 'Ctrl+N'}`, 'keepUndo.undo'), lens(`$(check) Keep ${MAC ? '⌘Y' : 'Ctrl+Y'}`, 'keepUndo.keep')];
      if (list.length > 1) out.push(lens(`${i + 1} of ${list.length}`, ''), lens('↑', 'keepUndo.previous'), lens('↓', 'keepUndo.next'));
      return out;
    });
  },
};

const base = {
  onDidChange: baseChanged.event,
  async provideTextDocumentContent(uri) {
    if (uri.query === 'empty') return '';
    const { root, rel } = JSON.parse(uri.query);
    return noBom((await g.staged(root, rel)).text || '');
  },
};

// Extensions have no call for moving a view, so answer the editor's own "Move View" list.
// Its first entry is always the bottom panel; the second is the side the view is not on now.
async function move() {
  const run = vscode.commands.executeCommand, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  run('workbench.action.moveFocusedView', 'keepUndo.files');
  await wait(400);
  await run('workbench.action.quickOpenSelectNext');
  await wait(100);
  await run('workbench.action.acceptSelectedQuickOpenItem');
}

const turnText = {
  async provideTextDocumentContent(uri) {
    const { root, rel, ref } = JSON.parse(uri.query);
    return ref ? noBom((await g.textAt(root, ref, rel)) || '') : '';
  },
};

async function activate(context) {
  const t3Path = () => t3.setPath(vscode.workspace.getConfiguration('keepUndo').get('t3Path'));
  t3Path();
  const git = vscode.extensions.getExtension('vscode.git');
  api = (git.isActive ? git.exports : await git.activate()).getAPI(1);
  g.setGitPath(api.git.path);

  panel = new Panel((m) => {
    const f = m.id && byId(m.id);
    const s = t3s.get(repo), inTurn = s && s.range != null && (s.files || []).find((x) => x.id === m.id);
    if (m.type === 'open' && inTurn) { act(() => openTurn(inTurn, s)); return; }
    if (m.type === 'open' && f) act(() => open(f));
    if (m.type === 'keepFile' && f) act(() => whole('keep', f));
    if (m.type === 'undoFile' && f) act(() => whole('undo', f));
    // The list the button was pressed on decides the repository, even if another file was opened since.
    if (m.type === 'keepAll' && m.root) act(() => all('keep', m.root));
    if (m.type === 'undoAll' && m.root) act(() => all('undo', m.root));
    if (m.type === 'menu' && Object.hasOwn(choices, m.kind)) openMenu(m.kind);
    if (m.type === 'pick' && m.n === menu.n && menu.items[m.i]) aside(menu.items[m.i].pick)();
    if (['review', 'send', 'openT3'].includes(m.type)) vscode.commands.executeCommand(`keepUndo.${m.type}`);
  }, () => loadThreads(repo));

  box = new Box((type, link) => act(async () => {
    await (type === 'keep' || type === 'undo' ? chunk(type, link) : step(type === 'next' ? 1 : -1, link));
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup'); // so the keys work after a click
  }));

  let plain = null;
  const colors = () => {
    const want = vscode.workspace.getConfiguration('keepUndo').get('plainColors');
    if (want && !plain) plain = plainColors(); else if (!want && plain) { plain.dispose(); plain = null; }
  };
  colors();

  // The editor's git support already watches the files, the index and other git commands.
  const soon = () => { clearTimeout(soon.timer); soon.timer = setTimeout(() => refresh(), 150); };
  const watched = new Map();
  const watch = (r) => { watched.set(r, r.state.onDidChange(soon)); follow(); soon(); };
  const cmd = (name, fn) => vscode.commands.registerCommand(`keepUndo.${name}`, fn);

  context.subscriptions.push(
    box, { dispose: () => { if (plain) plain.dispose(); if (noBar) noBar.dispose(); } }, vscode.window.onDidChangeTextEditorSelection(placeBox),
    lensChanged, baseChanged, marks.added, marks.deleted,
    vscode.window.registerWebviewViewProvider('keepUndo.files', panel, { webviewOptions: { retainContextWhenHidden: false } }),
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, base),
    vscode.workspace.registerTextDocumentContentProvider(TURN, turnText),
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, lenses),
    api.onDidOpenRepository(watch),
    api.onDidCloseRepository((r) => { watched.get(r)?.dispose(); watched.delete(r); soon(); }),
    { dispose: () => { clearTimeout(soon.timer); clearTimeout(loadThreads.timer); for (const d of watched.values()) d.dispose(); } },
    vscode.workspace.onDidSaveTextDocument(soon),
    vscode.window.onDidChangeWindowState((s) => { if (s.focused) soon(); }),
    vscode.window.tabGroups.onDidChangeTabs(() => { lensChanged.fire(); showActive(); }),
    vscode.window.onDidChangeActiveTextEditor(follow),
    vscode.window.tabGroups.onDidChangeTabGroups(showActive),
    vscode.window.onDidChangeActiveColorTheme(() => panel.reset()),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('workbench.iconTheme')) panel.reset(); if (e.affectsConfiguration('keepUndo.plainColors')) colors(); if (e.affectsConfiguration('keepUndo.t3Path')) { t3Path(); loadThreads(repo, true); } }),
    cmd('keep', (link) => act(() => chunk('keep', link && link.c ? link : null))),
    cmd('undo', (link) => act(() => chunk('undo', link && link.c ? link : null))),
    cmd('next', (link) => act(() => step(1, link && link.c ? link : null))),
    cmd('previous', (link) => act(() => step(-1, link && link.c ? link : null))),
    cmd('keepAll', () => act(() => all('keep', repo))),
    cmd('undoAll', () => act(() => all('undo', repo))),
    cmd('repo', () => choose('repo', 'Review changes in…')),
    cmd('thread', aside(() => choose('thread', 'T3 thread for this checkout'))),
    cmd('range', aside(() => choose('range', 'Show changes from…'))),
    cmd('send', aside(sendToThread)),
    cmd('openT3', aside(() => repo && t3.openApp(repo))),
    cmd('move', move),
    cmd('review', () => act(async () => { await refresh(); const f = inRepo(repo).find((x) => x.kind !== '!'); if (f) await open(f); })),
  );
  api.repositories.forEach(watch);
  follow();
  return { panel, boxes, boxShown: () => !!box.inset, boxFloats: () => box.floats, t3View, turnFiles: () => (t3s.get(repo)?.files || []).map((f) => `${f.kind} ${f.rel}`) }; // for tests
}

module.exports = { activate, deactivate() {} };
