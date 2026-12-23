# Done and Clean up merged preview from the last listing (issue 1200)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.6:

- `bun run test tests/done.test.ts tests/phone-removal.test.ts tests/launch-listing.test.ts tests/recent-listings.test.ts tests/repository-list.test.ts`:
  133 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues. It lists 3 inherited findings.

## Clean up merged's check time, before and after

`bun measure.ts <this worktree> 5`, a script that is not in the repository,
run once on the code before the change and once after it. It:

1. clones this repository to a temporary folder and adds 10 linked worktrees,
   each with one commit merged into `main` and 1,000 ignored files in
   `node_modules`;
2. builds the reader, the kept listings, the repository list, the repository
   watcher, and `createDone` from `src/bun`, as `src/bun/index.ts` does, but
   without the listing pace, with the installed Timber;
3. asks for all 10 previews through `sharePreviews`, four at a time, as the
   Clean up merged dialog does, and times them until the last one answers.

Every run previewed 10 of 10 worktrees.

| Listing | Before: time | Before: reads | After: time | After: reads |
|---|---|---|---|---|
| Read a second ago | 6.3 to 7.3 s | 10 | 2.4 to 2.5 s | 0 |
| None usable | 6.0 to 6.5 s | 10 | 3.2 to 3.4 s | 1 |

A read is one reload of the repository, which runs `timber ls` once. The
watcher heard no change during any round of previews, so a preview does not
make the app forget the listing the next one uses. It did hear a commit made
in one of the worktrees afterwards, so it was working.

## Known limits

- With `TIMBER_APP_REPOS` no listing is kept, so every preview still reads.
- A worktree the last listing does not name is read again for each preview
  that asks, not shared, and can cost two reads before it is refused.

Not tried: Windows, macOS, the dialog's own time in the window, a desktop
build, the full suite.
