# A recorded tour in the README (pull request 1640)

Run on Linux x64 with Bun 1.5.0, Git 2.98.0, ffmpeg n9.1, and Chrome for Testing 159.0.8154.112:

- `bun scripts/record-readme-demo.ts`: seven scenes recorded in 1 min 39 s; `docs/assets/demo.webp` is 7.5 MB.
- The finished file, read frame by frame: 1574 frames, 118.4 s, all lossless.
- The finished file, decoded in Chrome: median 2.9 ms a frame, the slowest 18.4 ms, where a moving frame shows for 33 ms.
- Looked at by eye, in frames from the finished file: the workflow being picked, three of the sweeps between scenes, and every theme. The other scenes were looked at in stills of an earlier recording.
- `bunx --no-install tsc --noEmit`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with 4 complexity warnings. The pre-push hook's audit passed too.
- `bun run test tests/screens-desktop-browser.test.ts`: 9 pass, 1 fail. The Rebase screen differs by 31 pixels, as pull request 1536 records for main.
- Not tried: the recording script on Windows and macOS, and the full suite.

After CI's Fallow job failed on the first push, for three functions of `scripts/readme-demo/scenes.ts` with a CRAP score of 30 or more, they were split into smaller ones. Every other CI job had passed:

- `bunx --no-install fallow --skip dupes --fail-on-issues --format json`: `scripts/readme-demo/scenes.ts` has no function above the limit, and its highest CRAP score is 20.
- `bunx --no-install tsc --noEmit`: no errors.
- `bun scripts/record-readme-demo.ts agent arena orchestration`: the three scenes record at the same lengths as before (15.5, 15.7 and 17.2 seconds). The committed `demo.webp` is still the first recording.
