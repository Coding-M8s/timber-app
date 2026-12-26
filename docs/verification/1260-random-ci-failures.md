# Three more tests that failed at random in CI (pull request 1260)

Run on Pop!_OS 24.04, x86_64, with Bun 1.4.5, Git 2.43.0, Timber 0.5.6, Google Chrome 151.0.7922.137, and WebKitGTK 2.52.6, on 2026-12-26. Follows issues 1026 and 1130.

## Chrome does not start within 20 seconds

- CI runs 50875818911, 51027745914, and 51119111788: "The browser did not start", in the first browser tests of a shard only, about 27 seconds after the shard began.
- The logs of 14 passing CI runs: the first browser test of a shard ended 2.5 to 21.2 seconds after the shard began. The same file, first in shard 1, took from 4.3 to 21.2 seconds.
- Not made to fail here: this disk is fast and Chrome was in memory.
- With the step, in CI run 51972826085: it took 1.5 to 11.4 seconds, and the first browser test of each of the five shards then ended 4.8 to 6.7 seconds after the shard began.
- Chrome started once like the step does, three times here: exit 0 in under 0.5 seconds each.

## "a selection on a diff's line fills the box"

- CI runs 51000425462 and 51137139748: the box was empty, where `retries = 5` was expected.
- A temporary probe, not committed, held the language's load in `DiffText.tsx` until the test had seen its selection stay. Old wait: `0 pass, 5 fail`, with CI's error. New wait: `5 pass, 0 fail`.
- A fixed delay of 1 second did not fail with the old wait: the box opened before the colors came. It is not evidence.
- `bun run test tests/search-files-browser.test.ts --parallel=1 --rerun-each=20 -t "a selection on a diff's line fills the box"`: 20 pass, 0 fail. The whole file, once: 15 pass, 0 fail.

## A WebKitWebProcess left after the desktop app quit

CI runs 50646739042, 50783705431, and 51006863264, and on main 51972056364. A temporary probe opened the app with a shell, quit it, and timed how long the sandbox's processes ran on.

| Where | Quits | Result |
|---|---|---|
| This machine, six at once on three cores | 150 | none left |
| The same with Mesa's software GL asked for, on four cores | 150 | none left |
| Ubuntu 24.04 container with no GPU, four at once on four cores | 120 | none left |
| The same container, eight at once on two cores | 124 | 1 left at 12 seconds, others gone after 9.5 to 11.5 |
| The same, watched for 45 seconds, with gdb | 112 | 14 still ran after 4 seconds; those whose core dump was seen to begin did so at 10.5 to 13.6 seconds and were gone after 20.5 to 35.5 |
| The same load with the fix, without gdb | 128 | all gone, the slowest after 9.7 seconds |

- In the 12 second case every thread was in `do_exit` but `WatchDogQueue`, WebKit's 10 second watchdog, which was in `anon_pipe_write`: the core dump going to `/usr/share/apport/apport`.
- In all 14 stacks gdb took, the main thread was in LLVM, called by Mesa.
- gdb stops the process while it reads, so the times of that run are somewhat long.
- No quit in the run with the fix reached the watchdog. So the web process was sent SIGABRT by hand: with `prlimit --core=1` it was gone after 12 and 14 ms, without it after 119 and 120 ms on this machine, where the crash reporter skips a crash it already has a report of.
- Not shown: that the CI failures had this cause. Their logs name only the process.

## Commands and results

- `bun run test tests/release-workflow.test.ts tests/webkit-tests.test.ts`: 21 pass, 0 fail. The new case failed before the workflows had the step.
- `bun run test:desktop`: 2 pass and 3 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with one warning, that `prlimit` joined `ignoreBinaries`.
- CI run 51972826085: every test job passed. `fallow` failed on the CRAP score of the new `describeLeftProcess`, which was then split.

These, but for the CI run, ran before the rebase onto f2acfb34, which had no conflicts.

## Not run

The full suite and the WebKit browser tests, which CI runs, the release workflow, macOS, and Windows.
