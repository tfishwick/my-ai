# Web UI

## Stack (default)

- **Vite, React, TypeScript,** embedded in the Go binary (see below).
- **Types from the proto** with `protoc-gen-es`. No hand-written API types.
- **Base UI** (`@base-ui/react`) for dialogs, menus, selects and tabs. Plain HTML for the rest.
- **Plain CSS** with a small shared set of CSS variables, so all the apps look related. If the user's other microapps have one, copy it.
- **TanStack Table** only when sorting or filtering is needed.
- **TanStack Query** once more than a couple of screens fetch data.
- **Skip** Next.js, Redux, Ant Design, and a router for a single page.

## Live data

Use the pbnats `examples/kvwatch` pieces. That example isn't an importable package, so copy these into the app:

| File | What it does |
|---|---|
| `kvsse/kvsse.go` | `kvsse.Handler(kv, kvsse.Filter(">"))`, a `GET` handler for any bucket |
| `proto/kvwatch/v1/kvwatch.proto` | The envelope around each change |
| `web/src/kvwatch.ts`, `web/src/useKVWatch.ts` | The client and the React hook |

```tsx
const { values, loaded, connected } = useKVWatch("/watch/items", NoteSchema)
```

- It sends the current values first, then each change. On reconnect it replays everything without flashing a half-filled list.
- **Writes are ordinary API calls.** Let the UI update when the change comes back through the watch, instead of also changing local state.
- **Don't put the same live data in TanStack Query.** Two copies drift apart.
- **Keep it to one or two streams per page.** Browsers allow about 6 connections per host over plain HTTP, shared across tabs, and each stream holds one open.

## Every live view

Show all four states: loading, empty, live and disconnected. When disconnected, keep the last data on screen and say it may be old.

## Build and embed

`web/embed.go`, next to the UI because `go:embed` can't reach parent folders:

```go
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Files is the built UI, rooted at index.html.
func Files() (fs.FS, error) { return fs.Sub(dist, "dist") }
```

- **One build command:** build the UI, then `go build`. Pure Go, no cgo.
- **Don't commit `dist`,** and don't load anything from a CDN.
- **After a rebuild the open page reloads itself.** Send `no-cache` for `index.html` so it gets the new version, and don't reload over unsaved input.

Install the current package versions instead of pinning ones from memory.
