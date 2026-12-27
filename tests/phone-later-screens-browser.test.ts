import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * The phone page built as it ships, when the screens it loads after its first
 * draw cannot be fetched (issue 1354): the placeholder says so, and Reload
 * gets them once they can be.
 */

const WORKTREE = ".worktree-row[data-path*='-worktrees']";

describe.skipIf(browserPath === null)("the phone page whose later screens did not load", () => {
	let folder = "";
	let server: Bun.Server<undefined>;
	let page: PhonePage;
	let reachable = false;

	const openWorktreeInDemo = async () => {
		await page.until(`document.querySelector(".button-second") !== null`, "Welcome showed");
		await page.tap(".button-second");
		await page.until(`document.querySelector(${JSON.stringify(WORKTREE)}) !== null`, "the demo's list showed");
		await page.tap(WORKTREE);
	};

	beforeAll(async () => {
		folder = await mkdtemp(join(tmpdir(), "timber-phone-later-"));
		await build({ configFile: join(import.meta.dir, "..", "vite.phone.config.ts"), logLevel: "silent", build: { outDir: folder } });
		server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			async fetch(request) {
				const { pathname } = new URL(request.url);
				const file = Bun.file(join(folder, pathname === "/" ? "index.html" : pathname));
				const held = !reachable && pathname.startsWith("/assets/later-screens-");
				return !held && await file.exists() ? new Response(file) : new Response(null, { status: 404 });
			},
		});
		page = await openPhonePage(`http://127.0.0.1:${server.port}/`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
		await server?.stop(true);
		if (folder !== "") await rm(folder, { recursive: true, force: true });
	});

	test("says so, and Reload brings the screen once it can be fetched", async () => {
		await openWorktreeInDemo();
		await page.until(`document.querySelector('[data-screen="later"]')?.textContent.includes("This screen did not load") === true`, "the failed placeholder showed");
		reachable = true;
		await page.tap('[data-screen="later"] .button-main');
		await openWorktreeInDemo();
		await page.until(`document.querySelector('[data-screen="worktree"]') !== null`, "the worktree screen showed");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-screen="later"]') === null`)).toBe(true);
	});
});
