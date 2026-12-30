# A list of what was not tried on Windows (pull request 1642)

Run on Linux x64 with Bun 1.5.0 and Git 2.98.0. The change is documentation
only, so no test file covers it.

- `bun run typecheck`: exit 0.
- `bun run check:fallow:quick`: exit 0.
- The relative links in `docs/windows-gaps.md` and `docs/macos-gaps.md` all
  lead to files that exist.
- All 19 open issues with the `windows` label were read. For the 11 that stay
  open as something missing or a bug, the code each one names was looked at,
  and still has the gap. Nothing was run on Windows.
