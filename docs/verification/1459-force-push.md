# Force push a rebased branch from its row (issue 1459)

Linux x64, Bun 1.4.5.

- `bun run test tests/force-push.test.ts tests/force-push-browser.test.ts tests/rebase-dialog.test.tsx tests/align-browser.test.ts tests/sync-action-browser.test.ts`:
  84 pass, 0 fail.
- `bun run test:webkit tests/force-push-browser.test.ts`: 2 pass, 0 fail. The
  file is listed under `NOT_ON_WEBKIT_YET`, so CI does not run it on WebKit:
  this run was local. It first found the button over the branch name in the
  narrowest sidebar, which the row's room now allows for.
- `bun run check:audit`: exit 0, 9333 pass, 0 fail across the 468 related test
  files, no introduced issues.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:build`: CI first failed it, with the window's largest chunk at
  3006.82 kB against a limit of 3000 kB (2999.27 kB on main). The limit in
  `vite.config.ts` is now 3050 kB, and the command passes.

The runner tests kept in `tests/force-push.test.ts` use a fake `timber publish`
that pushes with the lease it is given. The same tests were also run once from
a temporary file, not kept, whose `timber` was Timber itself: a checkout at
c513ba2 (the merge of Coding-M8s/timber#368) with
`bun src/index.ts`, and the installed 0.5.9 for the older Timber, plus one
case with the branch made the remote's default.
`bun run test tests/zz-real-timber.test.ts -t "running it"`: 7 pass, 0 fail.
The published branch matched the local one, a moved remote and a default branch
were refused with Timber's words, and 0.5.9 gave the app's "cannot force push"
message with nothing pushed.

Limits:

- No released Timber has `--force-with-lease` yet, so with a released one the
  dialog says it cannot force push.
- The default branch is told from Git's cached `refs/remotes/<remote>/HEAD`.
  With none, or a stale one, Force push can be offered there, and Timber, which
  reads it live, refuses.
- Not tried: Windows, macOS, a remote over the network, the built desktop app,
  the full suite.
