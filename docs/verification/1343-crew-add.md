# Any session can ask to add an issue with `timber crew add` (issue 1343)

Run on Linux x64 with Bun 1.4.5 and the installed Timber 0.5.8:

- `bun run typecheck`: no errors.
- `bun run test tests/crew.test.ts tests/crew-plan-runner.test.ts
  tests/crew-plan.test.tsx`: 190 pass, 3 skip, 0 fail.
- `bun run test tests/engine-contract`: 232 pass, 1 skip, 0 fail. The new case
  asks, approves, and reads the reply on the window's, a phone's, and the mock
  engine.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run check:audit` (the related tests, 470 files, and the audit scored with
  their coverage): 9434 pass, 0 fail, exit 0.

Not tried: the `timber crew add` command itself against the app, since it is not
in Timber 0.5.8 (the contract suite writes the request file as Timber's
docs/ide-contract.md says), the built desktop app, Windows, macOS, a real
phone, and the full suite.

After rebasing onto main with "Open links, folders, and the editor in the
installed Windows app", which had no conflicts:

- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
