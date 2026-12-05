import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Executable in two groups (issue 602): "In use", the Timber the
 * app runs now, first, as status, then "Which Timber", the three choices and,
 * for a Timber of your own, its Path in the same panel. A path that cannot
 * be used is told under its field, in place of the hint, with no box. Layout
 * needs a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const STATUS = `${PANEL}.querySelector('.settings-rows > p[role="status"]')`;
const RADIO = (kind: string) => `${PANEL}.querySelector('input[type="radio"][value="${kind}"]')`;
const PATH = `${PANEL}.querySelector("input.field-input.mono")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
const ERROR = `${PANEL}.querySelector('.field-hint.error[role="alert"]')`;

const typePath = (value: string) => `(() => {
	const input = ${PATH};
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
	input.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Executable in its groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "executable" })`);
		await page.until(`${RADIO("bundled")} != null && ${STATUS}?.textContent.startsWith("Timber ")`, "Executable showed");
	};

	test("shows In use first, as status, then Which Timber, with nothing past the panel at 360px", async () => {
		await open();
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["In use", "Which Timber"]);
		const place = `(() => {
			const panel = ${PANEL};
			const status = ${STATUS};
			return {
				above: status.getBoundingClientRect().bottom <= ${RADIO("bundled")}.getBoundingClientRect().top,
				legend: panel.querySelector(".settings-section legend") != null,
				fits: [...panel.querySelectorAll(".settings-rows")].every(rows => rows.scrollWidth <= rows.clientWidth),
			};
		})()`;
		const expected = { above: true, legend: false, fits: true };
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual(expected);
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual(expected);
		await page.resize(1280, 800);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("choosing a Timber of my own with the keyboard adds Path under the choices, in the same panel, and the choices stay put", async () => {
		await open();
		const top = await page.evaluate<number>(`${RADIO("file")}.getBoundingClientRect().top`);
		await page.evaluate(`${RADIO("bundled")}.focus()`);
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		await page.until(`${RADIO("file")}.checked && ${PATH} != null`, "Path showed");
		expect(await page.evaluate<Record<string, boolean | number>>(`(() => {
			const choices = ${RADIO("file")}.closest(".settings-choice");
			const path = ${PATH}.closest(".field");
			return {
				samePanel: choices.parentElement === path.parentElement && choices.parentElement.matches(".settings-rows"),
				below: path.getBoundingClientRect().top >= choices.getBoundingClientRect().bottom,
				top: ${RADIO("file")}.getBoundingClientRect().top,
			};
		})()`)).toEqual({ samePanel: true, below: true, top });
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("tells a relative path under its field, in place of the hint, holds Save, and saves a full path", async () => {
		await open();
		await page.click(`.settings-panel:not([hidden]) input[type="radio"][value="file"]`);
		await page.until(`${PATH} != null`, "Path showed");
		await page.evaluate(typePath("timber"));
		await page.until(`${ERROR}?.textContent.startsWith("Use a full path")`, "the path's problem showed");
		expect(await page.evaluate<Record<string, boolean>>(`(() => {
			const input = ${PATH};
			const error = ${ERROR};
			return {
				described: input.getAttribute("aria-describedby") === error.id,
				below: error.getBoundingClientRect().top >= input.getBoundingClientRect().bottom,
				box: ${PANEL}.querySelector(".sidebar-error") != null,
				hint: ${PANEL}.textContent.includes("Nothing else is tried"),
			};
		})()`)).toEqual({ described: true, below: true, box: false, hint: false });
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		// Narrow, Path and its problem still fit their panel.
		await page.resize(360, 800);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-rows")].every(rows => rows.scrollWidth <= rows.clientWidth)`)).toBe(true);
		await page.resize(1280, 800);
		await page.evaluate(typePath("/opt/timber/bin/timber"));
		await page.until(`${ERROR} == null && ${PANEL}.textContent.includes("Nothing else is tried")`, "the hint came back");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.timber.kind === "file"`, "the save reached the preferences");
		await page.until(`${STATUS}.textContent.endsWith("/opt/timber/bin/timber")`, "In use showed the new Timber");
		// Put it back for the tests after this one.
		await page.click(`.settings-panel:not([hidden]) input[type="radio"][value="bundled"]`);
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.timber.kind === "bundled"`, "the save put it back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
