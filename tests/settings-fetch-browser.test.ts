import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Fetching in one group (issue 599): Background fetching, with the
 * switch first and Minutes between fetches set in under it, in the same row,
 * disabled while the switch is off. A bad interval is told under its field,
 * in place of the hint, with no box under the page. Layout needs a real
 * browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SWITCH = `${PANEL}.querySelector('input[role="switch"]')`;
const INTERVAL = `${PANEL}.querySelector('input[inputmode="numeric"]')`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
const ERROR = `${PANEL}.querySelector('.field-hint.error[role="alert"]')`;

const typeInterval = (value: string) => `(() => {
	const input = ${INTERVAL};
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
	input.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Fetching in its group", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "fetch" })`);
		await page.until(`${INTERVAL} != null`, "Fetching showed");
	};

	test("shows Background fetching, with the interval under the switch, set in, in the switch's row, in a wide window and a narrow one", async () => {
		await open();
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Background fetching"]);
		expect(await page.accessibleName(`.settings-panel:not([hidden]) input[role="switch"]`)).toBe("Fetch in the background");
		const place = `(() => {
			const toggle = ${SWITCH}.closest(".field");
			const interval = ${INTERVAL}.closest(".field");
			const panel = ${PANEL}.getBoundingClientRect();
			return {
				sameRow: toggle.parentElement === interval.parentElement && toggle.parentElement.parentElement.matches(".settings-rows"),
				below: interval.getBoundingClientRect().top >= toggle.getBoundingClientRect().bottom,
				setIn: interval.getBoundingClientRect().left > toggle.getBoundingClientRect().left,
				fits: interval.getBoundingClientRect().right <= panel.right,
			};
		})()`;
		const expected = { sameRow: true, below: true, setIn: true, fits: true };
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual(expected);
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual(expected);
		await page.resize(1280, 800);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("disables the interval while the switch is off, and enables it again when it is on", async () => {
		await open();
		expect(await page.evaluate<boolean>(`${SWITCH}.checked && !${INTERVAL}.disabled`)).toBe(true);
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.until(`!${SWITCH}.checked && ${INTERVAL}.disabled`, "the interval was disabled");
		expect(await page.evaluate<string[]>(`[getComputedStyle(${INTERVAL}).opacity, getComputedStyle(${INTERVAL}.closest(".field").querySelector(".field-label")).opacity]`)).toEqual(["0.55", "0.55"]);
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("false");
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.until(`${SWITCH}.checked && !${INTERVAL}.disabled`, "the interval was enabled");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save with the switch off saves background fetching off and the interval as it was", async () => {
		await open();
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.until(`${INTERVAL}.disabled`, "the interval was disabled");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.fetch.background === false`, "the save reached the preferences");
		expect(await page.evaluate<{ background: boolean; intervalMinutes: number }>(`${STORE}.getState().preferences.fetch`)).toEqual({ background: false, intervalMinutes: 5 });
		// Put it back for the tests after this one.
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.fetch.background === true`, "the save put it back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("tells a bad interval under its field, in place of the hint, and holds Save", async () => {
		await open();
		await page.evaluate(typeInterval("0"));
		await page.until(`${ERROR}?.textContent === "Enter a whole number of minutes from 1 to 1440."`, "the interval's problem showed");
		const place = await page.evaluate<{ described: boolean; below: boolean; box: boolean; hint: boolean }>(`(() => {
			const input = ${INTERVAL};
			const error = ${ERROR};
			return {
				described: input.getAttribute("aria-describedby") === error.id,
				below: error.getBoundingClientRect().top >= input.getBoundingClientRect().bottom,
				box: ${PANEL}.querySelector(".sidebar-error") != null,
				hint: ${PANEL}.textContent.includes("A whole number from"),
			};
		})()`);
		expect(place).toEqual({ described: true, below: true, box: false, hint: false });
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		// With the switch off, the field dims but what is wrong with it does not.
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.until(`${INTERVAL}.disabled`, "the interval was disabled");
		expect(await page.evaluate<string>(`getComputedStyle(${ERROR}).opacity`)).toBe("1");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.click(`.settings-panel:not([hidden]) input[role="switch"]`);
		await page.until(`!${INTERVAL}.disabled`, "the interval was enabled");
		await page.evaluate(typeInterval("5"));
		await page.until(`${ERROR} == null && ${PANEL}.textContent.includes("A whole number from")`, "the hint came back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
