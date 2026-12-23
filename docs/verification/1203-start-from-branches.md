# Start from lists branches as you type (issue 1203)

Run on Pop!_OS 24.04 x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.6, Google
Chrome 151, and WebKitGTK 2.52.6:

- `bun run test tests/start-from-browser.test.ts`: 12 pass, 0 fail.
- `bun run test:webkit tests/start-from-browser.test.ts`: 12 pass, 0 fail. It
  is not on CI's WebKit list, as other tests of focus are not.
- `bun run test:webkit tests/arena-model-field-browser.test.ts
  tests/rebase-dialog-browser.test.ts`, the Model field that shares the focus
  hook and the other dialog that uses the list: 12 pass, 0 fail.
- `bun run test` with every test file that names a changed module or opens one
  of these dialogs, 66 files picked by the command below: 1321 pass, 1 skip,
  0 fail.

  ```sh
  { grep -lE 'arena-format|arena-form|worktree-modes/|BaseField|BranchField|base-suggestions|list-focus|StartWorkDialog|start-work-format|shared/rebase-command|NewWorktreeDialog|RebaseDialog|SetBaseDialog|SetupWizardDialog|AdoptWorktreeDialog' tests/*.test.ts tests/*.test.tsx
    grep -lE 'kind: \\?"(new-worktree|start-work|rebase|set-base)\\?"|new-worktree|model-field|branch-box|branch-option|StartWork|start-work' tests/*browser*.test.ts
    ls tests/webkit-tests.test.ts tests/engine-drift.test.ts tests/engine-contract/mock.test.ts
  } | sort -u
  ```

- `bun run test tests/phone-action-screens.test.tsx
  tests/setup-wizard-dialog-parts.test.ts`: 31 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: 11 pass, 0 fail, so no
  kept screen changed.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
  Two complexity findings and two clone groups were there before.

Arena adds no fetch of its own, so Timber was checked by hand in a scratch
repository with a bare remote, with `HOME` set to a scratch folder:

- `timber arena new --tool=manual --runs=2 --base=refs/heads/main ...`:
  succeeded, base `refs/heads/main`.
- The same with `--base=origin/remote-only`, a branch of the remote with no
  remote-tracking ref in the repository: succeeded, fetched it, base
  `refs/remotes/origin/remote-only`.

Seen in the sample page, at 1000x900: New branch with local `main` picked shows
the "local" marker, the list, then the hint and Sync base with its commands;
Arena shows the list under Start from with its own hint below.

- In a window 560 pixels high, with Sync base offered, the fields have 215
  pixels, and the name, field, list, and hint take 217: the last 2 pixels of
  the hint are under the footer until scrolled. The test uses 600 pixels.
- Not tried: Windows, macOS, the desktop build, the full suite.
