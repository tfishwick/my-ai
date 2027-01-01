package main

import (
	"fmt"
	"image/color"
	"regexp"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
)

type palette struct {
	bg, bar, ink, dim, faint, line, pick, onPick color.Color
	kind                                         map[string]color.Color
	stop                                         color.Color
}

func newPalette(bg color.Color, dark bool) palette {
	pick := lipgloss.LightDark(dark)
	c := func(l, d string) color.Color { return pick(lipgloss.Color(l), lipgloss.Color(d)) }
	p := palette{
		bg: bg, bar: c("#ebebee", "#26262b"), ink: c("#18181b", "#ededef"), dim: c("#62626b", "#a0a0a9"),
		faint: c("#a3a3ab", "#5b5b64"), line: c("#cfcfd6", "#3a3a41"),
		pick: c("#0a5cff", "#2459d6"), onPick: lipgloss.Color("#ffffff"), stop: c("#c62a22", "#ff8a80"),
		kind: map[string]color.Color{
			"fn": c("#85858f", "#8b8b95"), "api": c("#7a3fc4", "#b794f6"), "net": c("#0a5cff", "#6b9dff"),
			"db": c("#00804a", "#4cc38a"), "queue": c("#9a5b00", "#f0b35a"), "loop": c("#b0246f", "#f58ac0"),
			"chan": c("#0b7285", "#5ed0d8"),
		},
	}
	return p
}

func mix(a, b color.Color, t float64) color.Color {
	r1, g1, b1, _ := a.RGBA()
	r2, g2, b2, _ := b.RGBA()
	m := func(x, y uint32) uint8 { return uint8((float64(x)*(1-t) + float64(y)*t) / 257) }
	return color.RGBA{m(r1, r2), m(g1, g2), m(b1, b2), 255}
}

func (p *palette) hot(k string) color.Color {
	return map[string]color.Color{"blocking": p.stop, "writes": p.kind["queue"], "handoffs": p.kind["api"]}[k]
}

var glyphs = map[string]string{
	"call": "→", "callback": "↲", "handoff": "⇢", "api": "⇥", "net": "⇄", "db": "▤", "queue": "⋯", "loop": "↻", "chan": "═",
}

func glyph(k, l string) string {
	if k == "fn" {
		if l == "" {
			l = "call"
		}
		return glyphs[l]
	}
	return glyphs[k]
}

type seg struct {
	text   string
	fg     color.Color
	bold   bool
	italic bool
	strike bool
}

// clean drops control characters, so text from a source file cannot drive the terminal.
func clean(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 0x20 || (r >= 0x7f && r <= 0x9f) {
			return ' '
		}
		return r
	}, s)
}

// paintLine draws segments into exactly w cells. all, when set, replaces every segment's color.
func paintLine(w int, bg, all color.Color, segs []seg) string {
	var b strings.Builder
	left := w
	for _, s := range segs {
		if left <= 0 {
			break
		}
		t := clean(s.text)
		if n := ansi.StringWidth(t); n > left {
			t = ansi.Truncate(t, left, "…")
		}
		left -= ansi.StringWidth(t)
		st := lipgloss.NewStyle().Foreground(s.fg).Bold(s.bold).Italic(s.italic).Strikethrough(s.strike)
		if all != nil {
			st = st.Foreground(all)
		}
		if bg != nil {
			st = st.Background(bg)
		}
		b.WriteString(st.Render(t))
	}
	if left > 0 {
		st := lipgloss.NewStyle()
		if bg != nil {
			st = st.Background(bg)
		}
		b.WriteString(st.Render(strings.Repeat(" ", left)))
	}
	return b.String()
}

var word = regexp.MustCompile("(//.*$)|(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*'|`[^`]*`)|\\b(func|return|if|else|for|range|switch|case|default|select|go|defer|var|const|type|struct|chan|map|nil|true|false|import|export|private|this|new|void|undefined|break|continue)\\b")

func (p *palette) source(l string) []seg {
	var o []seg
	at := 0
	for _, m := range word.FindAllStringSubmatchIndex(l, -1) {
		c := p.kind["api"]
		if m[2] >= 0 {
			c = p.dim
		} else if m[4] >= 0 {
			c = p.kind["queue"]
		}
		o = append(o, seg{text: l[at:m[0]], fg: p.ink}, seg{text: l[m[0]:m[1]], fg: c})
		at = m[1]
	}
	return append(o, seg{text: l[at:], fg: p.ink})
}

func unique(l []string) []string {
	seen, o := set{}, []string(nil)
	for _, x := range l {
		if !seen[x] {
			seen[x] = true
			o = append(o, x)
		}
	}
	return o
}

// body is the row's text: glyph, code, what it does, then how it is reached and what it waits for.
func (p *palette) body(r *Row, mode string) []seg {
	var o []seg
	say := func(t string) {
		if t != "" {
			o = append(o, seg{text: "  " + t, fg: p.dim})
		}
	}
	names, words := mode != "words", mode != "names"
	switch r.kind {
	case rowWire:
		return []seg{{text: r.item.How, fg: p.kind[r.item.B], bold: true}, {text: "  " + r.item.What, fg: p.dim}}
	case rowProgram:
		if r.item.Cmd != "" && names {
			o = append(o, seg{text: "$ ", fg: p.kind["db"], bold: true}, seg{text: r.item.Cmd, fg: p.ink, bold: true})
			if words {
				t := r.item.P
				if r.item.By != "" {
					t += ", " + r.item.By
				}
				say(t)
			}
		} else {
			o = append(o, seg{text: r.item.P, fg: p.ink, bold: true})
			say(r.item.By)
		}
		say(r.item.Home)
	case rowCode:
		return p.source(r.code)
	case rowChan:
		c := r.ch
		o = append(o, seg{text: glyph("chan", "") + " chan " + c.name(), fg: p.kind["chan"]})
		size := c.size()
		if c.Type == "struct{}" {
			size += ", a signal"
		}
		say(size)
		say(c.flow())
		if f := c.full(); c.Full == "waits" {
			o = append(o, seg{text: "  " + f, fg: p.stop})
		} else {
			say(f)
		}
	case rowLoop:
		l := r.loop
		o = append(o, seg{text: glyph("loop", "") + " ", fg: p.kind["loop"]})
		if names {
			if l.Head == "for" && len(l.Waits) > 0 {
				o = append(o, seg{text: "for select ", fg: p.kind["loop"]}, seg{text: l.waitsFor(), fg: p.dim})
			} else {
				o = append(o, seg{text: l.Head, fg: p.kind["loop"]})
			}
		}
		if words {
			if l.Say != "" {
				say(l.Say)
			} else {
				say("Repeats")
			}
		}
		if len(l.Held) > 0 {
			o = append(o, seg{text: "  can be held up by " + strings.Join(unique(l.Held), ", "), fg: p.stop})
		}
	case rowStep:
		s := r.step
		o = append(o, seg{text: glyph(s.K, s.L) + " ", fg: p.kind[s.K]})
		if r.enter != "" {
			o = append(o, seg{text: r.enter + "/", fg: p.kind["api"]})
		}
		if names {
			o = append(o, seg{text: s.label(), fg: p.ink, strike: s.Missing})
		}
		if words {
			say(s.T)
		}
		if s.L != "call" && s.L != "" {
			o = append(o, seg{text: "  " + s.L, fg: p.dim, italic: true})
		}
		if r.more == 1 {
			o = append(o, seg{text: "  1 loop inside", fg: p.kind["loop"], italic: true})
		} else if r.more > 1 {
			o = append(o, seg{text: fmt.Sprintf("  %d loops inside", r.more), fg: p.kind["loop"], italic: true})
		}
		if s.W != "" {
			c := p.stop
			if strings.HasPrefix(s.W, "never") {
				c = p.dim
			}
			o = append(o, seg{text: "  " + s.W, fg: c})
		}
		if t := s.state(); t != "" {
			o = append(o, seg{text: "  " + t, fg: p.kind["db"], bold: true})
		}
	}
	return o
}

func (s *Step) state() string {
	switch {
	case s.Missing:
		return "gone"
	case s.IsNew:
		return "new"
	case s.Changed != nil && s.Changed != false:
		return "changed"
	}
	return ""
}

// row draws one line: marker, line number, fold, a guide for each level, then the text.
func (p *palette) row(r *Row, w int, mode, hot string, now bool) string {
	no, fold := "", " "
	if n := r.line(); n > 0 {
		no = fmt.Sprint(n)
	}
	if r.kids > 0 {
		fold = "▾"
		if r.closed {
			fold = "▸"
		}
	} else if r.top {
		fold = glyph("loop", "")
	}
	mark := " "
	if now {
		mark = "▌"
	}
	segs := []seg{{text: mark, fg: p.ink}, {text: fmt.Sprintf("%5s ", no), fg: p.dim}, {text: fold + " ", fg: p.dim}}
	if r.top {
		segs[2].fg = p.kind["loop"]
	}
	for i := range r.depth {
		g := seg{text: "│ ", fg: p.line}
		if i < len(r.trail) && strings.Contains(r.trail[i], "~") || r.inLp && i == r.depth-1 {
			g = seg{text: "┃ ", fg: p.kind["loop"]}
		}
		segs = append(segs, g)
	}
	segs = append(segs, p.body(r, mode)...)
	if now {
		for i := range segs {
			segs[i].bold = true
		}
		return paintLine(w, p.pick, p.onPick, segs)
	}
	if hot != "" && r.kind != rowProgram {
		switch r.tone(hot) {
		case "self":
			return paintLine(w, mix(p.bg, p.hot(hot), .26), nil, segs)
		case "via":
			return paintLine(w, mix(p.bg, p.hot(hot), .11), nil, segs)
		default:
			return paintLine(w, nil, p.faint, segs)
		}
	}
	return paintLine(w, nil, nil, segs)
}
