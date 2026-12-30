# Phone: read a branch's review, decide, and answer (issue 1520)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.10,
and headless Chrome for the browser tests.

- `bun run test` on the phone, review, engine drift, engine event, desktop
  request, stylesheet, and theme test files for the changed code, and
  `tests/engine-contract/` (bun, phone, mock, desktop): pass.
- `bun run check:audit`: 7657 pass, 0 fail; fallow, with measured coverage, no
  introduced issues in 70 changed files.
- `bun run test:change --quick`: 860 pass, 0 fail; it left out 571 files.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, `bun run check:build`: clean.
- Checked by eye in screenshots of the built phone page's demo, light and
  dark, against the approved design.
- Not tried: a real phone or iPhone, macOS, Windows, a decision saved by a
  real Timber (it needs a GitHub or Bitbucket login), the full suite.
