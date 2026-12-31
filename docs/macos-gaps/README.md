# What is missing or untested on macOS

macOS is not supported yet, because there is no reliable way to test on it.
This folder, with [the old list](../macos-gaps.md), is the to-do list for when
there is. It holds what a change left out on macOS, or shipped without trying
it there, so nothing is forgotten. The old list takes no new lines.

No GitHub issue is needed for a gap here. On Windows, something missing or
broken does get one, and something only untried goes in
[the Windows folder](../windows-gaps/README.md); see
[AGENTS.md](../../AGENTS.md).

## One file per issue

- **Add a file** in the same pull request as the change that skips macOS. It is
  named by issue number and a few words:
  `docs/macos-gaps/<issue>-<short-name>.md`. A change with no issue uses its
  pull request's number, so its file is named once the pull request is open. A
  later pull request for the same issue adds to that issue's file.
- **Say whether the part is not built or only not tried**, what to try, where
  in the code or docs to start, and which tests skip macOS.
- **Delete the file** once everything in it is cleared or has its own issue.
  When only part of it is, leave the rest. A part that is not built is cleared
  by the pull request that builds it and tests it on a real Mac. A part that is
  only untried is cleared once the test passed and is recorded in
  [docs/verification](../verification/README.md).

`ls -v docs/macos-gaps` lists the files in issue order.

Pull requests for different issues add different files, so they never change
the same lines. When every gap was a line added to one list, open pull requests
conflicted there, and each merge could send the others back to rebase.

## Shape

```markdown
# Stash from the Changes menu (issue 930)

- **State:** not tried (or "not built").
- **Try:** Stash on one file and on several, with renamed and untracked files.
- **Start at:** `src/bun/stash-files.ts`
- **Tests that skip macOS:** none.
```
