# Tools

Each folder here is a small local app I run next to real work. It should cost almost
nothing when idle, and be able to grow without a rewrite. These preferences always apply here.

- **Stack: Go + esbuild + Preact**, one binary, for anything with a page. No page needed: a plain script.
- Ask first before using a Node or Bun server, React, Next.js, Vite, Electron, containers or a
  second service.
- Standard library first. Each dependency needs a reason.
- SQLite for storage, in `~/.local/state/<app>/`, with a retention limit.
- Idle means idle: no busy loops, no polling while the tab is hidden.
- Cap child processes, stream big output, and put a limit and timeout on every read.
- The page fills the window as a dashboard and does not scroll.
- Bind to `127.0.0.1`. Never store or show secrets.
- Finish the change: rebuild or restart, check `/version` has no `error`, and try the changed
  control in a browser. Don't leave me a command to run.
- For a new app or a change that could affect cost, report measured memory and CPU.
