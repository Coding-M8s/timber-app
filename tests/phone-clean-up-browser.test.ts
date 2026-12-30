import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type PhonePage, browserPath, openPhoneTestPage } from "./support/browser";
import { passRunGuard } from "./support/page-clock";

/*
 * The phone's Clean up merged (issues 1263 and 1346) in headless Chrome, on the smallest phone, upright and sideways:
 * the button on the repository's header, the sheet under it, and what the list says while the desktop removes
 * (./support/phone-clean-up-page.tsx). What it removes and when is in phone-clean-up.test.tsx and removals.test.ts.
 */

setDefaultTimeout(90_000);

let phone: PhonePage;
const BUTTON = ".group-clean-up";
const SHEET = "[data-sheet=clean-up] .sheet";
const REMOVE = `${SHEET} [data-action=remove]`;

async function openSheet(): Promise<void> {
	await phone.until(`document.querySelector("${BUTTON}[aria-disabled=false]")`, "the header offered Clean up merged");
	await phone.tap(BUTTON);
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

const count = () => phone.evaluate<string | null>(`document.querySelector("${BUTTON}")?.getAttribute("aria-label") ?? null`);

describe.skipIf(browserPath === null)("Clean up merged on a phone", () => {
	beforeEach(async () => {
		phone = await openPhoneTestPage("phone-clean-up-page.tsx");
		await phone.until("window.cleanUpTest !== undefined", "the page drew");
	});
	afterEach(() => phone.close());

	test("the header button says its count, is 44px each way, and stays on a 320 pixel screen beside a long name", async () => {
		await phone.until(`document.querySelector("${BUTTON}")`, "the header had its button");
		// The desktop counts every merged worktree, also the one the sheet then skips.
		expect(await count()).toBe("Clean up 4 merged worktrees");
		for (const way of ["upright", "sideways"] as const) {
			await phone.turn(way, true);
			const box = await phone.evaluate<{ width: number; height: number; inside: boolean; page: boolean; overlaps: boolean }>(`(() => {
				const button = document.querySelector("${BUTTON}").getBoundingClientRect();
				const others = [...document.querySelector("${BUTTON}").parentElement.children].filter(each => !each.matches("${BUTTON}")).map(each => each.getBoundingClientRect());
				return {
					width: button.width,
					height: button.height,
					inside: button.left >= 0 && button.right <= innerWidth,
					page: document.documentElement.scrollWidth <= innerWidth,
					overlaps: others.some(other => other.width > 0 && other.left < button.right - 0.5 && other.right > button.left + 0.5),
				};
			})()`);
			expect([way, box.width >= 44, box.height >= 44, box.inside, box.page, box.overlaps]).toEqual([way, true, true, true, true, false]);
		}
	});

	test("with the permission off it is off, and a tap says why and opens nothing", async () => {
		await phone.until(`document.querySelector("${BUTTON}[aria-disabled=false]")`, "the header offered Clean up merged");
		await phone.evaluate("window.cleanUpTest.allow(false)");
		await phone.until(`document.querySelector("${BUTTON}[aria-disabled=true]")`, "the button went off");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-note=clean-up-off]") === null`)).toBe(true);
		await phone.tap(BUTTON);
		await phone.until(`document.querySelector("[data-note=clean-up-off]")?.textContent.length > 0`, "the reason was said");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-sheet]") === null`)).toBe(true);
	});

	test("the sheet fits 320 pixels wide, upright and sideways, with the long list scrolling inside it", async () => {
		await openSheet();
		for (const way of ["upright", "sideways"] as const) {
			await phone.turn(way, true);
			expect([way, await misfits()]).toEqual([way, []]);
			expect(await phone.evaluate<boolean>(`(sheet => sheet.scrollHeight > sheet.clientHeight)(document.querySelector("${SHEET}"))`)).toBe(true);
			expect([way, await reachable(REMOVE), await reachable(`${SHEET} [data-action=cancel]`)]).toEqual([way, true, true]);
		}
	});

	test("the switch that deletes reviews, in Clean up merged and in Done, is 44px high and fits 320 pixels wide", async () => {
		const row = (name: string) => phone.evaluate<[boolean, boolean, boolean]>(`(row => {
			const box = row.getBoundingClientRect();
			return [box.height >= 44, box.left >= 0 && box.right <= innerWidth && row.scrollWidth <= row.clientWidth, document.documentElement.scrollWidth <= innerWidth];
		})(document.querySelector("[data-switch=${name}]"))`);
		await openSheet();
		await phone.turn("upright", true);
		expect(await row("delete-reviews")).toEqual([true, true, true]);
		// Off, every preview is asked again and keeps the review.
		await phone.tap("[data-switch=delete-reviews] input");
		await phone.until(`document.querySelector("[data-commands=preview]").textContent.includes("--keep-review") && !document.querySelector("[data-loading]")`, "the previews were asked again");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-review]") === null`)).toBe(true);
		await phone.evaluate("history.back()");
		await phone.until(`document.querySelector("[data-sheet]") === null`, "the sheet closed");
		await phone.evaluate(`window.cleanUpTest.done("feat/coupons")`);
		await phone.until(`document.querySelector("[data-switch=delete-review]") && document.querySelector("[data-removals]")`, "Done showed its switch");
		expect(await row("delete-review")).toEqual([true, true, true]);
		await phone.tap("[data-switch=delete-review] input");
		await phone.until(`document.querySelector("[data-commands=preview]").textContent.includes("--keep-review")`, "the preview was asked again");
	});

	test("a note of a review not deleted shows above the list until it is dismissed, each by itself", async () => {
		const notes = () => phone.evaluate<string[]>(`[...document.querySelectorAll("[data-removal-notice=review] p")].map(note => note.textContent)`);
		await phone.evaluate(`window.cleanUpTest.note("first"); window.cleanUpTest.note("second")`);
		await phone.until(`document.querySelectorAll("[data-removal-notice=review]").length === 2`, "both notes showed");
		await phone.tap("[data-removal-notice=review] [data-action=dismiss-removal]");
		await phone.until(`document.querySelectorAll("[data-removal-notice=review]").length === 1`, "one note went");
		expect(await notes()).toEqual(["second"]);
	});

	test("the back gesture closes it", async () => {
		await openSheet();
		await phone.evaluate("history.back()");
		await phone.until(`document.querySelector("[data-sheet]") === null`, "the sheet closed");
	});

	test("Remove closes the sheet at once, the rows say what waits and goes, and one message sums up at the end", async () => {
		await openSheet();
		await passRunGuard(phone, REMOVE);
		await phone.tap(REMOVE);
		await phone.until(`document.querySelector("[data-sheet]") === null`, "the sheet closed");
		await phone.until("window.cleanUpTest.waiting() === 1", "the first removal was sent");
		await phone.until(`document.querySelectorAll("[data-removal=waiting]").length === 2 && document.querySelectorAll("[data-removal=removing]").length === 1`, "the rows said where they stand");
		// The three that are held are not counted.
		expect(await count()).toBe("Clean up 1 merged worktree");
		for (const sent of [1, 2, 3]) {
			await phone.until("window.cleanUpTest.waiting() === 1", `removal ${sent} was sent`);
			await phone.evaluate("window.cleanUpTest.release()");
		}
		await phone.until(`document.querySelector("[data-removal-notice=ended]")`, "the run ended");
		await phone.until(`document.querySelector("[data-removal]") === null`, "no row waits");
		// The mock's Done refuses one of the sample's worktrees, so the message names it, and the header counts it again.
		const message = await phone.evaluate<string>(`document.querySelector("[data-removal-notice=ended]").textContent`);
		expect(message).toContain("Removed 2 of 3 merged worktrees from a-very-long-repository-name");
		expect(message).toContain("fix/currency-rounding");
		expect(await count()).toBe("Clean up 2 merged worktrees");
		await phone.tap("[data-removal-notice=ended] [data-action=dismiss-removal]");
		await phone.until(`document.querySelector("[data-removal-notice]") === null`, "the message went");
	});
});
