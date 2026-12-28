import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { onScreen, phone, setUpPhonePage } from "./support/phone-page";
import { KEY, row, tapTab, press, back, tabShown, header, openAt, scrollTo, isAt } from "./support/phone-places";

/*
 * The Goal of issue 911: closing the phone app, or the phone putting it away, loses nothing of the place. What it runs
 * on: ./support/phone-places.ts.
 */

setUpPhonePage();

describe.skipIf(browserPath === null)("the phone app opened again", () => {
	test("is on the file it was on, scrolled where it was, and Back goes to the list where that was", async () => {
		const { origin } = await openAt("two");
		await tapTab("files");
		await phone!.until(`document.querySelector("[data-tree-path=src]")`, "the tree was read");
		await press("[data-tree-path=src]");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder opened");
		await scrollTo("[data-panel=files] .scroller", 900);
		await press("[data-tree-path='file-25.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 3000);

		await phone!.open(`${origin}/`);
		await onScreen("file");
		expect(await header()).toBe("file-25.txt");
		await isAt("[data-file=text]", 3000);
		await back();
		await onScreen("worktree");
		expect(await tabShown()).toBe("Files");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder is still open");
		await isAt("[data-panel=files] .scroller", 900);
	});

	test("is on the file where it was, also when the file is read once more under the strip that says so", async () => {
		const { origin, state } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path='file-05.txt']");
		await onScreen("file");
		await scrollTo("[data-file=text]", 3000);

		// The file shows from the first read; the workspace's answer asks for a second, which ends only when told to.
		const second = Promise.withResolvers<void>();
		state.fileReads = 0;
		state.laterReads = second.promise;
		await phone!.open(`${origin}/`);
		await onScreen("file");
		await phone!.until(`document.querySelector("[data-file=text] .pull")?.offsetHeight > 0`, "the file showed, being read again");
		second.resolve();
		await phone!.until(`document.querySelector("[data-file=text] .pull")?.offsetHeight === 0`, "the second read ended");
		await isAt("[data-file=text]", 3000);
	});

	test("is on the Files list it was on, read again from nothing, with its folder open and where it was scrolled", async () => {
		const { origin } = await openAt("two");
		await tapTab("files");
		await press("[data-tree-path=src]");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder opened");
		await scrollTo("[data-panel=files] .scroller", 900);

		await phone!.open(`${origin}/`);
		await onScreen("worktree");
		expect(await tabShown()).toBe("Files");
		await phone!.until(`document.querySelector("[data-tree-path='src/inner.txt']")`, "the folder is still open");
		await isAt("[data-panel=files] .scroller", 900);
	});

	test("is on the diff it was on, at the same line, and on the Changes list at the same row though files came above it", async () => {
		const { origin, state } = await openAt("two");
		await tapTab("changes");
		// Far enough that the row tapped is all in view: a tap scrolls a row into view first, which would move the place.
		await scrollTo("[data-panel=changes]", 1250);
		await press("[data-file-path='changed-30.txt']");
		await onScreen("diff");
		await scrollTo(".diff-pane", 2000);

		await phone!.open(`${origin}/`);
		await onScreen("diff");
		expect(await header()).toBe("changed-30.txt");
		await isAt(".diff-pane", 2000);

		// Back to the list, then the app again: on the list now. Two files changed above the place meanwhile.
		await back();
		await isAt("[data-panel=changes]", 1250);
		const topOf = () => phone!.evaluate<number>(`Math.round(document.querySelector("[data-file-path='changed-30.txt']").getBoundingClientRect().top)`);
		const before = await topOf();
		await phone!.until(`JSON.parse(localStorage.getItem("${KEY}")).worktrees.at(-1)[1].showing === null`, "the place was written");
		state.changed = [{ ...state.changed[0]!, path: "added-1.txt" }, { ...state.changed[0]!, path: "added-2.txt" }, ...state.changed];
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("[data-panel=changes]")?.scrollTop > 1250`, "the list moved down by the new rows");
		expect(Math.abs((await topOf()) - before)).toBeLessThan(2);
		expect(await tabShown()).toBe("Changes");
	});

	test("is on the session it was on; each worktree brings back its own last tab, session, and file", async () => {
		const { origin } = await openAt("one");
		await press("[data-session=b]");
		await onScreen("terminal");
		await phone!.until(`localStorage.getItem("${KEY}")?.includes('"showing":"session"')`, "the place was written");
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=b]")`, "the session showed again");

		await back();
		await onScreen("worktree");
		await back();
		await onScreen("workspace");
		await phone!.tap(row("two"));
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		await tapTab("files");
		await press("[data-tree-path='file-03.txt']");
		await onScreen("file");
		await back();
		await onScreen("worktree");
		await back();
		await onScreen("workspace");

		await phone!.tap(row("one"));
		await phone!.until(`document.querySelector("[data-screen=terminal][data-session=b]")`, "the first worktree's session");
		await back();
		await onScreen("worktree");
		// What Back left is what the app opens on: the tabs, not the session under them.
		await phone!.until(`JSON.parse(localStorage.getItem("${KEY}")).worktrees.at(-1)[1].showing === null`, "the place was written");
		await phone!.open(`${origin}/`);
		await onScreen("worktree");
		expect(await tabShown()).toBe("Sessions");
		await back();
		await onScreen("workspace");
		await phone!.tap(row("two"));
		await onScreen("file");
		expect(await header()).toBe("file-03.txt");
	});
});
