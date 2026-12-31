# What has not been tried on Windows

These parts of the app should work on Windows, but nobody has tried them
there. Work through them when you have a Windows machine at hand. Lines added
before this folder came are in [the old list](../windows-gaps.md), which takes
no new lines.

What is known to be missing or broken is not here. It has an issue with the
[`windows` label](https://github.com/Coding-M8s/timber-app/issues?q=is%3Aissue+is%3Aopen+label%3Awindows).
Docs, tests, CI, and developer scripts do not belong here either. See
[AGENTS.md](../../AGENTS.md) for the whole rule.

## One file per issue

- **Add a file** in the same pull request as the change that was not tried on
  Windows. It is named by issue number and a few words:
  `docs/windows-gaps/<issue>-<short-name>.md`. A change with no issue uses its
  pull request's number, so its file is named once the pull request is open. A
  later pull request for the same issue adds to that issue's file.
- **Say what to try**, where in the code or docs to start, and which tests skip
  Windows.
- **Read the folder and the old list** when you work on a `windows` issue. Try
  what is near your change while you are on Windows, and update them in the
  same pull request.
- **It works:** record the result in
  [docs/verification](../verification/README.md). Delete the file once
  everything in it was tried or has its own issue. When only part of it was
  tried, leave the rest.
- **It fails:** open an issue with the `windows` label that says what you saw,
  and take that part out of the file.

`ls -v docs/windows-gaps` lists the files in issue order.

Pull requests for different issues add different files, so they never change
the same lines. When every gap was a line added to one list, open pull requests
conflicted there, and each merge could send the others back to rebase.

## Shape

```markdown
# Stash from the Changes menu (issue 930)

- **Try:** Stash on one file and on several, with renamed and untracked files.
- **Start at:** `src/bun/stash-files.ts`
- **Tests that skip Windows:** `tests/stash-files.test.ts`, or "none".
```
