# Do not save chops before the preferences are first read (issue 1585)

Run on Linux x64 with Bun 1.4.5, Chrome, and WebKitGTK (WebKitWebDriver) under xvfb:

- `bun run test tests/chops-unread-browser.test.ts tests/chop-undo.test.ts tests/chops-panel-edit.test.tsx tests/chops-section.test.tsx tests/chop-sounds.test.tsx tests/shown-first.test.ts tests/webkit-tests.test.ts`: 88 pass, 0 fail.
- `bun run test:webkit tests/chops-unread-browser.test.ts`: 1 pass, 0 fail.
- `bun run test tests/settings-chops-browser.test.ts tests/chops-panel-browser.test.ts tests/chops-order-browser.test.ts tests/chops-card-browser.test.ts tests/chops-groups-browser.test.ts tests/settings-buttons*browser.test.ts tests/screens-settings-browser.test.ts tests/settings-layout-browser.test.ts tests/settings-search-browser.test.ts tests/chops-panel.test.tsx tests/chops-panel-format.test.ts tests/chops-panel-steps.test.ts tests/chops-panel-parts.test.ts tests/chop-editor-parts.test.ts tests/chop-card.test.tsx tests/settings.test.ts tests/settings-group.test.tsx`: 243 pass, 0 fail.
- After the empty-list line and the note moved into their own components: `bun run test tests/chops-unread-browser.test.ts tests/settings-chops-browser.test.ts tests/chops-section.test.tsx tests/chops-panel-edit.test.tsx tests/chop-sounds.test.tsx tests/screens-settings-browser.test.ts`: 89 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0, one duplication warning that the base already has. `bun run check:build`: built, no warnings.
- With the "not read yet" check taken out of `chopEditBlockedReason` and `ChopsSection`, `tests/chops-unread-browser.test.ts` fails.
- Not tried: the desktop app with a slow main process (the hold is acted out over the mock engine), Windows (issue 1612), macOS (docs/macos-gaps.md), the full suite.
- After rebasing onto main, with no conflicts: `bun run typecheck`: no errors. `bunx --no-install fallow audit --base origin/main`: exit 0.
