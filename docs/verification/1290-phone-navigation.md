# Phone: one module for the current screen and where Back goes (issue 1290)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/phone-navigation.test.ts tests/phone-app-parts.test.ts tests/phone-places.test.ts tests/phone-reconnect.test.ts tests/phone-current-desktop.test.ts tests/phone-setup-waits.test.ts`:
  first run 110 pass, 1 fail (`open` kept the caller's object, so opening the
  same one again was no change of screen). After the fix,
  `tests/phone-navigation.test.ts` and `tests/phone-places.test.ts`: 44 pass,
  0 fail. All six again, after the docs: 111 pass, 0 fail.
- `bun run test tests/phone-{places,screens,page,new-worktree,new-worktree-sources,issues,orchestration,dispatch,arena,keep,repositories,connection,connection-log,home-screen,live,workflows,actions,bots,pull-request}-browser.test.ts`:
  147 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed
  files.
- Not tried: a real phone, Safari, the full suite.
