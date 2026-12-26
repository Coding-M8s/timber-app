# Bundle and require Timber 0.5.7 (issue 1023)

Run on Linux x86_64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, and Timber
0.5.7, the pinned `timber-v0.5.7-linux-x64`.

## The pin

- The four binary checksums in `timber-pin.json` are those of the v0.5.7
  release's `SHA256SUMS` files. `LICENSE` and `THIRD_PARTY_NOTICES.txt` have
  the same checksums as in 0.5.0, so Settings, About needs no new text.
- `bun run fetch:timber`: downloaded and checked the files, and
  `vendor/timber/v0.5.7/linux-x64/timber --version` printed `0.5.7`.

## Commands

- `bun run test <files>`, with the pinned Timber first on `PATH` and
  `TIMBER_KEYRING=off`, over every test file that runs the real Timber and
  every changed test file (75 files, listed below): 1700 pass, 3 skip,
  0 fail.
- `bun run test tests/bot-lifecycle.test.ts`, after retitling one test in it:
  21 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun scripts/test-desktop.ts`, which builds the development app: the two
  desktop test files passed, 2 and 3 tests, 0 fail. The build holds
  `Resources/app/timber/timber`, which prints `0.5.7`.

The files: `adopt-worktree-timber`, `agent-skill`, `agent-skill-ui`,
`arena-sessions`, `arenas`, `backups-parse`, `backups-store`, `backups`,
`base-counts`, `base-refs`, `base-ref`, `branch-status`, `cli-first-setup`,
`conflicts-read`, `done`, `engine-contract/bun`, `engine-contract/mock`,
`engine-drift`, `fallback-base-read`, `issue-create-parse`, `issue-details`,
`issue-lists`, `issue-moves`, `issue-search`, `issue-statuses`, `issues`,
`mock-terminals`, `new-worktree-start-from`, `open-dialog`, `open-request`,
`phone-arenas-real`, `phone-changes-browser`, `phone-diff-browser`,
`phone-edit-browser`, `phone-files-browser`, `phone-files-search-browser`,
`phone-history-browser`, `phone-live-browser`, `phone-live-changes-browser`,
`phone-new-worktree-browser`, `phone-new-worktree-sources-browser`,
`phone-page-browser`, `phone-removal`, `phone-repositories`, `phone-rows`,
`phone-writes`, `pull-request-comments`, `pull-requests`,
`rebase-dialog-parts`, `rebase-dialog`, `rebase-send`, `repository-list`,
`repository-reader`, `review-artifacts`, `reviewers`, `saved-base`,
`session-timber`, `setup-state`, `sidebar-tags`, `sync-actions`, `terminals`,
`timber-config`, `timber-pin`, `timber-release`, `timber-reviews`,
`timber-run`, `timber`, `timber-version`, `workflow-settings-browser`,
`workflows`, `worktree-commands`, `worktree-pr`, `worktree-rebase`,
`worktree-set-base`, `worktree-setup-session`.

## Kept screens

The first CI run failed on `settings-about` and `settings-executable`, which
show the Timber version. Both were replaced with CI's own images from its
`screen-diffs` artifact, after looking at them: only the version differs.

## In the built app

"Raising the bundled Timber", step 4, in that development build under
`xvfb-run`, in a sandbox HOME with no session bus, driven by XTEST, with no
other `timber` on `PATH`. The repository was a new local one with no remote.

- The sidebar listed the repository and its primary checkout.
- Settings, Timber, Executable showed "Timber 0.5.7. Bundled with the app",
  with "The Timber that comes with the app" picked. About showed Timber 0.5.7,
  bundled.
- New made the worktree `trial-feature`, with base `main`.
- Open, Existing branch, made a worktree for `existing-branch`, with base
  `main`.
- After a commit on `main` and one on `trial-feature`, Rebase moved
  `trial-feature` on top of `main`; `git log --graph` showed one line.
- Done removed `existing-branch`'s folder and branch.

## Not tried

- `timber new` from a remote base in the built app, since the trial
  repository had no remote. That an offline fetch now creates nothing is
  covered only by `tests/base-ref.test.ts`, with a stand-in fetch.
- Windows and macOS, the release builds, and the full test suite, which CI
  runs.
- A paused rebase resolved with a real 0.5.7 Timber in the built app. What
  its backup holds is as Timber's contract says
  (`docs/cli-contract.md`, "Paused-rebase snapshot").
