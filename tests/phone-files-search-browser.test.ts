import { describe, expect, test } from "bun:test";
import { symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { iconFor } from "../src/mainview/file-icons";
import { browserPath } from "./support/browser";
import { disconnectFromSettings, onScreen, phone, setUpPhonePage } from "./support/phone-page";
import { lastBranch, makeWorktree, openFiles, openWorktree, pageHeights, saveBase, treePaths } from "./support/phone-files";
import { fingerprint, git, realTimber } from "./support/timber";

setUpPhonePage();

/*
 * The Goal of issue 915: finding a file from the phone, in headless Chrome over the same chain as
 * ./phone-files-browser.test.ts, on real worktrees. Every wait is on a condition of the page, never on time, and no
 * test asserts how long anything took (the measurements are in scripts/measure-phone-files.ts).
 */

const FILES_TAB = ".tabs .tab:nth-child(3)";
const FIELD = "[data-panel=files] input";

/** Two animation frames: a scroll event of the page's own has been delivered by the second. */
/** Waits for a condition of the page for as long as the test may run, never giving up after the browser support's 5 seconds. */
const until = (expression: string, what: string) => phone!.until(expression, what, true);
const settle = () => phone!.evaluate<void>(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))`);
const scrollerOf = (list: string) => `document.querySelector("[data-scroller=${list}]")`;
const text = (selector: string) => phone!.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);

/** Scrolls a list, and waits for the page to have heard of it. */
async function scrollList(list: string, top: number): Promise<number> {
	await phone!.evaluate(`${scrollerOf(list)}.scrollTop = ${top}`);
	await settle();
	return phone!.evaluate<number>(`${scrollerOf(list)}.scrollTop`);
}

/** Types into the search field and opens the search. */
async function find(query: string): Promise<void> {
	await phone!.tap(FIELD);
	await phone!.type(query);
}

const untilNames = (paths: string[]) => until(`JSON.stringify([...document.querySelectorAll("[data-list=matches] button[data-file-path]")].map(row => row.dataset.filePath)) === ${JSON.stringify(JSON.stringify(paths))}`, `the matches were ${paths.join(", ")}`);

describe.skipIf(browserPath === null || realTimber === null)("finding a file on the phone", () => {
	test("finding by name: rows have the desktop's icons, loaded with the tab; a deep file opens in three taps and from the recent files; the x, Previous, Next, and Copy path; Disconnect forgets the recent files", async () => {
		const worktree = await makeWorktree({
			"README.md": "# r\n", "src/app.ts": "x\n", "package.json": "{}\n", "ok.txt": "ok\n", "one/two/three/needle-file.ts": "export const needle = 1;\n", "one/other.ts": "x\n",
			"lib/a.ts": "a\n", "lib/b.ts": "b\n", "lib/c.ts": "c\n", "other.md": "o\n",
		});
		symlinkSync(join(worktree, "ok.txt"), join(worktree, "link.txt"));
		await openWorktree(worktree);
		const chunks = () => phone!.evaluate<string[]>(`performance.getEntriesByType("resource").map(entry => entry.name).filter(name => /file-icons-[^/]*\\.js/.test(name))`);
		expect(await chunks()).toEqual([]);
		await phone!.tap(FILES_TAB);
		await until(`document.querySelector("[data-panel=files] button[data-tree-path]")`, "the tree was read");
		await until(`[...document.querySelectorAll(".tree-row")].every(row => row.querySelector("img.row-icon")?.complete && row.querySelector("img.row-icon").naturalWidth > 0)`, "every icon drew");
		expect((await chunks()).length).toBe(1);

		const shade = (await phone!.evaluate<boolean>(`matchMedia("(prefers-color-scheme: dark)").matches`)) ? "dark" : "light";
		const iconOf = (path: string) => phone!.evaluate<string>(`document.querySelector("button[data-tree-path='${path}'] img.row-icon").getAttribute("src")`);
		const url = (id: string) => `/assets/material-icons/${id}.svg`;
		expect(await iconOf("src")).toBe(url(iconFor("src", "folder", false, shade)));
		expect(await iconOf("README.md")).toBe(url(iconFor("README.md", "file", false, shade)));
		expect(await iconOf("package.json")).toBe(url(iconFor("package.json", "file", false, shade)));
		// A link is drawn as a file, as the desktop's Files view draws it.
		expect(await phone!.evaluate(`document.querySelector("button[data-tree-path='link.txt']").dataset.kind`)).toBe("link");
		expect(await iconOf("link.txt")).toBe(url(iconFor("link.txt", "file", false, shade)));

		// A folder shows its open icon once it is open, and a name match has its icon too.
		await phone!.tap(`button[data-tree-path="src"]`);
		await until(`document.querySelector("button[data-tree-path='src/app.ts']")`, "src was read");
		expect(await iconOf("src")).toBe(url(iconFor("src", "folder", true, shade)));
		await until(`document.querySelector("button[data-tree-path='src'] img.row-icon").complete && document.querySelector("button[data-tree-path='src'] img.row-icon").naturalWidth > 0`, "the open icon drew");
		await find("app");
		await untilNames(["src/app.ts"]);
		expect(await phone!.evaluate(`document.querySelector("button[data-file-path='src/app.ts'] img.row-icon").getAttribute("src")`)).toBe(url(iconFor("app.ts", "file", false, shade)));

		// The x clears the text and leaves the search in one tap; with nothing typed it closes the search.
		await phone!.tap(`button[aria-label="Clear the search"]`);
		await until(`document.querySelector("[data-list=tree]") && document.querySelector("[data-bar=path]")`, "the tree and its bar came back");
		expect(await phone!.evaluate(`document.querySelector("${FIELD}").value`)).toBe("");
		await phone!.tap(FIELD);
		await until(`document.querySelector("button[aria-label='Close the search']")`, "the search opened again");
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-panel=files] .find-choice button")].map(button => button.textContent)`)).toEqual(["Names", "Text"]);
		await phone!.tap(`button[aria-label="Close the search"]`);
		await until(`document.querySelector("[data-list=tree]")`, "the tree came back");

		// Three folders deep, with the Files tab shown: a tap on the field, the name typed, a tap on the match.
		let taps = 0;
		const tap = async (selector: string) => {
			taps += 1;
			await phone!.tap(selector);
		};
		await tap(FIELD);
		await until(`document.querySelector("[data-list=matches] .empty")?.textContent === "Files you open show here."`, "nothing was opened yet");
		await phone!.type("needle");
		await untilNames(["one/two/three/needle-file.ts"]);
		await tap(`button[data-file-path="one/two/three/needle-file.ts"]`);
		await onScreen("file");
		expect(taps).toBeLessThanOrEqual(3);
		expect(await text("[data-screen=file] h1")).toBe("one/two/three/needle-file.ts");
		expect(await phone!.evaluate(`JSON.parse(localStorage.getItem("timber-phone-recent-files"))`)).toEqual([[worktree, ["one/two/three/needle-file.ts"]]]);

		// Back to the search: the same text and the same list. Then leave the worktree and come back.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await untilNames(["one/two/three/needle-file.ts"]);
		expect(await phone!.evaluate(`document.querySelector("${FIELD}").value`)).toBe("needle");
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		// Going into the worktree again brings back its last tab and file, and the search as it was left (issue 911): back to Files, and the search cleared, for the list a fresh search starts from.
		await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
		await onScreen("file");
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await untilNames(["one/two/three/needle-file.ts"]);
		await phone!.tap(`button[aria-label="Clear the search"]`);
		await until(`document.querySelector("[data-panel=files] button[data-tree-path]")`, "the tree was read");
		taps = 0;
		await tap(FIELD);
		await until(`document.querySelector("[data-list=matches] .list-heading")?.textContent === "Recently opened"`, "the recent files showed");
		await untilNames(["one/two/three/needle-file.ts"]);
		await tap(`button[data-file-path="one/two/three/needle-file.ts"]`);
		await onScreen("file");
		expect(taps).toBeLessThanOrEqual(2);

		// Previous and Next step through the list the file was opened from, not round.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await find("lib/");
		await untilNames(["lib/a.ts", "lib/b.ts", "lib/c.ts"]);
		await phone!.tap(`button[data-file-path="lib/b.ts"]`);
		await onScreen("file");
		const header = () => phone!.evaluate<{ path: string; position: string; previous: boolean; next: boolean }>(`({
			path: document.querySelector("[data-screen=file] h1").textContent, position: document.querySelector("[data-position]").textContent,
			previous: !document.querySelector("[data-step=previous]").disabled, next: !document.querySelector("[data-step=next]").disabled })`);
		expect(await header()).toEqual({ path: "lib/b.ts", position: "2 of 3", previous: true, next: true });
		expect(await phone!.evaluate(`[document.querySelector("[data-step=previous]").getAttribute("aria-label"), document.querySelector("[data-step=next]").getAttribute("aria-label")]`)).toEqual(["Previous file", "Next file"]);
		await phone!.tap("[data-step=next]");
		await until(`document.querySelector("[data-screen=file] h1").textContent === "lib/c.ts" && document.querySelector("[data-file=text]")`, "c was shown");
		expect(await header()).toEqual({ path: "lib/c.ts", position: "3 of 3", previous: true, next: false });
		await phone!.tap("[data-step=previous]");
		await until(`document.querySelector("[data-screen=file] h1").textContent === "lib/b.ts"`, "b was shown");
		await phone!.tap("[data-step=previous]");
		await until(`document.querySelector("[data-screen=file] h1").textContent === "lib/a.ts"`, "a was shown");
		expect(await header()).toMatchObject({ position: "1 of 3", previous: false });
		// Stepping recorded each file: the newest first.
		expect(await phone!.evaluate(`JSON.parse(localStorage.getItem("timber-phone-recent-files"))[0][1]`)).toEqual(["lib/a.ts", "lib/b.ts", "lib/c.ts", "one/two/three/needle-file.ts"]);

		// The browser's clipboard is stood in for, so the test does not depend on the permission a headless page has.
		await phone!.evaluate(`window.copiedText = []; Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async text => { window.copiedText.push(text); } });`);
		// The note shows for 3 seconds, so every text it has is recorded from before the tap, and what is asserted is what was recorded.
		await phone!.evaluate(`window.noted = []; new MutationObserver(() => { const text = document.querySelector("[data-screen=file] .file-copy-note").textContent; if (text !== "") window.noted.push(text); }).observe(document.querySelector("[data-screen=file] .file-copy-note"), { childList: true, characterData: true, subtree: true })`);
		await phone!.tap(`button[aria-label="Copy path"]`);
		await until(`window.noted.includes("Path copied")`, "the copy was told");
		expect(await phone!.evaluate(`window.copiedText`)).toEqual(["lib/a.ts"]);
		await phone!.evaluate(`Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async () => { throw new Error("refused"); } }); document.execCommand = () => false;`);
		await phone!.tap(`button[aria-label="Copy path"]`);
		await until(`window.noted.includes("The path could not be copied.")`, "the failure was told");
		expect(await phone!.evaluate(`window.noted`)).toEqual(["Path copied", "The path could not be copied."]);

		// The recent files are on this phone only, and gone from it after Disconnect.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		await disconnectFromSettings();
		await until(`localStorage.getItem("timber-phone-recent-files") === null && localStorage.getItem("timber-phone-desktop") === null`, "the recent files were forgotten with the desktop");
	});

	test("the bar over the tree: the folder in sight, Up, which never opens a folder, and Fold all; the tree keeps its place through a file, and a long path its end", async () => {
		const leaves = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`alpha/beta/gamma/leaf${String(index).padStart(2, "0")}.txt`, "x\n"]));
		const root60 = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`f${String(index).padStart(2, "0")}.txt`, "x\n"]));
		const chain = "a-long-folder-name-number-one/a-long-folder-name-number-two/the-last-folder";
		const worktree = await makeWorktree({ ...leaves, ...root60, [`${chain}/leaf.txt`]: "x\n", "a/b/x.txt": "x\n", "a/y.txt": "y\n" });
		await openFiles(worktree);
		const name = basename(worktree);
		const state = () => phone!.evaluate<{ path: string; up: string; upOff: boolean; foldOff: boolean }>(`({
			path: document.querySelector("[data-bar=path]").textContent, up: document.querySelector("[data-bar=up]").getAttribute("aria-label"),
			upOff: document.querySelector("[data-bar=up]").disabled, foldOff: document.querySelector("[data-bar=fold]").disabled })`);
		const barHeights = await phone!.evaluate<number[]>(`[...document.querySelectorAll(".tree-bar button")].flatMap(button => [button.getBoundingClientRect().width, button.getBoundingClientRect().height])`);
		expect(barHeights.every(size => size >= 44)).toBe(true);
		expect(await state()).toEqual({ path: name, up: "Up to the top", upOff: true, foldOff: true });
		expect(await phone!.evaluate(`document.querySelector("[data-bar=fold]").getAttribute("aria-label")`)).toBe("Fold all folders");

		for (const folder of ["alpha", "alpha/beta", "alpha/beta/gamma"]) {
			await until(`document.querySelector("[data-tree-path='${folder}']")`, `${folder} showed`);
			await phone!.tap(`button[data-tree-path="${folder}"]`);
			await until(`document.querySelector("[data-tree-path='${folder}']").getAttribute("aria-expanded") === "true" && document.querySelector("[data-bar=path]").textContent === ${JSON.stringify(folder)}`, `${folder} was open and in sight`);
		}
		await until(`document.querySelector("button[data-tree-path='alpha/beta/gamma/leaf59.txt']")`, "gamma was read");
		expect(await state()).toMatchObject({ path: "alpha/beta/gamma", up: "Up to alpha/beta", upOff: false, foldOff: false });

		// Scrolled into gamma's files, the folder in sight is gamma, and Up folds it and keeps its row in view.
		const scrolled = await scrollList("tree", 44 * 20);
		expect(scrolled).toBeGreaterThan(0);
		await until(`document.querySelector("[data-bar=path]").textContent === "alpha/beta/gamma"`, "gamma was in sight");
		await phone!.tap("[data-bar=up]");
		await until(`document.querySelector("[data-tree-path='alpha/beta/gamma']")?.getAttribute("aria-expanded") === "false" && !document.querySelector("[data-tree-path='alpha/beta/gamma/leaf00.txt']")`, "gamma was folded");
		await until(`(() => { const row = document.querySelector("[data-tree-path='alpha/beta/gamma']").getBoundingClientRect(); const pane = ${scrollerOf("tree")}.getBoundingClientRect(); return row.top >= pane.top - 1 && row.bottom <= pane.bottom + 1; })()`, "the folded folder's row was in view");
		expect((await state()).path).toBe("alpha/beta");
		await phone!.tap("[data-bar=up]");
		await until(`document.querySelector("[data-bar=path]").textContent === "alpha"`, "beta was folded");
		await phone!.tap("[data-bar=up]");
		await until(`document.querySelector("[data-bar=path]").textContent === ${JSON.stringify(name)} && document.querySelector("[data-bar=up]").disabled`, "alpha was folded and the worktree is in sight");
		expect(await treePaths()).not.toContain("alpha/beta");

		// Fold all closes every folder, nested ones too, and goes to the top.
		for (const folder of ["alpha", "alpha/beta"]) {
			await until(`document.querySelector("[data-tree-path='${folder}']")`, `${folder} showed`);
			await phone!.tap(`button[data-tree-path="${folder}"]`);
			await until(`document.querySelector("[data-tree-path='${folder}']")?.getAttribute("aria-expanded") === "true"`, `${folder} opened`);
		}
		await scrollList("tree", 100);
		await phone!.tap("[data-bar=fold]");
		await until(`[...document.querySelectorAll("[data-tree-path][aria-expanded=true]")].length === 0 && document.querySelector("[data-bar=fold]").disabled`, "everything was folded");
		expect(await phone!.evaluate(`${scrollerOf("tree")}.scrollTop`)).toBe(0);
		expect(await state()).toMatchObject({ path: name, upOff: true });

		// The tree's place comes back after a file: Back returns to the same scroll.
		const place = await scrollList("tree", 700);
		const target = await phone!.evaluate<string>(`(() => { const pane = ${scrollerOf("tree")}.getBoundingClientRect(); const row = [...document.querySelectorAll("button[data-tree-path][data-kind=file]")].find(each => { const box = each.getBoundingClientRect(); return box.top > pane.top + 4 && box.bottom < pane.bottom - 4; }); return row.dataset.treePath; })()`);
		await phone!.tap(`button[data-tree-path="${target}"]`);
		await onScreen("file");
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await until(`${scrollerOf("tree")}?.scrollTop === ${place}`, "the tree was where it was");
		await settle();
		expect(await phone!.evaluate(`${scrollerOf("tree")}.scrollTop`)).toBe(place);
		expect((await pageHeights())[0]).toBe((await pageHeights())[1]);

		// A long path keeps its end in sight, and a row is 44px.
		await scrollList("tree", 0);
		for (const folder of ["a-long-folder-name-number-one", "a-long-folder-name-number-one/a-long-folder-name-number-two", chain]) {
			await until(`document.querySelector("[data-tree-path='${folder}']")`, `${folder} showed`);
			await phone!.tap(`button[data-tree-path="${folder}"]`);
			await until(`document.querySelector("[data-bar=path]").textContent === ${JSON.stringify(folder)}`, `${folder} was in sight`);
		}
		const ends = await phone!.evaluate<{ cut: boolean; endSeen: boolean; shown: string }>(`(() => {
			const bar = document.querySelector("[data-bar=path]"); const inner = bar.querySelector("bdi");
			const box = bar.getBoundingClientRect(); const text = inner.getBoundingClientRect();
			return { cut: text.width > box.width + 1, endSeen: Math.abs(text.right - box.right) <= 1, shown: inner.textContent };
		})()`);
		expect(ends).toEqual({ cut: true, endSeen: true, shown: chain });
		expect(await phone!.evaluate(`document.querySelector(".tree-row").getBoundingClientRect().height`)).toBe(44);

		// Closing the folder in sight by its own row moves the bar to its parent.
		await phone!.tap("[data-bar=fold]");
		await until(`document.querySelector("[data-bar=fold]").disabled && ${scrollerOf("tree")}.scrollTop === 0`, "everything was folded again");
		await phone!.tap(`button[data-tree-path="a"]`);
		await until(`document.querySelector("[data-tree-path='a/b']")`, "a was read");
		await phone!.tap(`button[data-tree-path="a/b"]`);
		await until(`document.querySelector("[data-tree-path='a/b/x.txt']") && document.querySelector("[data-bar=path]").textContent === "a/b"`, "a/b was open and in sight");
		await phone!.tap("[data-bar=up]");
		await until(`document.querySelector("[data-tree-path='a/b']").getAttribute("aria-expanded") === "false" && document.querySelector("[data-bar=path]").textContent === "a"`, "a/b was folded and a is in sight");
		// a is closed by its own row: the bar does not go on saying a, and Up has nothing to fold.
		await phone!.tap(`button[data-tree-path="a"]`);
		await until(`document.querySelector("[data-tree-path='a']").getAttribute("aria-expanded") === "false" && !document.querySelector("[data-tree-path='a/b']")`, "a was closed");
		await until(`document.querySelector("[data-bar=path]").textContent === ${JSON.stringify(name)} && document.querySelector("[data-bar=up]").disabled`, "the worktree is in sight and Up is off");
		expect(await phone!.evaluate(`document.querySelector("[data-tree-path='a']").getAttribute("aria-expanded")`)).toBe("false");
	});

	test("upright: the Names list keeps its place through a file, every control of the search is 44px, and the page keeps the window's height with text results and on the File screen", async () => {
		const files: Record<string, string> = {};
		for (let index = 0; index < 120; index += 1) files[`docs/item${String(index).padStart(3, "0")}.txt`] = `a needle in item ${index}\n`;
		const worktree = await makeWorktree(files);
		await openFiles(worktree);
		await phone!.tap(FIELD);
		await phone!.type("item");
		await until(`document.querySelectorAll("[data-list=matches] button[data-file-path]").length === 50`, "50 name matches showed");
		const place = await scrollList("names", 900);
		expect(place).toBe(900);
		const target = await phone!.evaluate<string>(`(() => { const pane = ${scrollerOf("names")}.getBoundingClientRect(); return [...document.querySelectorAll("[data-list=matches] button[data-file-path]")].find(each => { const box = each.getBoundingClientRect(); return box.top > pane.top + 4 && box.bottom < pane.bottom - 4; }).dataset.filePath; })()`);
		await phone!.tap(`button[data-file-path="${target}"]`);
		await onScreen("file");
		// The File screen, upright: the page is the window's height.
		await until(`document.querySelector("[data-file=text] .file-line")`, "the file was drawn");
		const file = await pageHeights();
		expect(file[0]).toBe(file[1]);
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await until(`${scrollerOf("names")}?.scrollTop === ${place}`, "the names were where they were");
		await settle();
		expect(await phone!.evaluate(`${scrollerOf("names")}.scrollTop`)).toBe(place);

		// The search's own targets are 44px upright: the x, Names, Text, and Whole word.
		await phone!.tap(`[data-panel=files] [data-mode=text]`);
		const sizes = () => phone!.evaluate<{ name: string; width: number; height: number }[]>(`[".file-search-clear", "[data-mode=names]", "[data-mode=text]", "[data-toggle=whole-word]"].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return { name: selector, width: box.width, height: box.height }; })`);
		for (const size of await sizes()) {
			expect(size.width).toBeGreaterThanOrEqual(44);
			expect(size.height).toBeGreaterThanOrEqual(44);
		}
		// Text results showing: the page is still the window's height.
		await phone!.tap(FIELD);
		await phone!.evaluate(`(() => { const input = document.querySelector("${FIELD}"); input.focus(); input.setSelectionRange(0, input.value.length); })()`);
		await phone!.type("needle");
		await until(`document.querySelector("[data-label=count]")?.textContent === "120 matches in 120 files"`, "the text results showed");
		const results = await pageHeights();
		expect(results[0]).toBe(results[1]);
	});

	test("a long tree draws only the rows near the screen, and keeps its focus, its Up, its toggles and its place through rows that are not drawn", async () => {
		// Five folders of 200 entries, so 1,000 rows, 20 blocks of 50: far more than the few blocks that are drawn (the 20,000-row claim is in tests/phone-tree-blocks.test.ts). c's are a folder and 199 files.
		const files: Record<string, string> = { "c/sub/one.txt": "1\n" };
		for (let file = 0; file < 200; file += 1) {
			for (const folder of ["b", "d", "e", "f"]) files[`${folder}/f${String(file).padStart(4, "0")}.txt`] = "x\n";
			if (file < 199) files[`c/f${String(file).padStart(4, "0")}.txt`] = "x\n";
		}
		const worktree = await makeWorktree(files);
		await openFiles(worktree);
		const rowsIs = (count: number) => `Number(document.querySelector("[data-list=tree]").dataset.rows) === ${count}`;
		const before = await phone!.evaluate<number>(`Number(document.querySelector("[data-list=tree]").dataset.rows)`);
		// Last to first, so each folder tapped is still near the top, where its row is drawn.
		for (const [index, folder] of ["f", "e", "d", "c", "b"].entries()) {
			await phone!.tap(`button[data-tree-path="${folder}"]`);
			await until(rowsIs(before + 200 * (index + 1)), `${folder} was listed`);
		}

		// Only the rows near the screen are in the page, under a height of the whole tree, and the page does not scroll.
		const all = before + 1000;
		const state = () => phone!.evaluate<{ nodes: number; gaps: number; page: [number, number]; scroller: number; place: number; tall: boolean }>(`(() => {
			const pane = document.querySelector("[data-scroller=tree]");
			return { nodes: document.querySelectorAll("[data-list=tree] .tree-row").length, gaps: document.querySelectorAll("[data-list=tree] .tree-gap").length,
				page: [document.scrollingElement.scrollHeight, innerHeight], scroller: pane.scrollHeight, place: pane.scrollTop, tall: [...document.querySelectorAll(".tree-row")].every(row => row.getBoundingClientRect().height === 44) };
		})()`);
		const drawn = await state();
		// More than 800 rows are in the tree, and only the ones near the screen are in the page, under a height of the whole tree.
		expect(all).toBeGreaterThan(800);
		expect(drawn.nodes).toBeGreaterThan(0);
		expect(drawn.nodes).toBeLessThanOrEqual(200);
		expect(drawn.gaps).toBeGreaterThan(0);
		expect(drawn.tall).toBe(true);
		expect(drawn.page[0]).toBe(drawn.page[1]);
		expect(drawn.scroller).toBeGreaterThanOrEqual(all * 44);

		// Scrolled to the end, the last row is drawn, and the rows drawn are still few.
		await phone!.evaluate(`(() => { const pane = document.querySelector("[data-scroller=tree]"); pane.scrollTop = pane.scrollHeight; })()`);
		await until(`(() => { const pane = document.querySelector("[data-scroller=tree]"); const last = document.querySelector("[data-list=tree]").lastElementChild; return last.classList.contains("tree-row") && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1; })()`, "the last row was drawn at the end");
		const end = await state();
		expect(end.nodes).toBeLessThanOrEqual(200);
		expect(end.page[0]).toBe(end.page[1]);
		// And back at the top the first row is.
		await phone!.evaluate(`document.querySelector("[data-scroller=tree]").scrollTop = 0`);
		await until(`document.querySelector("[data-list=tree]").firstElementChild.classList.contains("tree-row")`, "the first row was drawn at the top");

		// The row with keyboard focus stays drawn while the view is far from it, and goes once focus has left.
		await scrollList("tree", 100 * 44);
		await until(`document.querySelector("[data-bar=path]").textContent === "b"`, "b was in sight");
		const focused = await phone!.evaluate<string>(`(() => { const row = [...document.querySelectorAll(".tree-row[data-kind=file]")][5]; row.focus(); return row.dataset.treePath; })()`);
		await scrollList("tree", 700 * 44);
		await until(`document.querySelector("[data-tree-path^='e/']")`, "e's rows were drawn far below");
		expect(await phone!.evaluate(`document.activeElement?.dataset?.treePath`)).toBe(focused);
		expect(await phone!.evaluate<number>(`document.querySelectorAll(".tree-row").length`)).toBeLessThan(300);
		await phone!.evaluate(`document.activeElement.blur()`);
		await scrollList("tree", 500 * 44);
		await until(`!document.querySelector("[data-tree-path='${focused}']")`, "the row was gone once focus had left it");

		// Up folds the folder in sight, b, though its own row is far above and was not drawn; the row is brought into view.
		await scrollList("tree", 100 * 44);
		await until(`document.querySelector("[data-bar=path]").textContent === "b"`, "b was in sight again");
		expect(await phone!.evaluate(`!document.querySelector("[data-tree-path='b']")`)).toBe(true);
		await phone!.tap("[data-bar=up]");
		await until(rowsIs(before + 800), "b was folded");
		await until(`(() => { const row = document.querySelector("[data-tree-path='b']"); if (!row) return false; const box = row.getBoundingClientRect(); const pane = ${scrollerOf("tree")}.getBoundingClientRect(); return box.top >= pane.top - 1 && box.bottom <= pane.bottom + 1; })()`, "b's row was in view");

		// A folder opened in view does not move the rows: the place and the folder's own row stay.
		await scrollList("tree", 44);
		await until(`document.querySelector("[data-tree-path='c/sub']")`, "c/sub was drawn");
		const rowTop = `document.querySelector("[data-tree-path='c/sub']").getBoundingClientRect().top`;
		const beforeOpen = await phone!.evaluate<{ place: number; top: number }>(`({ place: ${scrollerOf("tree")}.scrollTop, top: ${rowTop} })`);
		await phone!.evaluate(`document.querySelector("[data-tree-path='c/sub']").click()`);
		await until(`document.querySelector("[data-tree-path='c/sub/one.txt']")`, "c/sub was listed");
		expect(await phone!.evaluate(`({ place: ${scrollerOf("tree")}.scrollTop, top: ${rowTop} })`)).toEqual(beforeOpen);

		// Back from a file deep in the tree: the place comes back before any frame is painted without the rows that belong there.
		const place = await scrollList("tree", 500 * 44);
		const target = await phone!.evaluate<string>(`(() => { const pane = ${scrollerOf("tree")}.getBoundingClientRect(); return [...document.querySelectorAll("button[data-tree-path][data-kind=file]")].find(each => { const box = each.getBoundingClientRect(); return box.top > pane.top + 4 && box.bottom < pane.bottom - 4; }).dataset.treePath; })()`);
		await phone!.tap(`button[data-tree-path="${target}"]`);
		await onScreen("file");
		await phone!.evaluate(`(() => {
			window.frames_ = [];
			const loop = () => {
				const pane = document.querySelector("[data-scroller=tree]");
				if (pane) {
					const box = pane.getBoundingClientRect();
					window.frames_.push({ place: pane.scrollTop, seen: [...pane.querySelectorAll(".tree-row")].some(row => { const at = row.getBoundingClientRect(); return at.bottom > box.top && at.top < box.bottom; }) });
				}
				window.loop_ = requestAnimationFrame(loop);
			};
			loop();
		})()`);
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await until(`${scrollerOf("tree")}?.scrollTop === ${place}`, "the tree was where it was");
		await settle();
		const frames = await phone!.evaluate<{ place: number; seen: boolean }[]>(`(() => { cancelAnimationFrame(window.loop_); return window.frames_; })()`);
		expect(frames.length).toBeGreaterThan(0);
		expect(frames.filter(frame => !frame.seen)).toEqual([]);
		expect(frames.at(-1)!.place).toBe(place);
	});

	test("text results are grouped by file, open the file at the line, and Back returns to the same scroll; whole word, no match, and a file too large to show", async () => {
		const files: Record<string, string> = {};
		for (let index = 0; index < 40; index += 1) {
			const name = `docs/page${String(index).padStart(2, "0")}.md`;
			files[name] = `${Array.from({ length: 120 }, (_, line) => (line === 79 ? "the needle is on line eighty" : line === 84 ? "another NEEDLE-free line with needle" : `filler ${line}`)).join("\n")}\n`;
		}
		files["src/other.ts"] = "const unrelated = 1;\n";
		files["huge.txt"] = `${Array.from({ length: 21_000 }, (_, index) => `l${index}`).join("\n")}\nneedleword here\n`;
		files["words.txt"] = "needlework and needle\n";
		const worktree = await makeWorktree(files);
		const before = fingerprint(worktree);
		await openFiles(worktree);
		await phone!.tap(FIELD);
		await phone!.tap(`[data-panel=files] [data-mode=text]`);
		expect(await phone!.evaluate(`[document.querySelector("${FIELD}").getAttribute("aria-label"), document.querySelector("${FIELD}").placeholder]`)).toEqual(["Search the text of every file", "Search the text of every file"]);
		await until(`document.querySelector("[data-list=text] .empty")?.textContent === "Type some text to search for."`, "the text list asked for text");
		await phone!.tap(FIELD);
		await phone!.type("needle");
		await until(`document.querySelectorAll("[data-list=text] [data-text-file]").length === 42`, "the results showed, grouped by file");
		await until(`document.querySelector("[data-label=count]")?.textContent === "82 matches in 42 files"`, "the count line said so");
		const grouped = await phone!.evaluate<{ first: string[]; lines: string[]; heights: boolean; marks: string[] }>(`(() => {
			const group = document.querySelector("[data-list=text] [data-text-file]");
			return {
				first: [group.dataset.textFile, group.querySelector(".file-name").textContent, group.querySelector(".file-folder").textContent, group.querySelector(".text-count-badge").textContent, group.querySelector("img.row-icon") ? "icon" : "blank"],
				lines: [...group.querySelectorAll("[data-text-line]")].map(row => row.dataset.textLine + ":" + row.querySelector(".text-line-text").textContent),
				heights: [...document.querySelectorAll("[data-list=text] button")].every(button => button.getBoundingClientRect().height >= 44),
				marks: [...group.querySelectorAll("mark")].map(mark => mark.textContent),
			};
		})()`);
		expect(grouped.first.slice(0, 4)).toEqual(["docs/page00.md", "page00.md", "docs", "2"]);
		expect(grouped.lines).toEqual(["80:the needle is on line eighty", "85:another NEEDLE-free line with needle"]);
		expect(grouped.heights).toBe(true);
		// A query with no capital ignores case, so both "needle" and "NEEDLE" are marked.
		expect(grouped.marks).toEqual(["needle", "NEEDLE", "needle"]);

		// Back returns to the same results at the same scroll.
		const place = await scrollList("text", 2000);
		expect(place).toBe(2000);
		const row = await phone!.evaluate<string>(`(() => { const pane = ${scrollerOf("text")}.getBoundingClientRect(); const row = [...document.querySelectorAll("[data-list=text] [data-text-line]")].find(each => { const box = each.getBoundingClientRect(); return box.top > pane.top + 4 && box.bottom < pane.bottom - 4; }); return row.closest("[data-text-file]").dataset.textFile + "|" + row.dataset.textLine; })()`);
		const [file, line] = row.split("|") as [string, string];
		await phone!.tap(`[data-text-file="${file}"] [data-text-line="${line}"]`);
		await onScreen("file");
		await until(`document.querySelector("[data-file=text] [data-target-line=true]")`, "the line was tinted");
		const view = await phone!.evaluate<{ inside: boolean; number: string; title: string; middle: number }>(`(() => {
			const pane = document.querySelector(".file-pane").getBoundingClientRect(); const target = document.querySelector("[data-target-line=true]");
			const box = target.getBoundingClientRect();
			return { inside: box.top >= pane.top && box.bottom <= pane.bottom, number: target.querySelector(".file-no").textContent, title: document.querySelector("[data-screen=file] h1").textContent,
				middle: Math.abs((box.top + box.bottom) / 2 - (pane.top + pane.bottom) / 2) };
		})()`);
		expect(view).toMatchObject({ inside: true, number: line, title: file });
		// Line 80 or 85 of 120 is far from both ends, so it is in the middle of the pane.
		expect(view.middle).toBeLessThan(30);
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await until(`${scrollerOf("text")}?.scrollTop === ${place} && document.querySelectorAll("[data-list=text] [data-text-file]").length === 42`, "the results were where they were");
		await settle();
		expect(await phone!.evaluate(`${scrollerOf("text")}.scrollTop`)).toBe(place);
		expect(await phone!.evaluate(`document.querySelector("${FIELD}").value`)).toBe("needle");

		// Tapping a file's header opens it at its first match, and its stepper goes through the files of the results.
		await phone!.tap(`[data-text-file="docs/page05.md"] .text-file`);
		await onScreen("file");
		await until(`document.querySelector("[data-target-line=true] .file-no")?.textContent === "80" && document.querySelector("[data-position]")?.textContent === "6 of 42"`, "the first match of the 6th file");

		// Whole word, no match, and a file too large to show found by its text.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(`[data-toggle=whole-word]`);
		expect(await phone!.evaluate(`document.querySelector("[data-toggle=whole-word]").getAttribute("aria-pressed")`)).toBe("true");
		await until(`document.querySelectorAll("[data-list=text] [data-text-file]").length === 41 && !document.querySelector("[data-text-file='huge.txt']") && document.querySelector("[data-text-file='words.txt']")`, "only whole words matched");
		await phone!.tap(FIELD);
		await phone!.type("zzz");
		await until(`document.querySelector("[data-list=text] .empty")?.textContent === 'No file holds "needlezzz" as a whole word.'`, "no file held it");
		await phone!.tap(`[data-toggle=whole-word]`);
		await until(`document.querySelector("[data-list=text] .empty")?.textContent === 'No file holds "needlezzz".'`, "no file held it at all");
		// Only the typed text is changed back, and a file too large to show says so when opened at its line.
		await phone!.evaluate(`(() => { const input = document.querySelector("${FIELD}"); input.focus(); input.setSelectionRange(0, input.value.length); })()`);
		await phone!.type("needleword");
		await until(`document.querySelector("[data-text-file='huge.txt']")`, "the huge file matched");
		await phone!.tap(`[data-text-file="huge.txt"] [data-text-line]`);
		await onScreen("file");
		await until(`document.querySelector("[data-file=notice] p")?.textContent.startsWith("Too large to show")`, "the file said it is too large");
		expect(fingerprint(worktree)).toEqual(before);
	});

	test("Diff opens the diff of a changed file over it, of a file changed only since the base too, is absent for an unchanged one, and Back from it returns to the same place and tint", async () => {
		const lines = Array.from({ length: 400 }, (_, index) => `line ${index + 1}`);
		const worktree = await makeWorktree({ "dirty.txt": "one\ntwo\n", "since.txt": "a\nb\n", "clean.txt": "c\n", "long.txt": `${lines.join("\n")}\n` });
		await saveBase(lastBranch(), git(worktree, "rev-parse", "HEAD").trim());
		writeFileSync(join(worktree, "since.txt"), "a\nb changed\n");
		git(worktree, "commit", "-q", "-am", "since the base");
		writeFileSync(join(worktree, "dirty.txt"), "one\ntwo changed\n");
		writeFileSync(join(worktree, "long.txt"), `${lines.map((line, index) => (index === 3 ? "edited" : line)).join("\n")}\n`);
		await openFiles(worktree);
		const open = async (path: string) => {
			await phone!.tap(`button[data-tree-path="${path}"]`);
			await onScreen("file");
			await until(`document.querySelector("[data-file=text]") && document.querySelector(".file-actions")?.dataset.changes === "read"`, `${path} was read and its changes too`);
		};
		const hasDiff = () => phone!.evaluate<boolean>(`document.querySelector("[data-action=diff]") !== null`);

		await open("clean.txt");
		expect(await hasDiff()).toBe(false);
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await open("since.txt");
		expect(await hasDiff()).toBe(true);
		await phone!.tap("[data-action=diff]");
		await onScreen("diff");
		await until(`document.querySelector("[data-screen=diff] .diff-line.added")`, "the diff was drawn");
		expect(await phone!.evaluate(`[document.querySelector("[data-screen=diff] h1").textContent, document.querySelector("[aria-label='Back to the file']") !== null, document.querySelector("[data-screen=diff] .diff-nav")]`)).toEqual(["since.txt", true, null]);
		await phone!.tap(`button[aria-label="Back to the file"]`);
		await onScreen("file");
		await phone!.tap(`button[aria-label="Back to Files"]`);

		await open("dirty.txt");
		expect(await hasDiff()).toBe(true);
		await phone!.tap("[data-action=diff]");
		await onScreen("diff");
		await until(`[...document.querySelectorAll("[data-screen=diff] .diff-line.added .diff-text")].some(line => line.textContent === "two changed")`, "the uncommitted diff was drawn");
		await phone!.tap(`button[aria-label="Back to the file"]`);
		await onScreen("file");
		expect(await text("[data-screen=file] h1")).toBe("dirty.txt");

		// Back from a diff returns to the file at the place it was scrolled to.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(`button[data-tree-path="long.txt"]`);
		await onScreen("file");
		await until(`document.querySelector("[data-file=text] .file-line") && document.querySelector(".file-actions")?.dataset.changes === "read"`, "the file and its changes were read");
		await phone!.evaluate(`document.querySelector(".file-pane").scrollTop = 3000`);
		await settle();
		const place = await phone!.evaluate<number>(`document.querySelector(".file-pane").scrollTop`);
		expect(place).toBe(3000);
		await phone!.tap("[data-action=diff]");
		await onScreen("diff");
		await phone!.tap(`button[aria-label="Back to the file"]`);
		await onScreen("file");
		await until(`document.querySelector(".file-pane")?.scrollTop === ${place} && document.querySelector("[data-file=text] .file-line")`, "the file was where it was");

		// The tint of the line a search opened is kept too, and the place wins over centering, a place of 0 too.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(FIELD);
		await phone!.tap(`[data-panel=files] [data-mode=text]`);
		await phone!.tap(FIELD);
		await phone!.type("line 300");
		await until(`document.querySelector("[data-text-file='long.txt'] [data-text-line='300']")`, "line 300 was found");
		await phone!.tap(`[data-text-file="long.txt"] [data-text-line="300"]`);
		await onScreen("file");
		const tinted = `document.querySelector("[data-target-line=true] .file-no")?.textContent === "300"`;
		await until(`${tinted} && document.querySelector(".file-actions")?.dataset.changes === "read" && document.querySelector(".file-pane").scrollTop > 0`, "the file was centered on line 300 and its changes were read");
		const pane = `document.querySelector(".file-pane")`;
		for (const place of [0, 2500]) {
			await phone!.evaluate(`${pane}.scrollTop = ${place}`);
			await until(`${pane}.scrollTop === ${place}`, `the pane was at ${place}`);
			await settle();
			await phone!.tap("[data-action=diff]");
			await onScreen("diff");
			await phone!.tap(`button[aria-label="Back to the file"]`);
			await onScreen("file");
			await until(`${pane}?.scrollTop === ${place} && ${tinted}`, `the file was at ${place} with line 300 still tinted`);
			await settle();
			expect(await phone!.evaluate(`${pane}.scrollTop`)).toBe(place);
		}
	});

	test("turned sideways, the field and the bar share one line, every target is 44px, the file's header keeps its one line, and the page does not scroll", async () => {
		const worktree = await makeWorktree({ "src/a.ts": "a\n", "src/b.ts": "b\n", "c.md": "c\n" });
		writeFileSync(join(worktree, "src", "a.ts"), "a changed\n");
		await openFiles(worktree);
		await phone!.turn("sideways");
		await phone!.tap(`button[data-tree-path="src"]`);
		await until(`document.querySelector("button[data-tree-path='src/a.ts']")`, "src was read");
		const top = await phone!.evaluate<{ field: number; bar: number; fieldBottom: number; barTop: number; targets: boolean; right: boolean; page: [number, number] }>(`(() => {
			const field = document.querySelector(".file-search").getBoundingClientRect(); const bar = document.querySelector(".tree-bar").getBoundingClientRect();
			const buttons = [...document.querySelectorAll(".tree-bar button, .file-search button, .tree-row")].map(each => each.getBoundingClientRect());
			return { field: field.top, bar: bar.top, fieldBottom: field.bottom, barTop: bar.top, targets: buttons.every(box => box.width >= 44 && box.height >= 44),
				right: [...document.querySelectorAll(".tree-bar button")].every(button => button.getBoundingClientRect().right <= innerWidth - 47),
				page: [document.scrollingElement.scrollHeight, innerHeight] };
		})()`);
		expect(top.barTop).toBeLessThan(top.fieldBottom);
		expect(top.targets).toBe(true);
		expect(top.right).toBe(true);
		expect(top.page[0]).toBe(top.page[1]);

		await phone!.tap(`button[data-tree-path="src/a.ts"]`);
		await onScreen("file");
		await until(`document.querySelector("[data-file=text]") && document.querySelector(".file-actions")?.dataset.changes === "read" && document.querySelector("[data-action=diff]")`, "the file and its Diff button showed");
		const header = await phone!.evaluate<{ height: number; one: boolean; targets: boolean; right: boolean; page: [number, number]; left: boolean }>(`(() => {
			const header = document.querySelector("[data-screen=file] .header").getBoundingClientRect();
			const parts = [".back", ".worktree-title", ".file-actions", ".status"].map(selector => document.querySelector("[data-screen=file] " + selector)?.getBoundingClientRect()).filter(Boolean);
			const buttons = [...document.querySelectorAll("[data-screen=file] .header button")];
			const targets = buttons.map(button => button.getBoundingClientRect());
			// The gear and the plan limits are 36px wide by design; phone-settings-gear-browser measures them.
			const fingers = buttons.filter(button => !button.matches(".settings-gear, .limits-open")).map(button => button.getBoundingClientRect());
			return { height: header.height, one: parts.every(box => box.top >= header.top - 1 && box.bottom <= header.bottom + 1),
				targets: fingers.every(box => box.width >= 44 && box.height >= 44), right: targets.every(box => box.right <= innerWidth - 47 + 1), left: targets.every(box => box.left >= 47 - 1),
				page: [document.scrollingElement.scrollHeight, innerHeight] };
		})()`);
		expect(header.height).toBe(53);
		expect(header.one).toBe(true);
		expect(header.targets).toBe(true);
		expect(header.right).toBe(true);
		expect(header.page[0]).toBe(header.page[1]);
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(FIELD);
		await until(`document.querySelector(".find-choice")`, "the choice showed");
		expect(await phone!.evaluate(`(() => { const field = document.querySelector(".file-search").getBoundingClientRect(); const choice = document.querySelector(".find-choice").getBoundingClientRect(); return choice.top < field.bottom && [...document.querySelectorAll(".find-choice button")].every(button => button.getBoundingClientRect().height >= 44); })()`)).toBe(true);
	});
});
