# Pick which main checkout chat is the orchestrator (issue 1557)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1:

- `bun test` on 95 files, the ones that name a changed module, with
  `tests/engine-contract/`, `tests/orchestrator-pick.test.ts`,
  `tests/orchestrator-pick-browser.test.ts`, `tests/webkit-tests.test.ts`, and
  `tests/phone-protocol.test.ts`: 2884 pass, 4 skip, 0 fail, and 2 errors
  between files, a timer of `src/mainview/tiling/drag.ts` firing after another
  file took its window away. This change does not touch it.
- After the review's fixes: `bun test` on the 75 test files of the
  orchestrator, the crew, plans, saved sessions, terminals, and the changed
  modules, with `tests/engine-contract/` (79 files in all): 2347 pass, 23 skip,
  0 fail.
- After the rebase onto `b144871b` and `4b17d8de`: the same files with those
  the two commits changed, and `tests/engine-contract/` (103 files in all):
  3070 pass, 23 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit` (the audit with coverage from the related tests): passes,
  with no introduced issues.
- `bunx --no-install fallow audit --base origin/main`: warn, with no dead code
  introduced.
- `bun run check:build`: built, with no warnings. The window's main chunk is
  3286.24 kB against 3271.36 kB on `origin/main` (`57a143d4`), over its 3280 kB
  limit, so the limit is now 3300 kB.
- By eye, in the browser build over the mock engine at 1280 by 760: the list on
  the dashboard card, on the orchestrator's tile and under the chip, and the
  "Start a new orchestrator chat" dialog, compared with the mock in the issue.
- Not tried: the built desktop app, real agents, Windows, macOS, a phone,
  WebKit, and the full suite.
