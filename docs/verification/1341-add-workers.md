# Add running workers to the orchestrator's plan (issue 1341)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Fallow 3.51.0. Browser
tests run the mock engine in the browser the test helpers find.

- `bun run typecheck`: no errors.
- `bun run test <132 files>`: 2844 pass, 4 skip, 0 fail. The files are every
  test that imports a changed module, the orchestration, crew, plan, dispatch,
  follow-up, arena, theme, appearance, stylesheet, engine contract, engine
  drift, and Settings search tests, and among them the new
  `tests/crew-added.test.tsx`.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn:
  complexity and styling warnings, no dead code and no new duplication. It
  estimates CRAP without coverage here; the pre-push hook and CI measure it.
- Not tried: a desktop build, a real agent or Timber worktree, a phone device,
  Windows, macOS, and the full test suite.
