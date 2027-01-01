# codepath

A prototype that shows code paths as a tree, in the browser and the terminal. Node, React and `gopls`; not yet a microapp (no protobuf contract, Go server, NATS or skill).

It starts with a made-up trace, from `sample/`. Your own traces contain code from the repos they follow, so they stay outside this folder, in `~/.config/my-ai/codepath/`:

- `paths.json` holds the traces, in the same form as `sample/paths.json`.
- `config.json` says where the repos are: `{"main": "acme", "repos": {"acme": "/path/to/acme"}}`. The keys are the `repo` values in `paths.json`, and `main` is the Go repo that `gopls` reads.

The chat and the log are in `~/.local/state/codepath/`. `CODEPATH_DIR` and `CODEPATH_STATE` change the two folders.

### Run

```sh
npm ci
cp node_modules/@xyflow/react/dist/style.css site/app.css
npx esbuild app.jsx --bundle --minify --jsx=automatic --outfile=site/app.js
node server.js 54833        # then open http://127.0.0.1:54833
cd tui && go run .          # the terminal view of the same server
```

The page can edit and save files in the traced repos.

### The Code view

In a window at least 900px wide it has two layouts:

- **Levels** starts with a table of entry points. Every row is one line, and the cursor is on the current statement. `l` or a click goes into it: its list becomes the sidebar, and the main pane lists what is inside. `h` moves the cursor to the selected item on the left, and does nothing once it is on the entry points; `j` and `k` there change what the main pane shows. Backspace goes up a level. A step with nothing inside shows its code.
- **Tree** shows every level at once, and is where code is edited.

Narrower windows always get the tree.

### The address

React Router keeps your place in the query string: the trace, view, filters, picked step, whether the chat is hidden, and in Levels the level, row and pane. A reload or a link returns to it, Back undoes a change of level, view or trace, and the plain address opens where you last were. Folds and open code in Tree are not kept.

An open page reloads itself after a rebuild, once no message or edit is unsaved.

### Rebuild the page after changing a .jsx file

```sh
npx esbuild app.jsx --bundle --minify --jsx=automatic --outfile=site/app.js
```

`site/vs` is the Monaco editor 0.52.2 (`min/vs` from the `monaco-editor` npm package). Git ignores it and the two built files, `site/app.js` and `site/app.css`, so a fresh clone needs them added.
