# The phone row layout test waits for every repository's pull requests (issue 1448)

`pairedDesktop` in `tests/phone-row-layout-browser.test.ts` waited for any merged
row. The phone reads pull requests two repositories at a time, so the merged
rows of `timber` or `api-server` could end the wait before `storefront` was read.
It now waits until the pull requests of every sample repository that has them,
or says why it cannot read them, show on the page.

Run on Linux x64 with Bun 1.4.5, Git 2.43 and Google Chrome 151.0.7922.137.

To confirm the cause, the phone's read of `storefront` alone was held back with
a temporary wrapper around the bridge's handlers, not committed:

```ts
function held<H extends { readPullRequests: (...args: any[]) => Promise<unknown> }>(handlers: H): H {
	const read = handlers.readPullRequests;
	return { ...handlers, readPullRequests: async (...args: any[]) => {
		if (JSON.stringify(args).includes("/work/storefront")) await Bun.sleep(2000);
		return read(...args);
	} };
}
// handlers: held({ ...otherReads, ...phoneHandlers(engine as unknown as PhoneCore) }),
```

`bun run test tests/phone-row-layout-browser.test.ts`, once each:

- Held back, new wait: 3 pass, 0 fail.
- Held back, old wait: 2 pass, 1 fail. The color test failed on
  `expect(await colorOf("chore/ci-cache")).toBe(purple)`, expected
  `rgb(199, 155, 242)`, received `rgb(236, 236, 239)`. This is the check that
  failed in CI, with the dark theme's colors in place of the light one's.
- Not held back, new wait, wrapper removed: 3 pass, 0 fail.

Other checks:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.
- Not tried: load or repeated runs (the issue rules them out), WebKit, macOS,
  Windows, the full suite.
