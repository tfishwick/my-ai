---
name: microapp
description: The user's architecture for building microapps (also called mini apps), the small local tools they build with AI. Protobuf contract, Go API server, NATS through pbnats, optional TUI or web UI. Use it whenever the user asks to build, scaffold, extend or review a microapp, mini app, small local app, personal tool, TUI or local dashboard, or wants existing microapps to talk to each other, even if they don't say "microapp". Not for work inside a codebase that has its own architecture rules.
---

# Microapp

Small, light, local apps that share one architecture, so each new one can find and use the others.

**Rules** hold for every app. **Defaults** are the starting choice: change one when the app needs it, and say so in the design. If the user calls the app throwaway, keep the name and contract rules and skip the rest.

## Summary

1. **Name.** A stable, unique name matching `^[a-z]{5,15}$`. It's the command, repo, folder, NATS address and database file.
2. **Protobuf is the contract.** Services, messages, events and stored values are defined in one `.proto`, with validation rules in the proto. Don't hand-write API types or OpenAPI.
3. **Go API server.** Build one almost always. A TUI usually ships in the same binary.
4. **Join NATS when asked.** If `MICROAPP_NATS_URL` is set, the app serves its API on that NATS under `microapp.<app>`. No exceptions, TUI-only apps included. If it isn't set, the app runs on its own.
5. **Publish events.** When something happens that another app could care about, publish it on `microapp.<app>.event.<thing>`.
6. **KV watch for live data.** Don't poll.
7. **No MCP server in the app.** Agents reach it over NATS or HTTP.
8. **The user owns the design.** Tables, stored messages, NATS subjects and delivery patterns get approved before code is written. These are expensive to change later, and the user wants to choose them.
9. **One self-contained binary.** The web UI and anything else the app needs is embedded with `go:embed`. Only the user's data lives outside.
10. **The web UI is always a production build.** No dev server, which costs memory. After a change, rebuild and restart, and the open page reloads itself.

## Workflow

### 1. Look around

- Ask what the app does, and whether it needs a TUI, a web UI or neither, if that isn't clear.
- Suggest 2 or 3 names. Check they aren't taken, in the folder where the user keeps their apps and on NATS. NATS only shows apps that are running, so check both.
- If `MICROAPP_NATS_URL` is set and the `nats` CLI is installed, see what's already there:

  ```bash
  nats --server "$MICROAPP_NATS_URL" micro ls
  nats --server "$MICROAPP_NATS_URL" req microapp.<app>.describe '{}'
  ```

### 2. Propose a one-page design, then stop

- **Contract:** the RPCs, marked read or write, and the main messages
- **Storage:** what's stored where and why, with the tables or keys
- **Live data:** KV buckets, events, streams, and why each
- **Connections:** up to 3 useful ways to work with the user's other apps. These are suggestions, so add one only if the user picks it.
- **Real choices:** 2 or 3 options with a recommendation

Wait for a yes. Skip this only for throwaway apps and small changes that touch none of these.

### 3. Build in this order

1. The proto, then generated code
2. Handlers and storage
3. NATS, then HTTP if there's a web UI or something needs it
4. The TUI or web UI

### 4. Prove it works

Run the app and show the output of each one that applies:

- It starts and works with `MICROAPP_NATS_URL` unset.
- The binary, copied alone to an empty folder and run from there, still serves the whole UI.
- With it set, `nats micro ls` lists the app and `describe` answers.
- One read and one write work through `nats req` with JSON.
- A bad request is rejected by the proto rules.
- A change made through the API shows up in the open UI without a refresh.

## Read what the app needs

| File                   | When                                                         |
| ---------------------- | ------------------------------------------------------------ |
| `references/server.md` | Always, before writing the proto or any Go                   |
| `references/data.md`   | The app stores anything, shows live data or publishes events |
| `references/web.md`    | A web UI was asked for                                       |
| `references/design.md` | A web UI is being built or changed, before designing a screen |
| `references/tui.md`    | A TUI was asked for                                          |

## Keep it light

Every dependency and layer has to earn its place. No auth system, plugin system, config framework, Docker or background job system unless the app needs it today.
