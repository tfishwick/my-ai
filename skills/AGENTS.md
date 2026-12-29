# Skills

Each folder is a Claude Code skill. The real files are here; `~/m/skills/<name>` (which is
`~/.claude/skills`) links to them, so an edit is live in every new session.

- **New skill:** make `skills/<name>/SKILL.md` here, then
  `ln -s ~/m/my-ai/skills/<name> ~/m/skills/<name>`, and add a row to both READMEs.
- **Paths inside a skill:** use `~/.claude/skills/<name>/…`, which works from any repo.
- **Plan first.** Agree what it does and what counts as a good result before writing it.
- **Rules a script can check go in the script**, not only in the instructions.
- **Test it on a throwaway repo** before calling it done, and say what was not tested.
- This repo is public. Anything about one repo or an employer goes in `~/.config/my-ai/`, or the whole skill in `~/m/skills`.
- No secrets, customer data or `node_modules`. Run output goes outside the repo (`~/.bug-bash/`, …).
- Ask before every commit and push.
