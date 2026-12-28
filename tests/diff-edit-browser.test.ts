import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mockPatch } from "../src/mainview/engine/mock-patch";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Editing a file right in its Uncommitted diff (issue 1213) in a real
 * browser, over the mock engine: clicking a line, typing, and saving, in
 * Unified and Split, a staged file, unchanged lines not shown, notes, search,
 * the keyboard, and a long file. The rules are tested without a window, in
 * ./diff-draft.test.ts and ./diff-plan.test.ts. Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PATH = "src/rates.ts";
const OTHER = "src/zones.ts";
const line = (n: number) => `export const rate${n} = ${n};`;
const BEFORE = Array.from({ length: 40 }, (_, at) => line(at + 1));
/** Line 10 edited, line 30 gone: two hunks, with unchanged lines before, between, and after them. */
const AFTER = BEFORE.flatMap((text, at) => at === 9 ? ["export const rate10 = 1000;"] : at === 29 ? [] : [text]);
const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;
type Area = "staged" | "unstaged" | "untracked";
const change = (path: string, area: Area, before: string | null, after: string) => ({
	change: { area, kind: before === null ? "untracked" : "modified", path, previousPath: null, added: null, removed: null, version: "" }, patch: mockPatch(path, before, after), text: after,
});

const LINES = `[...document.querySelectorAll(".cm-line")]`;
const lineOf = (words: string) => `${LINES}.find(line => line.textContent.includes(${JSON.stringify(words)}))`;
/** A line's text, without its numbers, marker, and in Split its left side. */
const OWN = `(line => { const copy = line.cloneNode(true); copy.querySelector(".diff-lead")?.remove(); return copy.textContent; })`;
const TEXTS = `${LINES}.map(${OWN})`;
const NUMBERS = (words: string) => `[...${lineOf(words)}.querySelectorAll(".diff-lead > .diff-number, .diff-lead > .diff-note-target .diff-number")].map(number => number.textContent)`;
const DRAFT = `Object.values(${STORE}.getState().files)[0]?.draft`;
const onDisk = (path = PATH) => `${ENGINE}.readWorktreeFile({ repository: ${STORE}.getState().repositories[0].path, worktree: ${STORE}.getState().repositories[0].worktrees[1].path, path: ${JSON.stringify(path)} }).then(read => read.content.text)`;
const IN_TEXT = `document.activeElement?.classList.contains("cm-content") === true`;
const CLIPBOARD = `${ENGINE}.readClipboard()`;
const WINDOW_FITS = "document.scrollingElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight";
const button = (words: string) => `[...document.querySelectorAll(".changes-diff button")].find(button => button.textContent === ${JSON.stringify(words)})`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("editing a file in its diff in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1500, 800);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`document.documentElement.style.cssText += ";--diff-added: rgba(0, 200, 0, 0.15); --diff-removed: rgba(200, 0, 0, 0.15); --fill-hover: rgba(255, 255, 255, 0.06); --fill-selected: rgba(80, 120, 255, 0.35)"`);
	}, 30_000);

	async function show(files: unknown[] = [change(PATH, "unstaged", text(BEFORE), text(AFTER)), change(OTHER, "unstaged", "a\n", "b\n")], layout: "unified" | "split" = "unified") {
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(files)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			${STORE}.chooseDiffLayout("${layout}");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === ${files.length}`, "the files were listed");
		await page.click(`.change-file[title="${PATH}"]`);
		await page.until(`${LINES}.length > 3`, "the diff showed, ready to edit");
	}

	/** Click right after a line's last character. */
	async function clickEndOf(words: string) {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const line = ${lineOf(words)};
			line.scrollIntoView({ block: "nearest" });
			const range = document.createRange();
			range.selectNodeContents(line);
			const boxes = range.getClientRects();
			const box = boxes[boxes.length - 1];
			return { x: box.right + 1, y: box.top + box.height / 2 };
		})()`);
		await page.clickAt(at);
		await page.until(IN_TEXT, "the text has the keyboard");
	}

	/** Type into the text, and wait until it is there: WebKit's driver answers before the page has every key. */
	async function typeText(words: string) {
		const before = await page.evaluate<number>(`${LINES}.map(line => line.textContent).join("").split(${JSON.stringify(words)}).length`);
		await page.type(words);
		await page.until(`${LINES}.map(line => line.textContent).join("").split(${JSON.stringify(words)}).length > ${before}`, `"${words}" was typed`);
	}

	const shoot = async (name: string) => {
		if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, await page.screenshot());
	};

	for (const layout of ["unified", "split"] as const) {
		test(`click, type, and save in ${layout}, with no other tab`, async () => {
			await show(undefined, layout);
			// Opening leaves the keyboard in the list.
			expect(await page.evaluate<boolean>(IN_TEXT)).toBe(false);
			await shoot(`${layout}-open`);
			await clickEndOf("rate10 = 1000");
			await typeText(" // typed");
			await page.press("Enter");
			await typeText("const added = 1;");
			expect(await page.evaluate<string[]>(TEXTS)).toContain("export const rate10 = 1000; // typed");
			// The numbers follow the typing at once.
			expect((await page.evaluate<string[]>(NUMBERS("const added"))).at(-1)).toBe("11");
			expect((await page.evaluate<string[]>(NUMBERS("rate11 "))).at(-1)).toBe("12");
			await page.until(`document.querySelector(".diff-title .file-unsaved") !== null`, "the title says Unsaved");
			expect(await page.evaluate<boolean>(`document.querySelector(".doc-chip .tab-unsaved") !== null`)).toBe(true);
			await shoot(`${layout}-typed`);
			await page.press("S", "ctrl");
			await page.until(`document.querySelector(".diff-title .file-unsaved") === null`, "the save ended");
			const saved = AFTER.flatMap(words => words.includes("1000") ? [`${words} // typed`, "const added = 1;"] : [words]);
			expect(await page.evaluate<string>(onDisk())).toBe(text(saved));
			await page.until(`${lineOf("const added")}.classList.contains("added")`, "the diff was read again");
			await page.until(`document.querySelector(".diff-title .diff-area")?.nextElementSibling?.textContent.includes("2")`, "the counts followed");
			expect(await page.evaluate<boolean>(IN_TEXT)).toBe(true);
			// Undo works past the save.
			await page.press("Z", "ctrl");
			await page.until(`!${TEXTS}.includes("const added = 1;")`, "undo took back the typing");
			expect(await page.evaluate<number>(`Object.keys(${STORE}.getState().files).length + Object.keys(${STORE}.getState().diffs).length`)).toBe(2);
			expect(await page.evaluate<boolean>(WINDOW_FITS)).toBe(true);
			await shoot(`${layout}-saved`);
		}, 30_000);
	}

	const GAPS = `[...document.querySelectorAll(".diff-gap")].map(row => row.textContent)`;
	const clickButton = (words: string) => page.evaluate(`${button(words)}.click()`);

	test("unchanged lines stay folded, and as they are, until shown: an edit that reaches them shows them instead", async () => {
		await show();
		expect(await page.evaluate<string[]>(GAPS)).toEqual(["Show 6 unchanged lines", "Show 13 unchanged lines", "Show 7 unchanged lines"]);
		await clickEndOf("rate13 ");
		await page.press("Delete");
		await page.until(`document.querySelectorAll(".diff-gap").length === 2`, "the lines the edit reached showed");
		expect(await page.evaluate<string | null>(`${DRAFT} ?? null`)).toBeNull();
		await page.press("Delete");
		await page.until(`${TEXTS}.some(line => line.includes("13;export const rate14"))`, "now that it shows, the line break goes");
		// The rest opens with a click, and is edited as any line.
		await page.click(".diff-gap");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "Add a note on line 1"`, "the lines showed, and the first took the keyboard");
		await clickEndOf("rate2 ");
		await page.type("!");
		await page.press("S", "ctrl");
		await page.until(`${onDisk()}.then(text => text.includes("rate2 = 2;!") && text.includes("13;export const rate14"))`, "both edits were saved");
		// What showed stays, though the diff has other hunks now.
		await page.until(`${lineOf("rate2 ")}.classList.contains("added")`, "the diff was read again");
		expect(await page.evaluate<boolean>(`${lineOf("rate20 ")} !== undefined`)).toBe(true);
	}, 30_000);

	test("deleting a line, and a removed line that is not editable", async () => {
		await show();
		await clickEndOf("rate11 ");
		await page.press("Home", "shift");
		await page.press("Backspace");
		await page.press("Backspace");
		expect(await page.evaluate<string[]>(TEXTS)).not.toContain(line(11));
		await page.click(".diff-line.removed .diff-text");
		const before = await page.evaluate<string>(DRAFT);
		await page.type("x");
		expect(await page.evaluate<string>(`${DRAFT}.replace("x", "").length === ${before.length} || ${DRAFT} === ${JSON.stringify(before)} ? "kept" : ${DRAFT}`)).toBe("kept");
		expect(await page.evaluate<string>(`document.querySelector(".diff-line.removed .diff-text").textContent`)).toBe(line(10));
	}, 30_000);

	test("a staged file: a save adds an unstaged edit, both show with what is not staged marked, and what is staged alone is read-only", async () => {
		await show([change(PATH, "staged", text(BEFORE), text(AFTER))]);
		expect(await page.evaluate<boolean>(`document.querySelector(".diff-staged-note") === null`)).toBe(true);
		await clickEndOf("rate11 ");
		await page.press("Enter");
		await typeText("const later = 1;");
		expect(await page.evaluate<string>(`${button("Save")}.title`)).toBe("Save to the file on disk (Ctrl+S). What is staged stays as it is.");
		await clickButton("Save");
		await page.until(`document.querySelector(".diff-staged-note p")?.textContent === "Staged and unstaged edits together. A commit takes only what is staged."`, "both showed together");
		await page.until(`document.querySelectorAll(".cm-line.not-staged").length === 1`, "the edit was marked not staged");
		expect(await page.evaluate<string>(`(${OWN})(document.querySelector(".cm-line.not-staged"))`)).toBe("const later = 1;");
		expect(await page.evaluate<string>(`document.querySelector(".diff-title .diff-area").textContent`)).toBe("Modified, staged and unstaged");
		expect(await page.evaluate<string[]>(`${STORE}.getState().changes.files.map(file => file.area)`)).toEqual(["staged", "unstaged"]);
		await shoot("staged-both");
		await clickEndOf("const later");
		await page.type(" ");
		await page.until(`${button("Show staged only")}.disabled`, "not while there are unsaved edits");
		await clickButton("Discard");
		await page.until(`!${button("Show staged only")}.disabled`, "the edits were dropped");
		await clickButton("Show staged only");
		await page.until(`${button("Show all edits")} !== undefined && document.querySelector(".cm-line") === null && document.querySelectorAll(".diff-line").length > 5`, "only what is staged showed, read-only");
		expect(await page.evaluate<string>(`document.querySelector(".diff-body").textContent`)).not.toContain("later");
		await shoot("staged-only");
		await clickButton("Show all edits");
		await page.until(`${LINES}.length > 3`, "both showed again");
	}, 30_000);

	test("a file that cannot be edited says why", async () => {
		const deleted = { change: { area: "unstaged", kind: "deleted", path: PATH, previousPath: null, added: null, removed: null, version: "" }, patch: "diff --git a/src/rates.ts b/src/rates.ts\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/src/rates.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-one\n" };
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			${ENGINE}.setFileChanges(repository.worktrees[1].path, ${JSON.stringify([deleted])});
			${STORE}.select(repository.worktrees[1].id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, repository.worktrees[1].id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.click(`.change-file[title="${PATH}"]`);
		await page.until(`document.querySelector(".changes-diff .file-edit-refusal")?.textContent === "Read-only here. The file is deleted, so there is nothing on disk to edit."`, "the reason showed");
	}, 30_000);

	for (const layout of ["unified", "split"] as const) {
		test(`notes still go on lines in ${layout}, from a click and a drag of the +, but not on a line typed since the last save`, async () => {
			await show(undefined, layout);
			const plus = (words: string) => `${lineOf(words)}.querySelector(".diff-lead > .diff-note-target")`;
			await clickEndOf("rate11 ");
			await page.press("Enter");
			await typeText("const typed = 1;");
			expect(await page.evaluate<boolean>(`${plus("const typed")} === null`)).toBe(true);
			const middle = (of: string) => page.evaluate<{ x: number; y: number }>(`(() => { const box = ${of}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
			await page.clickAt(await middle(`${plus("rate12 ")}.querySelector(".diff-number:last-child")`));
			await page.until(`document.activeElement?.closest(".cm-editor .diff-note") !== null && document.activeElement.matches("textarea")`, "the note's field opened under the line");
			await page.type("Why?");
			expect(await page.evaluate<string>(`document.activeElement.value`)).toBe("Why?");
			await clickButton("Save note");
			await page.until(`document.querySelector("[data-note-id]") !== null`, "the note showed");
			// The line's number is what it is once the edits are saved or not: the diff's own.
			expect(await page.evaluate<string[]>(`${STORE}.getState().reviews[${STORE}.getState().selection.worktree][0].lines.map(line => line.text)`)).toEqual([line(12)]);
			await page.dragTo(await middle(`${plus("rate7 ")}.querySelector(".diff-note-plus")`), await middle(`${plus("rate9 ")}.querySelector(".diff-note-plus")`));
			await page.until(`document.querySelector(".diff-drag-label")?.textContent === "Lines 7-9"`, "the drag's label");
			expect(await page.evaluate<number>(`document.querySelectorAll(".cm-line.noting").length`)).toBe(3);
			await shoot(`${layout}-notes`);
			await page.release();
			await page.until(`document.querySelector(".diff-note .note-field")?.getAttribute("aria-label") === "Note on 3 lines, ending at line 9"`, "the note's field opened on the range");
			// The typed text is still there, unsaved.
			expect(await page.evaluate<string>(DRAFT)).toContain("const typed = 1;");
		}, 30_000);
	}

	test("the keyboard: Alt+Down is the editor's in the text; Escape leaves it, and then steps to the next file, asking about unsaved edits", async () => {
		await show();
		await clickEndOf("rate11 ");
		await page.press("ArrowDown", "alt");
		expect(await page.evaluate<number>(`Object.values(${STORE}.getState().diffs).filter(tab => tab.file.path === ${JSON.stringify(PATH)}).length`)).toBe(1);
		await page.type("x");
		await page.press("Escape");
		await page.until(`document.activeElement === document.querySelector(".diff-body")`, "Escape gave the keyboard to the diff");
		await page.press("ArrowDown", "alt");
		await page.until(`document.querySelector("dialog .dialog-note")?.textContent === "src/rates.ts has edits that are not saved. Opening the next file drops them unless you save first."`, "it asked");
		await shoot("ask");
		await page.evaluate(`[...document.querySelectorAll("dialog button")].find(button => button.textContent === "Save").click()`);
		await page.until(`document.querySelector(".changes-diff .diff-path")?.textContent.includes(${JSON.stringify(OTHER)})`, "the next file opened");
		expect(await page.evaluate<string>(onDisk())).toContain("x");
	}, 30_000);

	test("Ctrl+F in the text searches the diff, typed text and removed lines too", async () => {
		await show();
		await clickEndOf("rate11 ");
		await typeText(" // needle");
		await page.press("F", "ctrl");
		await page.until(`document.activeElement?.closest(".diff-find-bar") !== null && document.activeElement !== document.body`, "the search bar opened");
		await page.evaluate(`document.activeElement.select()`);
		const count = `document.querySelector(".text-editor-find-count").textContent`;
		await page.type("needle");
		await page.until(`${count} === "1 match"`, "the typed text was found");
		await page.press("Enter");
		await page.until(`document.querySelector(".cm-line .diff-match.current")?.textContent === "needle"`, "and marked");
		await page.evaluate(`document.activeElement.select()`);
		await page.type("rate10 = 10;");
		await page.until(`${count} === "1 match"`, "the removed line was found");
		await page.press("Enter");
		await page.until(`document.querySelector(".diff-line.removed .diff-match.current") !== null`, "and marked");
		await page.press("Escape");
		await page.until(IN_TEXT, "Escape gave the keyboard back to the text");
	}, 30_000);

	test("a change on disk while typing keeps the text and the cursor, and is not written over unasked", async () => {
		await show();
		await clickEndOf("rate11 ");
		await typeText(" // mine");
		await page.evaluate(`${ENGINE}.setWorktreeFile(${STORE}.getState().repositories[0].worktrees[1].path, ${JSON.stringify(PATH)}, "theirs\\n")`);
		await page.press("S", "ctrl");
		await page.until(`${button("Save over it")} !== undefined`, "the save was held back");
		expect(await page.evaluate<string>(onDisk())).toBe("theirs\n");
		await page.type("!");
		expect(await page.evaluate<string[]>(TEXTS)).toContain(`${line(11)} // mine!`);
		await shoot("disk");
		await page.click(".file-save-choices .button.danger");
		await page.until(`${onDisk()}.then(text => text.includes("// mine!"))`, "Save over it wrote it");
	}, 30_000);

	test("the file's tab beside its diff shows the same text", async () => {
		await show();
		await clickEndOf("rate11 ");
		await typeText(" // one");
		await clickButton("View file");
		await page.until(`document.querySelector(".file-viewer .cm-content")?.textContent.includes("// one") === true`, "the file's tab has the edits");
		await page.type("two ");
		await page.until(`${DRAFT}.includes("two ")`, "typing there reached the draft");
		await page.evaluate(`${STORE}.closeFile(Object.keys(${STORE}.getState().files)[0])`);
		await page.until(`${TEXTS}.some(line => line.includes("two "))`, "the diff has it too, and nothing was asked");
		expect(await page.evaluate<unknown>(`${STORE}.getState().dialog`)).toBeNull();
	}, 30_000);

	test("a new file is edited as any other", async () => {
		await show([change(PATH, "untracked", null, "one\ntwo\nthree\nfour\n")]);
		await clickEndOf("four");
		await page.type("!");
		expect(await page.evaluate<string[]>(TEXTS)).toContain("four!");
	}, 30_000);

	test("a file of 19,000 lines is typed in without a wait", async () => {
		const long = Array.from({ length: 19_000 }, (_, at) => line(at + 1));
		const edited = long.map((words, at) => at % 100 === 50 ? `${words} // edited` : words);
		await show([change(PATH, "unstaged", text(long), text(edited))]);
		await page.evaluate(`document.querySelector(".diff-body").scrollTop = document.querySelector(".diff-body").scrollHeight / 2`);
		await page.until(`${LINES}.length > 3 && ${LINES}.length < 400`, "only the lines near the view are drawn");
		const inView = `${LINES}.find(line => line.getBoundingClientRect().top > document.querySelector(".diff-body").getBoundingClientRect().top + 200 && line.textContent.includes("edited"))`;
		await page.until(`${inView} !== undefined`, "the lines scrolled to were drawn");
		const words = await page.evaluate<string>(`(${OWN})(${inView})`);
		await clickEndOf(words);
		const spent = await page.evaluate<number[]>(`(async () => {
			const spent = [];
			for (const letter of "abcdefghij") {
				const start = performance.now();
				document.execCommand("insertText", false, letter);
				spent.push(performance.now() - start);
				await new Promise(done => requestAnimationFrame(done));
			}
			return spent;
		})()`);
		expect(await page.evaluate<string[]>(TEXTS)).toContain(`${words}abcdefghij`);
		// The pause after typing gives the store the text, and the whole file is laid out again.
		const pause = await page.evaluate<number>(`(async () => {
			await new Promise(done => setTimeout(done, 400));
			document.execCommand("insertText", false, "k");
			const frames = [];
			for (let last = performance.now(), end = last + 500; last < end;) {
				const now = await new Promise(done => requestAnimationFrame(done));
				frames.push(now - last);
				last = now;
			}
			return Math.max(...frames);
		})()`);
		await page.until(`${DRAFT}.includes("abcdefghijk")`, "the store has the text");
		if (process.env.SHOTS) console.log("longest frame after a pause, in milliseconds:", Math.round(pause));
		expect(pause).toBeLessThan(400);
		const median = spent.toSorted((a, b) => a - b)[5]!;
		if (process.env.SHOTS) console.log("milliseconds a key:", spent.map(Math.round).join(" "));
		expect(median).toBeLessThan(150);
	}, 30_000);

	test("copying on select in the text follows the file tabs' setting, and in a removed line the page's own", async () => {
		await show();
		await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: true, copyOnSelectInFiles: false })`);
		const drag = async (of: string) => {
			const box = await page.evaluate<{ from: { x: number; y: number }; to: { x: number; y: number } }>(`(() => {
				const element = ${of};
				const range = document.createRange();
				range.selectNodeContents(element);
				const lead = element.querySelector(".diff-lead");
				if (lead !== null) range.setStartAfter(lead);
				const box = range.getBoundingClientRect();
				const y = box.top + box.height / 2;
				return { from: { x: box.left + 1, y }, to: { x: box.right + 3, y } };
			})()`);
			await page.dragTo(box.from, box.to);
			await page.release();
		};
		await drag(lineOf("rate11 "));
		await page.until(`getSelection().toString().includes("rate11")`, "the line was selected");
		expect(await page.evaluate<string | null>(CLIPBOARD) ?? "").not.toContain("rate11");
		await drag(`document.querySelector(".diff-line.removed .diff-text")`);
		await page.until(`${CLIPBOARD}.then(text => text === ${JSON.stringify(line(10))})`, "the removed line was copied");
		await page.evaluate(`${STORE}.savePreferences({ copyOnSelectInFiles: true })`);
		await drag(lineOf("rate12 "));
		await page.until(`${CLIPBOARD}.then(text => text === ${JSON.stringify(line(12))})`, "the line was copied");
	}, 30_000);

	test("the text selected in the diff starts search in files", async () => {
		await show();
		await clickEndOf("rate11 ");
		await page.press("Home", "shift");
		await page.press("F", "ctrlShift");
		await page.until(`${STORE}.getState().dialog?.kind === "search-files" && document.activeElement?.value === ${JSON.stringify(line(11))}`, "search in files opened with the line");
	}, 30_000);

	test("a file that leaves the list while it is edited keeps its tab with the edits, and the tab closes once they are saved", async () => {
		await show();
		await clickEndOf("rate11 ");
		await typeText(" // kept");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			${ENGINE}.setFileChanges(repository.worktrees[1].path, ${JSON.stringify([change(OTHER, "unstaged", "a\n", "b\n")])});
			await ${STORE}.readChanges(repository.path, repository.worktrees[1].id);
		})()`);
		await page.until(`document.querySelector(".changes-diff .diff-layout-note p")?.textContent === "This file is no longer listed as changed. Your edits are kept here."`, "the tab said so");
		expect(await page.evaluate<string[]>(TEXTS)).toContain(`${line(11)} // kept`);
		await typeText("!");
		await shoot("unlisted");
		await page.evaluate(`${button("Discard")}.click()`);
		await page.until(`document.querySelector(".changes-diff") === null`, "the tab closed");
	}, 30_000);

	test("Close and Compare with ask while there are unsaved edits, and Keep editing leaves them", async () => {
		await show();
		await clickEndOf("rate11 ");
		await typeText(" // asked");
		const asks = (words: string) => page.until(`document.querySelector("dialog .dialog-note")?.textContent === ${JSON.stringify(`${PATH} has edits that are not saved. ${words} drops them unless you save first.`)}`, `${words}: it asked`);
		const answer = (words: string) => page.evaluate(`[...document.querySelectorAll("dialog button")].find(button => button.textContent === ${JSON.stringify(words)}).click()`);
		await page.evaluate(`${button("Close")}.click()`);
		await asks("Closing it");
		await answer("Keep editing");
		await page.until(`document.querySelector("dialog[open]") === null`, "the question closed");
		expect(await page.evaluate<string[]>(TEXTS)).toContain(`${line(11)} // asked`);
		await page.evaluate(`void ${STORE}.compareChanges("base")`);
		await asks("Switching Compare with");
		await answer("Discard");
		await page.until(`document.querySelector(".changes-diff") === null`, "the diff closed with the switch");
		expect(await page.evaluate<string>(onDisk())).toBe(text(AFTER));
	}, 30_000);
});
