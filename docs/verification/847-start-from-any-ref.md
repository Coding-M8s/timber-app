# Issue 847: Start a worktree from any ref, and Sync base

Machine: Linux 7.2.15 x86_64, Bun 1.4.5, Git 2.43.0, Timber 0.5.4.

## What the base field took before

Checked first, as the issue asks. "Start from" in New branch and Start work
was free text, trimmed and passed as `timber new --base <text>`; the app
checked nothing. Timber 0.5.4 (`timber new --help`, `timber base --help`,
and `resolveBase` and `verifyCommitBase` in Timber's source) takes:

- a local branch by name or as `refs/heads/<name>`, `<remote>/<branch>`, or
  a plain name exactly one remote has, all from the local refs: `timber new`
  does not fetch, so a remote branch never fetched is "missing";
- a full commit hash.

It refuses a tag (never peeled) and an abbreviated hash, and says so only
after it runs. Those gaps, the fetch, and the inline error are what this
change adds. Filed for Timber: Coding-M8s/timber#337.

## Commands and results

- `bun run typecheck`: passed.
- `bun run check:fallow:quick`: passed, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0 (no introduced
  findings; no suppressions added).
- After the final review's fixes:
  `bun test tests/base-refs.test.ts tests/base-ref.test.ts tests/new-worktree-start-from.test.tsx tests/rebase-dialog.test.tsx tests/new-worktree-dialog.test.tsx tests/engine-contract/ tests/engine-drift.test.ts tests/store.test.ts tests/mock.test.ts tests/start-work.test.tsx tests/windows-toasts.test.ts`:
  509 pass, 0 fail.
- `bun test tests/mock.test.ts tests/new-worktree-agent.test.tsx tests/new-worktree-dialog.test.tsx tests/new-worktree-start-from.test.tsx tests/new-worktree-suggestions.test.tsx tests/new-worktree-tracker.test.tsx tests/new-worktree-workflow.test.tsx tests/start-work.test.tsx tests/windows-toasts.test.ts`:
  260 pass, 0 fail.
- `bun run test tests/phone-start-from.test.tsx tests/clean-up-merged-browser.test.ts`:
  17 pass, 0 fail.
- After CI's first run: `bun run test tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts tests/desktop-stylesheets.test.ts`:
  37 pass, 0 fail, with Google Chrome 151.0.7922.137, after the kept images
  `new-worktree.png` (the Start from field's new hint) and `settings-pull.png`
  (Pull's hint names Sync base) were taken again, and the field's stylesheet
  moved into styles.css.

tests/base-refs.test.ts runs on real repositories with a local bare remote:
reading a local branch, a remote branch, one never fetched, an annotated tag,
an abbreviated and an uppercase hash, unknown text, and option-shaped text,
with the repository's fingerprint unchanged after; the fetch of one remote
branch; Sync base fast-forwarding a branch no worktree has checked out and
one that is checked out; a diverged branch kept on its backup branch, then
put back by Undo; a diverged checked-out branch reset with `--keep`; a move
that fails after the backup was made, which deletes the backup again; Undo
refused after the branch moved; Sync base going on after a failed fetch; the
refusal with uncommitted changes, with every ref unchanged; and the refusal
when the branch moved since the commands were shown.

Not run: the desktop build, and the app on any platform. No platform is
claimed.
