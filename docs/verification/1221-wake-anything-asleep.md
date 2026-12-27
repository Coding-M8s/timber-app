# Issue 1221: anything asleep can be woken from the phone or the desktop

Run on Linux (Pop!_OS), Bun 1.4.5.

## Commands

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run test` on 263 files, the ones listed here: 4266 pass, 1 skip, 2 fail.
  The two failures were a color token the phone page does not have, and a test
  that expected a press on a sleeping agent's mark to leave it asleep. Both
  were fixed, and `bun run test tests/agent-marks-browser.test.ts
  tests/phone-appearance.test.ts tests/phone-wake-browser.test.ts` then had 30
  pass, 0 fail.

  ```sh
  bun run test tests/phone-*.test.ts* tests/session-*.test.ts* \
    tests/*sleep* tests/*wake* tests/engine-contract/*.test.ts \
    tests/engine-core.test.ts tests/engine-drift.test.ts tests/store.test.ts \
    tests/saved-chips.test.ts tests/terminals-kept.test.ts \
    tests/terminal-sessions.test.ts tests/terminal-panel-parts.test.ts \
    tests/arena-dashboard*.test.ts* tests/orchestration-*.test.ts* \
    tests/agent-marks-browser.test.ts tests/focus-return-browser.test.ts \
    tests/jump-focus-browser.test.ts tests/menu-tooltips-browser.test.ts \
    tests/session-chips-wrap-browser.test.ts tests/tab-names-browser.test.ts \
    tests/workspace-tab-keyboard-browser.test.ts \
    tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts \
    tests/settings-buttons*browser.test.ts
  ```

After the rebase, the pre-push `bun run check:audit` found two tests in
`tests/listed-worktree-split.test.ts`, not in the list above, that did not expect
the new `unread` flag, and two phone functions that only browser tests covered.
`bun run test tests/listed-worktree-split.test.ts
tests/phone-sleeping-plan.test.ts tests/phone-sleeping-row.test.tsx
tests/phone-wake-browser.test.ts` then had 20 pass, 0 fail.

## What the tests cover

- Phone, in headless Chrome over the real bridge and the mock engine
  (`tests/phone-wake-browser.test.ts`): the Workspace row's words, the command
  and the lost conversation in a row, one tap, a failed start with Start fresh,
  a desktop wake leaving the list, and Wake on a snoozed worktree, also past one
  that fails.
- Desktop, in headless Chrome (`tests/sleeping-chip-browser.test.ts`): the
  command in the pane and tooltip, one click on a shown chip in a snoozed
  worktree, a drag that starts nothing, and Start fresh.
- Window (`tests/session-restore.test.tsx`): chips after a reload, after a
  repository that could not be read, and for a session a phone woke first.
- Bridge, rules, and saved sessions: no permission needed, an old `wake` key
  still loads, a repository that cannot be read says so, one session that cannot
  be looked at does not empty the list, and the miss limit.

## Not done

- No check on a real phone.
- No packaged desktop build was run.
