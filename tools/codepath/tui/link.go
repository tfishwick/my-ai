package main

import (
	"encoding/json"
	"net/http"
	"sync"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/gorilla/websocket"
)

type (
	pathsMsg struct {
		Paths []*Path
		Git   *struct {
			Branch, Commit string
			Dirty          bool
		}
		Repos map[string]string
	}
	stateMsg struct {
		Selected  string
		Listening bool
		Kept      int
		Chat      []struct{ From, Text string }
	}
	copiedMsg struct {
		ID string
		OK bool
	}
	sentMsg struct{ Direct bool }
	linkMsg struct{ up bool }
	badMsg  struct{ err error }
)

// link keeps a WebSocket to the codepath server and hands what arrives to the program.
type link struct {
	addr string
	mu   sync.Mutex
	conn *websocket.Conn
}

func (l *link) dial() (*websocket.Conn, error) {
	d := websocket.Dialer{HandshakeTimeout: 3 * time.Second}
	c, _, err := d.Dial("ws://"+l.addr, http.Header{"Origin": {"http://" + l.addr}})
	return c, err
}

func decode(raw []byte) tea.Msg {
	var t struct{ Type string }
	if err := json.Unmarshal(raw, &t); err != nil {
		return badMsg{err}
	}
	var err error
	switch t.Type {
	case "paths":
		var m pathsMsg
		if err = json.Unmarshal(raw, &m); err == nil {
			return m
		}
	case "state":
		var m stateMsg
		if err = json.Unmarshal(raw, &m); err == nil {
			return m
		}
	case "copied":
		var m copiedMsg
		if err = json.Unmarshal(raw, &m); err == nil {
			return m
		}
	case "sent":
		var m sentMsg
		if err = json.Unmarshal(raw, &m); err == nil {
			return m
		}
	default:
		return nil
	}
	return badMsg{err}
}

func (l *link) run(send func(tea.Msg)) {
	for {
		if c, err := l.dial(); err == nil {
			l.mu.Lock()
			l.conn = c
			l.mu.Unlock()
			send(linkMsg{true})
			for {
				_, raw, err := c.ReadMessage()
				if err != nil {
					break
				}
				if m := decode(raw); m != nil {
					send(m)
				}
			}
			l.mu.Lock()
			l.conn = nil
			l.mu.Unlock()
			_ = c.Close()
			send(linkMsg{false})
		}
		time.Sleep(time.Second)
	}
}

// write sends one message off the update loop. A lost connection shows in the status line.
func (l *link) write(v any) tea.Cmd {
	return func() tea.Msg {
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.conn == nil {
			return linkMsg{false}
		}
		_ = l.conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
		if l.conn.WriteJSON(v) != nil {
			_ = l.conn.Close()
		}
		return nil
	}
}
