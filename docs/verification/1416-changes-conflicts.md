# Resolve merge and rebase conflicts in the Changes view (issue 1416)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Chrome:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit` (the audit against origin/main with coverage from the
  related tests): exit 0, related tests 8912 pass, 0 fail.
- `bun run test tests/changes-*browser.test.ts tests/phone-conflicts-browser.test.ts
  tests/phone-changes-browser.test.ts tests/discard-files-browser.test.ts
  tests/commit-box-browser.test.ts tests/dialog-*browser.test.ts
  tests/focus-return-browser.test.ts tests/rebase-dialog-browser.test.ts
  tests/screens-desktop-browser.test.ts tests/screens-phone-browser.test.ts
  tests/theme.test.ts tests/theme-*.test.ts tests/phone-appearance.test.ts
  tests/desktop-stylesheets.test.ts`: 238 pass, 0 fail.
- On a scratch repository, `git revert --abort` with a staged edit and a staged
  new file lost both, as the Abort dialog now says. tests/phone-conflicts.test.ts
  checks the same for a merge.
- Looked at screenshots of the Changes view on the mock engine: at 1000 pixels
  wide three buttons over a conflicted row's end covered its name, so they got
  their own line.
- The terminal, Resolve with Timber, and Send to agent choices are unchanged;
  tests/rebase-dialog-browser.test.ts, rebase-dialog.test.tsx, and
  rebase-send.test.tsx cover them.
- Not tried: the built desktop app, WebKit, macOS, Windows, the full suite.

After CI on the pull request: tests/stage-files-browser.test.ts still expected
Mark resolved alone on a conflicted row, and was updated.
`bun run test tests/stage-files-browser.test.ts
tests/screens-phone-browser.test.ts`: 8 pass, 0 fail. CI's one run of the
phone-terminal screen differed by 9 pixels; it passes here and the change does
not reach that screen.
