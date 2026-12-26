# Screenshot tests on a pinned Chrome (issue 1270)

Run on Pop!_OS 24.04, Linux x64, with Bun 1.4.5. CI's runner image
ubuntu-24.04 20261129.29.1 has Google Chrome 158.0.8127.88.

## Trial

Before the change, with `CHROME_BIN` set to each Chrome:

    bun run test tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts tests/screens-phone-browser.test.ts

- Chrome for Testing 158.0.8127.88: 32 pass, 0 fail.
- Chrome for Testing 159.0.8154.112: 32 pass, 0 fail.
- Installed Google Chrome 151.0.7922.137: 30 pass, 2 fail. `changes` and
  `diff` each differed by 36 pixels.

The pinned versions match every kept image, so 159.0.8154.112 is pinned. Its
zip is about 208 MB, 414 MB unpacked.

A pass allows 2 of 255 per channel, so it does not show that an image made
here equals one CI agrees with. With the pin in place, every image in
`tests/screens` was removed and written again with
`bun run test:screens:update` (`CHROME_BIN` naming the 151, to show the
screenshot tests ignore it): 32 pass, and `git status --porcelain
tests/screens` printed nothing. All 32 are byte for byte the kept images, so
no image changes.

## Every kept screen

| Screen | 151 (installed) | 158 | 159 (pinned) | 159 rewritten here | 159 in CI |
| --- | --- | --- | --- | --- | --- |
| changes | 36 pixels differ | match | match | same bytes | match |
| chops | match | match | match | same bytes | match |
| diff | 36 pixels differ | match | match | same bytes | match |
| done | match | match | match | same bytes | match |
| files | match | match | match | same bytes | match |
| issues-board | match | match | match | same bytes | match |
| new-worktree | match | match | match | same bytes | match |
| phone-terminal | match | match | match | same bytes | match |
| phone-workspace | match | match | match | same bytes | match |
| rebase | match | match | match | same bytes | match |
| settings-about | match | match | match | same bytes | match |
| settings-agents | match | match | match | same bytes | match |
| settings-chops | match | match | match | same bytes | match |
| settings-editor | match | match | match | same bytes | match |
| settings-executable | match | match | match | same bytes | match |
| settings-fetch | match | match | match | same bytes | match |
| settings-layout | match | match | match | same bytes | match |
| settings-machine | match | match | match | same bytes | match |
| settings-multiplexers | match | match | match | same bytes | match |
| settings-notifications | match | match | match | same bytes | match |
| settings-orchestration | match | match | match | same bytes | match |
| settings-phone | match | match | match | same bytes | match |
| settings-pull | match | match | match | same bytes | match |
| settings-rendering | match | match | match | same bytes | match |
| settings-repository | match | match | match | same bytes | match |
| settings-shortcuts | match | match | match | same bytes | match |
| settings-speech | match | match | match | same bytes | match |
| settings-tags | match | match | match | same bytes | match |
| settings-terminal | match | match | match | same bytes | match |
| settings-theme | match | match | match | same bytes | match |
| sidebar | match | match | match | same bytes | match |
| workspace-sessions | match | match | match | same bytes | match |

## The change

- Without the pinned Chrome fetched, the three screenshot files: 3 fail, 38
  skip, each failure "The screenshot tests need the pinned Chrome, which is
  not fetched. Run bun run fetch:chrome."
- `bun run fetch:chrome`: downloaded and unpacked into
  `~/.cache/timber-app-tests/chrome` in 7 seconds. A second run downloaded
  nothing.
- Then the three screenshot files: 32 pass, 0 fail.

## After a rebase onto main (issue 1190)

Main had changed `phone-workspace.png` and `tests/support/browser.ts`. With
the pinned Chrome, on the rebased branch:

- `bun run test tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts tests/screens-phone-browser.test.ts tests/screens.test.ts tests/fetch-chrome.test.ts tests/release-workflow.test.ts tests/phone-row-layout-browser.test.ts`:
  73 pass, 0 fail, the new `phone-workspace.png` among them.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- Not tried: Linux arm64, Windows, macOS, the full suite.

## In CI

Run 52007579488, on the runner image's ubuntu-24.04: every shard fetched
Chrome 159.0.8154.112, and the 32 screenshot tests passed, none skipped: 20
Settings sections and 11 desktop tests in one shard, and the phone's test,
which takes both phone images, in another. The kept images are the ones
written here, byte for byte, so no image was copied from CI.

The same run's `test-windows` job failed one test, "mock engine: dispatch > a
request that cannot start whole is refused with why, and starts nothing",
after 31 seconds. Main's run for d34400b4 (52006469127) failed the same test.
The job is not one the `check` status requires.
