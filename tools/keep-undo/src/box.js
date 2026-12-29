'use strict';
// The "1 of 3 | Undo | Keep" box under the current change, like Grok Build's own.
// It needs the editor's proposed `editorInsets` API, which only works once the user lists this extension under
// "enable-proposed-api" in argv.json. Without it `available` is false and the links above each change are used.
const vscode = require('vscode');
const crypto = require('crypto');

const MAC = process.platform === 'darwin';
// The function is there either way and only refuses when called. Asked for no editor at all, it complains about the
// proposal when switched off, and about the editor when switched on.
const available = (() => {
  try { vscode.window.createWebviewTextEditorInset(undefined, 0, 1); return true; } catch (e) { return !(e instanceof TypeError && /not a function/.test(e.message)) && !/proposal/i.test(e.message); }
})();

// Extensions can't float anything over the code: an inset always takes up rows. So the inset is made far
// thinner than a pixel (or the code shifts as it moves from change to change), and this style, carried by a decoration that is never used, lets its frame hang over the lines below. `:not(&)` is
// always true; it only makes the nested rule stand on its own. The box reports its height, and if the style ever stops
// working (`floats` turns false) it goes back to having its own rows.
const EDITOR = '.modified-in-monaco-diff-editor';
const style = (css) => vscode.window.createTextEditorDecorationType({ textDecoration: `none; ${css}` });
// With long lines the row is as wide as the longest one, so the box sticks to the edge of what is in view instead of the
// row's end. That needs `overflow: clip` on the lines, or they count as the thing that scrolls; they are clipped either way.
const floating = () => style(`${EDITOR} .lines-content:not(&) { overflow: clip !important; } ${EDITOR} .view-zones > div > iframe.webview:not(&) { display: block !important; position: sticky !important; top: auto !important; left: auto !important; right: 0 !important; margin: 4px 0 0 auto !important; width: 310px !important; height: 28px !important; }`);
// Whole lines in one shade of red or green, without brighter words inside them.
const plainColors = () => style(`.monaco-diff-editor :is(.char-insert, .char-delete):not(&) { background: transparent !important; border: 0 !important; }`);
// Grok Build's own "Undo File / Keep File" bar. It is about its chat agent's edits, and its Undo knows nothing of later ones.
const hideAgentBar = () => style('.breadcrumbs-extra-actions:not(&) { display: none !important; }');

class Box {
  constructor(onPress) { this.onPress = onPress; this.floats = true; if (available) this.style = floating(); }

  // `line` is the last line of the change (-1: above the first line). Moves only when it has to, so typing doesn't flicker.
  show(editor, line, link, at, of) {
    this.link = link;
    if (this.inset && this.editor === editor && this.line === line) return this.inset.webview.postMessage({ at, of });
    this.hide();
    const inset = vscode.window.createWebviewTextEditorInset(editor, line, this.floats ? 0.001 : 2, { enableScripts: true });
    Object.assign(this, { inset, editor, line });
    inset.onDidDispose(() => { if (this.inset === inset) this.inset = null; });
    inset.webview.onDidReceiveMessage((m) => {
      if (typeof m === 'string') return this.onPress(m, this.link);
      if (this.inset !== inset || !this.floats || m.height >= 20) return;
      this.floats = false; // the style had no effect
      this.style.dispose();
      const { link } = this;
      this.hide();
      this.show(editor, line, link, at, of);
    });
    inset.webview.html = page(at, of);
  }

  hide() { const { inset } = this; this.inset = null; if (inset) inset.dispose(); }
  dispose() { this.hide(); if (this.style) this.style.dispose(); }
}

function page(at, of) {
  const nonce = crypto.randomBytes(16).toString('base64');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}
body{display:flex;justify-content:flex-end;align-items:center;gap:4px;padding-right:20px;box-sizing:border-box;font:12px var(--vscode-font-family);user-select:none}
button,#nav{font:inherit;height:24px;box-sizing:border-box;border-radius:4px;color:var(--vscode-foreground);white-space:nowrap}
button{cursor:pointer;padding:0 7px;border:1px solid var(--vscode-widget-border,#8885);background:var(--vscode-editorWidget-background)}
button:hover{filter:brightness(1.15)}
#nav{display:flex;align-items:center;background:var(--vscode-editorWidget-background)}
#nav[hidden]{display:none}
#nav button{border:0;background:none;opacity:.7}
#keep{background:#6cb26a;border-color:#6cb26a;color:#fff}
i{font-style:normal;opacity:.65}
svg{display:block;width:10px;fill:none;stroke:currentColor;stroke-width:1.5}
</style></head><body>
<span id="nav"><button id="previous" title="Previous change"><svg viewBox="0 0 10 6"><path d="M1 5l4-4 4 4"/></svg></button><span id="n"></span><button id="next" title="Next change"><svg viewBox="0 0 10 6"><path d="M1 1l4 4 4-4"/></svg></button></span>
<button id="undo">Undo <i>${MAC ? '⌘N' : 'Ctrl+N'}</i></button><button id="keep">Keep <i>${MAC ? '⌘Y' : 'Ctrl+Y'}</i></button>
<script nonce="${nonce}">
const api = acquireVsCodeApi(), $ = (id) => document.getElementById(id);
const label = (at, of) => { $('n').textContent = at + ' of ' + of; $('nav').hidden = of < 2; };
for (const id of ['previous', 'next', 'undo', 'keep']) $(id).onclick = () => api.postMessage(id);
addEventListener('message', ({ data }) => label(data.at, data.of));
label(${Number(at)}, ${Number(of)});
setTimeout(() => api.postMessage({ height: innerHeight }), 400);
</script></body></html>`;
}

module.exports = { Box, available, plainColors, hideAgentBar };
