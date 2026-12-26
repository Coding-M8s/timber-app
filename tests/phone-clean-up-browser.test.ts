import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { type PhonePage, browserPath, openPhoneTestPage } from "./support/browser";

/*
 * The phone's Clean up merged sheet (issue 1263) in headless Chrome, on the smallest phone, upright and sideways, and
 * under the back gesture (./support/phone-clean-up-page.tsx). What it removes and when is in phone-clean-up.test.tsx.
 */

setDefaultTimeout(90_000);

let phone: PhonePage;
const SHEET = "[data-sheet=clean-up] .sheet";
const REMOVE = `${SHEET} [data-action=remove]`;

async function openSheet(): Promise<void> {
	await phone.until(`document.querySelector("[data-action=clean-up-merged][aria-disabled=false]")`, "the repository's sheet offered Clean up merged");
	await phone.tap("[data-action=clean-up-merged]");
	await phone.until(`document.querySelector("${REMOVE}:not([disabled])")`, "every preview answered");
}

/** What would not fit: the page or the sheet wider than the phone, the page scrolled, or the sheet off the screen. */
const misfits = () => phone.evaluate<string[]>(`(() => {
	const page = document.documentElement;
	const sheet = document.querySelector("${SHEET}");
	const box = sheet.getBoundingClientRect();
	return [
		page.scrollWidth > innerWidth && "the page is wider than the phone",
		page.scrollHeight > innerHeight && "the page is taller than the phone",
		sheet.scrollWidth > sheet.clientWidth && "the sheet is wider than itself",
		(box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) && "the sheet is off the screen",
	].filter(Boolean);
})()`);

/** Whether the element can be brought into view by scrolling the sheet. */
const reachable = (selector: string) => phone.evaluate<boolean>(`(() => {
	const element = document.querySelector(${JSON.stringify(selector)});
	element.scrollIntoView({ block: "nearest" });
	const box = element.getBoundingClientRect();
	// A scroll lands on whole pixels, the box may not.
	return box.top >= -1 && box.bottom <= innerHeight + 1;
})()`);

describe.skipIf(browserPath === null)("Clean up merged on a phone", () => {
	beforeEach(async () => {
		phone = await openPhoneTestPage("phone-clean-up-page.tsx");
		await phone.until("window.cleanUpTest !== undefined", "the page drew");
		await openSheet();
	});
	afterEach(() => phone.close());

	test("fits 320 pixels wide, upright and sideways, with the long list scrolling inside the sheet", async () => {
		for (const way of ["upright", "sideways"] as const) {
			await phone.turn(way, true);
			expect([way, await misfits()]).toEqual([way, []]);
			expect(await phone.evaluate<boolean>(`(sheet => sheet.scrollHeight > sheet.clientHeight)(document.querySelector("${SHEET}"))`)).toBe(true);
			expect([way, await reachable(REMOVE), await reachable(`${SHEET} [data-action=cancel]`)]).toEqual([way, true, true]);
		}
	});

	test("the back gesture closes it while nothing is removed", async () => {
		await phone.evaluate("history.back()");
		await phone.until(`document.querySelector("[data-sheet]") === null`, "the sheet closed");
	});

	test("the back gesture and Close do not close it while removals run", async () => {
		await Bun.sleep(RUN_GUARD_MS);
		await phone.tap(REMOVE);
		await phone.until("window.cleanUpTest.waiting() === 1", "the first removal was sent");
		// The sheet pushes its history entry again when it refuses the gesture.
		await phone.evaluate(`(push => {
			window.entries = 0;
			history.pushState = (...args) => (window.entries += 1, push(...args));
		})(history.pushState.bind(history))`);
		await phone.evaluate("history.back()");
		await phone.until("window.entries === 1", "the gesture was refused");
		expect(await phone.evaluate<boolean>(`document.querySelector("${SHEET} [data-action=cancel]").disabled`)).toBe(true);
		for (const sent of [1, 2, 3]) {
			await phone.until("window.cleanUpTest.waiting() === 1", `removal ${sent} was sent`);
			await phone.evaluate("window.cleanUpTest.release()");
		}
		await phone.until(`document.querySelector("${SHEET} [data-action=cancel]:not([disabled])")`, "the run ended");
		await phone.tap(`${SHEET} [data-action=cancel]`);
		await phone.until(`document.querySelector("[data-sheet]") === null`, "the sheet closed");
	});
});
