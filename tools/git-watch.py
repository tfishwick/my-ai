#!/usr/bin/env python3
"""Tiny live dashboard for a git checkout (no dependencies).

Made for a side pane while agents work: changed files with the last written on top,
the commits this branch adds to main (or the latest ones), and load and network rates.

    git-watch.py              # the checkout you are in
    git-watch.py ~/code/acme  # another checkout
    git-watch.py 5            # refresh every 5 seconds instead of every second
    git-watch.py --once       # print one snapshot and exit

Keys: j/k or arrows move · g/G top/bottom · PgUp/PgDn page · r check the pull request now · q quit
"""

from __future__ import annotations

import curses
import json
import os
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path.cwd()  # main() moves this to the top of the checkout

UNTRACKED_MAX_BYTES = 2 * 1024 * 1024  # do not count lines in untracked files above this
MAX_COMMITS = 200
NET_WINDOW_S = 10.0  # rates are an average over this long
NET_SAMPLE_S = 2.0  # read the counters at most this often
# GitHub is asked about the pull request after a branch switch, a push or the r key, and
# otherwise only this often. A merged or closed one is not asked about again.
PR_NONE_S, PR_OPEN_S = 120.0, 300.0
PR_TIMEOUT_S = 20.0
FLASH_S = 2.0  # the branch name blinks this long after a switch
FLASH_STEP_S = 0.2
METRICS_RIGHT = 150  # load and network stay left of this column on wide terminals
BRANCH_ICON, PR_ICON = "\ue0a0", "\uf407"  # need a Nerd Font
SPLIT_MIN_W = 72  # narrower than this, the commits column is hidden

# ── Data ─────────────────────────────────────────────────────────────────────


@dataclass
class File:
    code: str  # two status letters, "." for unchanged, "??" for untracked
    path: str
    mtime: float
    added: int | None = 0  # None: binary
    deleted: int | None = 0


@dataclass
class Commit:
    short: str
    when: float
    subject: str
    pushed: bool


@dataclass
class Snapshot:
    branch: str = "?"
    upstream: str = ""
    ahead: int = 0
    behind: int = 0
    stashes: int = 0
    pr: str = ""
    files: list[File] = field(default_factory=list)
    commits: list[Commit] = field(default_factory=list)
    commits_title: str = ""
    added: int = 0
    deleted: int = 0
    load: tuple[float, ...] = ()
    net: tuple[float, float] | None = None


def run(*cmd: str) -> str:
    # Without GIT_OPTIONAL_LOCKS=0, git status takes index.lock and can make an agent's
    # own git command fail.
    env = os.environ | {"GIT_OPTIONAL_LOCKS": "0"}
    try:
        r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, errors="replace", timeout=8)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return r.stdout if r.returncode == 0 else ""


def git(*args: str) -> str:
    return run("git", *args)


def read_status(s: Snapshot) -> None:
    """Branch, upstream, stashes and changed files, all from one git status."""
    out = git("status", "--porcelain=v2", "-z", "--branch", "--show-stash", "--no-renames", "--untracked-files=all")
    for line in out.split("\0"):
        kind, _, rest = line.partition(" ")
        if kind == "#":
            name, _, value = rest.partition(" ")
            if name == "branch.head":
                s.branch = value
            elif name == "branch.upstream":
                s.upstream = value
            elif name == "branch.ab":
                s.ahead, s.behind = (abs(int(n)) for n in value.split())
            elif name == "stash":
                s.stashes = int(value)
            continue
        if kind == "?":
            code, path = "??", rest
        elif kind in ("1", "u"):  # changed / unmerged: 7 or 9 fields before the path
            code, path = rest[:2], rest.split(" ", 7 if kind == "1" else 9)[-1]
        else:
            continue
        try:
            mtime = (ROOT / path).stat().st_mtime
        except OSError:
            mtime = 0.0
        s.files.append(File(code, path, mtime))
    s.files.sort(key=lambda f: f.mtime, reverse=True)


def count_lines(path: str) -> int | None:
    """Lines in an untracked file; None when it is binary, too large or unreadable."""
    try:
        p = ROOT / path
        if not p.is_file() or p.stat().st_size > UNTRACKED_MAX_BYTES:
            return None
        data = p.read_bytes()
    except OSError:
        return None
    return None if b"\0" in data[:8192] else len(data.splitlines())


def read_line_counts(s: Snapshot) -> None:
    """Lines added and removed against HEAD, per file and in total."""
    counts = {}
    for entry in git("diff", "--numstat", "-z", "--no-renames", "HEAD").split("\0"):
        if entry:
            a, d, path = entry.split("\t", 2)
            counts[path] = (None, None) if a == "-" else (int(a), int(d))
    for f in s.files:
        f.added, f.deleted = (count_lines(f.path), 0) if f.code == "??" else counts.get(f.path, (0, 0))
        s.added += f.added or 0
        s.deleted += f.deleted or 0


def read_commits(s: Snapshot) -> None:
    """Commits on HEAD that main does not have, or the latest ones when there are none."""

    def log(*args: str) -> list[Commit]:
        rows = [line.split("\x1f", 3) for line in git("log", "--format=%H%x1f%h%x1f%ct%x1f%s", *args).splitlines()]
        return [Commit(short, float(when), subject, sha not in unpushed) for sha, short, when, subject in rows]

    unpushed = set(git("rev-list", "@{upstream}..HEAD" if s.upstream else "HEAD", "--not", "--remotes").split())
    for base in ("main", "origin/main", "master", "origin/master"):
        if git("rev-parse", "--verify", "--quiet", base):
            s.commits = log(f"-{MAX_COMMITS}", f"{base}..HEAD")
            s.commits_title = f"ahead of {base}"
            break
    if not s.commits:
        s.commits, s.commits_title = log("-50"), "latest commits"


def net_counters() -> tuple[int, int] | None:
    """Total bytes in and out across all interfaces except loopback."""
    totals: dict[str, tuple[int, int]] = {}
    try:
        if sys.platform == "darwin":
            for line in run("/usr/sbin/netstat", "-ibn").splitlines():
                c = line.split()
                if len(c) >= 10 and c[2].startswith("<Link"):
                    # Interfaces without an address have one column fewer: count from the end.
                    totals[c[0]] = int(c[-5]), int(c[-2])
        else:
            for line in Path("/proc/net/dev").read_text().splitlines()[2:]:
                name, _, rest = line.partition(":")
                c = rest.split()
                totals[name.strip()] = int(c[0]), int(c[8])
    except (OSError, ValueError, IndexError):
        return None
    real = [v for name, v in totals.items() if not name.startswith("lo")]
    return (sum(v[0] for v in real), sum(v[1] for v in real)) if real else None


_net_samples: list[tuple[float, int, int]] = []


def net_rates() -> tuple[float, float] | None:
    """Bytes per second in and out; None until there are two samples."""
    now = time.monotonic()
    if not _net_samples or now - _net_samples[-1][0] >= NET_SAMPLE_S:
        if counters := net_counters():
            _net_samples.append((now, *counters))
    while len(_net_samples) > 2 and _net_samples[1][0] <= now - NET_WINDOW_S:
        _net_samples.pop(0)
    if len(_net_samples) < 2:
        return None
    (t0, in0, out0), (t1, in1, out1) = _net_samples[0], _net_samples[-1]
    return max(in1 - in0, 0) / (t1 - t0), max(out1 - out0, 0) / (t1 - t0)


@dataclass
class PullRequest:
    """The last answer from gh about one branch, and the lookup now running, if any."""

    branch: str = ""
    text: str = ""
    upstream: str = ""
    ahead: int = 0
    asked: float = 0.0
    due: bool = True  # ask as soon as no lookup is running
    lookup: subprocess.Popen | None = None


_pr = PullRequest()


def pull_request(s: Snapshot) -> str:
    """"#12 open  Its title" for the branch's pull request. Never waits: gh runs in the background."""
    global _pr
    now = time.monotonic()
    if s.branch != _pr.branch:
        stop_lookup()
        _pr = PullRequest(s.branch, upstream=s.upstream, ahead=s.ahead)
    if s.upstream != _pr.upstream or s.ahead < _pr.ahead:  # looks like a push
        _pr.due = True
    _pr.upstream, _pr.ahead = s.upstream, s.ahead
    done = _pr.text.partition("  ")[0].endswith(("merged", "closed"))
    if not done and now - _pr.asked > (PR_OPEN_S if _pr.text else PR_NONE_S):
        _pr.due = True
    if _pr.lookup:
        if _pr.lookup.poll() is None:
            if now - _pr.asked > PR_TIMEOUT_S:
                stop_lookup()
        else:
            out, _ = _pr.lookup.communicate()
            _pr.lookup = None
            try:
                pr = json.loads(out)
                state = "draft" if pr["isDraft"] and pr["state"] == "OPEN" else pr["state"].lower()
                _pr.text = f"#{pr['number']} {state}  {pr['title']}"
            except (ValueError, KeyError):
                _pr.text = ""  # no pull request, not GitHub, offline or not signed in
    elif _pr.due and s.branch not in ("?", "(detached)", "main", "master"):
        _pr.asked, _pr.due = now, False
        try:
            _pr.lookup = subprocess.Popen(
                ["gh", "pr", "view", "--json", "number,state,isDraft,title"],
                cwd=ROOT,
                env=os.environ | {"GH_PROMPT_DISABLED": "1"},
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
            )
        except OSError:
            pass  # gh is not installed
    return _pr.text


def stop_lookup() -> None:
    if _pr.lookup:
        _pr.lookup.kill()
        _pr.lookup.communicate()
        _pr.lookup = None


def snapshot() -> Snapshot:
    s = Snapshot()
    read_status(s)
    read_line_counts(s)
    read_commits(s)
    s.pr = pull_request(s)
    s.load = os.getloadavg()
    s.net = net_rates()
    return s


# ── Text ─────────────────────────────────────────────────────────────────────


def fmt_age(mtime: float) -> str:
    if not mtime:
        return "—"
    sec = max(int(time.time() - mtime), 0)
    for size, unit in ((86400, "d"), (3600, "h"), (60, "m")):
        if sec >= size:
            return f"{sec // size}{unit}"
    return f"{sec}s"


def fmt_rate(bps: float) -> str:
    for unit in "BKM":
        if bps < 1024:
            return f"{bps:6.1f}{unit}/s"
        bps /= 1024
    return f"{bps:6.1f}G/s"


def metrics(s: Snapshot) -> list[tuple[str, str, int]]:
    """(label, value, level) with level 0 normal, 1 busy, 2 hot. Values keep their width."""
    out = [(label, f"{v:5.2f}", (v >= 2) + (v >= 3)) for label, v in zip(("1m", "5m", "15m"), s.load)]
    for label, v in zip("↓↑", s.net or (None, None)):
        if v is None:
            out.append((label, f"{'—':>6}   ", 0))
        else:
            out.append((label, fmt_rate(v), (v >= 1024**2) + (v >= 5 * 1024**2)))
    return out


def metrics_width(columns: list[tuple[str, str, int]]) -> int:
    return sum(len(value) + 2 for _, value, _ in columns)


def branch_text(s: Snapshot) -> str:
    if not s.upstream:
        return s.branch
    text = f"{s.branch}  ↑{s.ahead} ↓{s.behind}"
    # Name the upstream only when it is not simply this branch on the remote.
    return text if s.upstream.partition("/")[2] == s.branch else f"{text}  {s.upstream}"


def summary_text(s: Snapshot) -> str:
    new = sum(f.code == "??" or "A" in f.code for f in s.files)
    gone = sum("D" in f.code and "A" not in f.code for f in s.files)
    counts = ((len(s.files) - new - gone, "modified"), (gone, "deleted"), (new, "added"))
    return "  ".join(f"{n} {label}" for n, label in counts if n) or "clean"


def stash_text(s: Snapshot) -> str:
    return f"{s.stashes} stash{'es' if s.stashes > 1 else ''}" if s.stashes else ""


def clip(text: str, width: int, keep_end: bool = False) -> str:
    if len(text) <= width:
        return text
    if width < 2:
        return ""
    return "…" + text[1 - width :] if keep_end else text[: width - 1] + "…"


def print_once() -> None:
    snapshot()
    time.sleep(NET_SAMPLE_S)  # a rate needs two samples, and gh needs time to answer
    s = snapshot()
    print(f"{ROOT.name}  {branch_text(s)}")
    if s.pr:
        print(s.pr)
    print("  ".join(f"{label} {value.strip()}" for label, value, _ in metrics(s)))
    print("  ".join(filter(None, (f"+{s.added:,} −{s.deleted:,}", summary_text(s), stash_text(s)))))
    for f in s.files:
        print(f"  {fmt_age(f.mtime):>4}  {f.code}  {f.path}")


# ── Screen ───────────────────────────────────────────────────────────────────


def init_colors() -> dict[str, int]:
    curses.use_default_colors()
    rich = curses.COLORS >= 256
    bar_bg = 236 if rich else curses.COLOR_BLACK
    pairs = {
        "mod": (curses.COLOR_YELLOW, -1),
        "staged": (curses.COLOR_GREEN, -1),
        "new": (curses.COLOR_MAGENTA, -1),
        "del": (curses.COLOR_RED, -1),
        "add": (114 if rich else curses.COLOR_GREEN, -1),
        "gone": (210 if rich else curses.COLOR_RED, -1),
        "fresh": (117 if rich else curses.COLOR_CYAN, -1),
        "hash": (109 if rich else curses.COLOR_CYAN, -1),
        # Pull request states, in GitHub's colours.
        "open": (71 if rich else curses.COLOR_GREEN, -1),
        "draft": (246 if rich else curses.COLOR_WHITE, -1),
        "merged": (141 if rich else curses.COLOR_MAGENTA, -1),
        "closed": (203 if rich else curses.COLOR_RED, -1),
        "bar": (245 if rich else curses.COLOR_WHITE, bar_bg),
        "bar_add": (114 if rich else curses.COLOR_GREEN, bar_bg),
        "bar_del": (203 if rich else curses.COLOR_RED, bar_bg),
    }
    for i, (fg, bg) in enumerate(pairs.values(), 1):
        curses.init_pair(i, fg, bg)
    return {name: curses.color_pair(i) for i, name in enumerate(pairs, 1)}


def put(win, y: int, x: int, text: str, attr: int = 0) -> int:
    """Write text, never past the edge, and return the column after it."""
    h, w = win.getmaxyx()
    room = w - x - 1  # the last column stays empty: writing the bottom-right cell fails
    if 0 <= y < h and x >= 0 and room > 0:
        win.addnstr(y, x, "".join(c if c.isprintable() or c in (BRANCH_ICON, PR_ICON) else "·" for c in text), room, attr)
    return x + len(text)


def file_attr(code: str, colors: dict[str, int]) -> int:
    if code == "??":
        name = "new"
    elif "D" in code:
        name = "del"
    else:
        name = "mod" if code[0] == "." else "staged"
    return colors[name]


def draw_file(win, y: int, right: int, f: File, colors: dict[str, int]) -> None:
    """One file: age, status, path with a dim folder, and its line counts at the right."""
    dim = curses.A_DIM
    age = time.time() - f.mtime
    x = put(win, y, 2, f"{fmt_age(f.mtime):>4}  ", colors["fresh"] | curses.A_BOLD if age < 30 else 0 if age < 600 else dim)
    x = put(win, y, x, f.code + "  ", file_attr(f.code, colors))
    if f.added is None:
        counts = [("bin", dim)]
    else:
        counts = [(f"+{f.added:,}", colors["add"])] if f.added else []
        counts += [(f"−{f.deleted:,}", colors["gone"])] if f.deleted else []
    counts_x = right - sum(len(text) + 1 for text, _ in counts)
    if counts_x - x < 16:
        counts, counts_x = [], right  # the name matters more
    folder, slash, name = clip(f.path, counts_x - x - 1, keep_end=True).rpartition("/")
    x = put(win, y, x, folder + slash, dim)
    put(win, y, x, name, colors["gone"] if "D" in f.code else 0)
    for text, attr in counts:
        counts_x = put(win, y, counts_x, text, attr) + 1


def draw_commit(win, y: int, x: int, c: Commit, colors: dict[str, int]) -> None:
    """One commit: an arrow when it is not pushed yet, hash, subject and age."""
    w = win.getmaxyx()[1]
    age = fmt_age(c.when)
    x = put(win, y, x, "  " if c.pushed else "↑ ", colors["mod"])
    x = put(win, y, x, c.short + "  ", colors["hash"])
    put(win, y, x, clip(c.subject, w - x - len(age) - 3), curses.A_DIM if c.pushed else 0)
    put(win, y, w - len(age) - 1, age, curses.A_DIM)


def draw(win, s: Snapshot, sel: int, top: int, colors: dict[str, int], flash: bool) -> int:
    """Draw everything; return the first file row shown, moved so sel is visible."""
    win.erase()
    h, w = win.getmaxyx()
    dim = curses.A_DIM

    # Rows 0 and 1: branch and pull request on the left; load and network on the right,
    # values under their labels. Network is left out when the branch needs the room.
    branch = f"{BRANCH_ICON} {branch_text(s)}"
    columns = metrics(s)
    edge = min(w, METRICS_RIGHT)
    if edge - metrics_width(columns) < min(len(branch), 40) + 3:
        columns = columns[:3]
    left_w = max(edge - metrics_width(columns), 0)
    if flash:
        put(win, 0, 0, f" {clip(branch, left_w - 3)} ", colors["fresh"] | curses.A_BOLD | curses.A_REVERSE)
    else:
        put(win, 0, 1, clip(branch, left_w - 3), curses.A_BOLD)
    if s.pr:
        status, _, title = s.pr.partition("  ")  # "#12 open", "Its title"
        x = put(win, 1, 1, clip(f"{PR_ICON} {status}", left_w - 3), colors.get(status.split()[-1], dim))
        put(win, 1, x + 2, clip(title, left_w - 4 - x), dim)
    x = left_w
    for label, value, level in columns:
        put(win, 0, x, label.center(len(value)), dim)
        attr = (dim, colors["mod"] | curses.A_BOLD, colors["del"] | curses.A_BOLD)[level]
        x = put(win, 1, x, value, attr) + 2

    # Row 2: totals.
    totals = [(summary_text(s), "bar")]
    if s.added or s.deleted:
        totals = [(f"+{s.added:,} ", "bar_add"), (f"−{s.deleted:,}", "bar_del"), ("  ·  ", "bar"), *totals]
    if s.stashes:
        totals.append((f"  ·  {stash_text(s)}", "bar"))
    put(win, 2, 0, " " * w, colors["bar"])
    x = 1
    for text, color in totals:
        x = put(win, 2, x, text, colors[color])

    # The rest: files, and this branch's commits when there is room.
    view = max(h - 3, 1)
    top = max(min(top, sel, len(s.files) - view), sel - view + 1, 0)
    files_w = max(w * 44 // 100, 29) if w >= SPLIT_MIN_W else w
    if not s.files:
        put(win, 3, 2, "(working tree clean)", dim)
    for i, f in enumerate(s.files[top : top + view]):
        put(win, 3 + i, 0, "▸" if top + i == sel else " ", dim)
        draw_file(win, 3 + i, files_w - 1, f, colors)
    if files_w < w:
        for y in range(3, h):
            put(win, y, files_w, "│", dim)
        title = f"{len(s.commits)} {s.commits_title}" if s.commits_title.startswith("ahead") else s.commits_title
        put(win, 3, files_w + 2, clip(title, w - files_w - 3), dim)
        for i, c in enumerate(s.commits[: view - 1]):
            draw_commit(win, 4 + i, files_w + 2, c, colors)
    win.refresh()
    return top


def tui(win, interval: float) -> None:
    curses.curs_set(0)
    colors = init_colors()
    s, taken = snapshot(), time.monotonic()
    sel = top = 0
    switched = -FLASH_S  # when the branch last changed
    while True:
        now = time.monotonic()
        flashing = now - switched < FLASH_S
        top = draw(win, s, sel, top, colors, flashing and int((now - switched) / FLASH_STEP_S) % 2 == 0)
        wait = max(taken + interval - now, 0)
        win.timeout(int((min(wait, FLASH_STEP_S) if flashing else wait) * 1000))
        key = win.getch()
        page = max(win.getmaxyx()[0] - 4, 1)
        if key in (ord("q"), ord("Q")):
            return
        if key in (ord("j"), curses.KEY_DOWN):
            sel += 1
        elif key in (ord("k"), curses.KEY_UP):
            sel -= 1
        elif key in (ord("g"), curses.KEY_HOME):
            sel = 0
        elif key in (ord("G"), curses.KEY_END):
            sel = len(s.files)
        elif key == ord("r"):
            _pr.due = True
        elif key == curses.KEY_NPAGE:
            sel += page
        elif key == curses.KEY_PPAGE:
            sel -= page
        sel = max(min(sel, len(s.files) - 1), 0)
        if time.monotonic() - taken >= interval:
            path = s.files[sel].path if s.files else None
            branch = s.branch
            s, taken = snapshot(), time.monotonic()
            if s.branch != branch and "?" not in (s.branch, branch):  # "?": git did not answer
                switched = taken
            # Stay on the same file when the order changes.
            sel = next((i for i, f in enumerate(s.files) if f.path == path), min(sel, max(len(s.files) - 1, 0)))


def main() -> None:
    global ROOT
    args = sys.argv[1:]
    if "-h" in args or "--help" in args:
        print(__doc__)
        return
    once = False
    interval = 1.0
    for arg in args:
        if arg == "--once":
            once = True
        elif arg.replace(".", "", 1).isdigit():
            interval = max(float(arg), 0.2)
        elif arg.startswith("-"):
            sys.exit("usage: git-watch.py [folder] [seconds] [--once]")
        else:
            ROOT = Path(arg).expanduser().resolve()
    if not ROOT.is_dir():
        sys.exit(f"git-watch: no such folder: {ROOT}")
    top = git("rev-parse", "--show-toplevel").rstrip("\n")
    if not top:
        sys.exit(f"git-watch: not a git checkout: {ROOT}")
    ROOT = Path(top)
    if once or not sys.stdout.isatty():
        print_once()
        stop_lookup()
        return
    try:
        curses.wrapper(tui, interval)
    except KeyboardInterrupt:
        pass
    finally:
        stop_lookup()


if __name__ == "__main__":
    main()
