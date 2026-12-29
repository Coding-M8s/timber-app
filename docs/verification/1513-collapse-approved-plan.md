# Collapse the approved plan, desktop and phone (issue 1513)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, and Google Chrome 151.0.7922.137:

- `bun run test tests/crew-plan.test.tsx tests/phone-crew.test.tsx tests/saved-layout.test.ts tests/settings-parse.test.ts tests/phone-orchestration.test.tsx tests/phone-folded.test.ts tests/layout.test.ts tests/preferences.test.ts tests/repository-list.test.ts tests/shell.test.ts tests/window-memory.test.ts tests/force-pushes.test.ts tests/quick-filters.test.ts tests/changes-sections.test.tsx tests/theme*.test.ts tests/theme*.test.tsx tests/phone-appearance.test.ts tests/desktop-stylesheets.test.ts`: 482 pass, 0 fail, across 22 files.
- `bun run test tests/orchestration-plan-browser.test.ts tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-actions-browser.test.ts tests/commit-graph-browser.test.ts tests/changes-sections-browser.test.ts`: 69 pass, 0 fail, across 6 files, in headless Chrome. The phone's plan tests pair through the real bridge with a mock desktop.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:build`, `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with one warning: `ShownPlan` in `CrewPlanCard.tsx` was over the CRAP limit already and scores higher with the two new props.
- Looked at, in screenshots from the browser tests: the collapsed heading on the desktop, and collapsed and open on the phone.
- Not tried: a real phone or iPhone, WebKit, Windows, macOS, the built desktop app, the full suite.
