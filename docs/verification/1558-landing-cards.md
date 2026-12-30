# Landing: cards that read at a glance (issue 1558)

## Machine

Linux 7.3.3-200.fc44.x86_64, x86_64, Bun 1.4.5, git version 2.56.1, headless browser of tests/support/browser.ts.

## Commands and results

- `bun run test tests/landing-colors.test.ts tests/landing-screen-format.test.ts tests/landing-screen.test.tsx tests/theme.test.ts tests/landing-screen-browser.test.ts`: 93 pass, 0 fail.
- `bun run test tests/plan-limits.test.tsx tests/phone-plan-limits.test.ts`, for the shade function now shared with the plan limits: 72 pass, 0 fail.
- `bun run typecheck`: passes.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues. It warns about complexity and styling.

## Screenshots

Taken over the mock engine with 20 finished branches, at 1440 by 900 and 760
wide, dark and light: Pick, Run while combining, searching and ready, Review and
Approve, 24 before and 24 after. Of the 24 after, 8 were looked at: Pick dark and
760 light, Run combining dark, searching light, ready dark and 760 dark, Review
light, Approve dark. A first round showed no line over the later steps of the
rail, which was fixed.

- Run at 1440 by 900: the 20 cards, the legend and the line show without
  scrolling, in four rows of five.
- At 760 wide: two cards a row, the line stays at the foot of the column while
  it scrolls, and the rail names only the current step.
- Review and Approve at 1440 by 900: the column is two cards wide, so 20 cards
  scroll there, and the legend is below the fold. Not changed.
- The mock engine never holds a check at "failed" between steps, so "Fails
  together" and "Passes together" were not seen in a picture, only in tests.

## Not tried

The built desktop app, a screen reader, a pointer hovering by hand, and macOS
and Windows.

## Second round: what the owner decided

Same machine. The name became Mass-merge, it is on by default, the colors have
pickers, List has color bars, only columns scroll, and Review fits.

- `bun run test tests/landing-colors.test.ts tests/landing-words.test.ts tests/landing-screen-format.test.ts tests/landing-screen.test.tsx tests/landing-screen-browser.test.ts tests/theme.test.ts tests/preferences.test.ts tests/plan-limits.test.tsx tests/mock-landing.test.ts tests/landing-run.test.ts tests/landing-state.test.ts tests/landing-setup.test.ts tests/landing-order.test.ts tests/land-script.test.ts tests/settings-search-format.test.ts tests/settings-search-browser.test.ts tests/settings-layout-browser.test.ts tests/desktop-stylesheets.test.ts tests/phone-plan-limits.test.ts`: 355 pass, 0 fail.
- `bun run test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`: 234 pass, 1 skip, 0 fail.
- An earlier run of 47 files, with the sidebar, store, settings and palette tests
  that the new default could touch: 1145 pass, 1 skip, 7 fail. The failures
  were old words and missing search entries, all fixed and run again above.
- `bun run typecheck`: passes.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues. It
  warns about complexity and styling.

### Screenshots, second round

48 pictures over the mock engine with 20 finished branches: Pick, Run combining
and searching, Review and Approve in Cards and List, Run ready and Settings in
Cards, at 1440 by 900 and 760 wide, dark and light. About a dozen were looked
at. A long branch name made a narrow List scroll sideways and wrapped under its
number, which was fixed. On Review at 1440 by 900 the board shows whole, three
tiles a row, which replaces the note above that it did not.

### Not tried

The built desktop app, a screen reader, a picker dialog opened by hand, and
macOS and Windows. The two sides of a conflict in Review are read after the
first drawing, so the test of the words does not see them.
