# Phone: Chops, and one place for a worktree's other views (issue 916)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.2, and Google Chrome
157, on the branch rebased onto b1d066dc:

- `bun run test tests/phone-chops-browser.test.ts tests/phone-bridge.test.ts tests/phone-handlers.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts --parallel=1`:
  188 pass, 0 fail.
- `bun run test tests/phone-chop-params.test.ts tests/phone-protocol.test.ts tests/chop-options.test.ts tests/chops.test.ts tests/phone-chops-view.test.ts --parallel=1`:
  46 pass, 0 fail.
- `bun run test tests/phone-actions-browser.test.ts tests/phone-demo-engine.test.ts tests/phone-socket-engine.test.ts tests/store.test.ts --parallel=1`:
  178 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.

Looked at before the rebase, in screenshots of the demo: the Chops list and a
command chop's sheet, upright at 390 and 320 pixels wide and sideways.

Not tried: a real phone, the desktop app itself, Windows, macOS, WebKitGTK, the
other phone browser tests, and the full suite, which CI runs.

## After the review

A chop that changed its kind is now told as changed before its session is
checked, and a prompt is held to the default agent the sheet named:

- `bun run test tests/chops.test.ts tests/chops-split.test.ts tests/phone-chop-params.test.ts tests/phone-chops-view.test.ts tests/phone-chops-browser.test.ts --parallel=1`:
  51 pass, 0 fail.
- `bun run test tests/mock-chops.test.ts tests/run-chop.test.tsx tests/chop-run.test.tsx --parallel=1`:
  66 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:fallow:quick`,
  and the Fallow audit against main: no errors, no issues, exit 0.
