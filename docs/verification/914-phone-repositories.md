# Phone: add and remove repositories (issue 914)

Run on Linux x64 (Fedora, kernel 7.3) with Bun 1.4.5 and headless Chrome:

Desktop side:

- `bun run typecheck`: no errors.
- `bun run test tests/host-folders.test.ts tests/phone-repositories.test.ts tests/phone-protocol.test.ts tests/phone-pairing.test.ts tests/store.test.ts --parallel=1`: 160 pass, 1 fail (a wrong assertion in the new host-folders test).
- `bun run test tests/host-folders.test.ts --parallel=1`: 15 pass, 0 fail.

Phone page and docs:

- `bun run typecheck`: no errors, after the page's new screen, sheets, and the props the older tests needed.
- `bun run test tests/phone-repository-screens.test.tsx tests/phone-repositories-browser.test.ts tests/phone-rows.test.tsx tests/phone-section.test.tsx tests/phone-bridge.test.ts --parallel=1`: 191 pass, 6 fail. The failures were the browser test's own selector (a quote inside an expression), `phone-section.test.tsx` (a fourth disabled checkbox now), and `phone-bridge.test.ts` (it used `removeRepository` as its example of a method off the allowlist, and it is on it now).
- After fixing those: `bun run test tests/phone-section.test.tsx tests/phone-bridge.test.ts tests/phone-repository-screens.test.tsx tests/phone-repositories-browser.test.ts --parallel=1`: 174 pass, 0 fail. `bun run test tests/phone-rows.test.tsx --parallel=1`: 23 pass, 0 fail.
- `bun run check:fallow:quick`: no dead code issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn; the findings it lists are inherited from origin/main (the gate excluded 56 inherited ones).
- The browser test runs the demo in headless Chrome upright at 390 and at 320 pixels wide and sideways at 844 by 390: add docs-site from the Add screen and see its row, remove it through the sheets, warning for a repository whose sessions run, every new control at least 44 by 44, no overflow, the page as tall as the window.

After both parts were together:

- `bun run test tests/store.test.ts tests/phone-repositories.test.ts tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx tests/phone-repositories-browser.test.ts --parallel=1`: 141 pass, 0 fail. `TIMBER_914_SHOTS` was set, and the six screenshots were looked at.

## Security review

A separate review read the whole change as a hostile or lost paired phone would. It found no blocker. Fixed after it:

- A hidden path, or a path behind a link that leads out, answered `missing` when it did not exist and `outside` when it did, so it told what exists. Both answer `outside` now, and so does a link that leads nowhere.
- Git ran in a folder before its `.git` was checked. The `.git` folder is checked first now.
- The home folder itself could be added by a raw call when it is a repository. It is refused now.
- The switch is read again right before a removal, as it was before an add.
- Names with characters that turn the direction of text around, or that draw nothing, are left out and refused.
- Settings says that a phone can open terminals in a repository it adds.

The reviewer then read the fixed code and found it acceptable to merge, with small leftovers: such names were still taken in a typed path (fixed since), and the two limits below.

Left as it is: Timber lists the worktrees that a repository names, also those outside the home folder, so a planted repository could name one there. Git may look for a repository above a folder whose `.git` is a folder but not a repository; nothing is added then. A paired phone can already run any command in a terminal of a listed repository, so these limits matter most on a desktop with no repository listed. Writes from a phone have no limit of their own on how many wait at once, as before this change. A repository's own Git settings apply from the add on, also for an add that is then refused: Git and Timber read the repository to add it, so a filter program its settings name may run. That is as with the desktop's own picker, and only in a folder whose own `.git` was seen.

After those fixes:

- `bun run typecheck`: no errors.
- `bun run test tests/host-folders.test.ts tests/phone-repositories.test.ts tests/store.test.ts tests/phone-section.test.tsx tests/phone-repositories-browser.test.ts --parallel=1`: 147 pass, 0 fail.
- `bun run test tests/phone-repositories-browser.test.ts --parallel=1`, after its timed wait was replaced: 5 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0, inherited findings only.
- `bun run test tests/webkit-tests.test.ts tests/phone-mock.test.ts tests/phone-demo-engine.test.ts tests/phone-handlers.test.ts tests/phone-socket-engine.test.ts --parallel=1`: 93 pass, 0 fail.
- After the reviewer's second look and more tests: `bun run test tests/host-folders.test.ts tests/phone-repositories.test.ts tests/phone-demo-engine.test.ts tests/phone-writes.test.ts tests/settings-search-format.test.ts --parallel=1`: 86 pass, 0 fail. `bun run test tests/mock-sidebar-changes.test.ts --parallel=1`: 4 pass, 0 fail.
- After the last fixes: `bun run typecheck`: no errors. `bun run test tests/host-folders.test.ts tests/phone-demo-engine.test.ts --parallel=1`: 31 pass, 0 fail.

Not tried: a real phone, Safari, the home-screen app, other platforms, a desktop build, and the full suite. The other phone tests and every other browser test are left to CI.

## Moved onto issue 913

The branch was moved onto issue 913 (`a3bb43a7`), and parts of it changed with that. What is written above about "the switch", the `off` answer, the More button in the repository's header, and the sheet it opened is how it was then:

- The setting is the third phone permission, `repositories`, as issues 817 and 823 made it. The bridge refuses the three calls before it reads them, and no answer `off` is left.
- Remove repository is the last row of the one sheet a repository has (issues 912 and 913). The header has no new button.
- The desktop's window holds a heard order and groups while it removes a repository, and until it read its list again after a phone did, so the row does not jump to the end of the sidebar before it goes.

Run on the same machine, each through one worker (`--parallel=1`):

- `bun run typecheck`: no errors.
- `bun run test tests/store.test.ts tests/host-folders.test.ts tests/phone-repositories.test.ts tests/phone-repository-screens.test.tsx tests/phone-pairing.test.ts`: 203 pass, 0 fail. With the order shown at once, as before, `tests/store.test.ts` fails in the three new tests of a removal, so they catch the jump.
- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-handlers.test.ts tests/phone-section.test.tsx tests/phone-mock.test.ts`: 210 pass, 0 fail.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-demo-engine.test.ts tests/phone-rows.test.tsx tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx`: 146 pass, 0 fail.
- `bun run test tests/phone-color-sheet.test.tsx tests/phone-move-rows.test.tsx tests/desktop-requests.test.ts tests/settings-search-format.test.ts tests/webkit-tests.test.ts`: 62 pass, 0 fail.
- `bun run test tests/feedback.test.tsx tests/shell.test.ts tests/mock-sidebar-changes.test.ts tests/repository-groups-sidebar.test.tsx tests/setup-prompt.test.tsx`: 126 pass, 0 fail.
- `bun run test tests/phone-repositories-browser.test.ts`: 6 pass, 0 fail. One of them pairs with a bridge and turns the permission on and off while the Add repository screen and the sheet are open. With `TIMBER_914_SHOTS` set, the pictures of Workspace, the repository's sheet, and the sheet that asks were looked at.
- One file at a time: `tests/phone-screens-browser.test.ts` 17 pass, `tests/phone-move-browser.test.ts` 12 pass, `tests/phone-colors-browser.test.ts` 18 pass, `tests/phone-changes-browser.test.ts` 8 pass, `tests/phone-live-changes-browser.test.ts` 6 pass, `tests/phone-sideways-browser.test.ts` 14 pass, `tests/phone-places-browser.test.ts` 12 pass, `tests/phone-page-browser.test.ts` 8 pass, 0 fail in each.
- After a test of the demo's folders was added and the phone's choice of a screen was split in two: `bun run typecheck`: no errors. `bun run test tests/phone-demo-engine.test.ts`: 22 pass, 0 fail. `bun run test tests/phone-repositories-browser.test.ts`: 6 pass, 0 fail, twice more. `bun run test tests/phone-places-browser.test.ts`: 12 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base a3bb43a7`: verdict warn, no finding that stops it.

`tests/screens/settings-phone.png` shows the new row in Settings, Phone. It was taken from CI's artifact, whose Chrome differs from the local one, and looked at.

### A second security review

A separate review of the moved branch found two blockers and four smaller points. All are fixed:

- A phone's removal closed the desktop's file tabs with edits that were not saved. It is refused while the window holds any.
- A removal that waited behind another change was saved after the permission went off. The permission is asked in the list's own turn now, right before the save.
- The same for a phone that was removed, or a bridge that stopped, while its add or removal waited.
- A folder swapped for a link after its check could be added from outside the home folder. Git's and Timber's answers are compared with the checked path itself now.
- A permission whose save failed while it was being turned off was on again in memory. It stays off now.
- What is said above about a repository's own Git settings was wrong, and is corrected there.

Run after that:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-repositories.test.ts tests/phone-pairing.test.ts tests/phone-bridge.test.ts tests/repository-list.test.ts tests/host-folders.test.ts --parallel=1`: 293 pass, 0 fail.
- `bun run test tests/repository-list.test.ts tests/phone-handlers.test.ts tests/phone-writes.test.ts --parallel=1`: 96 pass, 0 fail.
- Each fix in the code was undone by itself, and a new test failed each time: one or two in `tests/phone-repositories.test.ts` for the edits that are not saved, the waiting removal, and the swapped folder, one in `tests/phone-bridge.test.ts` for the phone that went, and one in `tests/phone-pairing.test.ts` for the permission. `bun run test tests/phone-repositories.test.ts --parallel=1` with all of them in place: 20 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: verdict warn, no finding that stops it.

The browser tests were not run again on this machine after these fixes, since no file of the page changed.

Not tried: the picture tests on this machine, Windows (`tests/host-folders.test.ts` makes nothing there now, since it skips all its tests there), and what the list above says.
