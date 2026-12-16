# One verification file per issue (issue 971)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0. The change is documentation
only, so no test file covers it.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the changed files.
- Two records in a scratch repository: from a base with
  `docs/verification/README.md`, branch `a` added `1-a.md` and branch `b`
  added `2-b.md`. `git merge b` into `a` and `git rebase b a` both finished
  with no conflict, and `ls -v docs/verification` listed `1-a.md`, `2-b.md`,
  `README.md`. This was a local Git merge, not two pull requests on GitHub.
- The changed lines hold no em dash (searched the diff for U+2014).
- Links checked by hand, as no check in CI reads them: README.md's links
  to `docs/verification/README.md`, that file's link back to
  `../verification.md`, the closing note's link to `verification/README.md`,
  and the links in CONTRIBUTING.md, docs/releasing.md, docs/phone.md, and
  docs/install-windows.md.
- Not tried: two real pull requests merging on GitHub, the full suite.
