# Containers on a phone (issue 1621)

Run on Linux x86_64. Browser tests ran headless over the phone's demo and a
real phone bridge. No real Docker was used on the phone side, and nothing was
tried on an iPhone.

## Commands

- `bun run test tests/{containers,containers-view,engine-drift,phone-protocol,phone-containers}.test.ts*
  tests/phone-{places,demo-engine,handlers,socket-engine,commit-screens,appearance,first-load,removal,chops-view,section}*.test.ts*
  tests/engine-contract/{mock,bun,phone}.test.ts` with the theme, settings,
  side panel, sidebar, palette, store, and WebKit list tests, 72 files: 1506
  pass, 1 skip, 2 fail. Both failures were fixed, and
  `bun run test tests/containers.test.ts tests/phone-appearance.test.ts
  tests/phone-containers-browser.test.ts` then had 37 pass, 0 fail.
- `bun run test tests/containers-browser.test.ts tests/phone-containers.test.tsx`:
  19 pass, 0 fail.

After the review's changes:

- `bun run test tests/phone-containers.test.tsx
  tests/phone-containers-browser.test.ts tests/phone-bridge.test.ts
  tests/phone-appearance.test.ts`: one failure, the bridge's list of writing
  calls, now updated. `bun run test tests/phone-bridge.test.ts`: 0 fail.
- `bun run test:change --quick`: 8678 pass, 7 skip, 0 fail.
- `bun run test:webkit tests/phone-containers-browser.test.ts`: 4 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues.
- `bun run check:build`: passes. The phone's first script is 699.5 kB, under
  the limit of 700.

After rebasing onto `origin/main` (52ff3de0): `bun run typecheck` and
`bun run check:build` passed (first script 699.49 kB). The first push's
`check:audit` asked for a test of `ContainersPanel` outside the browser. With
four added to `tests/phone-containers.test.tsx` (17 pass, 0 fail),
`bun run check:audit` passed, and so did `bun run typecheck`.

CI's first run failed one test, `tests/phone-chops-browser.test.ts`, whose
list of the Views sheet lacked Containers. With it added, `bun run test` of the
11 test files that open the sheet had no other failure, and
`bun run test tests/phone-chops-browser.test.ts` passed.
