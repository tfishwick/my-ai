Editor extension for Grok Build (Cursor) and VS Code: review unstaged changes chunk by chunk.
Keep = stage, Undo = put the staged version back.

No dependencies and no process of its own.

- `src/git.js` does all git work and has no editor imports. `src/extension.js` is the review flow, `src/panel.js` the
  file list, `src/icons.js` reads icons from the active icon theme.
- `choices` in `extension.js` fills both the panel's dropdowns and the matching Cmd+Shift+P commands. Add a choice there, once.
- `src/t3.js` reads T3 threads with the `t3 thread` command and T3's per-turn snapshot refs. T3 missing or closed must never
  affect the review: the thread rows just disappear. Only threads working in the open checkout are listed. A turn view only shows; it never keeps or undoes. `send` starts an
  agent run, so test it with a stand-in (`keepUndo.t3Path`), never a real thread.
- No state of its own: the list is what git calls unstaged. Refreshes on the built-in git extension's events, no polling.
- `src/box.js` is the floating-style box. It uses the proposed `editorInsets` API, so `argv.json` must list `local.keep-undo` under
  `enable-proposed-api`; without it the links and toolbar buttons are used. Test both.
  It floats over the code through CSS carried by a decoration type, which an editor update may break; it then takes up rows again.
- While a review is the active tab, Grok Build's own "Keep File" bar (`.breadcrumbs-extra-actions`) is hidden the same way.
- One repository at a time: the one the active file is in, or the one picked in the header. All buttons stay inside it.
- A whole-file Undo puts the current version in the Trash first. A chunk Undo is an ordinary edit (Cmd+Z works).
- Never act on a guess: if the cursor is not in a change, or the file moved while saving, do nothing but point at it.
- `configurationDefaults` in `package.json` makes every diff in the editor inline; user settings still win.
- Changed anything: `npm test`, raise `version`, `npm run package`, install `keep-undo.vsix`, reload the window.
