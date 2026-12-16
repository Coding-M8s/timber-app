# What has been verified

Each change records here what was run to check it and what was seen. Record
commands and results as they are run. Do not claim more.

Records written before this folder came (issue 971) are in
[the old record](../verification.md), which takes no new sections. Entries of pull requests that were already open
when this folder came may still merge into it.

## One file per issue

A record is its own file, named by issue number and a few words:
`docs/verification/<issue>-<short-name>.md`, for example
`930-webkit-browser-tests.md`. A change with no issue uses its pull request's
number, so its file is named once the pull request is open. A later pull
request for the same issue adds to that issue's file.

`ls -v docs/verification` lists the records in issue order. Plain `ls` sorts
the names as text, so `1000-...` comes before `930-...`.

Pull requests for different issues add different files, so they never change
the same lines. When all records were appended to the end of one file, any two
open pull requests conflicted there, and each merge sent the others back to
rebase.

## What a record holds

- The machine: operating system and architecture, and the versions of Bun,
  Git, Timber, the browser, or whatever else the check used.
- The exact commands run, such as `bun run test <files>` with the files named,
  and what each printed: pass and fail counts, exit codes, errors.
- What was checked by hand, and what was seen.
- What was not tried: other platforms, the full suite, a real device, a step
  left for a person after merge.
- A later run, such as after a rebase or a fix for CI, goes under the first
  one in the same file, saying what changed.

## Shape

```markdown
# Short title of the change (issue 930)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/a.test.ts tests/b.test.ts`: 40 pass, 0 fail.
- `bun run typecheck`: no errors.
- Not tried: Windows, macOS, the full suite.
```
