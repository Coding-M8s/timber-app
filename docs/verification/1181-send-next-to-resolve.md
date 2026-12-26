# Rebase conflicts: Send to agent next to Resolve with Timber (issue 1181)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0 and Timber 0.5.7:

- `bun run test tests/rebase-dialog.test.tsx tests/rebase-dialog-parts.test.ts
  tests/rebase-send.test.tsx tests/rebase-result.test.tsx
  tests/mock-rebase.test.ts tests/rebase-conflicts-settings.test.tsx`:
  113 pass, 0 fail.
- `bun run test tests/rebase-dialog-browser.test.ts
  tests/rebase-conflicts-settings-browser.test.ts
  tests/phone-conflicts-browser.test.ts`: 16 pass, 0 fail. In a real browser
  over the mock engine: both buttons sit on one line; Send opens the Send
  dialog with the note, and Cancel gives both buttons and the note back;
  Resolve starts Timber's session; a note of 4001 characters is kept, turns
  off only Resolve, and Send still opens.
- `bun run test tests/screens-settings-browser.test.ts`, after
  `bun run fetch:chrome`: 20 pass, 0 fail, no picture changed.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
- `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.

The view with no handoff, and with no coding assistant, was rendered to markup
before and after the change. It is identical but for a `div` around the button.

Looked at in screenshots of the mock app with a handoff, at 1280 by 960 and
480 by 900, and with a note over the limit: both commands, both buttons, and
the reason under them show in full.

The issue gives Timber's note limit as 500 characters. Timber's
`src/commands/rebase.ts` refuses more than 4000, which is what the app already
used, so it stays 4000.

After the rebase onto `c8c80882`, the first two test runs, the typecheck, and
both fallow checks were run again and passed. Also then:

- `bun run test:webkit tests/rebase-dialog-browser.test.ts`: 8 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: 10 pass, 1 fail. The
  Rebase form, which this change does not touch, differs from its kept picture
  by 31 pixels. The same test on `origin/main` without this change fails by the
  same 31 pixels on this machine, so the picture was left as it is.

The view with no handoff was not looked at in a browser: the browser page's
sample has no such repository, so it rests on the markup comparison.

Not tried: the desktop build, a real Timber resolving or a real agent getting
the conflicts, macOS, Windows, and the full suite.
