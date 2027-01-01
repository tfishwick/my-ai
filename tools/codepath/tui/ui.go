package main

import (
	"fmt"
	"image/color"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
)

const (
	minW, minH = 60, 16
	headH      = 4 // title, Show, Highlight, rule
)

var (
	shows  = []struct{ key, k, name string }{{"c", "fn", "Calls"}, {"b", "api", "Boundaries"}, {"n", "net", "Network"}, {"d", "db", "Database"}, {"u", "queue", "Queues"}, {"l", "loop", "Loops"}, {"h", "chan", "Channels"}}
	lights = []struct{ key, k, name, mark string }{{"b", "blocking", "Blocking", "‖"}, {"w", "writes", "Writes", "↥"}, {"o", "handoffs", "Handoffs", "⇢"}}
	modes  = []string{"both", "names", "words"}
	help   = [][2]string{
		{"j k", "down and up, or 5j for five lines"}, {"h l", "fold or go to the caller, unfold or go in"},
		{"gg G", "top and bottom, or 12G for row 12"}, {"ctrl+d ctrl+u", "half a page down or up"},
		{"{ }", "previous and next program"}, {"za zM zR", "switch one fold, close all, open all"},
		{"enter", "show or hide the code; on a code line, edit it"}, {"e", "open the line in your editor"},
		{"/ n N", "find, next, previous"}, {"f", "choose which kinds of line show"},
		{"b w o", "highlight blocking calls, writes or handoffs"}, {"m", "names and words, names, or words"},
		{"y", "copy the command, code line or file and line"}, {"Y", "copy the step and the whole trace"},
		{"a", "ask Claude about this step"}, {"c", "read the whole conversation"},
		{"p P", "next and previous trace"}, {"q", "quit"},
	}
)

func everything() set {
	on := set{}
	for _, s := range shows {
		on[s.k] = true
	}
	return on
}

type (
	pickMsg struct {
		seq int
		key string
	}
	clearMsg  struct{ seq int }
	editedMsg struct{ err error }
)

type model struct {
	link  *link
	pal   palette
	w, h  int
	up    bool
	paths pathsMsg
	st    stateMsg
	err   string

	n              int // the trace shown
	on, shut, open set
	mode, hot      string
	rows           []*Row
	cur            string
	top            int // first display line in view

	server string   // the step the server last said is picked
	sent   []string // picks sent and not echoed yet
	seq    int

	pend     string
	overlay  string // "", "help", "chat", "filter"
	scroll   int
	ask, fnd textinput.Model
	term     string
	note     string
	noteSeq  int
}

func newModel(l *link) *model {
	m := &model{link: l, on: everything(), shut: set{}, open: set{}, mode: "both"}
	m.ask, m.fnd = textinput.New(), textinput.New()
	m.ask.CharLimit, m.fnd.CharLimit = 4000, 200
	m.ask.Prompt, m.fnd.Prompt = "", ""
	m.setPalette(lipgloss.Color("#111113"), true)
	return m
}

func (m *model) setPalette(bg color.Color, dark bool) {
	m.pal = newPalette(bg, dark)
}

func (m *model) Init() tea.Cmd { return tea.RequestBackgroundColor }

func (m *model) path() *Path {
	if m.n < len(m.paths.Paths) {
		return m.paths.Paths[m.n]
	}
	return nil
}

func (m *model) rebuild() {
	if p := m.path(); p != nil {
		m.rows = buildRows(p, m.on, m.shut, m.open)
	}
}

// index is the current row, or the closest one still visible.
func (m *model) index() int {
	find := func(id string) int {
		return slices.IndexFunc(m.rows, func(r *Row) bool { return r.id == id && r.kind != rowWire })
	}
	if i := find(m.cur); i >= 0 {
		return i
	}
	for _, sep := range []string{"#", "^", "~"} {
		if id, _, ok := strings.Cut(m.cur, sep); ok {
			if i := find(id); i >= 0 {
				return i
			}
		}
	}
	return max(0, slices.IndexFunc(m.rows, func(r *Row) bool { return r.kind != rowWire }))
}

func (m *model) now() *Row {
	if i := m.index(); i < len(m.rows) {
		return m.rows[i]
	}
	return nil
}

// layout maps display lines to rows. A blank line, -1, goes before each wire and each program
// that has no wire above it.
func (m *model) layout() []int {
	var o []int
	for i, r := range m.rows {
		if i > 0 && (r.kind == rowWire || r.kind == rowProgram && m.rows[i-1].kind != rowWire) {
			o = append(o, -1)
		}
		o = append(o, i)
	}
	return o
}

func (m *model) reply() []string {
	if len(m.st.Chat) == 0 {
		return nil
	}
	c := m.st.Chat[len(m.st.Chat)-1]
	lines := m.wrapChat(c.From, c.Text)
	if limit := max(1, m.h/6); len(lines) > limit {
		lines = lines[:limit]
		lines[limit-1] = paintLine(m.w, nil, nil, []seg{{text: "        … press c to read it all", fg: m.pal.dim}})
	}
	return lines
}

func (m *model) wrapChat(from, text string) []string {
	who := "Claude"
	if from == "you" {
		who = "You"
	}
	var o []string
	for para := range strings.SplitSeq(text, "\n") {
		for l := range strings.SplitSeq(ansi.Wrap(clean(para), max(10, m.w-10), ""), "\n") {
			o = append(o, paintLine(m.w, nil, nil, []seg{{text: fmt.Sprintf(" %-7s", who), fg: m.pal.dim}, {text: l, fg: m.pal.ink}}))
			who = ""
		}
	}
	return o
}

// bodyH is the height left for rows: the detail takes 3 lines, the message box and keys 1 each,
// and rules 2.
func (m *model) bodyH() int {
	h := m.h - headH - 3 - 2 - 2
	if r := len(m.reply()); r > 0 {
		h -= r + 1
	}
	return max(1, h)
}

func (m *model) reveal() {
	lay, h := m.layout(), m.bodyH()
	at := slices.Index(lay, m.index())
	pad := min(2, (h-1)/2)
	if at < m.top+pad {
		m.top = at - pad
	}
	if at > m.top+h-1-pad {
		m.top = at - h + 1 + pad
	}
	m.clampTop(len(lay), h)
}

func (m *model) clampTop(n, h int) { m.top = max(0, min(m.top, n-h)) }

// goTo moves to a row. The server hears about it once the cursor rests, so holding j is one pick.
func (m *model) goTo(i int) tea.Cmd {
	if len(m.rows) == 0 {
		return nil
	}
	i = max(0, min(i, len(m.rows)-1))
	if m.rows[i].kind == rowWire {
		if i+1 < len(m.rows) {
			i++
		} else {
			i--
		}
	}
	m.cur = m.rows[i].id
	m.reveal()
	r := m.rows[i]
	m.seq++
	if r.step == nil || r.step.key() == m.server && len(m.sent) == 0 {
		return nil
	}
	msg := pickMsg{m.seq, r.step.key()}
	return tea.Tick(120*time.Millisecond, func(time.Time) tea.Msg { return msg })
}

// move steps over wires, which cannot be picked.
func (m *model) move(d int) tea.Cmd {
	i, dir := m.index(), 1
	if d < 0 {
		dir, d = -1, -d
	}
	for ; d > 0; d-- {
		j := i + dir
		for j >= 0 && j < len(m.rows) && m.rows[j].kind == rowWire {
			j += dir
		}
		if j < 0 || j >= len(m.rows) {
			break
		}
		i = j
	}
	return m.goTo(i)
}

// follow shows a step picked in the browser, opening the folds above it.
func (m *model) follow(key string) {
	for _, r := range buildRows(m.path(), m.on, set{}, m.open) {
		if r.id == key {
			for _, id := range r.trail {
				delete(m.shut, id)
			}
			m.cur = key
			m.rebuild()
			m.reveal()
			return
		}
	}
}

func (m *model) say(t string) tea.Cmd {
	m.note = t
	m.noteSeq++
	msg := clearMsg{m.noteSeq}
	return tea.Tick(3*time.Second, func(time.Time) tea.Msg { return msg })
}

func (m *model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.w, m.h = msg.Width, msg.Height
		m.ask.SetWidth(max(10, m.w-14))
		m.fnd.SetWidth(max(10, m.w-14))
		m.reveal()
	case tea.BackgroundColorMsg:
		m.setPalette(msg.Color, msg.IsDark())
	case linkMsg:
		m.up = msg.up
		if !msg.up {
			m.sent = nil
		}
	case badMsg:
		m.err = msg.err.Error()
	case pathsMsg:
		first := m.path() == nil
		m.paths, m.err = msg, ""
		m.n = min(m.n, max(0, len(msg.Paths)-1))
		m.rebuild()
		if first && m.server != "" && m.path() != nil {
			m.follow(m.server)
		}
		m.reveal()
	case stateMsg:
		m.st = msg
		if i := slices.Index(m.sent, msg.Selected); i >= 0 {
			m.sent = m.sent[i+1:]
		} else if msg.Selected != m.server && len(m.sent) == 0 && m.path() != nil {
			m.follow(msg.Selected)
		}
		m.server = msg.Selected
		m.reveal()
	case copiedMsg:
		if !msg.OK {
			return m, m.say("Could not copy")
		}
		return m, m.say("Copied " + msg.ID)
	case sentMsg:
		m.ask.Reset()
		if msg.Direct {
			return m, m.say("Sent to Claude, with this step and the whole trace")
		}
		return m, m.say("Kept until Claude is back")
	case pickMsg:
		if msg.seq == m.seq && msg.key != m.server {
			m.sent = append(m.sent, msg.key)
			return m, m.link.write(map[string]any{"type": "select", "key": msg.key})
		}
	case clearMsg:
		if msg.seq == m.noteSeq {
			m.note = ""
		}
	case editedMsg:
		if msg.err != nil {
			return m, m.say("The editor stopped: " + msg.err.Error())
		}
	case tea.MouseWheelMsg:
		d := 3
		if msg.Button == tea.MouseWheelUp {
			d = -3
		}
		if m.overlay != "" {
			m.scroll = max(0, m.scroll+d)
		} else {
			m.top += d
			m.clampTop(len(m.layout()), m.bodyH())
		}
	case tea.MouseClickMsg:
		return m, m.click(msg)
	case tea.PasteMsg:
		return m, m.typed(msg)
	case tea.KeyPressMsg:
		return m, m.key(msg)
	default:
		return m, m.typed(msg)
	}
	return m, nil
}

func (m *model) typed(msg tea.Msg) (cmd tea.Cmd) {
	if m.ask.Focused() {
		m.ask, cmd = m.ask.Update(msg)
	} else if m.fnd.Focused() {
		m.fnd, cmd = m.fnd.Update(msg)
	}
	return cmd
}

func (m *model) click(msg tea.MouseClickMsg) tea.Cmd {
	lay := m.layout()
	y := msg.Y - headH
	if msg.Button != tea.MouseLeft || m.overlay == "help" || m.overlay == "chat" || y < 0 || y >= m.bodyH() || m.top+y >= len(lay) || lay[m.top+y] < 0 {
		return nil
	}
	i := lay[m.top+y]
	cmd := m.goTo(i)
	if r := m.now(); r != nil && msg.X >= 7 && msg.X <= 8 && r.kids > 0 {
		m.fold(r)
	}
	return cmd
}

func flip(s set, id string) {
	if s[id] {
		delete(s, id)
	} else {
		s[id] = true
	}
}

func (m *model) fold(r *Row) {
	if r.kids > 0 {
		flip(m.shut, r.id)
	}
	m.rebuild()
	m.reveal()
}

func (m *model) parent(r *Row) tea.Cmd {
	if len(r.trail) == 0 {
		return nil
	}
	id := r.trail[len(r.trail)-1]
	if i := slices.IndexFunc(m.rows, func(x *Row) bool { return x.id == id }); i >= 0 {
		return m.goTo(i)
	}
	return nil
}

func (m *model) seek(dir int) tea.Cmd {
	if m.term == "" || m.path() == nil {
		return nil
	}
	all := buildRows(m.path(), m.on, set{}, m.open)
	r := m.now()
	at := slices.IndexFunc(all, func(x *Row) bool { return r != nil && x.id == r.id })
	fold := m.term == strings.ToLower(m.term)
	for k := 1; k <= len(all); k++ {
		x := all[((at+dir*k)%len(all)+len(all))%len(all)]
		w := x.words()
		if fold {
			w = strings.ToLower(w)
		}
		if strings.Contains(w, m.term) {
			for _, id := range x.trail {
				delete(m.shut, id)
			}
			m.rebuild()
			return m.goTo(slices.IndexFunc(m.rows, func(y *Row) bool { return y.id == x.id }))
		}
	}
	return m.say("No match for “" + m.term + "”")
}

// edit opens the row's line in $VISUAL or $EDITOR. The server sees the save and updates the trace.
func (m *model) edit(r *Row) tea.Cmd {
	if r == nil || r.step == nil {
		return m.say("Pick a step to edit it")
	}
	file, line := r.step.F, r.line()
	if r.kind == rowChan {
		f, n, _ := strings.Cut(r.ch.Where, ":")
		file = f
		line, _ = strconv.Atoi(n)
	}
	root, home := "", "this code"
	for _, it := range m.path().Items {
		if len(r.trail) > 0 && slices.ContainsFunc(m.rows, func(x *Row) bool { return x.id == r.trail[0] && x.item == it }) {
			root, home = m.paths.Repos[it.Repo], it.Home
		}
	}
	if root == "" {
		return m.say("The server did not say where " + home + " is")
	}
	ed := os.Getenv("VISUAL")
	if ed == "" {
		ed = os.Getenv("EDITOR")
	}
	if strings.TrimSpace(ed) == "" {
		ed = "vi"
	}
	args := strings.Fields(ed)
	full := filepath.Join(root, file)
	switch filepath.Base(args[0]) {
	case "zed", "subl", "hx":
		args = append(args, fmt.Sprintf("%s:%d", full, line))
	case "code", "cursor":
		args = append(args, "-g", fmt.Sprintf("%s:%d", full, line))
	default:
		args = append(args, "+"+strconv.Itoa(max(1, line)), full)
	}
	c := exec.Command(args[0], args[1:]...)
	c.Dir = root
	return tea.ExecProcess(c, func(err error) tea.Msg { return editedMsg{err} })
}

func (m *model) copyRow(r *Row) tea.Cmd {
	if r == nil {
		return nil
	}
	t := r.where()
	switch r.kind {
	case rowProgram:
		t = r.item.Cmd
	case rowCode:
		t = strings.TrimSpace(r.code)
	}
	if t == "" {
		return m.say("Nothing to copy here")
	}
	return m.link.write(map[string]any{"type": "copy", "text": t, "id": t})
}

// picked is the step and line that go with a copy or a message.
func (m *model) picked() (key any, at any) {
	if r := m.now(); r != nil && r.step != nil {
		key = r.step.key()
		if o := r.offset(); o != nil {
			at = *o
		}
	}
	return key, at
}

func (m *model) copyTrace() tea.Cmd {
	key, at := m.picked()
	id := "the step and the whole trace"
	if key == nil {
		id = "the whole trace"
	}
	return m.link.write(map[string]any{"type": "copy", "id": id, "ctx": map[string]any{"path": m.n, "key": key, "at": at}})
}

func (m *model) key(msg tea.KeyPressMsg) tea.Cmd {
	k := msg.String()
	if k == "ctrl+c" {
		return tea.Quit
	}
	switch {
	case m.ask.Focused():
		switch k {
		case "esc":
			m.ask.Blur()
		case "enter":
			if strings.TrimSpace(m.ask.Value()) == "" {
				return nil
			}
			if !m.up {
				return m.say("Not connected. Your message is still here")
			}
			key, at := m.picked()
			note := m.ask.Value()
			m.ask.Blur()
			return m.link.write(map[string]any{"type": "send", "note": note, "path": m.n, "key": key, "at": at})
		default:
			return m.typed(msg)
		}
		return nil
	case m.fnd.Focused():
		switch k {
		case "esc":
			m.fnd.Blur()
		case "enter":
			m.term = m.fnd.Value()
			m.fnd.Blur()
			return m.seek(1)
		default:
			return m.typed(msg)
		}
		return nil
	case m.overlay == "filter":
		for _, s := range shows {
			if k == s.key {
				flip(m.on, s.k)
				m.rebuild()
				m.reveal()
				return nil
			}
		}
		m.overlay = ""
		if k == "esc" || k == "f" || k == "enter" {
			return nil
		}
	case m.overlay != "":
		switch k {
		case "j", "down":
			m.scroll++
		case "k", "up":
			m.scroll = max(0, m.scroll-1)
		case "ctrl+d", "pgdown", "space":
			m.scroll += m.bodyH() / 2
		case "ctrl+u", "pgup":
			m.scroll = max(0, m.scroll-m.bodyH()/2)
		case "q", "esc", "?", "c", "enter":
			m.overlay = ""
		case "a":
			m.overlay = ""
			return m.ask.Focus()
		}
		return nil
	}
	return m.command(k)
}

func (m *model) command(k string) tea.Cmd {
	digits := strings.TrimRight(m.pend, "gz")
	prefix := m.pend[len(digits):]
	count, _ := strconv.Atoi(digits)
	n := max(1, count)
	if prefix == "" && len(k) == 1 && (k >= "1" && k <= "9" || k == "0" && digits != "") && len(digits) < 4 {
		m.pend += k
		return nil
	}
	if prefix == "" && (k == "g" || k == "z") {
		m.pend += k
		return nil
	}
	m.pend = ""
	r := m.now()
	switch prefix + k {
	case "q":
		return tea.Quit
	case "?":
		m.overlay, m.scroll = "help", 0
		return nil
	case "c":
		m.overlay, m.scroll = "chat", 1<<20
		return nil
	case "a":
		return m.ask.Focus()
	case "p", "P":
		if c := len(m.paths.Paths); c > 0 {
			d := 1
			if k == "P" {
				d = c - 1
			}
			m.n = (m.n + d) % c
			m.cur, m.top = "", 0
			m.rebuild()
		}
		return nil
	case "f":
		m.overlay = "filter"
		return nil
	case "m":
		m.mode = modes[(slices.Index(modes, m.mode)+1)%len(modes)]
		return nil
	case "Y":
		return m.copyTrace()
	}
	for _, l := range lights {
		if prefix+k == l.key {
			if m.hot == l.k {
				m.hot = ""
			} else {
				m.hot = l.k
			}
			return nil
		}
	}
	if r == nil {
		return nil
	}
	half := max(1, m.bodyH()/2)
	program := func(d int) tea.Cmd {
		for i := m.index() + d; i >= 0 && i < len(m.rows); i += d {
			if m.rows[i].kind == rowProgram {
				return m.goTo(i)
			}
		}
		return nil
	}
	switch prefix + k {
	case "j", "down":
		return m.move(n)
	case "k", "up":
		return m.move(-n)
	case "ctrl+d", "pgdown":
		return m.move(half)
	case "ctrl+u", "pgup":
		return m.move(-half)
	case "gg", "home":
		return m.goTo(n - 1)
	case "G", "end":
		if count > 0 {
			return m.goTo(count - 1)
		}
		return m.goTo(len(m.rows) - 1)
	case "}":
		return program(1)
	case "{":
		return program(-1)
	case "h", "left", "zc":
		if r.kids > 0 && !r.closed {
			m.fold(r)
			return nil
		}
		return m.parent(r)
	case "l", "right":
		if r.closed {
			m.fold(r)
			return nil
		}
		return m.move(1)
	case "za":
		m.fold(r)
	case "zo":
		if r.closed {
			m.fold(r)
		}
	case "zM":
		m.open = set{}
		if r.step != nil {
			m.cur = r.step.key()
		}
		for _, x := range buildRows(m.path(), m.on, set{}, m.open) {
			if x.kids > 0 && (x.kind == rowStep || x.kind == rowLoop) {
				m.shut[x.id] = true
			}
		}
		// Stay on the closest row that is still there.
		for _, x := range slices.Backward(r.trail) {
			if !slices.ContainsFunc(buildRows(m.path(), m.on, m.shut, m.open), func(y *Row) bool { return y.id == m.cur }) {
				m.cur = x
			}
		}
		m.rebuild()
		m.reveal()
	case "zR":
		m.shut = set{}
		m.rebuild()
		m.reveal()
	case "enter", "space":
		switch r.kind {
		case rowCode:
			return m.edit(r)
		case rowStep:
			flip(m.open, r.id)
			delete(m.shut, r.id)
			m.rebuild()
			m.reveal()
		default:
			m.fold(r)
		}
	case "e", "i":
		return m.edit(r)
	case "/":
		m.fnd.Reset()
		return m.fnd.Focus()
	case "n":
		return m.seek(1)
	case "N":
		return m.seek(-1)
	case "y":
		return m.copyRow(r)
	}
	return nil
}

func (m *model) rule() string {
	return paintLine(m.w, nil, nil, []seg{{text: strings.Repeat("─", m.w), fg: m.pal.line}})
}

func spread(w int, left, right []seg) []seg {
	n := 0
	for _, s := range append(slices.Clone(left), right...) {
		n += ansi.StringWidth(clean(s.text))
	}
	if n+1 > w {
		return left
	}
	return append(append(left, seg{text: strings.Repeat(" ", w-n)}), right...)
}

func (m *model) header() []string {
	p := &m.pal
	name, code := "codepath", ""
	if x := m.path(); x != nil {
		name = x.Name
	}
	if g := m.paths.Git; g != nil {
		code = g.Branch + " " + g.Commit
		if g.Dirty {
			code += ", uncommitted"
		}
	}
	trace := ""
	if c := len(m.paths.Paths); c > 1 {
		trace = fmt.Sprintf("  %d of %d", m.n+1, c)
	}
	show := []seg{{text: " Show       ", fg: p.dim}}
	for _, s := range shows {
		g, name := seg{text: glyph(s.k, "") + " ", fg: p.kind[s.k]}, seg{text: s.name, fg: p.ink}
		if !m.on[s.k] {
			g.fg, name.fg, name.strike = p.faint, p.faint, true
		}
		if m.overlay == "filter" {
			g = seg{text: s.key + " ", fg: p.kind["net"], bold: true}
		}
		show = append(show, g, name, seg{text: "   "})
	}
	high := []seg{{text: " Highlight  ", fg: p.dim}}
	c := map[string]int{}
	if x := m.path(); x != nil {
		c = counts(x, m.on)
	}
	for _, l := range lights {
		s := seg{text: fmt.Sprintf("%s %s %2d", l.mark, l.name, c[l.k]), fg: p.dim}
		if m.hot == l.k {
			s.fg, s.bold = p.hot(l.k), true
			s.text = "[" + s.text + "]"
		} else {
			s.text = " " + s.text + " "
		}
		high = append(high, s, seg{text: " "})
	}
	st, stc := m.status()
	return []string{
		paintLine(m.w, nil, nil, spread(m.w, []seg{{text: " " + name, fg: p.ink, bold: true}, {text: trace, fg: p.dim}}, []seg{{text: code + " ", fg: p.dim}})),
		paintLine(m.w, nil, nil, show), paintLine(m.w, nil, nil, spread(m.w, high, []seg{{text: st + " ", fg: stc}})), m.rule(),
	}
}

// detail says all of what the picked row says, so a row cut off by a narrow terminal can be read.
func (m *model) detail() []string {
	p, r := &m.pal, m.now()
	var a, b, c []seg
	if r != nil {
		a = append([]seg{{text: " "}}, p.body(r, "names")...)
		switch r.kind {
		case rowProgram:
			b = []seg{{text: " " + r.item.P, fg: p.ink}, {text: "  " + r.item.By, fg: p.dim}}
			c = []seg{{text: " " + r.item.Home, fg: p.dim}}
		case rowStep:
			a = []seg{{text: " " + glyph(r.step.K, r.step.L) + " ", fg: p.kind[r.step.K]}, {text: r.step.label(), fg: p.ink, bold: true}, {text: "  " + r.step.T, fg: p.ink}}
			if r.step.L != "call" {
				b = append(b, seg{text: " " + strings.TrimSuffix(r.step.L+", "+r.step.Via, ", ") + " ", fg: p.dim})
			}
			if r.step.W != "" {
				b = append(b, seg{text: " " + r.step.W, fg: p.stop})
			} else if len(r.step.Calls) > 0 {
				b = append(b, seg{text: " calls " + strings.Join(r.step.Calls, ", "), fg: p.dim})
			}
		case rowLoop:
			head := r.loop.Head
			if len(r.loop.Waits) > 0 {
				head += " select on " + strings.Join(r.loop.Waits, ", ")
			}
			a = []seg{{text: " " + glyph("loop", "") + " " + head, fg: p.kind["loop"], bold: true}, {text: "  " + r.loop.Say, fg: p.ink}}
			b = []seg{{text: " in " + r.step.label(), fg: p.dim}}
			if len(r.loop.Held) > 0 {
				b = append(b, seg{text: "  can be held up by " + strings.Join(unique(r.loop.Held), ", "), fg: p.stop})
			}
		case rowChan:
			a = []seg{{text: " " + glyph("chan", "") + " chan " + r.ch.name(), fg: p.kind["chan"], bold: true}, {text: "  " + r.ch.size() + " of " + r.ch.Type, fg: p.ink}, {text: "  " + r.ch.full(), fg: p.dim}}
			b = []seg{{text: " " + r.ch.flow(), fg: p.dim}}
		case rowCode:
			b = []seg{{text: " in " + r.step.label() + "  " + r.step.T, fg: p.dim}}
		}
		if w := r.where(); w != "" {
			c = []seg{{text: " " + w, fg: p.dim}}
		}
	}
	return []string{paintLine(m.w, nil, nil, a), paintLine(m.w, nil, nil, b), paintLine(m.w, nil, nil, c)}
}

func (m *model) status() (string, color.Color) {
	last := ""
	if n := len(m.st.Chat); n > 0 {
		last = m.st.Chat[n-1].From
	}
	switch {
	case !m.up:
		return "○ Not connected, trying again", m.pal.stop
	case m.st.Listening:
		return "● Claude is listening", m.pal.kind["db"]
	case last == "you" && m.st.Kept == 0:
		return "● Claude has your message", m.pal.kind["db"]
	}
	return "○ Claude is away, messages are kept", m.pal.dim
}

func (m *model) footer() []string {
	p := &m.pal
	o := []string{m.rule()}
	o = append(o, m.detail()...)
	if r := m.reply(); len(r) > 0 {
		o = append(append(o, m.rule()), r...)
	}
	o = append(o, m.rule())
	switch {
	case m.ask.Focused():
		o = append(o, m.input(" Ask  › ", m.ask))
	case m.fnd.Focused():
		o = append(o, m.input(" Find / ", m.fnd))
	case m.ask.Value() != "":
		o = append(o, paintLine(m.w, nil, nil, []seg{{text: " Ask  › ", fg: p.dim}, {text: m.ask.Value(), fg: p.dim}}))
	default:
		o = append(o, paintLine(m.w, nil, nil, []seg{{text: " Ask  › ", fg: p.dim}, {text: "press a to ask Claude, or say what to change", fg: p.faint}}))
	}
	keys := [][2]string{{"j/k", "move"}, {"h/l", "fold"}, {"enter", "code"}, {"e", "edit"}, {"/", "find"}, {"f", "show"}, {"Y", "copy"}, {"a", "ask"}, {"?", "keys"}, {"q", "quit"}}
	switch r := m.now(); {
	case m.ask.Focused():
		keys = [][2]string{{"enter", "send"}, {"esc", "back"}}
	case m.fnd.Focused():
		keys = [][2]string{{"enter", "find"}, {"esc", "back"}}
	case m.overlay == "filter":
		keys = [][2]string{{"letter", "show or hide"}, {"esc", "done"}}
	case m.overlay != "":
		keys = [][2]string{{"j/k", "scroll"}, {"esc", "back"}}
	case r != nil && r.kind == rowCode:
		keys[2] = [2]string{"enter", "edit"}
		keys = append(keys[:3], keys[4:]...)
	case r != nil && r.kind != rowStep:
		keys[2] = [2]string{"enter", "fold"}
	}
	var left []seg
	for _, k := range keys {
		left = append(left, seg{text: " " + k[0], fg: p.ink, bold: true}, seg{text: " " + k[1] + " ", fg: p.dim})
	}
	switch {
	case m.note != "":
		left = []seg{{text: " " + m.note, fg: p.kind["db"], bold: true}}
	case m.err != "":
		left = []seg{{text: " Could not read the server: " + m.err, fg: p.stop, bold: true}}
	case !m.up:
		st, c := m.status()
		left = []seg{{text: " " + st, fg: c, bold: true}, {text: "  q quit", fg: p.dim}}
	}
	return append(o, paintLine(m.w, nil, nil, left))
}

// input draws a text field after its label, in exactly the screen's width.
func (m *model) input(label string, f textinput.Model) string {
	v := lipgloss.NewStyle().Foreground(m.pal.kind["net"]).Bold(true).Render(label) + f.View()
	v = ansi.Truncate(v, m.w, "")
	return v + strings.Repeat(" ", max(0, m.w-ansi.StringWidth(v)))
}

func (m *model) screen() string {
	if m.w < minW || m.h < minH {
		o := make([]string, max(1, m.h))
		for i := range o {
			o[i] = strings.Repeat(" ", max(0, m.w))
		}
		o[len(o)/2] = paintLine(m.w, nil, nil, []seg{{text: fmt.Sprintf("Needs %d×%d, has %d×%d", minW, minH, m.w, m.h), fg: m.pal.ink}})
		return strings.Join(o, "\n")
	}
	h := m.bodyH()
	body := make([]string, 0, h)
	switch m.overlay {
	case "help", "chat":
		body = m.page(h)
	default:
		lay, now := m.layout(), m.now()
		for i := m.top; i < len(lay) && len(body) < h; i++ {
			if lay[i] < 0 {
				body = append(body, strings.Repeat(" ", m.w))
				continue
			}
			r := m.rows[lay[i]]
			body = append(body, m.pal.row(r, m.w, m.mode, m.hot, r == now))
		}
		if len(m.rows) == 0 {
			t := "Nothing in this trace matches. Press f to show more."
			if m.path() == nil {
				t = "Waiting for the codepath server at " + m.link.addr
			}
			body = append(body, paintLine(m.w, nil, nil, []seg{{text: " " + t, fg: m.pal.dim}}))
		}
	}
	for len(body) < h {
		body = append(body, strings.Repeat(" ", m.w))
	}
	return strings.Join(slices.Concat(m.header(), body, m.footer()), "\n")
}

func (m *model) page(h int) []string {
	var all []string
	if m.overlay == "help" {
		for _, x := range help {
			all = append(all, paintLine(m.w, nil, nil, []seg{{text: fmt.Sprintf("  %-15s", x[0]), fg: m.pal.ink, bold: true}, {text: x[1], fg: m.pal.dim}}))
		}
		all = append(all, strings.Repeat(" ", m.w))
		for _, x := range [][3]string{{"fn", "call", "direct call"}, {"fn", "callback", "callback, a function that was passed in"}, {"fn", "handoff", "handoff, through a queue, timer or wake-up"}, {"api", "", "boundary, into another package"}, {"net", "", "network"}, {"db", "", "database"}, {"queue", "", "queue"}, {"chan", "", "channel, where it is made"}, {"loop", "", "loop"}} {
			all = append(all, paintLine(m.w, nil, nil, []seg{{text: "  " + glyph(x[0], x[1]), fg: m.pal.kind[x[0]]}, {text: "              " + x[2], fg: m.pal.dim}}))
		}
	} else {
		for i, c := range m.st.Chat {
			if i > 0 {
				all = append(all, strings.Repeat(" ", m.w))
			}
			all = append(all, m.wrapChat(c.From, c.Text)...)
		}
		if len(all) == 0 {
			all = []string{paintLine(m.w, nil, nil, []seg{{text: " No messages yet. Press a to ask something.", fg: m.pal.dim}})}
		}
	}
	m.scroll = max(0, min(m.scroll, len(all)-h))
	return slices.Clone(all[m.scroll:min(len(all), m.scroll+h)])
}

func (m *model) View() tea.View {
	v := tea.NewView(m.screen())
	v.AltScreen, v.MouseMode, v.WindowTitle = true, tea.MouseModeCellMotion, "codepath"
	return v
}
