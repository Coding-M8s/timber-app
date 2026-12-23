# New worktree and Start work fit their content, with the workflow's agent and prompt (issue 1202)

Run on Pop!_OS 24.04 x86_64 with Bun 1.4.5, Git 2.43.0, Google Chrome 151, and
WebKitGTK 2.52.6:

- `bun run test tests/worktree-dialog-height-browser.test.ts`: 5 pass, 0 fail.
  With `NewWorktreeDialog.css` as on main, three of the five fail.
- `bun run test:webkit tests/worktree-dialog-height-browser.test.ts`: 5 pass,
  0 fail, twice. It is not on CI's WebKit list, as other tests with drags are
  not.
- `bun run test tests/new-worktree-workflow.test.tsx
  tests/new-worktree-dialog.test.tsx tests/new-worktree-agent.test.tsx
  tests/check-out-pull-request.test.tsx tests/start-work.test.tsx
  tests/open-request.test.ts tests/mock-terminals.test.ts
  tests/workflow-agent-session.test.ts tests/dispatch-dialog.test.tsx
  tests/dispatch-runner.test.ts tests/engine-contract/mock.test.ts
  tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts
  tests/engine-drift.test.ts tests/phone-action-params.test.ts
  tests/phone-action-plan.test.ts tests/phone-workflows.test.tsx`: 727 pass,
  0 fail.
- `bun run test tests/dialog-footer-browser.test.ts`: 12 pass, 0 fail.
- `bun run test` with every test file that imports a changed module or opens
  one of these dialogs, 237 files picked by the command below: 5171 pass,
  18 skip, 0 fail.

  ```sh
  { grep -lE 'shared/(open-request|workflows|terminal|engine)"|agent-choice|dialog-controller|check-out-format|dispatch-format|terminal-sessions|mock-terminals|NewWorktreeDialog|CheckOutPullRequestDialog|StartWorkDialog|OperationDialog|store/state"' tests/*.test.ts tests/*.test.tsx
    grep -rlE 'new-worktree|start-work|check-out-pull-request|worktree-dialog' tests/*.test.ts tests/*.test.tsx
    ls tests/engine-contract/*.test.ts tests/webkit-tests.test.ts tests/engine-drift.test.ts
  } | sort -u
  ```
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
  Its styling notes on `NewWorktreeDialog.css` are advisory.

Seen in the sample page:

- At 1280x820, New branch with no workflow is a little taller than the window
  allows, so its fields still scroll there, as they did at the fixed height.
  At 1280x1200 no workflow, in either mode or in Start work, shows a scroll bar.

Known limit: the prompt is the last argument unless it follows an option, so
`["--dangerously-skip-permissions", "/implement"]` shows no Prompt field.
`["/implement"]` and `["--flag=value", "/implement"]` do.

Not tried: Windows, macOS, the desktop app's own window, a real Timber starting
a real agent, and the full test suite.
