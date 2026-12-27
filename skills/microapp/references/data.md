# Data: storage, live updates, events

## Where to store it (default)

Pick the first one that fits, and say why in the design.

1. **Nothing:** the app can rebuild the data.
2. **CSV or JSONL:** import, export, or data the user will open and edit.
3. **SQLite:** the default for real storage, history and queries. One file, `<app>.db`, in the app's data folder.
4. **Postgres:** several machines write to it, or the data already lives there.

NATS KV isn't on the list on purpose. It's the live copy, not the only copy. The bucket lives on whichever NATS the app is using, so it stays behind when `MICROAPP_NATS_URL` changes. Fill it from storage at startup, and don't keep anything only in KV that the user would miss.

- **One source of truth.** If something is in SQLite and KV, SQLite wins. Write it first, then KV.
- **Storing protobuf as-is** is fine and common. Pull the fields you filter or sort on into their own columns.
- **Other apps never open the database.** They call the API or watch a bucket.
- **SQLite:** use WAL mode, a busy timeout and one writer. Prefer a driver without cgo so the binary stays easy to build.

## Which pattern

| Need | Use |
|---|---|
| What is true now: status, prices, settings | KV watch |
| Something happened: job finished, alert fired | Event |
| Every item matters, or must be replayed | JetStream stream |
| Long-running work with progress and cancel | pbnats `docs/jobs.md` |
| Ask for something once | Plain RPC |

If a KV watch already shows a change, don't publish an event for it too.

## KV watch

One bucket, one writer (the app that owns it), many watchers. To change another app's data, call its API.

- **Bucket name:** `microapp_<app>_<thing>`. Bucket names can't contain dots.
- **Values** are messages from the proto. If other apps may watch a bucket, name it in the proto comments, because its message type is then part of the contract.
- **Setup code:** follow `examples/kvwatch/main.go` in pbnats.

**Who watches how**
- **Browser:** the `kvsse` handler and `useKVWatch`, see `web.md`
- **Go code and the TUI:** `pbnats.KVCache`
- **Another microapp:** either one, read-only

## KVCache as a second-level cache

An in-memory copy that the watch keeps current. Good for small data that's read often and can be a few milliseconds behind. It holds the whole bucket in memory, so don't use it for history or large data.

```go
cache := items.NewCache(ctx)
g.Go(func() error { return cache.Run(ctx) })
if err := cache.WaitReady(ctx); err != nil {
	return err
}
```

### Gotchas

- **Callbacks run while the cache is locked.** Calling the cache from inside one deadlocks, and slow work holds up every update. Send to a channel and return.
- **Values are shared pointers.** `proto.Clone` before changing one.
- **`WaitReady` returns nil even if the watcher failed.** Run it in an errgroup and check the error from `Run`, or the app starts with an empty cache and looks fine.
- **A write isn't in the cache right away.** To read your own write, call `WaitForRevision` with the revision that `Put` returned.

## Events

- **Subject:** `microapp.<app>.event.<thing>`, with `<thing>` in lowerCamel past tense, such as `noteAdded`.
- **Payload:** a message from the proto, as protobuf binary.
- **Core NATS:** whoever isn't listening misses it. If that matters, it's a stream, not an event.
- **Publish after the change is saved,** never before.
- **Include the id and enough to act on,** so listeners don't have to call back.
