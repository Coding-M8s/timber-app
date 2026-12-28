# One module runs setup, then the agent (issue 1406)

Linux x86_64, Bun 1.4.5, Git 2.43.0.

## Commands and results

```
bun run test tests/setup-wait.test.ts tests/phone-action-plan.test.ts tests/phone-workflows.test.tsx tests/phone-setup-waits.test.ts tests/dispatch-runner.test.ts tests/terminal-sessions.test.ts tests/start-work.test.tsx tests/phone-commit-screens.test.tsx tests/new-worktree-agent.test.tsx tests/worktree-handoff-store.test.ts tests/phone-workflows-browser.test.ts tests/phone-new-worktree-browser.test.ts
```

334 pass, 1 fail: one expected call order in `tests/phone-action-plan.test.ts`,
since the phone now reads the wait rule beside setup's start. After the
expectation was changed, `bun run test tests/phone-action-plan.test.ts`: 52
pass, 0 fail.

- `bun run typecheck`: passed.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  14 changed files.

## Seen by the tests

- Setup that does not start, with `wait_for_setup` on, starts the agent: in
  the window (mock engine), in Dispatch, and on both phone paths.
- The phone's workflow start, in headless Chrome over the real bridge: a
  refused setup opens the agent's terminal, Workspace shows the note, and a
  later start that goes through leaves no note.

Not checked: no desktop build was run, and no real phone.
