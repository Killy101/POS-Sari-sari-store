# Agent Instructions & Guidelines

These instructions and rules must be checked before each prompt and followed for all tasks within this project.

## General Principles

- Generate concise, short solutions for new modules or code.
- Watch for over-engineering: oversized files needing refactor.
- Watch for weird syntax/style mismatching rest of codebase.
- Watch for obvious bugs.
- Prioritize concise, precise code and docs changes.
- No emojis or special characters in comments.
- Write activity-log in `/docs` to refer back if confused.
- Make to-do list, run major changes by user first.
- Review existing files before refactor or change.
- Markdown files use kebab naming (ex. `some-description-changes.md`).
- Don't auto-commit activity logs and docs.
- Comments: one-liner, one sentence.

## Code Quality

- Right data structures and algorithms for problem.
- Don't expose data needlessly (least privilege).
- No external libraries unless absolutely necessary.
- Use project dependency file for correct versions.
- Avoid redundancy unless improves usability.
- Read configuration from environment variables; never hardcode or copy values from `.env` files into source code, README files, documentation, or other public or tracked files.
- Use placeholders for configuration examples and never expose `.env` values in logs or command output.

## Version Control

- Do not commit or push unless the user explicitly requests that action.
- When a commit is explicitly requested, keep it focused and atomic with a clear message.

## AI Restrictions

- No customer personal data - names, contacts, account numbers, transactions (unless appropriate exemption).
