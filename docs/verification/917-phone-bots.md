# Phone: see bots, and turn them on and off (issue 917)

Run on Linux x64 with Bun 1.4.5 and Google Chrome, on the branch on top of
issue 916's commit a0075810 (pull request 987, not merged then):

- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts tests/bot-overview.test.ts tests/phone-bots.test.tsx --parallel=1`:
  225 pass, 0 fail.
- `bun run test tests/phone-bots-browser.test.ts tests/phone-chops-view.test.ts tests/phone-commit-screens.test.tsx tests/phone-appearance.test.ts tests/webkit-tests.test.ts --parallel=1`:
  44 pass, 1 fail. The failure is in `tests/webkit-tests.test.ts`: issue 916's
  `tests/phone-chops-browser.test.ts` is in neither of its lists. It fails the
  same way on pull request 987, and is left to it.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base a0075810`: exit 0.

Looked at in screenshots of the demo: the Bots view upright at 390 pixels wide
and sideways at 568.

Not tried: a real phone, the desktop app itself with a real bot or Slack,
Windows, macOS, the other phone browser tests (`tests/phone-chops-browser.test.ts`
now expects Bots in the Views sheet), and the full suite, which CI runs.

## After the review

More shapes of secrets are hidden, the two bot overview requests are in
`createEngineCore` with their contract cases, and the phone no longer reads the
bots with each reload of the workspace:

- `bun run test tests/bot-overview.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/bot-runner.test.ts tests/phone-bots-browser.test.ts --parallel=1`:
  107 pass, 0 fail. `tests/bot-overview.test.ts` again after a rename: 24 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base a0075810`: exit 0.

Changed but not run here, left to CI: `tests/phone-handlers.test.ts`,
`tests/phone-demo-engine.test.ts`, `tests/store.test.ts`, and
`tests/desktop-requests.test.ts`.

## On top of issue 920

The branch was written on issue 916's commit, which is on `main` now in a newer
form, so that commit was dropped and this one moved onto issue 920's commit
9d452a68. Bots stands between Chops and Workflows in the Views sheet, its event
is an entry of the `EngineEvents` map, a switch's fields are read with the
shared helpers of `action-params.ts`, and the view is shown again when the
phone reopens, as Chops and Workflows are. What CI failed on before is fixed on
`main`: `tests/phone-chops-browser.test.ts` is in the WebKit list, and More
keeps clear of the notch. Run here:

- `bun run test tests/phone-bots-browser.test.ts tests/bot-overview.test.ts tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-handlers.test.ts --parallel=1`:
  218 pass, 0 fail.
- `bun run test tests/phone-chops-browser.test.ts tests/phone-chops-view.test.ts tests/phone-commit-screens.test.tsx tests/phone-places.test.ts tests/phone-socket-engine.test.ts --parallel=1`:
  113 pass, 0 fail.
- `bun run test tests/phone-demo-engine.test.ts tests/phone-bots.test.tsx tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/bot-runner.test.ts --parallel=1`:
  145 pass, 0 fail.
- `bun run test tests/desktop-requests.test.ts tests/webkit-tests.test.ts tests/phone-files-params.test.ts tests/phone-appearance.test.ts tests/store.test.ts --parallel=1`:
  155 pass, 0 fail.
- `bun run test tests/phone-workflows-browser.test.ts tests/engine-contract/desktop.test.ts tests/phone-rows.test.tsx --parallel=1`:
  39 pass, 0 fail.
- `bun run test tests/phone-sideways-browser.test.ts --parallel=1`: 14 pass,
  0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base 9d452a68`: exit 0, with warnings.

Looked at in screenshots of the demo: the Bots view upright at 390 pixels wide
and sideways at 568. Not tried: a real phone, the desktop app with a real bot
or Slack, Windows, and macOS.

## After issues 914 and 920 changed

On top of issue 920's commit 96258c9b. A phone that went while Timber listed
the bots, or while the save waited its turn, now turns nothing on, and `sk-`
keys and AWS access key ids are hidden too:

- `bun run test tests/bot-overview.test.ts tests/phone-bridge.test.ts tests/phone-handlers.test.ts tests/bots.test.ts tests/phone-bots-browser.test.ts --parallel=1`:
  358 pass, 0 fail. `tests/bots.test.ts` again after a case was added: 141 pass, 0 fail.
- `bun run test tests/phone-demo-engine.test.ts tests/phone-repositories.test.ts tests/bot-runner.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts --parallel=1`:
  155 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base 96258c9b`: exit 0, with warnings.

## After the security review

On top of issue 920's commit f37b27a6. A phone cannot turn on a bot whose
settings are not valid, also when it was approved earlier. Tokens with
something right before them, more forms of a Slack address that posts,
passwords with an `@` or in a cut address, and the digests in a "Taking" line
are hidden. Each repeated text of 100,000 characters that was tried took
under 60 ms to hide, and the two that took over a second before ("a.a.a."
and "a-a-a-") now take 3 and 36 ms.

- `bun run test tests/bot-overview.test.ts tests/phone-handlers.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts --parallel=1`:
  123 pass, 0 fail. `tests/bot-overview.test.ts` again after one pattern was
  written without a lookbehind: 30 pass, 0 fail.
- `bun run test tests/phone-bots.test.tsx tests/bot-runner.test.ts tests/phone-bridge.test.ts tests/phone-demo-engine.test.ts tests/phone-bots-browser.test.ts --parallel=1`:
  244 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base f37b27a6`: exit 0, with warnings.
