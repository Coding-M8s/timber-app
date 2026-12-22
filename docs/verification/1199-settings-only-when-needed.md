# AGENTS.md: add a setting only when people need one (pull request 1199)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0:

- `bun run typecheck`: no errors, exit 0.
- `bun run check:fallow:quick`: no issues found, exit 0.
- `bunx --no-install fallow audit --base origin/main`: no issues in 1 changed file, exit 0.
- Not tried: the test suite. The change is guidance only, and no test or script reads `AGENTS.md`.
