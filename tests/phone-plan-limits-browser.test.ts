import { describe, expect, test } from "bun:test";
import type { PlanLimitsShown } from "../src/shared/plan-limits-shown";
import { browserPath, openPhonePage } from "./support/browser";
import { EMPTY, onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * "Plan limits on every screen" (issue 1193) on the phone page as it ships, in headless Chrome at 320 pixels: the
 * sheet of every limit on the demo's sample data, and against a paired desktop, what changes there and a lost
 * connection, and how the sheet is closed (issue 1339).
 */

setUpPhonePage();

const evaluate = <Value>(expression: string) => phone!.evaluate<Value>(expression);
const until = (expression: string, what: string) => phone!.until(expression, what);
const tap = (selector: string) => phone!.tap(selector);
const ON = `localStorage.setItem("timber-phone-plan-limits", "on");`;
const BOTH_ON = `${ON} localStorage.setItem("timber-phone-settings-everywhere", "on");`;
const sheetGone = () => until(`document.querySelector("[data-sheet=plan-limits]") === null`, "the limits closed");
const focused = () => evaluate<string | null>(`document.activeElement?.getAttribute("data-open") ?? null`);

async function openDemo(script: string): Promise<void> {
	const { origin } = startBridge({ handlers: EMPTY });
	usePhone(await openPhonePage(`${origin}/`, { before: script }));
	await onScreen("welcome");
	await phone!.resize(320, 568);
	await tap(".button-second");
	await until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

const limits = (percent: number, readAt = Date.now()): PlanLimitsShown => ({
	accounts: [{ name: "Claude", agent: "claude", readAt, reading: { state: "read", windows: [{ label: "5-hour", percentUsed: percent, resetsAt: new Date(Date.now() + 3_600_000).toISOString(), model: null }] } }],
	colors: {},
});

const SHEET = "[data-sheet=plan-limits]";
const CLOSE = `${SHEET} [aria-label=Close]`;

/** More accounts than either size holds, so the sheet scrolls. */
const manyLimits = (): PlanLimitsShown => ({
	accounts: ["One", "Two", "Three", "Four", "Five", "Six"].map(name => ({ ...limits(42).accounts![0]!, name })),
	colors: {},
});

async function openPaired(planLimits: PlanLimitsShown): Promise<void> {
	const { link } = startBridge({ handlers: { ...EMPTY, readPlanLimits: async () => planLimits } });
	usePhone(await openPhonePage(link(), { before: BOTH_ON }));
	await onScreen("confirm");
	await tap(".button-main");
	await until(`document.querySelector(".under .limits-open")?.textContent === "42%"`, "the desktop's number showed");
}

async function openSheet(from = ".under .limits-open"): Promise<void> {
	await tap(from);
	await until(`document.querySelector("${SHEET} .plan-window")`, "the limits opened");
}

async function touch(at: { x: number; y: number }): Promise<void> {
	await phone!.finger.down(at);
	await phone!.finger.up();
}

/** A tap on the dimmed area above the sheet, well clear of its edge: Chrome moves a finger that lands near the sheet onto it. */
const tapOutside = async () => touch(await evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector("${SHEET} .sheet").getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top / 6 }; })()`));

/** The X as it is on screen: its size, whether it is whole inside the sheet and the window, and whether a finger on it reaches it. */
const closeButton = () => evaluate<{ width: number; height: number; inside: boolean; reached: boolean }>(`(() => {
	const button = document.querySelector("${CLOSE}");
	const box = button.getBoundingClientRect();
	const sheet = button.closest(".sheet").getBoundingClientRect();
	const inside = box.top >= Math.max(0, sheet.top) && box.left >= Math.max(0, sheet.left) && box.right <= Math.min(innerWidth, sheet.right) && box.bottom <= Math.min(innerHeight, sheet.bottom);
	return { width: box.width, height: box.height, inside, reached: button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) };
})()`);
const IN_VIEW = { width: 44, height: 44, inside: true, reached: true };
const scrolled = () => evaluate<number>(`document.querySelector("${SHEET} .sheet").scrollTop`);

describe.skipIf(browserPath === null)("Plan limits on every screen", () => {
	test("is on at first, and off, its switch adds the button at once", async () => {
		await openDemo(`localStorage.setItem("timber-phone-plan-limits", "off");`);
		expect(await evaluate(`document.querySelector(".limits-open")`)).toBeNull();
		await tap("[data-open=settings]");
		await onScreen("settings");
		expect(await evaluate(`document.querySelector("[data-plan-limits]").dataset.planLimits`)).toBe("off");
		await tap("[data-plan-limits] [role=switch]");
		await until(`document.querySelector("[data-screen=settings] .limits-open")`, "the button came");
		await tap("[data-screen=settings] .back");
		await onScreen("workspace");
		await until(`document.querySelector(".under .limits-open")`, "the button was on Workspace");
	});

	test("shows the button with nothing kept (issue 1223)", async () => {
		await openDemo("");
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
	});

	test("a tap opens every limit over the screen, which the page's height holds, and back closes it", async () => {
		await openDemo(ON);
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
		await tap(".under .limits-open");
		await until(`document.querySelector("[data-sheet=plan-limits] .plan-window")`, "the limits opened");
		const shown = await evaluate<string>(`document.querySelector("[data-sheet=plan-limits]").textContent`);
		expect(shown).toContain("Read just now");
		expect(shown).toContain("5-hour");
		expect(shown).toContain("Resets");
		// A reset is used on the desktop alone.
		expect(await evaluate(`[...document.querySelectorAll("[data-sheet=plan-limits] button")].map(each => each.getAttribute("aria-label"))`)).toEqual(["Close"]);
		expect(await evaluate(`[document.documentElement.scrollHeight - innerHeight, document.querySelector(".under button").closest("[inert]") !== null]`)).toEqual([0, true]);
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await sheetGone();
		await onScreen("workspace");
		expect(await focused()).toBe("plan-limits");
	});

	for (const [way, width, height] of [["upright", 320, 568], ["sideways", 568, 320]] as const) {
		test(`${way}, the X stays in view while the accounts scroll, and only it or a tap outside closes`, async () => {
			await openPaired(manyLimits());
			await phone!.resize(width, height);
			await openSheet();
			expect(await closeButton()).toEqual(IN_VIEW);
			expect(await evaluate<boolean>(`(() => { const sheet = document.querySelector("${SHEET} .sheet"); return sheet.scrollHeight > sheet.clientHeight; })()`)).toBe(true);

			await tap(`${SHEET} .plan-window`);
			const x = width / 2;
			await phone!.finger.down({ x, y: height - 40 });
			for (let y = height - 70; y >= height - 190; y -= 30) await phone!.finger.move({ x, y });
			// Held still before the lift, so the list does not coast: a tap while it coasts only stops it.
			await Bun.sleep(200);
			await phone!.finger.move({ x, y: height - 190 });
			await phone!.finger.up();
			await until(`document.querySelector("${SHEET} .sheet").scrollTop > 0`, "the finger scrolled the sheet");
			expect(await closeButton()).toEqual(IN_VIEW);

			await evaluate(`document.querySelector("${SHEET} .sheet").scrollTop = 100000`);
			expect(await scrolled()).toBeGreaterThan(0);
			expect(await closeButton()).toEqual(IN_VIEW);
			expect(await evaluate(`document.documentElement.scrollHeight - innerHeight`)).toBe(0);

			await tap(CLOSE);
			await sheetGone();
			await openSheet();
			await tapOutside();
			await sheetGone();
			await onScreen("workspace");
			expect(await focused()).toBe("plan-limits");
		});
	}

	for (const [way, close] of [["the X", () => tap(CLOSE)], ["a tap outside", tapOutside]] as const) {
		test(`closed by ${way} over Settings, Settings stays, and back then closes it`, async () => {
			await openDemo(BOTH_ON);
			await tap("[data-new-worktree]");
			await onScreen("new-worktree");
			await tap(".under .settings-gear");
			await onScreen("settings");
			await openSheet(".settings-over .limits-open");
			await close();
			await sheetGone();
			expect(await evaluate(`document.querySelector(".settings-over").inert`)).toBe(false);
			expect(await focused()).toBe("plan-limits");
			await Bun.sleep(100);
			await evaluate(`history.back()`);
			await until(`document.querySelector(".settings-over") === null`, "Settings closed");
			await onScreen("new-worktree");
		});
	}

	test("over Settings, back closes the limits first and Settings after them", async () => {
		await openDemo(BOTH_ON);
		await tap("[data-new-worktree]");
		await onScreen("new-worktree");
		await tap(".under .settings-gear");
		await onScreen("settings");
		await tap(".settings-over .limits-open");
		await until(`document.querySelector("[data-sheet=plan-limits]")`, "the limits opened");
		expect(await evaluate(`document.querySelector(".settings-over").inert`)).toBe(true);
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await sheetGone();
		expect(await evaluate(`document.querySelector(".settings-over").inert`)).toBe(false);
		expect(await focused()).toBe("plan-limits");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await until(`document.querySelector(".settings-over") === null`, "Settings closed");
		await onScreen("new-worktree");
	});

	test("opened from the Terminal, it lets selected text go", async () => {
		await openDemo(ON);
		const { sampleRepositories } = await import("../src/mainview/engine/mock");
		const linked = sampleRepositories[0]!.worktrees.find(worktree => !worktree.primary)!;
		await tap(`button[data-path="${linked.path}"]`);
		await until(`document.querySelector(".under button[data-session]")`, "the sessions showed");
		await tap(".under button[data-session]");
		await until(`document.querySelector(".under .xterm-rows")?.textContent.trim()`, "the terminal drew");
		const point = await evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(".under .xterm-rows > div").getBoundingClientRect(); return { x: box.left + 20, y: box.top + box.height / 2 }; })()`);
		await phone!.finger.down(point);
		await until(`document.querySelector(".under .selection-bar")`, "the text was selected");
		await phone!.finger.up();
		await evaluate(`window.timberTestRows = document.querySelector(".under .xterm-rows")`);
		await openSheet();
		await until(`document.querySelector(".under .selection-bar") === null`, "the selection was let go");
		const sameTerminal = () => evaluate(`document.querySelector(".under .xterm-rows") === window.timberTestRows`);
		await tap(CLOSE);
		await sheetGone();
		expect(await sameTerminal()).toBe(true);
		await openSheet();
		await tapOutside();
		await sheetGone();
		expect(await sameTerminal()).toBe(true);
	});

	test("shows what the desktop says as it changes, and keeps the last numbers with the connection lost", async () => {
		const { bridge, link } = startBridge({ handlers: { ...EMPTY, readPlanLimits: async () => limits(42, Date.now() - 2 * 60_000) } });
		usePhone(await openPhonePage(link(), { before: ON }));
		await onScreen("confirm");
		await tap(".button-main");
		await until(`document.querySelector(".under .limits-open")?.textContent === "42%"`, "the desktop's number showed");
		bridge.send("planLimitsChanged", limits(96, Date.now() - 5 * 60_000));
		await until(`document.querySelector(".under .limits-open")?.textContent === "96%"`, "the change showed");
		expect(await evaluate(`document.querySelector(".under .limits-open").getAttribute("aria-label")`)).toBe("Plan limits. Claude: 96% of the 5-hour limit used, nearly used up");
		await bridge.stop();
		await until(`document.querySelector("[data-connection=not-connected]")`, "the connection was lost");
		expect(await evaluate(`document.querySelector(".under .limits-open").textContent`)).toBe("96%");
		await tap(".under .limits-open");
		await until(`document.querySelector("[data-sheet=plan-limits]")`, "the limits opened");
		const shown = await evaluate<string>(`document.querySelector("[data-sheet=plan-limits]").textContent`);
		expect(shown).toContain("Not connected. These are the last numbers the desktop sent.");
		expect(shown).toContain("Read 5 min ago");
	});
});
