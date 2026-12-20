# 1027: "merge conflicts" when the pull request conflicts with its base

Machine: Linux x86_64, Bun 1.4.5, Timber 0.5.4 (the installed `timber`).

## Commands and results

```sh
bun run typecheck
```

Passed, no errors.

```sh
bun run test tests/pull-requests-parse.test.ts tests/pull-requests.test.ts tests/worktree-pr.test.ts tests/format.test.ts tests/pull-request-markers.test.tsx tests/phone-rows.test.tsx tests/worktree-row.test.tsx tests/app-shell.test.tsx tests/done-review.test.tsx tests/row-progress.test.tsx tests/row-lead-format.test.ts tests/phone-demo-engine.test.ts
```

286 pass, 0 fail. The parser reads `mergeable` from the GitHub and Bitbucket
fixtures, and leaves it out when it is missing, null, or a value it does not
know. The row tests show the flag for an open or draft pull request on GitHub
and on Bitbucket, nothing for `mergeable`, `unknown`, a missing field, or a
merged or closed pull request, one flag when the worktree's files conflict
too, and the order of #839. The phone's rows show it on a worktree's row and
on the primary checkout's.

After the review, the Bitbucket fixture lost a duplicate `mergeable` key and
its closed pull request says null, and the parse test sets each odd answer on
a pull request that had a good one. Run again then, with the pull request tab,
which reads the same sample data:

```sh
bun run test tests/pull-requests-parse.test.ts tests/pull-requests.test.ts tests/pull-request-tab.test.tsx
```

61 pass, 0 fail.

```sh
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

Both exit 0: no issues, and no introduced issues in the changed files.

## Not verified

No Timber release reports `mergeable` yet: Coding-M8s/timber#336 is merged
but the installed and latest released Timber is 0.5.4. The field was checked
only against fixtures written to the contract in Timber's
docs/ide-contract.md, not against a real `timber __app-pr` answer from GitHub
or Bitbucket. The desktop build was not run.
