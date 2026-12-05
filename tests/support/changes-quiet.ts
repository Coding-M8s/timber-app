import { afterAll, beforeAll, beforeEach } from "bun:test";
import { type BrowserPage, openSidebarPage } from "./browser";

/**
 * What the tests of the Changes list while the file watch reports changes
 * share. They are two files, the 30-second test alone, so no one file holds a
 * CI shard up on its own (issue 584).
 */

export const STORE = "window.timberTestStore";
export const ENGINE = "window.timberTestEngine";

const FILES = ["a", "b", "c"].map(name => ({
	change: { area: "unstaged", kind: "modified", path: `src/${name}.ts`, previousPath: null, added: null, removed: null, version: "" },
	patch: `diff --git a/src/${name}.ts b/src/${name}.ts\n--- a/src/${name}.ts\n+++ b/src/${name}.ts\n@@ -1 +1 @@\n-a\n+b\n`,
}));

/** Sees, from now on, whether a dimmed list or a spinner ever drew, and the lowest opacity the list had. */
export const WATCH = `(() => {
	const seen = { dimmed: false, spinner: false, lowest: 1 };
	window.__seen = seen;
	const look = () => {
		if (document.querySelector(".change-groups.refreshing, .changes-clean.refreshing")) seen.dimmed = true;
		if (document.querySelector(".changes-spinner")) seen.spinner = true;
		const list = document.querySelector(".change-groups, .changes-clean");
		if (list) seen.lowest = Math.min(seen.lowest, Number(getComputedStyle(list).opacity));
	};
	new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
	const frame = () => { look(); requestAnimationFrame(frame); };
	frame();
})()`;

/**
 * Opens the sample page once, and before each test shows the feature
 * worktree's Changes with three modified files and the person's own reads
 * ended. Hands the page over once and the repository's path before each test.
 */
export function openQuietChanges(use: (page: BrowserPage) => void, useRepository: (path: string) => void): void {
	let page: BrowserPage | undefined;
	let repositoryPath = "";

	beforeAll(async () => {
		page = await openSidebarPage();
		use(page);
	}, 60_000);

	afterAll(async () => {
		await page?.evaluate(`${ENGINE}.announceChangesEvery("x", null)`).catch(() => {});
		await page?.close();
	});

	beforeEach(async () => {
		await page!.resize(1400, 900);
		await page!.reload();
		await page!.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		repositoryPath = await page!.evaluate<string>(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
			return repository.path;
		})()`);
		useRepository(repositoryPath);
		await page!.until(`document.querySelectorAll(".change-file").length === 3`, "the files showed");
		// The reads of getting here are the person's, and show their spinner: let them end before watching.
		await page!.until(`${STORE}.getState().operations.length === 0 && !document.querySelector(".changes-spinner")`, "the first reads ended");
	}, 30_000);
}
