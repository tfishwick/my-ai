// Command codepath-tui shows a codepath trace in the terminal. It is a second view of the running
// codepath server: a step picked here is picked in the browser too, and the other way round.
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

func main() {
	def := os.Getenv("CODEPATH_ADDR")
	if def == "" {
		def = "127.0.0.1:54833"
	}
	addr := flag.String("addr", def, "address of the codepath server")
	dump := flag.Int("print", 0, "print this trace, counted from 1, and exit")
	flag.Parse()
	l := &link{addr: *addr}
	if *dump > 0 {
		if err := printTrace(l, *dump-1); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	p := tea.NewProgram(newModel(l))
	go l.run(p.Send)
	if _, err := p.Run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func printTrace(l *link, n int) error {
	c, err := l.dial()
	if err != nil {
		return fmt.Errorf("codepath server at %s: %w", l.addr, err)
	}
	defer c.Close()
	for {
		_, raw, err := c.ReadMessage()
		if err != nil {
			return err
		}
		m, ok := decode(raw).(pathsMsg)
		if !ok {
			continue
		}
		if n >= len(m.Paths) {
			return fmt.Errorf("there are only %d traces", len(m.Paths))
		}
		p := newPalette(nil, true)
		for _, r := range buildRows(m.Paths[n], everything(), set{}, set{}) {
			fmt.Println(strings.TrimRight(ansi.Strip(p.row(r, 400, "both", "", false)), " "))
		}
		return nil
	}
}
