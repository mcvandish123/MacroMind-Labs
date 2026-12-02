# Contributing

## Workflow
1. Never push to `main`. Create a branch: `feature/<name>` or `fix/<name>`.
2. Push your branch and open a pull request into `main`.
3. The code owner reviews it. Fix any requested changes and push again.
4. **Only the code owner merges**, using "Squash and merge".
   Authors do not merge their own pull requests, even after approval.

## Code owners
- @chosen-username (main approver)
- @backup-username (reviews the main approver's pull requests)

## Before opening a pull request
- The app runs locally.
- Tests pass: `uv run pytest` (backend), `npm test` (frontend).
- No GRID data, `.env` files or API keys in your changes.