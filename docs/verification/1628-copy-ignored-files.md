# Choosing which ignored files are copied (issue 1628)

Machine: Linux x86_64, Bun 1.4.5, Git 2.56.1, Timber 0.5.10 (released, has no
`[copy_ignored]`), and Timber's `main` at 22bd1d9 (has it,
Coding-M8s/timber#385, in no release yet).

## Commands

- `bun run typecheck`: passed.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with complexity
  warnings in functions this change grew.
- `bun run test <files>` on 54 files, the Settings, setup wizard, and Timber
  settings tests, the browser ones included: 1041 pass, 0 fail.

## Against Timber itself

A script drove `createTimberSettings` (src/bun/timber-settings.ts), in a
temporary home folder and repository.

With Timber's `main`: a machine list saved; a repository list replaced it; a
save that left the key out kept the table; turning copying off kept the list;
`false` left nothing effective; `null` brought the machine's list back; and
`../key` was refused as `copy_ignored.files.1 is invalid`.

With Timber 0.5.10: every draft that had the key, a table, `false`, or `null`,
was refused with the app's message that this Timber cannot copy ignored files,
and nothing was written. A save without the key worked.

## Not tried

No worktree was created from a saved list with the app, no desktop build was
run, and nothing was tried on Windows (issue 1690) or macOS.
