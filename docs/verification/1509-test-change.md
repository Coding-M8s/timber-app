# Running only the tests a change can break (issue 1509)

## Measurement

[Measure a test choice run 52454370492](https://github.com/Coding-M8s/timber-app/actions/runs/52454370492),
development part, on GitHub Actions (ubuntu-24.04). The command scored was
`bun "$CHOICE_TOOLS/scripts/test-change.ts" --paths --as-recorded --base "$CHOICE_BASE"`,
with the maps of recording runs 52452084731 and 52453045069 united (both of
one commit, whose `src/` is that of the measured commit). The measured commit
is the branch as it was before its commits were squashed. One change to the
choosing came after it and is not measured: a class spelled in a new file no
longer adds the tests of its importers, which can only pick fewer files.

The full run is `bun run test` on Linux. The desktop, WebKit, and Windows
runs are left out.

### Misses

| Cases | Caught by the full run | Missed by `test:change` | Missed by `bun test --changed` |
| --- | --- | --- | --- |
| Planted bugs (200 planted, 77 escaped both) | 123 | 0 | 34 |
| Past failed runs (92, 30 did not fail again) | 62 | 0 | 26 |

185 of 185 caught, so there is no miss to explain. This does not show 99.9%:
with no miss in 185 cases, the miss rate is below about 1.6% at 95%
confidence. Showing 0.1% would take about 3,000 caught bugs.

### Time

Sum of test file durations, and computed job minutes (median, 90th
percentile, worst):

| Changes | `test:change` | Full suite |
| --- | --- | --- |
| Merged pull requests (100) | 3280 s, 3927 s, 4816 s; 21, 24, 32 min | 4104 s, 4813 s, 4818 s; 24, 32, 32 min |
| Past failed runs (92) | 2158 s, 3743 s, 4555 s; 16, 24, 24 min | 2641 s, 4119 s, 4818 s; 16, 24, 32 min |
| Planted bugs (200) | 223 s, 1612 s, 4715 s; 2, 9, 24 min | 4819 s; 32 min |

**The goal of about 2 machine minutes for the median past change is not
reached.** 18 of the 100 merged pull requests need 2 job minutes or less, as do
135 of the 200 one-place planted bugs.

### What the time is spent on

A static breakdown of the choice for 100 development merged pull requests (the
same map and code, no test run; its median, 3723 s, differs from the measured
one because it uses today's durations for every file). "Alone" is the time of
the files a reason picks, whatever else picks them too.

- **Functions that changed**: 2263 s alone at the median, in 82 changes. Most
  of it is a few functions that every browser test runs: `createAppStore` and
  `createMockEngine` (each in 23 of the 100 changes), `createDispatchRunner`,
  `createEngineEventHub`, and the preference and agent lookups. A new method in
  the store or the engine changes the function that builds them, and the
  records cannot say which part of it a test used.
- **Functions the newer map does not have**: in 44 changes, and at least
  2140 s alone in a quarter of them. This comes from measuring past changes
  against a map recorded later. In daily use the comparison is with the map's
  own commit, so it does not happen.
- **Unknown records** (8 test files): 178 s on every change.
- **Files read as text**: 98 s alone at the median.

Past changes are compared with a map recorded after them. That map can also
lack a dependency they had, so these figures can be off in both directions.
Planted bugs are chosen for as in daily use.

## Local checks

Linux x64, Bun 1.4.5.

- `bun run typecheck`: no errors.
- `bun run test tests/test-change*.test.ts tests/record-parts.test.ts tests/test-choice-*.test.ts tests/test-run.test.ts`: pass.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.
- `bun scripts/test-change.ts --list` with a rule added to
  `src/mainview/App.css` and a map of the branch: 185 of 1172 files,
  2150 s of test time, chosen in about 4 s.

Not tried: macOS and Windows (where the command runs every test), and a map
downloaded from `main`, which has none yet.
