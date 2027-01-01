package main

import (
	"os"
	"testing"
)

// Writes one screen with its colors to SHOT, to look at it.
func TestShot(t *testing.T) {
	out := os.Getenv("SHOT")
	if out == "" {
		t.Skip("SHOT is not set")
	}
	m := start(t, 150, 48)
	m.Update(stateMsg{Listening: true, Chat: []struct{ From, Text string }{{"claude", "Yes. This send runs inside the read loop, so when the queue is full nothing more is read from the input."}}})
	press(m, "b", "1", "0", "j")
	if err := os.WriteFile(out, []byte(m.screen()), 0o600); err != nil {
		t.Fatal(err)
	}
}
