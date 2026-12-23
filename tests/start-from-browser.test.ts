import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Start from in New branch, Start work, and Arena lists the repository's
 * branches while it has the keyboard (issue 1203): typing narrows them, a
 * pick fills the field, any other text is still taken, and the page stays the
 * window's height. Focus, keys, and layout need a real browser, so this is
 * skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const DIALOG = `document.querySelector("dialog[open]")`;
const INPUT = "dialog[open] input[name=base]";
const FIELD = `document.querySelector("${INPUT}")`;
const BOX = `document.querySelector("dialog[open] .start-from .branch-box")`;
const NAMES = `[...document.querySelectorAll("dialog[open] .branch-option .branch-name")].map(name => name.textContent)`;
const NOTE = `document.querySelector("dialog[open] .start-from .branch-note")?.textContent`;
const COMMAND = `document.querySelector('dialog[open] [aria-label="Command that will run"]').textContent`;
const FOCUSED = `document.activeElement === ${FIELD}`;
/** What the dialog says under the field. */
const SAID = `document.querySelector("dialog[open] .start-from > .field-hint, dialog[open] .start-from > .field-error")`;
const TIM_91 = `document.querySelector('.issues-board [data-issue-url="https://example.atlassian.net/browse/TIM-91"]')?.closest("li, tr")?.querySelector(".issue-card-start-work")`;

/** Whether an element shows whole inside the dialog's scrolling body. */
const inView = (element: string) => `(() => {
	const box = ${element}.getBoundingClientRect();
	const view = ${DIALOG}.querySelector(".dialog-body").getBoundingClientRect();
	return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5;
})()`;

/** Set a text field of the open dialog as a person's change does, so React hears it. */
const setText = (selector: string, value: string) => `(() => {
	const field = ${DIALOG}.querySelector(${JSON.stringify(selector)});
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
	field.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Start from's branch list in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 900);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 30_000);

	afterEach(async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
	});

	const open = async (mode: "new" | "arena" = "new") => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${TIMBER}, mode: "${mode}" })`);
		await page.until(`${FIELD} != null`, "the dialog showed Start from");
	};

	const openList = async () => {
		await page.click(INPUT);
		await page.until(`${BOX} != null && ${NAMES}.length > 0`, "the branches were listed");
	};

	/** Put the keyboard in the field and type over what it holds. */
	const typeOver = async (text: string) => {
		await page.evaluate(`(() => { ${FIELD}.focus(); ${FIELD}.select(); })()`);
		await page.type(text);
		await page.until(`${FIELD}.value === ${JSON.stringify(text)}`, "the text was typed");
	};

	const pickByKeys = async (text: string) => {
		await typeOver(text);
		await page.press("ArrowDown");
		await page.until(`document.querySelector("dialog[open] .branch-option.active") != null`, "a branch was marked");
		await page.press("Enter");
	};

	test("is hidden until the field has the keyboard, then lists local and remote branches and narrows them", async () => {
		await open();
		expect(await page.evaluate<boolean>(`${BOX} == null`)).toBe(true);
		expect(await page.evaluate<string>(`${FIELD}.getAttribute("aria-expanded")`)).toBe("false");
		await openList();
		const listed = await page.evaluate<string[]>(NAMES);
		expect(listed).toContain("main");
		expect(listed).toContain("origin/main");
		// The click that opened the list picked nothing.
		expect(await page.evaluate<string>(`${FIELD}.value`)).toBe("");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--base");
		await page.type("rele");
		await page.until(`${NAMES}.length === 1`, "the list narrowed");
		expect(await page.evaluate<string[]>(NAMES)).toEqual(["origin/release/0.2"]);
	}, 30_000);

	test("Arrow and Enter pick a local branch without submitting: Timber gets its full ref, and the hint and Sync base show", async () => {
		await open();
		await page.evaluate(setText("input[name=name]", "feat/picked"));
		await openList();
		await pickByKeys("mai");
		await page.until(`${FIELD}.value === "main"`, "the pick filled the field");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .branch-input-kind").textContent`)).toBe("local");
		await page.until(`${COMMAND}.includes("--base refs/heads/main ")`, "the footer gave the full ref");
		await page.until(`${SAID}.textContent.startsWith("Local branch main")`, "the hint named the branch");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open] .start-from-sync") != null`)).toBe(true);
		expect(await page.evaluate<boolean>(`${DIALOG} != null && ${DIALOG}.querySelector(".dialog-progress") == null`)).toBe(true);
	}, 30_000);

	test("a click picks a remote branch, which is fetched first, and the keyboard stays in the field", async () => {
		await open();
		await openList();
		await typeOver("origin/rel");
		await page.click("dialog[open] .branch-option");
		await page.until(`${FIELD}.value === "origin/release/0.2"`, "the pick filled the field");
		expect(await page.evaluate<boolean>(FOCUSED)).toBe(true);
		await page.until(`${COMMAND}.startsWith("git fetch --no-tags origin +refs/heads/release/0.2:")`, "the footer showed the fetch");
	}, 30_000);

	test("any text can be typed: a tag is read, a name of nothing shows its error, and the list says only that none matches", async () => {
		await open();
		await openList();
		await typeOver("v1.0.0");
		await page.until(`${SAID}.textContent.startsWith("Tag v1.0.0")`, "the tag was read");
		expect(await page.evaluate<string>(NOTE)).toBe("No listed branch matches.");
		await typeOver("relase");
		await page.until(`${SAID}.getAttribute("role") === "alert"`, "the error showed");
		expect(await page.evaluate<boolean>(inView(SAID))).toBe(true);
		expect(await page.evaluate<boolean>(`${DIALOG}.querySelector("button[type=submit]").disabled`)).toBe(true);
	}, 30_000);

	test("Tab goes past the list, which closes, and a press on the field's own label keeps it", async () => {
		await open();
		await openList();
		await page.click("dialog[open] .start-from .field-label");
		// Longer than a close waits: the press has ended.
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`${FOCUSED} && ${BOX} != null`)).toBe(true);
		await page.press("Tab");
		await page.until(`${BOX} == null`, "the list closed");
		expect(await page.evaluate<boolean>(`${DIALOG}.querySelector(".dialog-body").contains(document.activeElement) && !document.querySelector("dialog[open] .start-from").contains(document.activeElement)`)).toBe(true);
	}, 30_000);

	test("a click below the open list lands where it was aimed, in the field's own lines and in the footer", async () => {
		await open();
		await openList();
		await pickByKeys("mai");
		await page.until(`document.querySelector("dialog[open] .start-from-sync button:not(:disabled)") != null`, "Sync base was offered");
		await page.evaluate(`(() => { window.synced = 0; ${ENGINE}.syncBase = async () => (window.synced++, { outcome: "refused", message: "Stopped for the test." }); })()`);
		await page.click("dialog[open] .start-from-sync button");
		await page.until(`window.synced === 1 || document.querySelector("dialog[open] .start-from-ask") != null`, "Sync base took the click");
		await openList();
		await page.click("dialog[open] .dialog-buttons .button.quiet");
		await page.until(`${DIALOG} == null`, "Cancel took the click");
	}, 30_000);

	test("Escape closes the dialog, as in the other branch fields", async () => {
		await open();
		await openList();
		await page.press("ArrowDown");
		await page.press("Escape");
		await page.until(`${DIALOG} == null`, "the dialog closed");
	}, 30_000);

	test("a run that fails leaves the list closed and the keyboard in Name", async () => {
		await open();
		const failure = { command: null, diagnostic: "Stopped for the test.", output: null };
		await page.evaluate(`(() => { ${ENGINE}.newWorktree = async () => (${JSON.stringify({ outcome: "failed", failure, worktree: null, created: false, setupSkipped: false })}); })()`);
		await page.evaluate(setText("input[name=name]", "feat/fails"));
		await openList();
		await page.press("Enter");
		await page.until(`${DIALOG}.querySelector(".failure-title") != null`, "the failure showed");
		await page.until(`document.activeElement === ${DIALOG}.querySelector("input[name=name]")`, "Name took the keyboard");
		expect(await page.evaluate<boolean>(`${BOX} == null`)).toBe(true);
	}, 30_000);

	test("branches that cannot be listed leave a field that still takes typed text", async () => {
		await page.evaluate(`(() => { ${ENGINE}.listBranches = async () => { throw new Error("no"); }; })()`);
		await open();
		await page.click(INPUT);
		await page.until(`${NOTE} === "The branches could not be listed. Type the name instead."`, "the list said so");
		await page.type("origin/main");
		await page.until(`${COMMAND}.includes("--base refs/remotes/origin/main ")`, "the typed text was taken");
	}, 30_000);

	test("Arena lists them too, and gives a picked local branch by its full ref", async () => {
		await open("arena");
		expect(await page.evaluate<boolean>(`${BOX} == null`)).toBe(true);
		await openList();
		await pickByKeys("mai");
		await page.until(`${COMMAND}.includes("--base=refs/heads/main ")`, "the footer gave the full ref");
		await typeOver("v1.0.0");
		await page.until(`${NOTE} === "No listed branch matches. Timber decides what the text means."`, "the list said Timber decides");
	}, 30_000);

	test("Start work lists them too", async () => {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardTracker(${TIMBER}, "jira")`);
		await page.until(`${TIM_91} != null`, "TIM-91 offers Start work");
		await page.evaluate(`${TIM_91}.click()`);
		await page.until(`${FIELD} != null`, "Start work showed");
		expect(await page.evaluate<boolean>(`${BOX} == null`)).toBe(true);
		await openList();
		await pickByKeys("origin/rel");
		await page.until(`${COMMAND}.includes("--base refs/remotes/origin/release/0.2 ")`, "the footer gave the remote branch");
	}, 30_000);

	test("in a short window the page stays the window's height, and what the field says stays in view under the list", async () => {
		await open();
		await page.resize(1280, 600);
		const still = `({ page: document.scrollingElement.scrollHeight, top: document.scrollingElement.scrollTop, inside: ${DIALOG}.getBoundingClientRect().bottom <= innerHeight })`;
		const fits = { page: 600, top: 0, inside: true };
		await openList();
		await page.until(inView(SAID), "the hint showed under the list");
		expect(await page.evaluate<typeof fits>(still)).toEqual(fits);
		await pickByKeys("mai");
		await page.until(`${SAID}.textContent.startsWith("Local branch main")`, "the hint named the branch");
		await page.until(inView(SAID), "the hint stayed in view");
		expect(await page.evaluate<boolean>(inView(FIELD))).toBe(true);
		expect(await page.evaluate<typeof fits>(still)).toEqual(fits);
	}, 30_000);
});
