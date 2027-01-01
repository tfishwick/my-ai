# TUI

## Pick a type first

Decide which one the app is before drawing anything, then open the examples and copy their layout. Most apps are one type with a piece borrowed from another. Name the type in the design.

| Type | The user wants to | Copy | Layout |
| --- | --- | --- | --- |
| **Dashboard** | watch | [btop](https://github.com/aristocratos/btop) | Titled boxes, each with a graph and its current value |
| **Load test** | run something and judge it | [oha](https://github.com/hatoo/oha), [xk6-top](https://github.com/szkiba/xk6-top) | Verdict on top, charts over time, controls at the bottom |
| **Data browser** | explore and query | [Harlequin](https://harlequin.sh/docs/getting-started/usage), [lazysql](https://github.com/jorgerojas26/lazysql) | Tree on the left, editor above results on the right |
| **Operations** | find a thing and act on it | [k9s](https://k9scli.io/), [lazygit](https://github.com/jesseduffield/lazygit/blob/master/VISION.md) | A list, then its detail |
| **Conversation** | ask, watch and approve | [Claude Code](https://code.claude.com/docs/en/fullscreen), [Codex](https://developers.openai.com/codex/cli/features) | Transcript, with the input fixed at the bottom |

What makes each one work:

- **Dashboard:** it makes sense without pressing a key. Keys only change the view.
- **Load test:** pass or fail comes first, in words and color. Mark on the charts when something was changed or broken, so cause and effect line up.
- **Data browser:** choose whether browsing or writing a query comes first. lazysql shows a table's rows when you pick it; Harlequin puts its name in the editor.
- **Operations:** the selected row decides which actions exist. `enter` goes in, `esc` comes back, and the list updates itself.
- **Conversation:** `/` opens commands. Before a risky action, show exactly what will run and ask.

## Every type

- **The most important answer goes at the top left**, big enough to read at a glance.
- **The bottom line shows the keys that work right now**, and changes with the context. Put rare actions in a menu instead of giving each a letter.
- **Color means something.** One accent, muted borders and labels, and red only for things that are wrong. Never rely on color alone.
- **Every action shows its result**: running, then done or failed with the reason.

## Defaults

- **Bubble Tea** with **Lip Gloss** for styling. Check the current major version and its import path before writing code, because the API has changed between majors.
- **One binary:**
  - `notes` opens the TUI
  - `notes serve` runs only the API
  - `notes list --json` prints and exits, so scripts and agents don't need the TUI
- **No logic in the TUI.** It calls the same handlers as everything else, so another app or an agent can do anything the TUI can.
- **Live data** comes from `KVCache`. Its callbacks must not block, so have them send to a channel, and turn that into Bubble Tea messages.
- **Same keys in every app:** `q` quit, `j`/`k` move, `/` filter, `?` help, `r` refresh.

## Details that go wrong

- **Never print to the terminal while the TUI is open.** Send logs to a file in the app's data folder, including the ones from pbnats and the embedded NATS.
- **Never block in `Update`.** Do calls in a command.
- **Handle resizing** and a terminal that's too small. Test that every line fits exactly at several sizes.
- **Look at it.** Run it in a pseudo-terminal, press the keys, and check a rendered screenshot before calling it done.
- **`MICROAPP_NATS_URL` still counts.** While the TUI is open, the app serves its API there like any other microapp.

## Already running?

A second copy would fight over the database and split NATS requests. When the lock is taken, connect to the running app as a client instead of starting another. Default: the running app writes its NATS URL next to the lock file, readable only by the user, and the second one uses it.
