# Remotes: each remote's branches, opened in a worktree (issue 1618)

Run on Linux x64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/branch-menu-browser.test.ts tests/branch-menu.test.tsx tests/changes-sections-browser.test.ts tests/changes-sections.test.tsx tests/command-palette-parts.test.ts tests/command-palette.test.tsx tests/commit-graph-browser.test.ts tests/commit-graph-format.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-store.test.ts tests/commit-history.test.ts tests/desktop-requests.test.ts tests/desktop-stylesheets.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/phone.test.ts tests/engine-drift.test.ts tests/existing-branch-form-parts.test.ts tests/new-worktree-dialog.test.tsx tests/palette-split.test.ts tests/palette.test.ts tests/phone-appearance.test.ts tests/remote-branches.test.ts tests/remotes-section-browser.test.ts tests/remotes-section.test.tsx tests/remotes.test.ts tests/review-link-browser.test.ts tests/review-link-store.test.tsx tests/review-link.test.ts tests/store.test.ts tests/theme-apply.test.ts tests/theme.test.ts tests/webkit-tests.test.ts tests/worktree-dialog-height-browser.test.ts`: 987 pass, 1 skip, 0 fail (after the review's fixes).
- `bun run test:webkit tests/remotes-section-browser.test.ts tests/branch-menu-browser.test.ts`: 10 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:fallow:quick`, `bun run check:build`: no errors.
- `bunx --no-install fallow audit --base origin/main`: pass.
- By hand, with Timber 0.5.10 in a throwaway repository: `timber open origin/foo` beside a local `foo` answers "Branch foo already exists."
- Seen in a screenshot of the browser build: the section unfolded, with a branch's menu open.
- Not tried: the built desktop app, Windows, macOS, the full suite.

After the rebase onto the sidebar's tag filters (issue 1636), CI found two things:

- `bun run check:build`: the main chunk was 3,200.46 kB, over the 3200 kB limit. Built the same way, main alone was 3,190.91 kB, so this change adds 9.55 kB of the app's own code. The limit is now 3220 kB, and `bun run check:build` passes.
- `test-windows`: three tests of `tests/remote-branches.test.ts` named a repository in another spelling than Git's. Fixed; `bun run test tests/remote-branches.test.ts` on Linux: 31 pass, 0 fail.

On Windows the main process gave a branch's worktree as Git spells
`%(worktreepath)`, with forward slashes, so `tests/engine-contract/bun.test.ts`
("remote branches > readRemoteBranches gives each remote's branches...")
failed, and the worktree matched no listed one by its path. The main process
now gives it in the system's path form (`inPlatformForm` in
`src/bun/repository-facts.ts`, with `normalize` of `node:path`, as
`src/bun/worktree-paths.ts` does), and `tests/remote-branches.test.ts` lists
its worktrees in that form, as Timber does. Found and fixed in the pull
request of issue 1597.

- Windows 11 Home x64 (10.0.26300), Bun 1.4.5, Git 2.50.1.windows.1:
  `bun run test tests/remote-branches.test.ts tests/remotes.test.ts tests/remotes-section.test.tsx tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/phone.test.ts`:
  340 pass, 46 skip, 0 fail. Before the fix the contract case failed with
  `C:/Users/...` where `C:\Users\...` was expected.
- WSL Ubuntu, Bun 1.4.2: `bun test tests/remote-branches.test.ts` (with the
  launcher tests of issue 1597): 87 pass, 5 skip, 0 fail. On Linux `normalize`
  leaves Git's absolute paths as they are.
