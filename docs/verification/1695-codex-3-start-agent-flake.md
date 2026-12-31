# Verification: the codex-3 Start agent flake on the arena dashboard (issue 1695)

## Machine

- Local: Windows 11 Home 10.0.26300, x64. Bun 1.4.5, Git 2.50.1.windows.1, Timber 0.5.10.
- CI: GitHub Actions `ubuntu-24.04`, WebKitGTK through WebKitWebDriver under xvfb, as the `webkit` job runs it.

## The cause

`tests/arena-dashboard-browser.test.ts`, "Start agent on a tile starts that attempt's agent and the dashboard stays",
measured codex-3's Start agent button and clicked its middle as soon as the tile said "Not started". At that moment the
dashboard had not counted the changes yet: it counts them 1.5 seconds after the attempts' files change or Compare
closes, and the case before this one closes Compare. Until then the tile shows one line, "No uncommitted changes"; the
counted changes are two lines. Start agent sits at the bottom of the window here, and WebKit does not keep the scroll in
place, so the taller tile moved the button below the window. A click that came after the count, as on a busy runner,
landed on the tile's foot and started nothing, and the test then waited in vain for "codex-3: Running".

Recorded in CI with a diagnostic copy of the test on a throwaway branch (`diag-1695`, deleted after), which logged the
button's box each frame and every pointer event:

- Passing runs (run 52999024491, 4 runners, 30 runs each, 120 of 120 passed): the click came about 0.75 s into the
  case, at (552, 630), on `BUTTON.text-button: Start agent`, whose box was top 620, height 20, in a window 640 high.
- Reproduction (run 53000367909): the same point, measured before the count and clicked after it, as a slow run does.
  The count came 1.5 s into the case; the button moved from top 620 to top 665, below the window, and the click landed
  on `DIV.screen-tile-foot`. Both runs failed with the error CI shows: `Never happened: codex-3 running again`.

## The fix

The case waits for codex-3's changes to be counted (`compared("codex-3")`, the wait the Amp cases have had since
issue 891) before it marks and clicks Start agent. That is the event that moves the button, so the click comes after
the tile has its final height. The app is unchanged: the count coming a moment later is how the dashboard works.

## Commands and results

- `bun run test tests/arena-dashboard-browser.test.ts` (Windows): 0 pass, 14 skip, 0 fail. The file skips on Windows,
  and `bun run test:webkit` runs on Linux only, so the browser runs were in CI.
- The fixed test in CI, run 53000855806 on the same branch: `bun run test:webkit --rerun-each=30
  tests/arena-dashboard-browser.test.ts` on 4 runners. Each printed `360 pass, 0 fail` (12 tests, 30 times), so
  codex-3's case passed 120 of 120. It now takes about 1.8 s, as it waits for the count.
- `bun run typecheck`: exit 0.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 1 changed file.

## Not tried

- The full suite, locally or here.
- Windows and macOS: the file skips on Windows, and the change is in a test only.
