import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { MAX_FILE_BYTES, type WorktreeFileRequest } from "../src/shared/worktree-files";
import { browserPath } from "./support/browser";
import { onScreen, pairWith, phone, primary, repositories, root, setUpPhonePage, startBridge } from "./support/phone-page";
import { git, realTimber } from "./support/timber";

setUpPhonePage();

/*
 * Issue 823: a file opened from the Files tab, edited by touch, and saved, against the same chain as
 * ./phone-files-browser.test.ts, on a real worktree.
 */

describe.skipIf(browserPath === null || realTimber === null)("editing a file on the phone", () => {
	let made = 0;

	async function makeWorktree(files: Record<string, string>): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `edit-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `edit/${made}`, path);
		for (const [name, content] of Object.entries(files)) {
			mkdirSync(dirname(join(path, name)), { recursive: true });
			writeFileSync(join(path, name), content);
		}
		await repositories.list();
		return path;
	}

	const here = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
	const textOf = (selector: string) => phone!.evaluate<string | null>(`${here(selector)}?.textContent ?? null`);
	const button = (label: string) => `button[aria-label=${JSON.stringify(label)}]`;

	/** From the Workspace list to the file, read. */
	async function openFile(worktree: string, path: string) {
		await onScreen("workspace");
		const row = `button[data-path=${JSON.stringify(worktree)}]`;
		await phone!.until(here(row), "the worktree showed");
		await phone!.tap(row);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(3)");
		await phone!.until(here(`button[data-tree-path=${JSON.stringify(path)}]`), "the tree was read");
		await phone!.tap(`button[data-tree-path=${JSON.stringify(path)}]`);
		await phone!.until(here("[data-file=text]"), "the file was read");
	}

	async function startEdit(worktree: string, path: string, options: Parameters<typeof startBridge>[0] = {}) {
		const started = startBridge({ edit: true, ...options });
		await pairWith(started.link());
		await openFile(worktree, path);
		await edit();
		return started;
	}

	async function edit() {
		await phone!.until(`${here(".file-edit")}?.disabled === false`, "Edit could be pressed");
		await phone!.tap(".file-edit");
		await phone!.until(here(".cm-content"), "the editor opened");
		await phone!.tap(".cm-content .cm-line");
		await phone!.until(`document.activeElement?.classList.contains("cm-content")`, "the text has the keyboard");
		// A tap lands where it lands in the line: the caret goes to the start of the text, so typing is at a known place.
		await goToLine(1);
	}

	/** `patient` for a state that waits on more than a round trip, such as a 1 MB save: the test's own time limit ends it. */
	const stateIs = (words: string, patient = false) => phone!.until(`${here("[data-label=edit-state]")}?.textContent === ${JSON.stringify(words)}`, `the state is ${words}`, patient);
	const tool = async (label: string) => {
		await phone!.evaluate(`[...document.querySelectorAll(".edit-tool, .button-small")].find(each => each.textContent === ${JSON.stringify(label)})?.setAttribute("data-tapped", "")`);
		await phone!.tap("[data-tapped]");
		await phone!.evaluate(`document.querySelectorAll("[data-tapped]").forEach(each => each.removeAttribute("data-tapped"))`);
	};
	const goToLine = async (line: number) => {
		await tool("Go to line");
		await phone!.type(String(line));
		await tool("Go");
	};
	const onDisk = (worktree: string, path: string) => readFileSync(join(worktree, path), "utf8");
	const diskIs = async (worktree: string, path: string, text: string) => {
		for (let round = 0; round < 200 && onDisk(worktree, path) !== text; round += 1) await Bun.sleep(25);
		expect(onDisk(worktree, path)).toBe(text);
	};

	test("edits, undoes and redoes by touch, saves, keeps Windows line endings, and tells the desktop which file", async () => {
		const worktree = await makeWorktree({ "app.ts": "const one = 1;\r\nconst two = 2;\r\n" });
		const told: WorktreeFileRequest[] = [];
		await startEdit(worktree, "app.ts", { onSaved: file => told.push(file) });
		// The same color as the preview's: a keyword in the theme's magenta.
		await phone!.until(`(() => { const word = [...document.querySelectorAll(".cm-line span")].find(span => span.textContent === "const"); const probe = document.createElement("i"); probe.style.color = "var(--terminal-magenta)"; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return word && getComputedStyle(word).color === color; })()`, "the text was colored");
		await goToLine(2);
		await phone!.type("x");
		await stateIs("Unsaved edits");
		await tool("Undo");
		await stateIs("Editing");
		await tool("Redo");
		await stateIs("Unsaved edits");
		// The row of keys types at the caret, and leaves the keyboard with the text.
		await phone!.tap('.key[data-key="{"]');
		expect(await phone!.evaluate(`document.activeElement.classList.contains("cm-content")`)).toBe(true);
		await phone!.tap(".file-save");
		await stateIs("Saved");
		await diskIs(worktree, "app.ts", "const one = 1;\r\nx{const two = 2;\r\n");
		expect(told).toEqual([{ repository: primary, worktree, path: "app.ts" }]);
		expect(await phone!.evaluate(`Object.keys(localStorage).filter(key => key.startsWith("timber-phone-draft:"))`)).toEqual([]);
		await phone!.tap(button("Stop editing"));
		await phone!.until(`${here("[data-file=text]")}?.textContent.includes("x{const two")`, "the saved text shows");
		expect(await textOf("[data-label=draft]")).toBeNull();
	}, 60_000);

	test("find by touch counts and steps through the matches", async () => {
		const worktree = await makeWorktree({ "words.txt": "apple\nbanana\nApple pie\napple tart\n" });
		await startEdit(worktree, "words.txt");
		await tool("Find");
		await phone!.type("apple");
		await phone!.until(`${here(".edit-count")}?.textContent === "3 matches"`, "three matches");
		await phone!.tap(button("Next match"));
		await phone!.until(`/^\\d of 3$/.test(${here(".edit-count")}?.textContent)`, "one is selected");
		const first = await textOf(".edit-count");
		await phone!.tap(button("Next match"));
		await phone!.until(`${here(".edit-count")}.textContent !== ${JSON.stringify(first)}`, "the next is selected");
		await phone!.tap(button("Previous match"));
		await phone!.until(`${here(".edit-count")}.textContent === ${JSON.stringify(first)}`, "back to the first");
		// 16px, so an iPhone does not zoom, for the field and for the text.
		expect(await phone!.evaluate(`[".edit-field", ".cm-content"].map(each => getComputedStyle(document.querySelector(each)).fontSize)`)).toEqual(["16px", "16px"]);
		await tool("Done");
		expect(await textOf(".edit-bar")).toBeNull();
	}, 60_000);

	test("a save over a file that changed is refused with the reason; Save mine over it then saves over the text shown, and Load the desktop's gives it up", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n" });
		await startEdit(worktree, "a.txt");
		await phone!.type("mine ");
		writeFileSync(join(worktree, "a.txt"), "theirs\n");
		// Pressed at once when the page has not noticed yet; either way the file is kept and the reason shows.
		await phone!.evaluate(`document.querySelector(".file-save").click()`);
		await phone!.until(here("[data-label=conflict]"), "the conflict showed");
		expect(await textOf("[data-label=conflict] p")).toBe("a.txt changed on the desktop since you opened it. Nothing was saved. Your edits are kept on this phone.");
		expect(onDisk(worktree, "a.txt")).toBe("theirs\n");
		await tool("Save mine over it");
		await stateIs("Saved");
		await diskIs(worktree, "a.txt", "mine one\n");

		await phone!.type("again ");
		writeFileSync(join(worktree, "a.txt"), "theirs two\n");
		// Not saved this time: the phone says so by itself.
		// The phone looks at the file's stamp every 2.5 seconds: patient, so the test's own time limit ends a failed wait.
		await phone!.until(here("[data-label=conflict]"), "the change on the desktop was noticed", true);
		await tool("Load the desktop's");
		await phone!.until(`${here(".cm-content")}.textContent === "theirs two"`, "the desktop's text shows");
		await stateIs("Editing");
		expect(onDisk(worktree, "a.txt")).toBe("theirs two\n");
	}, 60_000);

	test("with nothing unsaved, a file changed on the desktop is read again and says so, in the editor and in the preview", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n" });
		await startEdit(worktree, "a.txt");
		const said = `[...document.querySelectorAll(".edit-note")].some(note => note.textContent === "This file changed on the desktop and was read again.")`;
		writeFileSync(join(worktree, "a.txt"), "two\n");
		// Both wait on the 2.5 second look at the file's stamp.
		await phone!.until(`${here(".cm-content")}.textContent === "two" && ${said}`, "the editor followed", true);
		await phone!.tap(button("Stop editing"));
		await phone!.until(here("[data-file=text]"), "the preview showed");
		writeFileSync(join(worktree, "a.txt"), "three\n");
		await phone!.until(`${here("[data-file=text]")}.textContent.includes("three") && ${said}`, "the preview followed", true);
	}, 60_000);

	test("unsaved text comes back after a reload, and Discard drops it", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n" });
		await startEdit(worktree, "a.txt");
		await phone!.type("kept ");
		await stateIs("Unsaved edits");
		// At once, with no pause: the page keeps it as it goes away.
		await phone!.evaluate(`window.notReloaded = true; setTimeout(() => location.reload(), 0)`);
		await phone!.until(`window.notReloaded === undefined`, "the page reloaded");
		// The app comes back to the file it was on (issue 911), as it reads: never to the editor.
		await onScreen("file");
		await phone!.until(here("[data-file=text]"), "the file was read");
		await phone!.until(here("[data-label=draft]"), "the draft was offered");
		expect(await textOf("[data-label=draft] p")).toBe("This phone kept unsaved edits of this file from just now.");
		expect(await phone!.evaluate(here(".file-edit"))).toBeNull();
		await tool("Restore");
		await phone!.until(`${here(".cm-content")}?.textContent === "kept one"`, "the text came back");
		await stateIs("Unsaved edits");
		await phone!.tap(".file-save");
		await stateIs("Saved");
		await diskIs(worktree, "a.txt", "kept one\n");

		await phone!.tap(".cm-content .cm-line");
		await phone!.type("more ");
		await stateIs("Unsaved edits");
		await phone!.tap(button("Stop editing"));
		await phone!.until(here("[data-label=draft]"), "the draft was offered again");
		await tool("Discard");
		await phone!.until(`${here("[data-label=draft]")} === null && ${here(".file-edit")} !== null`, "the draft is gone");
		expect(onDisk(worktree, "a.txt")).toBe("kept one\n");
	}, 60_000);

	test("off, Edit says which permission allows it; turned off while editing, Save stops and the text stays", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n" });
		const started = startBridge();
		await pairWith(started.link());
		await openFile(worktree, "a.txt");
		await phone!.until(`${here(".file-edit")}?.disabled === false`, "Edit could be pressed");
		await phone!.tap(".file-edit");
		await phone!.until(`${here(".edit-note")}?.textContent === ${JSON.stringify(PERMISSION_REFUSED.edit)}`, "the permission was named");
		// As the main process tells phones when Settings, Phone changes a permission.
		started.pairing.setPermission("edit", true);
		started.bridge.send("permissionsChanged", started.pairing.permissions());
		await phone!.until(`${here(".edit-note")} === null`, "the phone heard");
		await edit();
		await phone!.type("x");
		await stateIs("Unsaved edits");
		started.pairing.setPermission("edit", false);
		started.bridge.send("permissionsChanged", started.pairing.permissions());
		await phone!.until(`${here(".file-save")}.disabled && ${here(".edit-note")} !== null`, "Save stopped");
		expect(await textOf(".cm-content")).toBe("xone");
		expect(onDisk(worktree, "a.txt")).toBe("one\n");
	}, 60_000);

	test("the line typed in stays above the keyboard, upright and sideways, and the page never scrolls", async () => {
		const worktree = await makeWorktree({ "long.txt": Array.from({ length: 400 }, (_, index) => `line ${index + 1}`).join("\n") });
		await startEdit(worktree, "long.txt");
		const place = () => phone!.evaluate<{ caret: [number, number]; pane: [number, number]; keys: number; page: boolean; targets: number }>(`(() => {
			const box = each => document.querySelector(each).getBoundingClientRect();
			const caret = box(".cm-activeLine"), pane = box(".file-editor-host");
			return { caret: [caret.top, caret.bottom], pane: [pane.top, pane.bottom], keys: box(".edit-keys").bottom, page: document.scrollingElement.scrollHeight === window.innerHeight,
				targets: Math.min(...[...document.querySelectorAll("[data-screen=file-editor] button")].map(each => each.getBoundingClientRect().height)) };
		})()`);
		const check = async (height: number, keyboard: number) => {
			await phone!.keyboard(keyboard);
			await phone!.until(`Math.round(document.querySelector("[data-screen=file-editor]").getBoundingClientRect().bottom) === ${height - keyboard}`, "the screen ends at the keyboard");
			await phone!.type("z");
			// The editor brings the caret's line into view on its next frame: wait for that rather than for a time.
			await phone!.until(`(() => { const caret = document.querySelector(".cm-activeLine").getBoundingClientRect(), pane = document.querySelector(".file-editor-host").getBoundingClientRect(); return caret.top >= pane.top - 1 && caret.bottom <= pane.bottom + 1; })()`, "the caret's line is in view");
			const now = await place();
			expect(now.caret[0]).toBeGreaterThanOrEqual(now.pane[0] - 1);
			expect(now.caret[1]).toBeLessThanOrEqual(now.pane[1] + 1);
			expect(now.keys).toBeLessThanOrEqual(height - keyboard + 1);
			expect(now.page).toBe(true);
			expect(now.targets).toBeGreaterThanOrEqual(44);
		};
		await goToLine(400);
		await check(844, 336);
		await check(844, 0);
		await phone!.turn("sideways");
		await check(390, 160);
	}, 60_000);

	test("a file at the phone's size limit types and saves, with the time from each key to the next frame logged (a measurement, not a gate)", async () => {
		const row = "export const value = { name: \"timber\", count: 42 };\n";
		const text = row.repeat(Math.floor((MAX_FILE_BYTES - 1024) / row.length)).slice(0, MAX_FILE_BYTES - 1024);
		// Under the line limit too, so both limits are near.
		const long = text.split("\n").length > 19_900 ? text.split("\n").slice(0, 19_900).map(line => line.padEnd(51)).join("\n") : text;
		const worktree = await makeWorktree({ "big.ts": long });
		await startEdit(worktree, "big.ts");
		await goToLine(5000);
		// From each key to the next frame drawn, with the drafts kept between them, over four seconds of typing.
		const times = await phone!.evaluate<number[]>(`(async () => {
			const times = [];
			for (let index = 0; index < 40; index += 1) {
				const before = performance.now();
				document.execCommand("insertText", false, "a");
				await new Promise(done => requestAnimationFrame(() => setTimeout(done, 0)));
				times.push(performance.now() - before);
				await new Promise(done => setTimeout(done, 60));
			}
			return times;
		})()`);
		const sorted = times.sort((a, b) => a - b);
		const [middle, slow] = [sorted[20]!, sorted[35]!];
		// Logged for docs/verification/823-phone-edit-and-save-files.md, and not asserted: a time depends on the machine.
		console.log(`typing in ${(long.length / 1024).toFixed(0)} KB: median ${middle.toFixed(1)} ms, 90th percentile ${slow.toFixed(1)} ms, worst ${sorted.at(-1)!.toFixed(1)} ms`);
		await phone!.tap(".file-save");
		await stateIs("Saved", true);
		expect(onDisk(worktree, "big.ts").length).toBe(long.length + 40);
	}, 90_000);
});
