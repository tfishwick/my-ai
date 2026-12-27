# TUI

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
- **Handle resizing** and a terminal that's too small.
- **`MICROAPP_NATS_URL` still counts.** While the TUI is open, the app serves its API there like any other microapp.

## Already running?

A second copy would fight over the database and split NATS requests. When the lock is taken, connect to the running app as a client instead of starting another. Default: the running app writes its NATS URL next to the lock file, readable only by the user, and the second one uses it.
