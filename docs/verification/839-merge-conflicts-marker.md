# 839: the worktree row's "merge conflicts" flag

Machine: Linux x86_64, Bun 1.4.5, Git 2.43.0, Timber 0.5.3 (the installed
`timber`, which the real-repository tests run).

## Commands and results

```sh
bun run typecheck
```

Passed, no errors.

```sh
bun run test tests/worktree-row.test.tsx tests/phone-rows.test.tsx tests/format.test.ts tests/conflicts-read.test.ts tests/git-parse.test.ts tests/repository-reader.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/app-shell.test.tsx tests/pull-request-tab.test.tsx tests/pull-request-markers.test.tsx tests/row-progress.test.tsx tests/branch-status.test.ts
```

293 pass, 0 fail. `tests/conflicts-read.test.ts` stops real repositories part
way through a rebase and a merge, reads them with `readConflicts` and with the
repository reader and the installed Timber, and checks that files, refs, and
the index are left as they were. The engine contract's conflicts suite checks
that both engines list the merge's file in conflict, and none after Continue
or Abort.

After the review, the mock engine seeds a worktree given with `conflicts`
with that many files in conflict and its operation, and
`tests/conflicts-read.test.ts` gained a cherry-pick, a conflicting stash pop,
a missing folder, a folder outside any repository, a read-only check around
the repository reader, and the mock's sample. Run again then:

```sh
bun run test tests/conflicts-read.test.ts tests/format.test.ts tests/worktree-row.test.tsx tests/engine-contract/mock.test.ts tests/changes-tab.test.tsx tests/app-shell.test.tsx tests/pull-request-tab.test.tsx
```

217 pass, 0 fail.

The sample data's detached worktree (`review-build`) now stops in a rebase on
conflicts, so these tests, which read the sample data, were run too:

```sh
bun run test tests/review-helpers.test.tsx tests/backups-store.test.tsx tests/issues.test.ts tests/workflows-panel.test.tsx tests/base-format.test.ts tests/issue-link.test.tsx tests/setup-prompt.test.tsx tests/unsaved-tab.test.tsx tests/done-review.test.tsx tests/reviews-group.test.tsx tests/sidebar-reveal.test.tsx tests/worktree-tags-ui.test.tsx tests/bitbucket-login.test.tsx tests/reviewer-suggestions.test.tsx tests/phone-rows.test.tsx tests/engine-contract/bun.test.ts
```

316 pass, 0 fail (after the review's changes).

CI's first run failed two tests, both because the phone's demo engine
stops `feat/rate-limit-headers` in a merge on a conflict (issue 817), so its
listing now carries `conflicts` and its row the red flag:
`tests/phone-demo-engine.test.ts` now expects that worktree's `conflicts`,
and `tests/screens/phone-workspace.png` is CI's `phone-workspace.now.png`
from the `screen-diffs-3` artifact, whose diff showed only the new flag.

```sh
bun run test tests/phone-demo-engine.test.ts tests/screens.test.ts tests/screens-phone-browser.test.ts
```

24 pass, 0 fail.

```sh
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

Both exit 0. The audit reports no introduced issues in the changed files.

## Not verified

- No desktop build was run, and the flag was not looked at in a running window.
- A pull request that conflicts with its base is not marked: `timber __app-pr`
  does not report it yet (Coding-M8s/timber#334, then issue 1027).
