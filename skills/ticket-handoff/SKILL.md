---
name: ticket-handoff
description: Hand a ticket (Linear or Jira) to a new Claude Code session in its own git worktree. Gives the starting prompt and one command that opens a cmux workspace with Claude on the left and a shell on the right. Works in any git repository.
argument-hint: <ticket>
disable-model-invocation: true
---

# Ticket handoff

Give the user what they need to start a new Claude session on a ticket. You don't work on the ticket
yourself: the new session reads it, checks that it's valid, and plans.

1. **Ticket.** Use the id in `$ARGUMENTS` (take it out of a link if that's what was given). If there is
   none, ask "Which ticket?" and stop until they answer. Never guess it from the branch or the conversation.
2. **Repository.** Run `git rev-parse --show-toplevel`. If this isn't a git repository, say so and stop. If the
   conversation makes it clear the ticket belongs to another repository, ask which one to use.
3. **Reply** with these, and nothing else:
   - The prompt: the text of [prompt.md](prompt.md) with `{{ticket}}` filled in, in a quote block.
   - The command, in a code block, with the repository's full path:

     ```sh
     cd <repository> && ~/.claude/skills/ticket-handoff/handoff.sh <TICKET>
     ```

   - One line: it makes (or reuses) the worktree and opens the workspace; say "run it" to have you run it.

Don't run the command until the user says so. If it fails, show its error; don't work around it.
