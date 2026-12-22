# Settings, Agents: every group in one layout (issue 1182)

Linux 7.2.15 x86_64, Bun 1.4.5, Git 2.43.0, Google Chrome 151.0.7922.137.

## Commands

- `bun run test` with `tests/rebase-conflicts-settings-browser.test.ts`,
  `tests/rebase-conflicts-settings.test.tsx`, `tests/settings-group.test.tsx`,
  `tests/restart-prompt.test.tsx`, `tests/agents.test.tsx`,
  `tests/agent-skill-ui.test.tsx`, `tests/plan-limits.test.tsx`,
  `tests/status-hooks-ui.test.tsx`, `tests/repository-agents.test.tsx`,
  `tests/agent-sign-in.test.tsx`, `tests/agent-sign-in-login.test.tsx`,
  `tests/agent-row-pick.test.tsx`, `tests/generate-store.test.tsx`,
  `tests/generate-text-browser.test.ts`, `tests/agent-sign-in-browser.test.ts`,
  `tests/status-hook-dialog-browser.test.ts`,
  `tests/settings-search-browser.test.ts`,
  `tests/settings-timber-browser.test.ts`, `tests/dialog-window-browser.test.ts`,
  `tests/reviews-group.test.tsx`, `tests/button-look.test.ts`, and the five
  `tests/settings-buttons*browser.test.ts`: 397 pass, 0 fail, across 26 files.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  20 pass. Only `tests/screens/settings-agents.png` changed, so the other
  sections are drawn as before.
- After `SettingsSection` was split into smaller functions, `bun run test` with
  `tests/agent-sign-in-browser.test.ts`,
  `tests/rebase-conflicts-settings-browser.test.ts`,
  `tests/settings-group.test.tsx`, `tests/restart-prompt.test.tsx`,
  `tests/screens-settings-browser.test.ts`,
  `tests/settings-search-browser.test.ts`,
  `tests/generate-text-browser.test.ts`, `tests/agents.test.tsx`,
  `tests/rebase-conflicts-settings.test.tsx`, and
  `tests/webkit-tests.test.ts`: 121 pass, 0 fail, across 10 files.
- `bun run typecheck` and `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It lists three
  complex functions that were there before, and warnings about how complex
  the selectors in `SettingsSection.css` are.

## What the tests check

- Every group of Agents has the inset and width of "Sessions", and the groups
  under the agents' Save stand 28 pixels apart, in windows 1280 and 640 pixels
  wide. The rebase fieldsets have no border, their fields sit in panels, the
  two Agent reviews switches have a line between them, and no form is in
  another.
- The agents' Save is at the bottom of the panel over what it saves, and at
  rest above the other groups once scrolled past.
- An Agent reviews switch saves alone, and leaves an unsaved agents' choice.
  Focus in a rebase field stays there when the agents' save ends.
- A failed read keeps the group's place and takes the link's focus, and Read
  again draws the group once the file is repaired.
- Run in the Sign in dialog does not save an unsaved choice of the section. It
  did before this change: with the dialog put back inside the agents' form,
  this test fails, and so does the focus check with the old focus rule.

## By hand

Looked at the kept screenshot of the section, 1280 by 800 in the dark theme,
and compared it with the approved mock.

## Not tried

- The desktop build, a real Timber, WebKit, Windows, macOS, and the full suite.
