---
name: vscode
description: Open VS Code in the T3 Code side panel, on the current thread's folder. Only works in a T3 Code thread. Use when the user asks for VS Code, code-server, or a real editor (such as one with vi keys) beside the chat, or asks to stop it.
argument-hint: "[folder | stop]"
hooks:
  UserPromptSubmit:
    - hooks:
        - type: command
          command: node "$HOME/.claude/skills/vscode/scripts/selection.mjs" --hook
          timeout: 5
---

# VS Code in the side panel

**T3 Code threads only.** If `T3CODE_THREAD_ID` isn't set or there are no `preview_*` tools (they may be
deferred, so search first), reply "`/vscode` only works in a T3 Code thread." and stop. Don't start
anything or fall back to another browser.

One local web VS Code (`code serve-web`) serves every folder. It keeps the same port because VS Code
stores the user's settings in the browser per address: a new port would mean starting from defaults.

## Open

1. Run `scripts/vscode-web open [folder]` from this skill's folder. Without a folder it uses the git
   root of the current directory. In a worktree thread, that's the worktree. It starts the server only
   if it isn't running, and prints a URL.
2. Open that URL with `preview_open`, with `open: true` and `reuseExistingTab: false`. If this thread
   already has a VS Code tab, pass its `tabId` instead.
   If T3 says that tab belongs to another session, open a new one and tell the user to close the old one.
3. Run `scripts/prepare-page.js` in the page with `preview_evaluate`, with `FORCE` set to `false` and
   `STATE_DIR` to the absolute path of `~/.local/state/vscode-web`. It trusts this folder, and on first
   use copies in the user's desktop settings and keybindings.
   - `ready`: nothing to do.
   - `reload`: reload with `preview_navigate` to the same address, without the token. If a "leave page"
     dialog appears, accept it only when the page has no `.tab.dirty` element (an unsaved file).
4. Call `preview_open` again with only this `tabId` and `open: true`. T3 shows a tab an agent just opened as
   a small floating preview; showing it a second time moves it to the side panel.
5. Leave the tab alone after that: it's the user's.

Trust lets code in the folder run. The user wants that for the thread's own folder, or one they name.
Don't open or trust any other folder.

Reply in a line or two: which folder is open, and that the server keeps running until `/vscode stop`
or a restart. The URL holds an access token, so don't repeat it in the reply.

## First time on a machine

After the first open, run `scripts/vscode-web setup`. It installs the extensions listed at the top of the
script, Claude Code and Vim included, for every web VS Code on this machine. Reload the page afterwards.

Hide T3's address bar on this tab only, by adding this rule to the `css` of the user's current T3 theme.
Read it with `t3_theme_read`, then publish the whole theme under the same id with `t3_theme_set`, keeping
everything else as it was. If they use a built-in theme, ask first, because it needs a new one.
Skip this if the theme already has the rule. If T3 denies the change, the thread isn't full access: tell the
user, and don't edit T3's files instead.

```css
[data-preview-view] > div:has(> form [data-preview-url-input][value*="127.0.0.1:8766"]) { display: none !important; }
```

Leave sign-ins to the user, such as GitHub for Copilot's inline completions.

## Settings

The desktop app's settings are the source, plus colors `scripts/web-settings.py` takes from the user's T3
theme for this web version only. When either changes and the user wants it here, run `vscode-web open`, then
step 3 with `FORCE` set to `true`. That replaces changes made in the web version, so say so first.

## While it's open

After `/vscode`, a hook adds the open file and selected text to each message the user sends, through the
Claude Code extension's local link (the one `/ide` uses). It's context, not a request: use it when the
message is about it ("this", "here", "my selection") and ignore it otherwise.

The hook ends when T3 restarts the thread's Claude session, and `/vscode` brings it back. If the user
mentions a selection and none came with the message, run `node scripts/selection.mjs`. It only reads, and
it steps aside when a `claude` in VS Code's own terminal is using the link.

The user may be editing the same files. Re-read a file before changing it, and don't undo edits you didn't make.

## Stop

Run `scripts/vscode-web stop`. It stops only the server this skill started. Other threads may be using
it, so stop it only when the user asks.
