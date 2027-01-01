package main

import (
	"os"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

func start(t *testing.T, w, h int) *model {
	t.Helper()
	raw, err := os.ReadFile("testdata/paths.json")
	if err != nil {
		t.Fatal(err)
	}
	msg, ok := decode(raw).(pathsMsg)
	if !ok || len(msg.Paths) == 0 {
		t.Fatal("no traces in the captured message")
	}
	m := newModel(&link{})
	m.Update(tea.WindowSizeMsg{Width: w, Height: h})
	m.Update(linkMsg{true})
	m.Update(msg)
	return m
}

var special = map[string]rune{"enter": tea.KeyEnter, "esc": tea.KeyEscape}

func press(m *model, keys ...string) {
	for _, k := range keys {
		msg := tea.KeyPressMsg{Text: k, Code: []rune(k)[0]}
		if c, ok := special[k]; ok {
			msg = tea.KeyPressMsg{Code: c}
		} else if c, ok := strings.CutPrefix(k, "ctrl+"); ok {
			msg = tea.KeyPressMsg{Code: rune(c[0]), Mod: tea.ModCtrl}
		}
		m.Update(msg)
	}
}

func fits(t *testing.T, m *model, when string) {
	t.Helper()
	l := strings.Split(m.screen(), "\n")
	if len(l) != m.h {
		t.Errorf("%s at %dx%d: %d lines", when, m.w, m.h, len(l))
	}
	for i, x := range l {
		if n := ansi.StringWidth(x); n != m.w {
			t.Errorf("%s at %dx%d: line %d is %d wide: %q", when, m.w, m.h, i, n, ansi.Strip(x))
		}
	}
}

func TestEveryLineFits(t *testing.T) {
	for _, s := range [][2]int{{20, 5}, {60, 16}, {80, 24}, {97, 31}, {140, 45}, {220, 70}} {
		m := start(t, s[0], s[1])
		var st stateMsg
		st.Listening = true
		st.Chat = append(st.Chat, struct{ From, Text string }{"claude", strings.Repeat("a long reply with 日本 in it ", 40)})
		for range 2 {
			fits(t, m, "start")
			for _, k := range []string{"b", "w", "o", "o", "m", "m", "m", "?", "esc", "c", "esc", "f", "l", "l", "esc", "j", "j", "enter", "G", "gg", "/", "s", "esc", "a", "h", "i", "esc", "zM", "zR", "p"} {
				press(m, strings.Split(strings.ReplaceAll(strings.ReplaceAll(k, "gg", "g g"), "zM", "z M"), " ")...)
				fits(t, m, "after "+k)
			}
			m.Update(st)
		}
	}
}

// Moving, highlighting and copying must not move the rows or the lines below them.
func TestNothingShifts(t *testing.T) {
	m := start(t, 120, 60)
	line := func(s string) int {
		for i, l := range strings.Split(ansi.Strip(m.screen()), "\n") {
			if strings.Contains(l, s) {
				return i
			}
		}
		return -1
	}
	row, ask := line("startReading()"), line("Ask  ›")
	for _, k := range []string{"j", "j", "b", "w", "o", "o", "m", "m", "m", "a", "x", "esc", "f", "esc"} {
		press(m, k)
		m.Update(copiedMsg{ID: "x", OK: true})
		if k != "m" && line("startReading()") != row && m.mode != "words" || line("Ask  ›") != ask {
			t.Errorf("%q moved the screen", k)
		}
	}
}

func TestKeys(t *testing.T) {
	m := start(t, 140, 50)
	at := func(want string) {
		t.Helper()
		if r := m.now(); r == nil || !strings.Contains(r.words(), want) {
			t.Fatalf("on %q, want %q", r.words(), want)
		}
	}
	at("acme worker")
	press(m, "2", "j")
	at("Worker.Run")
	press(m, "/")
	m.fnd.SetValue("jobs <- o")
	press(m, "enter")
	at("jobs <- o")
	press(m, "h")
	at("for source.Next()")
	n := len(m.rows)
	press(m, "h")
	if len(m.rows) != n-3 {
		t.Errorf("folding the read loop hid %d rows, want 3", n-len(m.rows))
	}
	press(m, "l", "h", "z", "R", "h", "l", "z", "R", "h", "h")
	at("readOrders")
	press(m, "enter")
	at("readOrders")
	press(m, "j")
	if m.now().kind != rowCode {
		t.Error("enter did not show the code")
	}
	press(m, "z", "M", "z", "R", "}")
	at("acme api")
	press(m, "G", "g", "g")
	at("acme worker")
	m.link = &link{}
	press(m, "f", "h")
	for _, r := range m.rows {
		if r.kind == rowChan {
			t.Fatal("channels still show after hiding them")
		}
	}
}

// A pick made in the browser moves the cursor; the echo of a pick made here does not.
func TestFollowsTheBrowser(t *testing.T) {
	m := start(t, 140, 50)
	key := func(name string) string {
		for _, r := range buildRows(m.path(), everything(), set{}, set{}) {
			if r.kind == rowStep && r.step.C == name {
				return r.id
			}
		}
		t.Fatalf("no step %s", name)
		return ""
	}
	press(m, "z", "M")
	m.Update(stateMsg{Selected: key("store.Save")})
	if m.cur != key("store.Save") || m.now().id != m.cur {
		t.Fatalf("on %q after the browser picked store.Save", m.cur)
	}
	a, b := key("Worker.Run"), key("startReading")
	for _, k := range []string{a, b} {
		m.cur = k
		m.seq++
		m.Update(pickMsg{m.seq, k})
	}
	m.Update(stateMsg{Selected: a})
	if m.cur != b {
		t.Errorf("the echo of an earlier pick moved the cursor to %q", m.cur)
	}
	m.Update(stateMsg{Selected: b})
	if m.cur != b || len(m.sent) != 0 {
		t.Errorf("on %q with %d picks waiting", m.cur, len(m.sent))
	}
}

func TestSourceCannotDriveTheTerminal(t *testing.T) {
	if s := clean("a\x1b]0;x\x07b\u009b2J\t"); strings.ContainsAny(s, "\x1b\x07\u009b\t") {
		t.Errorf("control characters left in %q", s)
	}
}
