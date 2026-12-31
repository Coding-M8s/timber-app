# Keep a list of my computers (issue 1648)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, and the pinned Google Chrome for
Testing 159 for the browser tests.

Before the review fixes and the last split of `add` in `src/shared/computers.ts`:

- `bun run test` of 46 related files (the computers tests, both engine
  contracts and the phone and desktop ones, the phone's saved-desktop tests,
  the secret store, the store, and the Settings tests): 1231 pass, 0 fail.
- `bun run test:screens:update`: 32 pass. Every kept Settings screen was drawn
  again for the new entry in the list, and `settings-computers.png` is new.

After the split:

- `bun run test tests/computers.test.ts tests/computer-link.test.ts tests/computers-section.test.tsx tests/settings-computers-browser.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`:
  334 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run check:build`: exit 0, no size warning.

After the review fixes:

- `bun run test tests/settings-computers-browser.test.ts tests/app-identity.test.tsx tests/computers.test.ts tests/computers-section.test.tsx tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`:
  352 pass, 0 fail.
- `bun run typecheck`: no errors.

`tests/computer-link.test.ts` pairs with the real phone bridge on 127.0.0.1,
with the keys in a keyring in memory: two computers stay after a restart, one
that is off is unreachable, removing one deletes its entries, and no link,
token, or key reaches the console or an error.

Not tried: a real second computer, the built desktop app, the system keyring,
an `https` address, Windows, macOS, the full suite.

After the rebase onto `95c7b63c` (issues 1614 and 1697), with no conflicts:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: exit 0.
- The tests were left to CI.

After the rebase onto `5cae22cc`, with conflicts in `src/bun/engine-core.ts`
(both sides changed the list of the core's requests) and in the kept Settings
screens:

- `bun run test:screens:update`: 32 pass, 0 fail. The screens were drawn again
  from the merged code.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:build`:
  pass.
- The other tests were left to the pre-push hook and CI.
