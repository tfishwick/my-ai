'use strict';
// The "14 Files   Undo All  Keep All  Review" list.
const vscode = require('vscode');
const crypto = require('crypto');
const path = require('path');
const { icons } = require('./icons');

class Panel {
  constructor(onMessage, onShow) { this.onMessage = onMessage; this.onShow = onShow; this.files = []; this.active = null; }

  resolveWebviewView(view) {
    this.view = view;
    view.onDidDispose(() => { this.view = null; });
    view.webview.onDidReceiveMessage((m) => (m.type === 'ready' ? this.post() : this.onMessage(m)));
    view.onDidChangeVisibility(() => { this.post(); if (view.visible) this.onShow(); });
    this.reset();
  }

  get visible() { return !!(this.view && this.view.visible); }

  // Build the page again: first time, or when the icon or colour theme changes.
  reset() {
    if (!this.view) return;
    this.icons = icons();
    const w = this.view.webview;
    w.options = { enableScripts: true, localResourceRoots: this.icons.dir ? [vscode.Uri.file(this.icons.dir)] : [] };
    const nonce = crypto.randomBytes(16).toString('base64');
    w.html = page(nonce, w.cspSource, this.icons.css(w));
  }

  update(files, active, root, many, t3) { Object.assign(this, { files, active, root, many, t3 }); this.post(); }

  post() {
    if (!this.view) return;
    const seen = {};
    for (const f of this.files) seen[f.name] = (seen[f.name] || 0) + 1;
    this.view.webview.postMessage({
      active: this.active, root: this.root, repo: this.many && this.root ? path.basename(this.root) : '', t3: this.t3,
      files: this.files.map((f) => {
        const icon = this.icons.of(f.name);
        return {
          id: f.id, name: f.name, path: f.rel, kind: f.kind, added: f.added, removed: f.removed,
          folder: seen[f.name] > 1 ? f.rel.slice(0, -f.name.length - 1) : '',
          icon: icon && icon.src ? { src: String(this.view.webview.asWebviewUri(vscode.Uri.file(icon.src))) } : icon,
        };
      }),
    });
  }
}

const page = (nonce, csp, css) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp}; font-src ${csp}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>${css}
body{padding:8px;margin:0;font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-foreground)}
#box{border:1px solid var(--vscode-widget-border,var(--vscode-panel-border,#8883));border-radius:8px;padding:4px;overflow:hidden}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;padding:2px 2px 4px 6px}
#count{flex:1 0 auto;opacity:.65;white-space:nowrap}
button{font:inherit;color:inherit;background:none;border:0;border-radius:4px;padding:3px 6px;cursor:pointer;white-space:nowrap}
header button{opacity:.8}
button:hover{background:var(--vscode-toolbar-hoverBackground);opacity:1}
#review{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);opacity:1}
#review:hover{background:var(--vscode-button-secondaryHoverBackground)}
.row{display:flex;align-items:center;gap:6px;height:24px;padding:0 4px 0 6px;border-radius:4px;cursor:pointer}
.row:hover{background:var(--vscode-list-hoverBackground)}
.row.active{background:var(--vscode-list-inactiveSelectionBackground)}
.row:focus-visible,button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.icon{flex:none;width:18px;height:18px;display:grid;place-items:center;font:18px/18px icons}
.icon img{width:16px;height:16px}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gone{text-decoration:line-through;opacity:.7}
.dim{opacity:.55;font-size:.9em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:99}
.n{font-size:.92em;white-space:nowrap;flex:1}
.add{color:var(--vscode-gitDecoration-addedResourceForeground,#3fb950)}
.del{color:var(--vscode-gitDecoration-deletedResourceForeground,#f85149);margin-left:4px}
.acts{display:none;flex:none;margin-left:auto}.row:hover .acts,.row:focus-within .acts{display:flex}
/* Not enough room for the line counts and the buttons: the counts step aside, then the buttons become icons. */
#rows{container-type:inline-size}
.acts b{display:none;font-weight:400}
@container (max-width:340px){.row:hover .n,.row:focus-within .n,.row:hover .dim,.row:focus-within .dim{display:none}}
@container (max-width:210px){.acts span{display:none}.acts b{display:inline}}
.acts button{padding:2px 6px}
#repo,#range{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px}
#repo{font-weight:600}
[hidden]{display:none!important}
#t3{display:flex;margin-bottom:2px}
#thread{flex:1 1 auto;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis}
#t3 button:not(#thread){opacity:.7}
#dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;vertical-align:1px;background:#8886}
#dot.running{background:#4a9eff}#dot.waiting{background:#e2a03f}#dot.completed{background:#5fae5f}#dot.failed{background:#e5534b}
#empty{padding:8px;opacity:.65}
</style></head><body>
<button id="repo" title="Choose repository" hidden></button>
<div id="t3" hidden><button id="thread" title="Choose T3 thread"><span id="dot"></span><span id="title"></span> ▾</button><button id="send" title="Send a message to this thread, with the selected code">Send</button><button id="openT3" title="Open this project in T3">Open</button></div>
<button id="range" title="Choose what to show" hidden></button>
<div id="box" hidden><header><span id="count"></span><button id="undoAll">Undo All</button><button id="keepAll">Keep All</button><button id="review">Review</button></header><div id="rows"></div></div>
<div id="empty" hidden>Nothing to review.</div>
<script nonce="${nonce}">
const api = acquireVsCodeApi(), $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let root = null;
for (const id of ['undoAll', 'keepAll', 'review', 'repo', 'thread', 'range', 'send', 'openT3']) $(id).onclick = () => api.postMessage({ type: id, root });
addEventListener('message', ({ data: { files, active, repo, t3, ...rest } }) => {
  root = rest.root; $('repo').hidden = !repo; $('repo').textContent = repo + ' ▾';
  $('t3').hidden = !t3; $('range').hidden = !t3 || !t3.ranges;
  if (t3) {
    $('title').textContent = t3.title; $('thread').title = t3.title + (t3.status ? ' (' + t3.status + ')' : '');
    $('dot').className = t3.status; $('send').hidden = !t3.id; $('range').textContent = 'Show: ' + t3.range + ' ▾';
  }
  const turn = !!(t3 && t3.turn); // looking at a turn: nothing to keep or undo
  for (const id of ['undoAll', 'keepAll', 'review']) $(id).hidden = turn;
  $('empty').textContent = turn ? 'No changes in this turn.' : 'Nothing to review.';
  $('box').hidden = !files.length; $('empty').hidden = !!files.length;
  $('count').textContent = files.length + (files.length === 1 ? ' File' : ' Files');
  $('rows').replaceChildren(...files.map((f) => {
    const row = el('div', 'row' + (f.id === active ? ' active' : ''));
    row.title = f.path; row.tabIndex = 0;
    const open = () => api.postMessage({ type: 'open', id: f.id });
    row.onclick = open;
    row.onkeydown = (e) => { if (e.key === 'Enter' && e.target === row) open(); };
    const icon = el('span', 'icon');
    if (f.icon && f.icon.src) { const i = el('img'); i.src = f.icon.src; icon.append(i); }
    else if (f.icon) { icon.textContent = f.icon.char; if (f.icon.color) icon.style.color = f.icon.color; }
    row.append(icon, el('span', 'name' + (f.kind === 'D' ? ' gone' : ''), f.name));
    if (f.folder) row.append(el('span', 'dim', f.folder));
    const n = el('span', 'n');
    if (f.kind === '!') n.append(el('span', 'del', 'conflict'));
    else if (f.added === null) n.append(el('span', 'dim', 'binary'));
    else { if (f.added || !f.removed) n.append(el('span', 'add', '+' + f.added)); if (f.removed) n.append(el('span', 'del', '-' + f.removed)); }
    row.append(n);
    if (f.kind !== '!' && !turn) {
      const acts = el('span', 'acts');
      for (const [type, label, sign] of [['undoFile', 'Undo', '↶'], ['keepFile', 'Keep', '✓']]) {
        const b = el('button');
        b.append(el('span', '', label), el('b', '', sign));
        b.title = label + ' ' + f.name;
        b.onclick = (e) => { e.stopPropagation(); api.postMessage({ type, id: f.id }); };
        acts.append(b);
      }
      row.append(acts);
    }
    return row;
  }));
});
api.postMessage({ type: 'ready' });
</script></body></html>`;

module.exports = { Panel };
