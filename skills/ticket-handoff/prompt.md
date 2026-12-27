You are picking up ticket {{ticket}}. For now, only research and plan: change no code and don't edit the ticket.

1. Read the whole ticket in this repository's tracker (Linear or Jira): description, acceptance criteria, comments, attachments and linked tickets. If you can't open it, stop and say so. Don't guess what it says.

2. Decide whether the ticket is valid. It is valid only if it has acceptance criteria, and they are clear enough to check when the work is done. If they are missing, vague, confusing or contradict each other, stop. Start your reply with "{{ticket}} is not valid", list exactly what is missing or unclear, quoting the ticket, and give the questions its author needs to answer. Don't write the criteria yourself, assume what was meant, or plan around the gap.

3. If it is valid, read this repository's instructions (CLAUDE.md and the like) and the code involved. Then give a plan that satisfies every acceptance criterion:
   - for each criterion: the change that satisfies it, and how you will prove that it does
   - the files you will change
   - risks, and anything you found that the ticket doesn't mention
   - what you are leaving out

Prefer the smallest change that meets the criteria. Then wait for approval before you start.
