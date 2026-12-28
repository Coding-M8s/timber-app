import { describe, expect, test } from "bun:test";
import type { UsageResetOutcome } from "../src/shared/agent-usage";
import type { PlanAccount, PlanLimitsShown } from "../src/shared/plan-limits-shown";
import { browserPath, openKeptPhonePage } from "./support/browser";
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
	usePhone(await openKeptPhonePage(`${origin}/`, { before: script }));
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
	usePhone(await openKeptPhonePage(link(), { before: BOTH_ON }));
	await onScreen("confirm");
	await tap(".button-main");
	await until(`document.querySelector(".under .limits-open")?.textContent === "42%"`, "the desktop's number showed");
}

async function openSheet(from = ".under .limits-open"): Promise<void> {
	await tap(from);
	await until(`document.querySelector("${SHEET} .limits-row")`, "the limits opened");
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
		await until(`document.querySelector("[data-sheet=plan-limits] .limits-row")`, "the limits opened");
		const shown = await evaluate<string>(`document.querySelector("[data-sheet=plan-limits]").textContent`);
		expect(shown).toContain("Read just now");
		expect(shown).toContain("5-hour");
		expect(shown).toContain("Resets");
		// The desktop panel's own buttons, and one for a reset only on the account with free resets (issue 1357).
		expect(await evaluate(`[...document.querySelectorAll("[data-sheet=plan-limits] button")].map(each => each.getAttribute("aria-label") ?? each.textContent)`)).toEqual(["Refresh", "Close", "Refresh Claude Code", "Refresh Codex", "Use a reset"]);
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

			await tap(`${SHEET} .limits-row`);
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
		usePhone(await openKeptPhonePage(link(), { before: ON }));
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

describe.skipIf(browserPath === null)("Using a limit reset from the phone (issue 1357)", () => {
	const codex = (readAt: number, available: number): PlanAccount => ({
		name: "Codex work", agent: "codex", readAt,
		reading: { state: "read", windows: [{ label: "5-hour", percentUsed: available === 2 ? 100 : 0, resetsAt: null, model: null }], ...(available === 0 ? {} : { resets: { available, credits: [{ title: "Full reset", expiresAt: null }] } }) },
	});
	const shown = (account: PlanAccount): PlanLimitsShown => ({ accounts: [limits(42).accounts![0]!, account], colors: {} });
	const USE = `${SHEET} .limits-reset-use`;
	const CONFIRM = `${SHEET} .limits-reset-confirm-use`;
	const CANCEL = `${SHEET} .limits-reset-actions button:first-child`;
	const said = () => evaluate<string>(`[...document.querySelectorAll("${SHEET} .limits-reset-outcome")].map(each => each.textContent).join("")`);
	const button = () => evaluate<{ text: string; disabled: boolean } | null>(`(() => { const button = document.querySelector("${USE}"); return button === null ? null : { text: button.textContent, disabled: button.disabled }; })()`);

	/** A paired phone with the sheet open, whose resets the test answers when it chooses. */
	async function openResets(width = 320, height = 568) {
		const sent: { name: string; attempt: string }[] = [];
		const answers: ((outcome: UsageResetOutcome) => void)[] = [];
		const { bridge, link } = startBridge({ handlers: {
			...EMPTY,
			readPlanLimits: async () => shown(codex(1, 2)),
			useUsageReset: request => new Promise(resolve => {
				sent.push(request);
				answers.push(resolve);
			}),
		} });
		usePhone(await openKeptPhonePage(link(), { before: ON }));
		await onScreen("confirm");
		await tap(".button-main");
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
		await phone!.resize(width, height);
		await openSheet();
		const press = async () => {
			const before = sent.length;
			await tap(USE);
			await until(`document.querySelector("${CONFIRM}")`, "the question showed");
			await tap(CONFIRM);
			await until(`document.querySelector("${USE}")?.textContent === "Resetting..."`, "the reset started");
			expect(sent).toHaveLength(before + 1);
		};
		return { bridge, sent, answers, press };
	}

	/** Each of the reset's buttons: at least 44 pixels high, and inside the sheet's width. */
	const fitsSheet = (selector: string) => evaluate<boolean>(`(() => {
		const sheet = document.querySelector("${SHEET} .sheet");
		const box = sheet.getBoundingClientRect();
		const buttons = [...document.querySelectorAll("${selector}")];
		return buttons.length > 0 && sheet.scrollWidth <= sheet.clientWidth && buttons.every(each => { const at = each.getBoundingClientRect(); return at.height >= 44 && at.width >= 44 && at.left >= box.left && at.right <= box.right; });
	})()`);

	for (const [way, width, height] of [["upright", 320, 568], ["sideways", 568, 320]] as const) {
		test(`${way}, it asks first, naming the reset and the account, Cancel first, and nothing is used before`, async () => {
			const { sent, answers, press } = await openResets(width, height);
			expect(await fitsSheet(USE)).toBe(true);
			expect(await evaluate<number>(`document.querySelectorAll("${USE}").length`)).toBe(1);
			await tap(USE);
			await until(`document.querySelector("${CONFIRM}")`, "the question showed");
			expect(await evaluate<string>(`document.querySelector("${SHEET} .limits-reset-question").textContent`))
				.toBe('Use one of your 2 Codex resets, "Full reset"? It resets the limits now and cannot be undone. Account: Codex work.');
			expect(await evaluate(`[...document.querySelectorAll("${SHEET} .limits-reset-actions button")].map(each => each.textContent)`)).toEqual(["Cancel", "Use reset"]);
			expect(await evaluate(`document.activeElement === document.querySelector("${CANCEL}")`)).toBe(true);
			expect(await fitsSheet(`${SHEET} .limits-reset-actions button`)).toBe(true);
			await tap(CANCEL);
			await until(`document.querySelector("${CONFIRM}") === null`, "the question went");
			expect(sent).toHaveLength(0);

			await press();
			expect(await button()).toEqual({ text: "Resetting...", disabled: true });
			// Closing the sheet loses nothing.
			await tap(CLOSE);
			await sheetGone();
			await openSheet();
			expect(await button()).toEqual({ text: "Resetting...", disabled: true });
			answers[0]!("reset");
			await until(`document.querySelector("${SHEET} .limits-reset-outcome:not(:empty)")`, "what it came to showed");
			expect(sent[0]!.name).toBe("Codex work");
			expect(await said()).toBe("Limits reset.");
			// Off until the numbers from after it come, so the old ones are not pressed on.
			expect(await button()).toEqual({ text: "Use a reset", disabled: true });
		});
	}

	test("says each thing a reset comes to, sends the same id after a failure, and keeps the words as the numbers change", async () => {
		const { bridge, sent, answers, press } = await openResets();
		for (const [outcome, words] of [
			["failed", "Could not use a reset. Trying again never uses a second one."],
			["nothing-to-reset", "Nothing to reset yet, so no reset was used."],
			["no-credit", "No resets left."],
		] as const) {
			await press();
			answers.at(-1)!(outcome);
			await until(`document.querySelector("${SHEET} .limits-reset-outcome:not(:empty)")`, "what it came to showed");
			expect(await said()).toBe(words);
			expect(await button()).toEqual({ text: "Use a reset", disabled: false });
		}
		expect(sent[1]!.attempt).toBe(sent[0]!.attempt);
		expect(sent[2]!.attempt).not.toBe(sent[0]!.attempt);
		await press();
		answers.at(-1)!("reset");
		bridge.send("planLimitsChanged", shown(codex(2, 1)));
		await until(`document.querySelector("${SHEET} .limits-resets-count").textContent.startsWith("1 reset")`, "the new count showed");
		await until(`document.querySelector("${USE}").disabled === false`, "the button came back");
		bridge.send("planLimitsChanged", shown(codex(3, 0)));
		await until(`document.querySelector("${SHEET} .limits-resets-count") === null`, "no resets were left");
		expect([await button(), await said()]).toEqual([null, "Limits reset."]);
		bridge.send("planLimitsChanged", shown({ name: "Codex work", agent: "codex", readAt: 4, reading: { state: "unavailable" } }));
		await until(`document.querySelector("${SHEET} .limits-status")`, "nothing could be read");
		expect(await said()).toBe("Limits reset.");
	});

	test("a question whose facts changed meanwhile goes, and a lost connection turns the button off and says why", async () => {
		const { bridge, sent } = await openResets();
		await tap(USE);
		await until(`document.querySelector("${CONFIRM}")`, "the question showed");
		bridge.send("planLimitsChanged", shown(codex(2, 1)));
		await until(`document.querySelector("${CONFIRM}") === null`, "the question went");
		await tap(USE);
		await until(`document.querySelector("${CONFIRM}")`, "the question showed again");
		await bridge.stop();
		await until(`document.querySelector("${CONFIRM}").disabled`, "the confirmation turned off");
		await tap(CANCEL);
		await until(`document.querySelector("${CONFIRM}") === null`, "the question went");
		expect(await button()).toEqual({ text: "Use a reset", disabled: true });
		expect(await evaluate<string>(`document.querySelector("${SHEET}").textContent`)).toContain("Connect to refresh or use a reset.");
		expect(sent).toHaveLength(0);
	});

	test("the demo has the button, and its pretend reset changes the numbers and the count", async () => {
		await openDemo(ON);
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
		await tap(".under .limits-open");
		await until(`document.querySelector("${USE}")`, "the reset button showed");
		const count = () => evaluate<string>(`document.querySelector("${SHEET} .limits-resets-count").textContent`);
		expect(await count()).toContain("2 resets available");
		await tap(USE);
		await until(`document.querySelector("${CONFIRM}")`, "the question showed");
		await tap(CONFIRM);
		await until(`document.querySelector("${SHEET} .limits-resets-count").textContent.startsWith("1 reset available")`, "one reset was used");
		expect(await said()).toBe("Limits reset.");
	});
});

describe.skipIf(browserPath === null)("Refreshing the plan limits from the phone (issue 1357)", () => {
	const REFRESH = `${SHEET} .limits-refresh`;
	const ONE = `${SHEET} [aria-label="Refresh Codex"]`;
	const off = () => evaluate<boolean[]>(`[...document.querySelectorAll("${REFRESH}, ${SHEET} .limits-agent-refresh, ${SHEET} .limits-reset-use")].map(each => each.disabled)`);
	const readTimes = () => evaluate<string[]>(`[...document.querySelectorAll("${SHEET} .limits-read")].map(each => each.textContent)`);
	const both = (readAt: number): PlanLimitsShown => ({
		accounts: [
			{ name: "Claude", agent: "claude", readAt, reading: { state: "read", windows: [{ label: "5-hour", percentUsed: 42, resetsAt: null, model: null }] } },
			{ name: "Codex", agent: "codex", readAt, reading: { state: "read", windows: [], resets: { available: 1, credits: [] } } },
		],
		colors: {},
	});

	/** A paired phone with the sheet open, whose reads the test ends when it chooses. */
	async function openRefresh(width: number, height: number) {
		const asked: { name?: string }[] = [];
		const ends: ((failed?: boolean) => void)[] = [];
		const { bridge, link } = startBridge({ handlers: {
			...EMPTY,
			readPlanLimits: async () => both(Date.now() - 5 * 60_000),
			refreshPlanLimits: request => new Promise((resolve, reject) => {
				asked.push(request);
				ends.push(failed => failed === true ? reject(new Error("The saved agents cannot be read.")) : resolve());
			}),
		} });
		usePhone(await openKeptPhonePage(link(), { before: ON }));
		await onScreen("confirm");
		await tap(".button-main");
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
		await phone!.resize(width, height);
		await openSheet();
		return { bridge, asked, ends };
	}

	for (const [way, width, height] of [["upright", 320, 568], ["sideways", 568, 320]] as const) {
		test(`${way}, every account or one is read anew, never using a reset, and the buttons wait`, async () => {
			const { bridge, asked, ends } = await openRefresh(width, height);
			expect(await evaluate<boolean>(`(() => { const sheet = document.querySelector("${SHEET} .sheet"); return sheet.scrollWidth <= sheet.clientWidth && [...sheet.querySelectorAll("button")].every(each => { const box = each.getBoundingClientRect(); return box.width >= 44 && box.height >= 44; }); })()`)).toBe(true);
			await tap(REFRESH);
			await until(`document.querySelector("${REFRESH}").disabled`, "the read started");
			expect([await readTimes(), await off()]).toEqual([["Reading...", "Reading..."], [true, true, true, true]]);
			bridge.send("planLimitsChanged", both(Date.now()));
			ends[0]!();
			await until(`document.querySelector("${REFRESH}").disabled === false`, "the read ended");
			expect(await readTimes()).toEqual(["Read just now", "Read just now"]);

			await tap(ONE);
			await until(`document.querySelector("${REFRESH}").disabled`, "the read of one started");
			expect(await readTimes()).toEqual(["Read just now", "Reading..."]);
			ends[1]!(true);
			await until(`document.querySelector("${REFRESH}").disabled === false`, "the failed read ended");
			expect(asked).toEqual([{}, { name: "Codex" }]);
			expect(await off()).toEqual([false, false, false, false]);
		});
	}

	test("is off with the connection lost, and says why", async () => {
		const { bridge, asked } = await openRefresh(320, 568);
		await bridge.stop();
		await until(`document.querySelector("${REFRESH}").disabled`, "Refresh turned off");
		expect(await off()).toEqual([true, true, true, true]);
		expect(await evaluate<string>(`document.querySelector("${SHEET} .limits-note").textContent`)).toBe("Not connected. These are the last numbers the desktop sent. Connect to refresh or use a reset.");
		expect(asked).toEqual([]);
	});

	test("the demo's Refresh says the numbers were read anew", async () => {
		await openDemo(ON);
		await until(`document.querySelector(".under .limits-open")`, "the button showed");
		await openSheet();
		await tap(REFRESH);
		await until(`[...document.querySelectorAll("${SHEET} .limits-read")].every(each => each.textContent === "Read just now")`, "the numbers were read anew");
	});
});
