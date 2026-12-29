'use strict';
// The "14 Files   Undo All  Stage All  Review" list.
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

  menu(m) { if (this.view) this.view.webview.postMessage({ menu: m }); }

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

const CHEVRON = '<svg viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3"/></svg>';

const page = (nonce, csp, css) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp}; font-src ${csp}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>${css}
body{padding:8px;margin:0;font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-foreground);
  --soft:color-mix(in srgb,var(--vscode-foreground) 8%,transparent);--softer:color-mix(in srgb,var(--vscode-foreground) 14%,transparent);--line:var(--vscode-widget-border,var(--vscode-panel-border,#8883));container-type:inline-size}
[hidden]{display:none!important}
button{font:inherit;color:inherit;background:none;border:0;border-radius:5px;padding:0 7px;height:24px;cursor:pointer;white-space:nowrap}
button:hover{background:var(--soft)}
.row:focus-visible,button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
svg{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round}
.cut,.name,.dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* dropdown buttons */
#bar{display:flex;align-items:center;gap:4px;margin-bottom:8px}
.pill{display:flex;align-items:center;gap:6px;min-width:0;padding:0 4px 0 8px;background:var(--soft);border-radius:6px}
.pill:hover,.pill[aria-expanded=true]{background:var(--softer)}
.pill svg{width:12px;height:12px;opacity:.6}
#thread{flex:0 1 auto}
#range{flex:none}
#range .cut{opacity:.75}
#repo{margin-bottom:6px;max-width:100%;box-sizing:border-box}
#tools{display:flex;flex:none;margin-left:auto}
#tools button{padding:0 4px;opacity:.65}#tools button:hover{opacity:1}
@container (max-width:300px){#bar{flex-wrap:wrap}#thread{flex:1 1 calc(100% - 60px)}#thread .cut{flex:1;text-align:left}#range{order:1}}
.dot{flex:none;width:7px;height:7px;border-radius:50%;background:#8886}
.dot.running,.dot.starting,.dot.queued,.dot.preparing{background:#4a9eff}.dot.waiting{background:#e2a03f}.dot.completed{background:#5fae5f}.dot.failed{background:#e5534b}
/* the list */
#box{border:1px solid var(--line);border-radius:8px;overflow:hidden}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:2px;padding:4px 4px 4px 12px;border-bottom:1px solid var(--line)}
#count{flex:none;opacity:.65;white-space:nowrap}
#sum{flex:1 0 auto;margin-left:4px}
header button{opacity:.75}header button:hover{opacity:1}
#review{opacity:1;margin-left:2px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
#review:hover{background:var(--vscode-button-secondaryHoverBackground)}
#rows{padding:4px;container-type:inline-size}
.row{display:flex;align-items:center;gap:6px;height:26px;padding:0 3px 0 7px;border-radius:5px;cursor:pointer}
.row:hover{background:var(--vscode-list-hoverBackground)}
.row.active{background:var(--vscode-list-inactiveSelectionBackground)}
.icon{flex:none;width:18px;height:18px;display:grid;place-items:center;font:18px/18px icons}
.icon img{width:16px;height:16px}
.gone{text-decoration:line-through;opacity:.7}
.dim{opacity:.55;font-size:.9em;flex-shrink:99}
.n{font-size:.92em;white-space:nowrap;flex:1}
.add{color:var(--vscode-gitDecoration-addedResourceForeground,#3fb950)}
.del{color:var(--vscode-gitDecoration-deletedResourceForeground,#f85149);margin-left:4px}
.acts{display:none;flex:none;margin-left:auto}.row:hover .acts,.row:focus-within .acts{display:flex}
.acts button{height:20px;padding:0 6px}.acts button:hover{background:var(--softer)}
/* Not enough room for the line counts and the buttons: the counts step aside, then the buttons become icons. */
.acts b{display:none;font-weight:400}
@container (max-width:340px){.row:hover .n,.row:focus-within .n,.row:hover .dim,.row:focus-within .dim{display:none}}
@container (max-width:210px){.acts span{display:none}.acts b{display:inline}}
#empty{padding:24px 8px;text-align:center;opacity:.55}
/* the menu */
#menu{position:fixed;z-index:1;box-sizing:border-box;min-width:180px;max-width:min(340px,calc(100vw - 16px));overflow-y:auto;padding:4px;border:1px solid var(--line);border-radius:8px;background:var(--vscode-menu-background,var(--vscode-editorWidget-background));color:var(--vscode-menu-foreground,inherit);box-shadow:0 4px 16px var(--vscode-widget-shadow,#0006)}
#menu .group{padding:4px 8px 2px;font-size:.85em;opacity:.5}
#menu .group:not(:first-child){margin-top:4px;padding-top:8px;border-top:1px solid var(--line)}
#menu button{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 6px 0 8px;text-align:left}
#menu button:hover,#menu button:focus{background:var(--softer);outline:0}
#menu .main{flex:0 1 auto}#menu .note{flex:1 1 0;min-width:40px;text-align:right;opacity:.5}#menu .note:empty{min-width:0}
#menu .tick{width:14px;height:14px}
#menu .msg{padding:6px 8px;opacity:.6}
</style></head><body>
<button id="repo" class="pill" data-menu="repo" title="Choose repository" hidden><span class="cut"></span>${CHEVRON}</button>
<div id="bar" hidden><button id="thread" class="pill" data-menu="thread"><span class="dot"></span><span class="cut"></span>${CHEVRON}</button><button id="range" class="pill" data-menu="range" title="Choose what to show"><span class="cut"></span>${CHEVRON}</button>
<span id="tools"><button id="send" title="Send a message to this thread, with the selected code" aria-label="Send to thread"><svg viewBox="0 0 16 16"><path d="M8 13V3.5M4 7.5l4-4 4 4"/></svg></button><button id="openT3" title="Open this project in T3" aria-label="Open in T3"><svg viewBox="0 0 16 16"><path d="M9.5 3H13v3.5M13 3L7.5 8.5M7 4H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V9"/></svg></button></span></div>
<div id="box" hidden><header><span id="count"></span><span id="sum" class="n" title="Lines added and removed in all files"></span><button id="undoAll">Undo All</button><button id="keepAll" title="Stage every file in this list">Stage All</button><button id="review">Review</button></header><div id="rows"></div></div>
<div id="empty" hidden>Nothing to review.</div>
<div id="menu" role="menu" hidden></div>
<script nonce="${nonce}">
const lines = (added, removed) => [added || !removed ? el('span', 'add', '+' + added) : '', removed ? el('span', 'del', '-' + removed) : ''];
const api = acquireVsCodeApi(), $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let root = null;
for (const id of ['undoAll', 'keepAll', 'review', 'send', 'openT3']) $(id).onclick = () => api.postMessage({ type: id, root });

// Dropdowns. The extension fills them; clicking a row answers with its number.
const menu = $('menu'), pills = [...document.querySelectorAll('.pill')];
let from = null; // the button whose menu is open
const say = (text) => menu.replaceChildren(el('div', 'msg', text));
function close(refocus) {
  if (!from) return;
  from.setAttribute('aria-expanded', 'false'); if (refocus) from.focus();
  from = null; menu.hidden = true;
}
function place() {
  const b = from.getBoundingClientRect();
  menu.style.top = b.bottom + 4 + 'px'; menu.style.maxHeight = Math.max(80, innerHeight - b.bottom - 12) + 'px';
  menu.style.left = Math.max(8, Math.min(b.left, innerWidth - menu.offsetWidth - 8)) + 'px';
}
for (const p of pills) {
  p.setAttribute('aria-haspopup', 'menu');
  p.onclick = () => {
    const again = from === p;
    close(); if (again) return;
    from = p; p.setAttribute('aria-expanded', 'true'); say('Loading…'); menu.hidden = false; place();
    api.postMessage({ type: 'menu', kind: p.dataset.menu });
  };
}
function fill({ n, kind, items, error }) {
  if (!from || from.dataset.menu !== kind) return;
  if (error || !items.length) { say(error || 'Nothing to choose.'); return place(); }
  let group;
  menu.replaceChildren(...items.flatMap((c, i) => {
    const b = el('button');
    b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(!!c.on));
    b.title = [c.label, c.note, c.status, c.detail].filter(Boolean).join(' · ');
    if (c.status) b.append(el('span', 'dot ' + c.status));
    b.append(el('span', 'cut main', c.label), el('span', 'cut note', c.note || ''));
    if (c.on) b.insertAdjacentHTML('beforeend', '<svg class="tick" viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>');
    b.onclick = () => { close(true); api.postMessage({ type: 'pick', n, i }); };
    const head = c.group && c.group !== group ? [el('div', 'group', group = c.group)] : [];
    return [...head, b];
  }));
  place();
  (menu.querySelector('[aria-checked=true]') || menu.querySelector('button')).focus();
}
addEventListener('pointerdown', (e) => { if (from && !menu.contains(e.target) && !from.contains(e.target)) close(); });
addEventListener('blur', () => close());
addEventListener('resize', () => close());
addEventListener('keydown', (e) => {
  if (!from) return;
  const all = [...menu.querySelectorAll('button')], at = all.indexOf(document.activeElement);
  const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key];
  if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true); }
  else if (to !== undefined && all.length) { e.preventDefault(); all.at(to % all.length).focus(); }
});

addEventListener('message', ({ data }) => {
  if (data.menu) return fill(data.menu);
  const { files, active, repo, t3 } = data;
  const put = (id, text) => { $(id).querySelector('.cut').textContent = text; };
  root = data.root; $('repo').hidden = !repo; put('repo', repo);
  $('bar').hidden = !t3; $('range').hidden = !t3 || !t3.ranges;
  if (t3) {
    put('thread', t3.title); $('thread').title = t3.title + (t3.status ? ' (' + t3.status + ')' : '');
    $('thread').querySelector('.dot').className = 'dot ' + t3.status; $('send').hidden = !t3.id; put('range', t3.range);
  }
  if (from && !from.offsetWidth) close();
  const turn = !!(t3 && t3.turn); // looking at a turn: nothing to keep or undo
  for (const id of ['undoAll', 'keepAll', 'review']) $(id).hidden = turn;
  $('empty').textContent = turn ? 'No changes in this turn.' : 'Nothing to review.';
  $('box').hidden = !files.length; $('empty').hidden = !!files.length;
  $('count').textContent = files.length + (files.length === 1 ? ' File' : ' Files');
  // Binary and conflicted files have no line counts.
  const total = (key) => files.reduce((sum, f) => sum + (f[key] || 0), 0), added = total('added'), removed = total('removed');
  $('sum').replaceChildren(...(added || removed ? lines(added, removed) : []));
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
    else n.append(...lines(f.added, f.removed));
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
