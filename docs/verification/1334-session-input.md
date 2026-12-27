# One module decides what may be typed into a session (issue 1334)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43:

- Before the change, `bun run test tests/terminals.test.ts
  tests/terminals-kept.test.ts tests/follow-up-terminals.test.ts
  tests/mock-terminals.test.ts tests/chop-run.test.tsx
  tests/run-chop.test.tsx tests/rebase-send.test.tsx
  tests/review-notes.test.tsx tests/bot-runner.test.ts
  tests/chops-panel.test.tsx tests/orchestrator.test.tsx
  tests/follow-up-runner.test.ts`: 590 pass, 0 fail.
- After it, with the files picked by this command, 108 files: 2935 pass, 16 skip,
  0 fail.

  ```sh
  bun run test $( (git grep -lE 'mock-terminals|session-input' -- 'tests/*.test.ts' 'tests/*.test.tsx'
    ls tests/session-input.test.ts tests/terminals*.test.ts tests/session*.test.ts* tests/engine-contract/*.test.ts
    git grep -lE 'followUp|promptsSentTo|pastedInto|agentReady|agentStatus|sendPrompt|writeTerminal|answerTerminal|pasteTerminal|planWithOrchestrator|sendReview|openChopTerminal|printInto' -- 'tests/*.test.ts' 'tests/*.test.tsx') | sort -u)
  ```

- The main process's own session tests (tests/terminals.test.ts,
  tests/terminals-kept.test.ts, tests/follow-up-terminals.test.ts,
  tests/terminals-windows.test.ts) pass with no edit.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

The mock engine now presses Enter a moment after a paste, so tests that read
what was sent wait for it.

Not tried: the desktop build by hand, Windows, macOS, the full suite.
