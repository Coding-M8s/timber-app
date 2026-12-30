# One rule for preferences shown before they are saved (issue 1575)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/changes-sections-browser.test.ts tests/changes-sections.test.tsx tests/chop-card.test.tsx tests/chop-options.test.ts tests/chop-order.test.tsx tests/chops-card-browser.test.ts tests/chops-groups-browser.test.ts tests/chops-order-browser.test.ts tests/chop-sounds.test.tsx tests/chops-panel-browser.test.ts tests/chops-panel-edit.test.tsx tests/chops-panel-format.test.ts tests/chops-panel-layout.test.ts tests/chops-panel-parts.test.ts tests/chops-panel-steps.test.ts tests/chops-panel.test.tsx tests/chops-search-browser.test.ts tests/chop-undo.test.ts tests/dialog-dismiss-browser.test.ts tests/dialog-dismiss.test.ts tests/dialog-frames.test.ts tests/empty-pane-chops.test.tsx tests/file-tree.test.ts tests/latest-read.test.ts tests/phone-chops-view.test.ts tests/preferences.test.ts tests/recent-chops-store.test.ts tests/recent-chops.test.ts tests/repository-agents.test.tsx tests/run-chop.test.tsx tests/settings-layout-browser.test.ts tests/shortcuts-section.test.tsx tests/shown-first.test.ts tests/side-panel-order-field.test.tsx tests/side-panel-order.test.ts tests/zoom.test.ts`:
  606 pass, 1 fail. The failure was the zoom test that expected a failed save
  to say nothing, which this change alters. It was updated.
- `bun run test tests/zoom.test.ts tests/dialog-remember-browser.test.ts tests/side-panel-rail-browser.test.ts tests/side-panel-rows-browser.test.ts`:
  57 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: built, with no warnings.
- Not tried: the desktop build by hand, Windows, macOS, the full suite.
