# Windows: shown commands are written for PowerShell (issue 1372)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1.windows.1,
Windows PowerShell 5.1.26100.10248, and PowerShell 7.7.1 (the portable zip of
the PowerShell release, unpacked in a temporary folder and not installed).

## What PowerShell passes on

A program that prints its arguments was started from both, with the text
given to `-EncodedCommand`:

| Text | 5.1 | 7.7.1 |
| --- | --- | --- |
| `''` | no argument | an empty one |
| `'say "hi" now'` | `say hi now` | `say "hi" now` |
| `'say \"hi\" now'` | `say "hi" now` | `say \"hi\" now` |
| `'C:\a b\'` | `C:\a b"` | `C:\a b\` |
| `-a.b` | `-a` and `.b` | `-a` and `.b` |
| `'--%' x` | `x` | `x` |
| `~` | `~` | the home folder |
| `--% ""` | an empty one | `""` |

So no single spelling of an empty argument or of a double quote suits both.
With `$PSNativeCommandArgumentPassing = 'Legacy'`, a plain variable to 5.1,
7.7.1 follows the old rules too, and the one spelling for those rules arrives
right in both. That is what a command with such a word is shown with.

1,227 commands made by `powershellLine` (27 chosen, 500 random from the
characters left bare, 700 random with quotes, backslashes, curly quotes,
spaces, line breaks, and PowerShell's own characters) were run in each:

- PowerShell 7.7.1: all 1,227 arrived as they were.
- Windows PowerShell 5.1: 1,216 did. The other 11 each hold a word whose every
  space comes after an odd number of double quotes, such as `"a b"`, which 5.1
  splits at the space. `tests/powershell-line.test.ts` holds that case as it
  is.

## With the real Timber

In a throwaway repository in a folder named `it's a repo`, the text shown for
New worktree (`feat/it's lock 1`, with a real path in place of
`<temporary file>`) and for Done's preview was run in 5.1 and, with another
name, in 7.7.1, with Timber 0.5.9. Each made the worktree, and each preview
answered with its record.

## Tests

- `bun run test tests/powershell-line.test.ts tests/command-style.test.ts tests/command-line.test.ts tests/phone-secure-channel.test.ts tests/phone-socket-engine.test.ts`:
  92 pass, 0 fail. The round trip in `tests/powershell-line.test.ts` ran in
  Windows PowerShell 5.1.
- `bun run test tests/powershell-line.test.ts` with PowerShell 7.7.1 on the
  PATH: 9 pass, 0 fail, the round trip in both.
- `bun run test` with the 134 test files, browser tests left out, that name a
  changed module: 3309 pass, 593 skip, 1 fail. The failure is the real-Timber
  Config folder case of `tests/agent-skill.test.ts`, which compares `\` with
  `/` in a path and is one of the 13 of issue 1386 that fail on main here.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit code 0. It gates
  no new finding.

After a rebase onto f619f02f (the phone's new pairing check met the welcome,
and the phone now takes the style when the desktop says `ready`):

- `bun run test` with the 142 test files, browser tests left out, that name a
  changed module: 3449 pass, 593 skip, 1 fail, the same one.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit code 0 each.

The pre-push hook's `bun run check:audit` ran 597 related test files: 210414
pass, 1164 skip, 16 fail, so it refused the push. The 16 are in
`tests/engine-contract/bun.test.ts`, `tests/cli-first-setup.test.ts`,
`tests/agent-skill.test.ts`, `tests/backups.test.ts`,
`tests/phone-uploads.test.ts`, `tests/worktree-subfolder.test.ts`,
`tests/agent-conversations.test.ts`, and `tests/agent-worktrees-read.test.ts`.
`bun run test` with those eight files gives 224 pass and the same 16 failures
by name on a clean clone at f619f02f and on this branch (issue 1386).

## Not tried

- The desktop window and a real phone: the style each sets was checked by
  tests of the parts only, and the window's setting of it has no test.
- Commands whose program is a `.cmd` file or a PowerShell script, such as an
  npm agent's: cmd.exe and the script read the arguments again.
- Linux and macOS: the POSIX text is checked by the tests above on Windows.
