#!/usr/bin/env bash
# Opens a cmux workspace for a ticket: Claude on the left with prompt.md, a shell on the right, both in the
# ticket's own git worktree. Run it inside the repository: handoff.sh <ticket>
set -euo pipefail

ticket=$(echo "${1:-}" | tr '[:lower:]' '[:upper:]')
[[ $ticket =~ ^[A-Z][A-Z0-9_]*-[0-9]+$ ]] || { echo "usage: handoff.sh <ticket id>" >&2; exit 1; }
branch=$(echo "$ticket" | tr '[:upper:]' '[:lower:]')
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cmux=$(command -v cmux || echo /Applications/cmux.app/Contents/Resources/bin/cmux)

# The main checkout, even when this runs inside another worktree.
repo=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
tree="$(dirname "$repo")/.worktrees/$(basename "$repo")/$branch"

if [ -d "$tree" ]; then
	echo "Reusing $tree"
elif git show-ref --verify --quiet "refs/heads/$branch"; then
	git worktree add "$tree" "$branch"
else
	base=HEAD
	if git remote get-url origin >/dev/null 2>&1; then
		git fetch --quiet origin
		base=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD || echo origin/main)
	fi
	git worktree add --no-track -b "$branch" "$tree" "$base"
fi

claude="claude --permission-mode plan -n $ticket \"\$(sed 's/{{ticket}}/$ticket/g' '$here/prompt.md')\""
layout=$(CLAUDE_CMD=$claude python3 -c '
import json, os
pane = lambda **s: {"pane": {"surfaces": [{"type": "terminal", **s}]}}
print(json.dumps({"direction": "horizontal", "split": 0.5, "children": [pane(command=os.environ["CLAUDE_CMD"]), pane()]}))')
"$cmux" new-workspace --name "$ticket" --cwd "$tree" --layout "$layout" --focus "${HANDOFF_FOCUS:-true}"
