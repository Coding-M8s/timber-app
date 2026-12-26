# Worker results go back to the orchestrator (issue 1242)

Run on Linux x64 with Bun 1.4.5, Git 2.43, and Claude Code 2.1.358.

## Provider terms

Checked before building, on 2026-12-26: Claude Code's legal page, OpenAI's
terms (effective 2026-01-01), and Antigravity's. Nothing differed from what the
provider rules of issue 1227 record.

## Tests

- `bun run test <files>` over the 82 unit and engine test files that import the
  changed modules, with `tests/crew-answers.test.tsx`: 2059 pass, 3 skip, 0 fail.
- `bun run test <files>` over the Orchestration, Settings and phone browser
  test files and `tests/webkit-tests.test.ts` (Chrome): 167 tests. One failed,
  `tests/settings-search-browser.test.ts`, which took the two checkbox labels
  for settings; after its list of values was extended it passed (10 pass).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn, no error. The
  clone groups it lists were there before.

After the review fixes, the same files again: unit and engine 2063 pass, 3
skip, 0 fail; browser 167 pass, 0 fail; typecheck clean;
`check:fallow:quick` no issues; `fallow audit` warn, exit 0.

CI then failed on the kept screen of Settings, Orchestration, which had no
"Workers' questions" group. It was taken again with the pinned Chrome:
`TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts
-t "Settings, orchestration"`, after `bun run fetch:chrome`.

After a rebase onto the phone's plan approval (issue 1243), with conflicts in
four files, the phone's plan card and Review plan also show what is added under
each brief. `bun run test <files>` over 16 runner, board and phone test files:
422 pass, 3 skip, 0 fail. Typecheck clean; `fallow audit` exit 0.

## Writing the report with Claude Code

A delegated worker is told to write `report.md` in its crew folder, which is
outside its worktree. Claude Code 2.1.358 was run with `claude -p` against a
local stub of the API (no account), once for each case below. "Asks" means the
call was in `permission_denials`, which in a terminal is a permission prompt.

| How it writes | Mode | With `--add-dir` on the folder | Result |
| --- | --- | --- | --- |
| Bash, `cat > "$TIMBER_APP_CREW/report.md"` | default, acceptEdits | no or yes | Asks |
| Write tool | default | no or yes | Asks |
| Write tool | acceptEdits | no | Asks |
| Write tool | acceptEdits | yes | Written without asking |

So a worker in default or acceptEdits mode asks once before it writes its
report, and the card shows Needs you until that is answered. A denied report
stops nothing: the orchestrator is told the worker left none. The app does not
change how an agent is started to avoid this.

## Not tried

- A real model, or auto permission mode, where Claude Code's own classifier
  decides whether the report write asks.
- Codex and other agents writing the report.
- The built desktop app, macOS, Windows, a real phone, the full suite.

## Limits kept

- A worker that sits idle with its report written and no pull request is not
  told to the orchestrator as finished.
- The questions of workers you dispatched yourself do not reach the
  orchestrator.
- A session that is not kept over a quit can lose a report written in the last
  2 seconds before the app quits.
