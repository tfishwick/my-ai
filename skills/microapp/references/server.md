# Server

Library: [pbnats](https://github.com/tfishwick/pbnats), the user's own. Its source is the authority: if it disagrees with this file, follow the source and tell the user.

The code here was written from the pbnats source but hasn't been compiled. Fix it if it's wrong, and tell the user so this file can be corrected.

## Layout (default)

```
notes/
  main.go                    flags, wiring, embeds
  proto/notes/v1/notes.proto
  gen/                       generated, committed
  internal/app/              handlers: all the logic
  internal/store/            storage, if any
  internal/tui/              if asked for
  web/                       if asked for
```

Handlers don't know who is calling. The TUI, HTTP and NATS all reach the same ones.

## Proto

```proto
syntax = "proto3";
package notes.v1;

import "validate/validate.proto";

option go_package = "notes/gen/notes/v1;notesv1";

// Short text notes with tags.
service NotesService {
  // What this app does and how to call it.
  rpc describe(DescribeRequest) returns (DescribeResponse) {
    option idempotency_level = NO_SIDE_EFFECTS;
  }
  // Notes, newest first. Pass a tag to narrow it.
  rpc listNotes(ListNotesRequest) returns (ListNotesResponse) {
    option idempotency_level = NO_SIDE_EFFECTS;
  }
  // Adds a note.
  rpc addNote(AddNoteRequest) returns (Note);
}

message DescribeRequest {}
message DescribeResponse {
  string app = 1;
  string summary = 2;
  string subject_prefix = 3; // "microapp.notes"
  string proto = 4;          // full source of this file
}

message Note {
  string id = 1;
  string text = 2;
  repeated string tags = 3;
}

message ListNotesRequest {
  string tag = 1;
  uint32 limit = 2 [(validate.rules).uint32.lte = 500]; // 0 means 100
}
message ListNotesResponse { repeated Note notes = 1; }

message AddNoteRequest {
  string text = 1 [(validate.rules).string = {min_len: 1, max_len: 10000}];
  repeated string tags = 2;
}
```

- **Comments are the docs.** Give every RPC a one-line comment, and comment any field whose name doesn't say it all.
- **Read or write:** `idempotency_level = NO_SIDE_EFFECTS` marks a read. Anything without it is a write, so agents should ask before calling it.
- **`describe`** returns the proto source, embedded with `go:embed`. An LLM reads proto fine, so there's no separate schema to build or keep in sync.
- **Never renumber or reuse a field.** Old data and other apps depend on the numbers.
- **Validation is protoc-gen-validate,** because pbnats only checks messages with a generated `Validate()`. protovalidate rules would be silently ignored.

Generate with `buf`, plugins `protoc-gen-go`, `protoc-gen-go-grpc` and `protoc-gen-validate`, plus `protoc-gen-es` for a web UI.

## NATS

The app always has a NATS connection. That way KV watch works the same with or without the shared server.

- `MICROAPP_NATS_URL` set: connect to it.
- Not set: run a private NATS inside the process, on a random localhost port, with JetStream. Copy `startNATS` from pbnats `examples/kvwatch/main.go`, and add `Host: "127.0.0.1"` to its options, since the example listens on every interface.
- Set but unreachable at startup: warn clearly, then use the private one. Don't switch servers while running.

```go
srv := pbnats.NewServer(ctx, nc,
	pbnats.WithMicroName("notes"),
	pbnats.WithSubjectPrefix("microapp.notes"),
	pbnats.WithMaxConcurrent(8),
	pbnats.WithUnaryInterceptor(pbnats.ValidateInterceptor()),
)
notesv1.RegisterNotesServiceServer(srv, app)
if err := srv.Start(); err != nil {
	return err
}
defer srv.Stop()
```

Calling another app:

```go
conn := pbnats.NewClientConn(nc,
	pbnats.WithClientSubjectPrefix("microapp.notes"),
	pbnats.WithTimeout(5*time.Second),
)
notes := notesv1.NewNotesServiceClient(conn)
```

Copy the other app's proto and generate a client from it. The other app may be off, so handle that as a normal case and keep working without it.

### Gotchas

- **One proto service per `pbnats.Server`.** Registering a second one panics.
- **Streaming RPCs don't work.** `RegisterService` skips them without an error. Use KV watch, or page the results.
- **Validation is off unless you add `ValidateInterceptor`.**
- **Without `WithMaxConcurrent`, each endpoint handles one request at a time.** With it, handlers run in parallel, so protect shared state.
- **Client calls have no deadline by default.** Always set `WithTimeout`.
- **JSON works.** A request body that is a JSON object gets a JSON reply. Send `'{}'` for an empty request, because an empty body gets a binary reply.
- **Replies have a size limit,** 1 MB by default in NATS. Page long lists.
- **Two copies of an app share requests.** NATS picks one at random, so two copies with separate data give inconsistent answers. Allow one per name. Default: hold a lock file in the app's data folder.

## HTTP

Add it for a web UI, or when something can't use NATS. pbnats has no HTTP handler yet, so use this small one. It works from the generated service descriptor and needs no extra code generation.

```go
// rpcHandler serves the allowed unary RPCs as POST /package.Service/method with JSON bodies.
func rpcHandler(sd *grpc.ServiceDesc, impl any, allow ...string) http.Handler {
	mux := http.NewServeMux()
	for _, m := range sd.Methods {
		if !slices.Contains(allow, m.MethodName) {
			continue
		}
		mux.HandleFunc("POST /"+sd.ServiceName+"/"+m.MethodName, func(w http.ResponseWriter, r *http.Request) {
			decode := func(v any) error {
				body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
				if err != nil {
					return status.Error(codes.InvalidArgument, err.Error())
				}
				if err := protojson.Unmarshal(body, v.(proto.Message)); err != nil {
					return status.Error(codes.InvalidArgument, err.Error())
				}
				if val, ok := v.(interface{ Validate() error }); ok {
					if err := val.Validate(); err != nil {
						return status.Error(codes.InvalidArgument, err.Error())
					}
				}
				return nil
			}
			res, err := m.Handler(impl, r.Context(), decode, nil)
			if err != nil {
				writeError(w, err)
				return
			}
			out, err := protojson.Marshal(res.(proto.Message))
			if err != nil {
				writeError(w, err)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(out)
		})
	}
	return http.NewCrossOriginProtection().Handler(mux)
}
```

`writeError` maps the gRPC status code to an HTTP status and returns `{"code", "message"}`.

- **Listen on `127.0.0.1` only.**
- **Keep the cross-origin protection.** Without it, any website open in the browser could post to the app.
- **The allow list is explicit,** so a new RPC isn't exposed over HTTP by accident.

## Safety

Anything that can reach the shared NATS can call every app on it. Keep it on localhost, or on a private network with a login. Never point `MICROAPP_NATS_URL` at a NATS that carries production traffic.
