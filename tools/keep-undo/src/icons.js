'use strict';
// File icons from the active icon theme, for the panel (a webview can't use them directly).
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const parse = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));

function load() {
  const id = vscode.workspace.getConfiguration('workbench').get('iconTheme');
  const langs = { names: {}, exts: {} };
  let theme = null;
  for (const ext of vscode.extensions.all) {
    const c = ext.packageJSON.contributes || {};
    for (const l of c.languages || []) {
      for (const n of l.filenames || []) langs.names[n.toLowerCase()] = l.id;
      for (const e of l.extensions || []) langs.exts[e.slice(1).toLowerCase()] = l.id;
    }
    const t = (c.iconThemes || []).find((x) => x.id === id);
    if (t) theme = path.join(ext.extensionPath, t.path);
  }
  if (!theme) return null;
  try { return { ...parse(theme), dir: path.dirname(theme), langs }; } catch { return null; }
}

// { dir, css(webview), of(name) } ; of() gives { char, color } or { src } or null.
function icons() {
  const t = load();
  if (!t) return { dir: null, css: () => '', of: () => null };
  const light = [vscode.ColorThemeKind.Light, vscode.ColorThemeKind.HighContrastLight].includes(vscode.window.activeColorTheme.kind);
  const sets = light && t.light ? [t.light, t] : [t];
  const pick = (key, k) => { for (const s of sets) if (s[key] && s[key][k]) return s[key][k]; };
  const font = (t.fonts || [])[0];
  return {
    dir: path.dirname(t.dir), // themes often keep their images next to, not under, the theme file
    css: (webview) => {
      if (!font) return '';
      const src = webview.asWebviewUri(vscode.Uri.file(path.join(t.dir, font.src[0].path)));
      return `@font-face{font-family:icons;src:url("${src}") format("${font.src[0].format}")}`;
    },
    of: (file) => {
      const name = file.toLowerCase();
      let id = pick('fileNames', name);
      const parts = name.split('.');
      for (let i = 1; !id && i < parts.length; i++) id = pick('fileExtensions', parts.slice(i).join('.'));
      if (!id) {
        let lang = t.langs.names[name];
        for (let i = 1; !lang && i < parts.length; i++) lang = t.langs.exts[parts.slice(i).join('.')];
        id = lang && pick('languageIds', lang);
      }
      const def = (t.iconDefinitions || {})[id || (light && t.light && t.light.file) || t.file];
      if (!def) return null;
      if (def.iconPath) return { src: path.join(t.dir, def.iconPath) };
      return def.fontCharacter ? { char: String.fromCodePoint(parseInt(def.fontCharacter.replace('\\', ''), 16)), color: def.fontColor } : null;
    },
  };
}

module.exports = { icons };
