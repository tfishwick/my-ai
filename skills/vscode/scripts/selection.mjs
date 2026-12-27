#!/usr/bin/env node
// Prints the open file and selected text in the web VS Code on this folder, through the same local link
// Claude Code's /ide uses. As a hook (--hook) it stays silent when there is nothing to say.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hook = process.argv.includes("--hook");
const maxText = 8000;
const quit = (why) => {
  if (!hook) console.log(why);
  process.exit(0);
};
const run = (cmd, ...args) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

if (!process.env.T3CODE_THREAD_ID) quit("/vscode only works in a T3 Code thread");

const cwd = fs.realpathSync(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const inside = (dir) => cwd === dir || cwd.startsWith(dir + path.sep);
const state = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local/state"), "vscode-web");
const locks = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "ide");

// Only windows of the server this skill started, on this folder or a parent of it. Closest folder wins.
const found = (fs.existsSync(locks) ? fs.readdirSync(locks) : [])
  .filter((name) => /^\d+\.lock$/.test(name))
  .flatMap((name) => {
    try {
      const lock = JSON.parse(fs.readFileSync(path.join(locks, name), "utf8"));
      const depth = Math.max(0, ...(lock.workspaceFolders ?? []).filter(inside).map((dir) => dir.length));
      return depth ? [{ port: parseInt(name, 10), depth, ...lock }] : [];
    } catch {
      return [];
    }
  })
  .filter((lock) => run("ps", "-ww", "-o", "command=", "-p", String(lock.pid)).includes(path.join(state, "token")))
  .sort((a, b) => b.depth - a.depth)[0];
if (!found) quit("No web VS Code with the Claude Code extension is open on this folder.");

// The extension accepts one client and drops the previous one, so don't take it from a `claude` in its terminal.
if (run("lsof", "-nP", `-iTCP:${found.port}`, "-sTCP:ESTABLISHED")) {
  quit("Another Claude Code session is connected to this VS Code, so its selection isn't available here.");
}

const ws = new WebSocket(`ws://127.0.0.1:${found.port}`, {
  protocols: ["mcp"],
  headers: { "x-claude-code-ide-authorization": found.authToken },
});
const send = (message) => ws.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
ws.onerror = () => quit("Couldn't connect to VS Code.");
ws.onopen = () =>
  send({
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "vscode-skill", version: "1" } },
  });
ws.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id === 1) send({ method: "notifications/initialized" });
  if (message.method !== "selection_changed") return;
  const { filePath, text, selection } = message.params;
  if (!filePath) quit("No file is open in VS Code.");
  const first = selection.start.line + 1;
  const last = selection.end.line + 1;
  if (text) {
    const cut = text.length > maxText ? `\n[cut at ${maxText} characters, read the file for the rest]` : "";
    console.log(`Selected in VS Code, ${filePath} lines ${first}-${last}:\n${text.slice(0, maxText)}${cut}`);
  } else {
    console.log(`Open in VS Code: ${filePath}, cursor on line ${first}, nothing selected.`);
  }
  if (hook) console.log("This may or may not relate to the user's message.");
  process.exit(0);
};
// The extension sends the current selection about half a second after connecting.
setTimeout(() => quit("VS Code didn't report an open file. Click into the editor and try again."), 2500);
