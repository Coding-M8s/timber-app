import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The arena Model field suggests the models Timber knows for the group's
 * tool (issue 249), here the mock's, as Timber 0.3.0 shapes them: the list
 * narrows by fuzzy search, a pick fills the field, Enter and Escape work on
 * the list without submitting or closing the dialog, and any model can still
 * be typed. Keys and layout need a real browser, so this is skipped where
 * none is installed.
 */

const REPOSITORY = "/work/timber";
const FIELD = `document.querySelectorAll("dialog[open] .arena-group")[0].querySelector(".model-field input")`;
const OPTIONS = `[...document.querySelectorAll("dialog[open] .model-list [role=option] .model-value")].map(value => value.textContent)`;
const NOTES = `[...document.querySelectorAll("dialog[open] .model-list .model-note")].map(note => note.textContent)`;
const COMMAND = `document.querySelector('dialog[open] [aria-label="Command that will run"]').textContent`;

describe.skipIf(browserPath === null || process.platform === "win32")("the arena Model field in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
		await page.evaluate(`window.timberTestStore.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(REPOSITORY)}, mode: "arena" })`);
		await page.until(`${FIELD} !== null`, "the arena form showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("lists Codex's models in Timber's order while it has the keyboard, under the group's fields, all in view", async () => {
		const EFFORT = `(() => { const group = document.querySelectorAll("dialog[open] .arena-group")[0]; return group.querySelectorAll(".field")[2].getBoundingClientRect().top - group.getBoundingClientRect().top; })()`;
		const effortTop = await page.evaluate<number>(EFFORT);
		await page.click("dialog[open] .arena-group .model-field input");
		await page.until(`${OPTIONS}.length === 5`, "Codex's models showed");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["gpt-5.3-codex", "gpt-5.3-codex-spark", "gpt-5.2", "gpt-5.1-codex-max", "gpt-5.1-codex-mini"]);
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .model-list [role=option] .model-label").textContent`)).toBe("GPT-5.3 Codex");
		expect(await page.evaluate<string>(`${FIELD}.getAttribute("aria-expanded")`)).toBe("true");
		// The fields beside Model stay where they were.
		expect(await page.evaluate<number>(EFFORT)).toBe(effortTop);
		// The whole list shows inside the dialog's scrolling body, as wide as the group.
		await page.until(`(() => {
			const list = document.querySelector("dialog[open] .model-list");
			let scroller = list.parentElement;
			while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
			const box = list.getBoundingClientRect();
			const view = scroller.getBoundingClientRect();
			const group = list.closest(".arena-group").getBoundingClientRect();
			return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5 && Math.abs(box.width - group.width) < 1;
		})()`, "the list showed whole, as wide as the group");
	});

	test("narrows by fuzzy search, and Arrow and Enter pick a model without submitting", async () => {
		// Letters of the value or of Timber's label, in order: "GPT-5.1 Codex Max".
		await page.type("cdxmax");
		await page.until(`${OPTIONS}.length === 1`, "the list narrowed");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["gpt-5.1-codex-max"]);
		await page.press("ArrowDown");
		await page.until(`document.querySelector("dialog[open] .model-list [aria-selected=true]") !== null`, "the model was marked");
		await page.press("Enter");
		await page.until(`${FIELD}.value === "gpt-5.1-codex-max"`, "the pick filled the field");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open] .model-list") === null`)).toBe(true);
		expect(await page.evaluate<string>(COMMAND)).toContain("--tool=codex --model=gpt-5.1-codex-max --runs=2");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") !== null`)).toBe(true);
	});

	test("takes any typed model, says none Timber knows matches, and Escape closes the list, not the dialog", async () => {
		await page.evaluate(`${FIELD}.select()`);
		await page.type("my-own-model");
		await page.until(`${NOTES}.some(note => note.startsWith("No Codex model Timber knows matches"))`, "the list said nothing matches");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual([]);
		await page.press("Escape");
		await page.until(`document.querySelector("dialog[open] .model-list") === null`, "Escape closed the list");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") !== null`)).toBe(true);
		expect(await page.evaluate<string>(`${FIELD}.value`)).toBe("my-own-model");
		expect(await page.evaluate<string>(COMMAND)).toContain("--tool=codex --model=my-own-model --runs=2");
		// A click elsewhere puts the list away.
		await page.click("dialog[open] textarea[name=task]");
		await page.press("ArrowDown");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open] .model-list") === null`)).toBe(true);
	});

	test("another tool lists its own models from Timber, with Timber's advice", async () => {
		await page.evaluate(`(() => {
			const select = document.querySelectorAll("dialog[open] .arena-group")[0].querySelector("select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "tool:claude");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`document.querySelector("dialog[open] .arena-group .agent-icon-claude") !== null`, "the group moved to Claude Code");
		await page.click("dialog[open] .arena-group .model-field input");
		await page.evaluate(`${FIELD}.select()`);
		await page.press("Delete");
		await page.until(`${OPTIONS}.length === 3`, "Claude Code's models showed");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["sonnet", "opus", "haiku"]);
		expect((await page.evaluate<string[]>(NOTES)).join(" ")).toContain("effort capabilities are unavailable");
		await page.type("op");
		await page.until(`${OPTIONS}[0] === "opus"`, "opus came first");
		await page.press("Escape");
	});

	describe("a click below the open list lands where it was aimed", () => {
		const reopen = async (height: number) => {
			await page.resize(1280, height);
			await page.evaluate(`window.timberTestStore.closeDialog()`);
			await page.until(`document.querySelector("dialog[open]") === null`, "the dialog closed");
			await page.evaluate(`window.timberTestStore.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(REPOSITORY)}, mode: "arena" })`);
			await page.until(`${FIELD} !== null && ${FIELD}.value === ""`, "a fresh arena form showed");
		};
		const GROUPS = `document.querySelectorAll("dialog[open] .arena-group").length`;
		const openList = async (group = 0) => {
			await page.click(`dialog[open] .arena-group:nth-of-type(${group + 1}) .model-field input`);
			await page.until(`document.querySelector("dialog[open] .model-list") !== null`, "the list showed");
		};

		test("Add a group, with the models listed", async () => {
			await reopen(900);
			await openList();
			await page.click("dialog[open] .arena-groups > .text-button");
			await page.until(`${GROUPS} === 2`, "a second group was added");
			// Once the press ended, the list closed.
			await page.until(`document.querySelector("dialog[open] .model-list") === null`, "the list closed");
		});

		test("Remove on a later group, with a typed model that matches none", async () => {
			await openList();
			await page.type("nothing-like-it");
			await page.until(`${NOTES}.some(note => note.startsWith("No Codex model"))`, "the note showed");
			await page.click(`dialog[open] .arena-group:nth-of-type(2) > .text-button`);
			await page.until(`${GROUPS} === 1`, "the second group was removed");
		});

		test("Create arena, in a window tall enough that the dialog does not scroll", async () => {
			await reopen(1400);
			await page.evaluate(`(() => {
				const set = (element, value) => {
					Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
					element.dispatchEvent(new Event("input", { bubbles: true }));
				};
				set(document.querySelector("dialog[open] input[name=name]"), "clicked");
				set(document.querySelector("dialog[open] textarea[name=task]"), "Fix the login.");
			})()`);
			await openList();
			await page.click("dialog[open] button[type=submit]");
			await page.until(`document.querySelector("dialog[open]") === null`, "the arena was created and the dialog closed");
		});
	});
});
