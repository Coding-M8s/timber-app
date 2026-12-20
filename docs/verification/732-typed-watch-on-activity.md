# Check a Terminal chip's foreground only when its shell is active (issue 732)

Run on Linux x64 (kernel 7.2) with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/typed-watch.test.ts tests/foreground.test.ts tests/terminals-kept.test.ts`: 87 pass, 0 fail.
  The typed watch tests cover, on a hand-moved clock: an idle shell read only
  at the 30 s safety check; activity reading only that shell, at once; an agent
  typed at the prompt marked within a second; the quiet check 1.5 s after the
  last activity clearing the mark of an agent that quit; a shell streaming
  output for 10 s read 19 to 21 times, with no timer per part of output; a
  safety check counting as the shell's last check; activity of a session that
  is no watched shell reading nothing; nothing read before start and no timer
  left after stop; a mark that throws ending neither the safety checks nor the
  quiet check. The foreground tests cover the time-based rereads of a staying
  group, a check of one shell keeping what was read for the others, and
  forgetting a shell no check asked about for a minute, and a check whose timer
  fired half a millisecond early still rereading a group due again (it fails
  with the 20 ms allowance set to 0). The kept-sessions test
  covers activity heard on output, on typed input, and on adoption, and not on
  empty output.
- `bun run test tests/terminals.test.ts tests/session-sleep.test.ts tests/idle-sleep.test.ts`: 219 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 8 changed files.
- Not tried: the desktop app by hand, macOS, Windows, the full suite.
