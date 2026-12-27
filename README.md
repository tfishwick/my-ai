# agent-skills

Personal AI setup: skills for every Claude Code session, and the tools they use.

- `skills/`: account-wide Claude Code skills. `~/.claude/skills` is a link to this folder, so a skill
  added here is live in every session at once. One folder per skill, with a `SKILL.md` inside. Add
  `disable-model-invocation: true` to a skill's front matter to run it only when typed as `/name`.
- `tools/`: Bun workspace of apps (Next.js, TUIs, CLIs), one folder per tool with its own
  `package.json` and a short `README.md`. Run one with `bun run --filter <name> dev`.

Agent-specific skills live in each agent's own folder (`<agent>/.claude/skills`), and project skills
in their repo (`.claude/skills`); neither belongs here.

Setup on a new machine:

```sh
git clone git@github.com:tfishwick/agent-skills.git ~/t/agent-skills
ln -s ~/t/agent-skills/skills ~/.claude/skills
```
