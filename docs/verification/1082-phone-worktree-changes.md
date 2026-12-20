# The phone's Changes reads in their own module (issue 1082)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.4:

- `bun run test tests/phone-worktree-changes.test.ts tests/phone-read-queue.test.ts tests/phone-diff-coloring.test.ts tests/phone-commit-list.test.ts tests/phone-commit-screens.test.tsx tests/phone-action-screens.test.tsx tests/phone-pull-request.test.tsx`: 125 pass, 0 fail (641 expect() calls, 231.00ms).
- `bun run test tests/phone-changes-browser.test.ts tests/phone-diff-browser.test.ts tests/phone-places-browser.test.ts tests/phone-live-changes-browser.test.ts`: 41 pass, 0 fail (236 expect() calls, 38.46s).
- `bun run typecheck`: exit 0, no errors.
- `bun run check:fallow:quick`: exit 0, no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, dead code 0, complexity 0, duplication 0 across 6 changed files.
- Em dash check (`U+2014`) across `src/phone/read-queue.ts`, `src/phone/use-read.ts`, `src/phone/worktree-changes.ts`, `src/phone/screens/WorktreeScreen.tsx`, `tests/phone-read-queue.test.ts`, `tests/phone-worktree-changes.test.ts`: none found.

After addressing final review nits in `src/phone/read-queue.ts`, `src/phone/worktree-changes.ts`, `tests/phone-read-queue.test.ts`, and `tests/phone-worktree-changes.test.ts`:

- `bun run test tests/phone-worktree-changes.test.ts tests/phone-read-queue.test.ts`: 28 pass, 0 fail (162 expect() calls, 94.00ms).
- `bun run typecheck`: exit 0, no errors.
- `bun run check:fallow:quick`: exit 0, no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, dead code 0, complexity 0, duplication 0 across 7 changed files.
- Not tried: Windows, macOS, the full test suite, a desktop build, a real phone.

After keeping the open diff in the snapshot while another tab is shown (the hook alone hides it), restoring the comments that say why, and naming the new modules in `docs/architecture.md`:

- `bun run test tests/phone-worktree-changes.test.ts tests/phone-read-queue.test.ts`: 28 pass, 0 fail (163 expect() calls, 86.00ms).
- `bun run test tests/phone-changes-browser.test.ts tests/phone-diff-browser.test.ts tests/phone-places-browser.test.ts tests/phone-live-changes-browser.test.ts`: 41 pass, 0 fail (236 expect() calls, 39.76s).
- `bun run typecheck`: exit 0, no errors.
- `bun run check:fallow:quick`: exit 0, no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in 8 changed files.
- Em dash check (`U+2014`) across the changed lines of `docs/architecture.md`, `src/phone/worktree-changes.ts`, `src/phone/screens/WorktreeScreen.tsx`, and `tests/phone-worktree-changes.test.ts`: none found.
