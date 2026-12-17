# Phone: move repositories, groups, and worktrees (issue 913)

Run on Linux x64 (Fedora 44) with Bun 1.4.5 and headless Chrome, each with
`--parallel=1`, on the branch rebased on `320ec162`, where a press and hold
already opened the sheet of issue 912:

- `bun run test tests/phone-move-drag.test.ts tests/phone-press.test.ts
  tests/phone-moves.test.ts tests/phone-move-rows.test.tsx
  tests/phone-color-sheet.test.tsx`: 84 pass, 0 fail.
- `bun run test tests/phone-press-touch.test.ts tests/phone-moves.test.ts`: 51
  pass, 0 fail.
- `bun run test tests/phone-rows.test.tsx tests/phone-action-screens.test.tsx
  tests/phone-commit-screens.test.tsx tests/phone-demo-engine.test.ts
  tests/phone-folded.test.ts`: 95 pass, 0 fail.
- `bun run test tests/phone-hold-place.test.ts tests/phone-bridge.test.ts
  tests/phone-handlers.test.ts tests/phone-protocol.test.ts
  tests/phone-socket-engine.test.ts`: 251 pass, 0 fail.
- `bun run test tests/phone-order-params.test.ts tests/store.test.ts
  tests/repository-list.test.ts tests/worktree-order-mock.test.ts
  tests/webkit-tests.test.ts`: 173 pass, 0 fail.
- `bun run test tests/phone-moves.test.ts tests/phone-appearance.test.ts
  tests/phone-sideways.test.ts tests/desktop-requests.test.ts
  tests/phone-files-params.test.ts`: 86 pass, 0 fail.
- `bun run test tests/button-look.test.ts tests/endless-animations.test.ts`: 8
  pass, 0 fail.
- `bun run test tests/phone-move-browser.test.ts`, three times: 12 pass, 0 fail
  each time.
  An earlier run failed once: the Home Screen hint, which comes after the list,
  moved the rows under a finger already put down. The file now waits for the hint
  and answers the pull request reads, and 40 page loads kept the rows in place.
- `bun run test tests/mock-sidebar-changes.test.ts tests/phone-color-sheet.test.tsx
  tests/phone-press-touch.test.ts tests/phone-fingers.test.ts
  tests/phone-workspace-reads.test.ts`: 64 pass, 0 fail.
- `bun run test tests/phone-places-browser.test.ts`: 12 pass, 0 fail.
- `bun run test tests/phone-colors-browser.test.ts`: 18 pass, 0 fail.
- `bun run test tests/phone-screens-browser.test.ts`: 17 pass, 0 fail.
- `bun run test tests/phone-commit-browser.test.ts`: 5 pass, 0 fail.
- `bun run test tests/phone-actions-browser.test.ts`: 27 pass, 0 fail.
- `bun run test tests/phone-sideways-browser.test.ts`: 14 pass, 0 fail.
- `bun run test tests/phone-live-changes-browser.test.ts`: 6 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
  `bunx --no-install fallow audit --base origin/main`: the
  verdict is "warn", with no dead code or duplicates from this change. It warns of
  three functions of `src/phone/move-drag.ts` by estimated coverage (their unit
  tests run them) and of one CSS selector.

After a first run of CI, where only the picture `tests/screens/phone-workspace.png`
differed: the picture is now the one CI took, and shows the arrow of each group and
the demo's empty Tools group. With it came one more case in `tests/store.test.ts`
and one CSS rule instead of two equal ones: `bun run test tests/store.test.ts
tests/phone-appearance.test.ts`: 120 pass, 0 fail.

The second run of CI passed every test, and its Fallow job refused two functions no
unit test ran: `shownAs` in `src/phone/move-held.ts` and the update effect in
`src/phone/use-hold-place.ts`. Both are now small functions with tests of their own:
`bun run test tests/phone-hold-place.test.ts tests/phone-move-held.test.ts`: 16
pass, 0 fail. Run again after it, with 0 fail: `tests/phone-move-browser.test.ts`
(12 pass) and `tests/phone-live-changes-browser.test.ts` (6 pass).

Looked at in screenshots of the demo: the list at 390px, a folded group at
320px, a drag with its line, the sheet upright and sideways, and More with the
keyboard's focus on it.

Not tried: a real iPhone or Android phone (the hold, the vibration, whether the
system takes the touch for its own long press, a screen reader), macOS, Windows,
the built desktop app with a paired phone, and the full suite, which CI runs.
