package main

import (
	"fmt"
	"path"
	"slices"
	"strconv"
	"strings"
)

// These types mirror what the codepath server sends. The server owns the trace; the TUI only draws it.

type Path struct {
	Name  string  `json:"name"`
	Items []*Item `json:"items"`
}

// Item is a program with steps or, when B is set, the wire between two programs.
type Item struct {
	B, How, What string
	P, By, Cmd   string
	Repo, Home   string // the repo's key, and the name to show
	Steps        []*Step
}

type Step struct {
	K, T, C, F string
	Line       int
	Src        string
	W, L, Via  string
	On         *int
	Kids       []*Step
	Loops      []*Loop
	Hl         map[string]string
	Chans      []*Chan
	Calls      []string
	Missing    bool
	Changed    any
	IsNew      bool
}

type Loop struct {
	At, End     int
	Head, Say   string
	Waits, Held []string
	Hl          map[string]string
}

type Chan struct {
	Name, As, Type, Where, Made, Full string
	Size                              any
	At                                *int
	From, To                          []string
}

func (s *Step) key() string { return s.F + "|" + s.T }

func (s *Step) label() string {
	for _, r := range s.C {
		if r != '.' && r != '_' && (r < '0' || r > '9') && (r < 'A' || r > 'Z') && (r < 'a' || r > 'z') {
			return s.C
		}
	}
	return s.C + "()"
}

func (l *Loop) waitsFor() string {
	if n := len(l.Waits); n > 3 {
		return fmt.Sprintf("%s and %d more", strings.Join(l.Waits[:3], ", "), n-3)
	}
	return strings.Join(l.Waits, ", ")
}

func (c *Chan) name() string {
	if c.As != "" {
		return c.As
	}
	return c.Name
}

func (c *Chan) size() string {
	switch v := c.Size.(type) {
	case float64:
		switch n := int(v); n {
		case 0:
			return "no slots"
		case 1:
			return "1 slot"
		default:
			return thousands(n) + " slots"
		}
	case string:
		return "size set by " + v
	}
	return ""
}

func (c *Chan) flow() string {
	var o []string
	if len(c.From) > 0 {
		o = append(o, "filled by "+strings.Join(c.From, ", "))
	}
	if len(c.To) > 0 {
		o = append(o, "emptied by "+strings.Join(c.To, ", "))
	}
	if c.Made != "" {
		o = append(o, "made in "+c.Made)
	}
	return strings.Join(o, ", ")
}

func (c *Chan) full() string {
	switch {
	case c.Full == "waits" && c.Size == float64(0):
		return "every send waits for a receiver"
	case c.Full == "waits":
		return "sender waits when full"
	case c.Full == "skips":
		return "sender never waits: skips when full"
	}
	return ""
}

func thousands(n int) string {
	s := strconv.Itoa(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}

type kind int

const (
	rowWire kind = iota
	rowProgram
	rowStep
	rowLoop
	rowChan
	rowCode
)

// Row is one line of the Code view.
type Row struct {
	kind   kind
	id     string
	depth  int
	trail  []string // ids of the rows it sits under; a loop's holds "~"
	kids   int
	closed bool

	item  *Item
	step  *Step // the step, or the function a loop, channel or code line belongs to
	loop  *Loop
	ch    *Chan
	enter string // package entered here, when it differs from the caller's
	more  int    // loops with no visible step in them
	code  string
	at    int // code line, counted from the function's first
	under []*Step
	top   bool
	inLp  bool
}

// line is the row's line number in its file, or 0.
func (r *Row) line() int {
	switch r.kind {
	case rowStep:
		return r.step.Line
	case rowLoop:
		return r.step.Line + r.loop.At
	case rowCode:
		return r.step.Line + r.at
	case rowChan:
		if r.ch.At != nil {
			return r.step.Line + *r.ch.At
		}
	}
	return 0
}

// offset is the line within the picked function, or nil for the function itself.
func (r *Row) offset() *int {
	switch r.kind {
	case rowLoop:
		return &r.loop.At
	case rowCode:
		return &r.at
	case rowChan:
		return r.ch.At
	}
	return nil
}

func (r *Row) where() string {
	switch {
	case r.kind == rowChan:
		return r.ch.Where
	case r.step != nil:
		return fmt.Sprintf("%s:%d", r.step.F, r.line())
	}
	return ""
}

func (r *Row) words() string {
	switch r.kind {
	case rowCode:
		return r.code
	case rowChan:
		return "chan " + r.ch.name() + " " + r.ch.flow()
	case rowLoop:
		return r.loop.Head + " " + r.loop.Say
	case rowStep:
		return r.step.C + " " + r.step.T
	case rowProgram:
		return r.item.Cmd + " " + r.item.P
	}
	return ""
}

type set map[string]bool

type node struct {
	step  *Step
	enter string
	loop  *Loop
	fn    *Step
	n     int
	items []*node
}

type rowsBuilder struct {
	on, shut, open set
	rows           []*Row
}

// buildRows lists the visible lines, one per call, indented by call depth. An open step shows its
// code, with each nested call under the line that makes it. It follows lines() in tree.jsx.
func buildRows(p *Path, on, shut, open set) []*Row {
	b := &rowsBuilder{on: on, shut: shut, open: open}
	for n, it := range p.Items {
		if it.B != "" {
			if on[it.B] {
				b.rows = append(b.rows, &Row{kind: rowWire, id: "w" + strconv.Itoa(n), item: it})
			}
			continue
		}
		var kids []*node
		for _, s := range it.Steps {
			kids = append(kids, b.kept(s, "")...)
		}
		if len(kids) == 0 {
			continue
		}
		id := "p" + strconv.Itoa(n)
		b.rows = append(b.rows, &Row{kind: rowProgram, id: id, item: it, kids: len(kids), closed: shut[id]})
		if !shut[id] {
			for _, k := range kids {
				b.add(k, 1, []string{id})
			}
		}
	}
	return b.rows
}

// kept is the step, or the steps below it when its kind is hidden.
func (b *rowsBuilder) kept(s *Step, from string) []*node {
	if !b.on[s.K] {
		return b.forms(s)
	}
	n := &node{step: s}
	if b.on["api"] && from != "" && path.Dir(from) != path.Dir(s.F) {
		n.enter = path.Base(path.Dir(s.F))
	}
	return []*node{n}
}

// forms is the steps a function reaches, with those inside a loop grouped under it.
func (b *rowsBuilder) forms(s *Step) []*node {
	out := &node{}
	for _, c := range s.Kids {
		ks := b.kept(c, s.F)
		if len(ks) == 0 {
			continue
		}
		to := out
		if b.on["loop"] && c.On != nil {
			for n, l := range s.Loops {
				if *c.On < l.At || *c.On > l.End {
					continue
				}
				i := slices.IndexFunc(to.items, func(x *node) bool { return x.loop == l })
				if i < 0 {
					i = len(to.items)
					to.items = append(to.items, &node{loop: l, fn: s, n: n})
				}
				to = to.items[i]
			}
		}
		to.items = append(to.items, ks...)
	}
	return out.items
}

func countLoops(l []*node) (n int) {
	for _, k := range l {
		if k.loop != nil {
			n += 1 + countLoops(k.items)
		}
	}
	return n
}

func (b *rowsBuilder) add(k *node, d int, trail []string) {
	if k.loop != nil {
		id := k.fn.key() + "~" + strconv.Itoa(k.n)
		b.rows = append(b.rows, &Row{kind: rowLoop, id: id, depth: d, trail: trail, kids: len(k.items), closed: b.shut[id], step: k.fn, loop: k.loop})
		if !b.shut[id] {
			for _, x := range k.items {
				b.add(x, d+1, append(slices.Clone(trail), id))
			}
		}
		return
	}
	s, id, kids := k.step, k.step.key(), b.forms(k.step)
	r := &Row{kind: rowStep, id: id, depth: d, trail: trail, kids: len(kids), closed: b.shut[id], step: s, enter: k.enter}
	if b.on["loop"] {
		r.more = len(s.Loops) - countLoops(kids)
	}
	b.rows = append(b.rows, r)
	if r.closed {
		return
	}
	sub := append(slices.Clone(trail), id)
	pipe := func(c *Chan, d int) {
		b.rows = append(b.rows, &Row{kind: rowChan, id: id + "^" + c.Where, depth: d, trail: sub, step: s, ch: c})
	}
	var chans []*Chan
	if b.on["chan"] {
		chans = s.Chans
	}
	if !b.open[id] {
		for _, c := range chans {
			pipe(c, d+1)
		}
		for _, x := range kids {
			b.add(x, d+1, sub)
		}
		return
	}
	at, rest := map[int][]*node{}, []*node(nil)
	for _, c := range s.Kids {
		if c.On != nil && *c.On >= 0 {
			at[*c.On] = append(at[*c.On], b.kept(c, s.F)...)
		} else {
			rest = append(rest, b.kept(c, s.F)...)
		}
	}
	for i, l := range strings.Split(s.Src, "\n") {
		r := &Row{kind: rowCode, id: id + "#" + strconv.Itoa(i), depth: d + 1, trail: sub, step: s, code: l, at: i}
		for _, c := range s.Kids {
			if c.On != nil && *c.On == i {
				r.under = append(r.under, c)
			}
		}
		if b.on["loop"] {
			for _, l := range s.Loops {
				r.top = r.top || i == l.At
				r.inLp = r.inLp || (i >= l.At && i <= l.End)
			}
		}
		b.rows = append(b.rows, r)
		for _, c := range chans {
			if c.At != nil && *c.At == i {
				pipe(c, d+2)
			}
		}
		for _, x := range at[i] {
			b.add(x, d+2, sub)
		}
	}
	for _, c := range chans {
		if c.At == nil {
			pipe(c, d+1)
		}
	}
	for _, x := range rest {
		b.add(x, d+1, sub)
	}
}

// tone says how a highlight marks the row: "self" for a match, "via" for what leads to one.
func (r *Row) tone(hot string) string {
	switch r.kind {
	case rowStep:
		return r.step.Hl[hot]
	case rowLoop:
		return r.loop.Hl[hot]
	case rowChan:
		if hot == "blocking" && r.ch.Full == "waits" {
			return "via"
		}
	case rowCode:
		for _, c := range r.under {
			if c.Hl[hot] != "" && (hot == "handoffs" || c.L != "handoff") {
				return "via"
			}
		}
	}
	return ""
}

func counts(p *Path, on set) map[string]int {
	c := map[string]int{}
	var walk func([]*Step)
	walk = func(l []*Step) {
		for _, s := range l {
			for _, k := range []string{"blocking", "writes", "handoffs"} {
				if on[s.K] && s.Hl[k] == "self" {
					c[k]++
				}
			}
			walk(s.Kids)
		}
	}
	for _, it := range p.Items {
		walk(it.Steps)
	}
	return c
}
