import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import type { BotOverview, BotOverviewRow } from "../src/shared/bot-overview";
import type { BotSettingResult } from "../src/shared/bots";
import type { Repository, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * Bots on the phone (issue 917): the page as it ships in headless Chrome at a phone's size, over the real bridge
 * with a desktop whose bots the test changes, and in the demo.
 */

setUpPhonePage();

const SAMPLE = "/work/sample";
const TAKEN = "/work/sample-88";
const worktree = (path: string, change: Partial<Worktree> = {}): Worktree => ({
	id: `id:${path}`, path, canonicalPath: path, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...change,
});
const repository: Repository = {
	path: SAMPLE, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [worktree(SAMPLE), worktree(TAKEN, { branch: "fix/88", primary: false })],
};
const agent = (id: string, path: string): TerminalSession => ({
	id, kind: "agent", name: `Agent ${id}`, repository: SAMPLE, worktree: `id:${path}`, path, shell: "/bin/sh", command: "x", state: { kind: "running" }, status: null, children: [],
});
const row = (name: string, on: boolean, change: Partial<BotOverviewRow> = {}): BotOverviewRow => ({
	name, on, state: on ? "on" : "off", stateWords: on ? "On" : "Off", summary: "Start · label bot:bug · cap 2 · every 5m", problem: null, last: null, slack: null,
	canSwitch: true, switchHint: on ? `Turn ${name} off. Its approval stays.` : `Turn ${name} on.`, approved: true, worktrees: [], ...change,
});

const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const switchOf = (bot: string) => `[data-bot='${bot}'] [role=switch]`;
const shownSwitch = (bot: string) => phone!.evaluate<unknown>(`(() => { const each = document.querySelector(${JSON.stringify(switchOf(bot))}); return [each.getAttribute("aria-checked"), each.getAttribute("aria-busy"), each.disabled]; })()`);

async function openBots(): Promise<void> {
	await tap("[data-action=views]");
	await phone!.until(`document.querySelector("[data-sheet=views]")`, "the Views sheet showed");
	await tap("[data-action-row=bots]");
	await phone!.until(`document.querySelector("[data-panel=bots] [data-bot]")`, "the bots showed");
	await phone!.until(`document.querySelector("[data-sheet]") === null`, "no sheet showed");
}

/** Every control that shows and is smaller than 44px either way, and whether the page is wider or taller than the window. */
const TOO_SMALL = `(() => {
	const small = [...document.querySelectorAll("[data-panel=bots] button")].filter(each => { const box = each.getBoundingClientRect(); return box.height < 44 || box.width < 44; }).map(each => each.outerHTML);
	const page = document.scrollingElement;
	return page.scrollWidth > innerWidth || page.scrollHeight > innerHeight ? [...small, "the page scrolls"] : small;
})()`;

async function demoBots(): Promise<void> {
	usePhone(await openPhonePage(`${startBridge().origin}/`));
	await onScreen("welcome");
	await tap(".button-second");
	await onScreen("workspace");
	await phone!.until(`document.querySelector("button[data-path='/work/timber']")`, "the sample worktrees showed");
	await tap("button[data-path='/work/timber']");
	await onScreen("worktree");
}

describe.skipIf(browserPath === null)("bots on the phone", () => {
	test("show what the desktop shows, follow it, turn on and off, say why not, and open the session a bot started", async () => {
		let overview: BotOverview = { state: "listed", bots: [
			row("bug-fixer", true, { worktrees: [{ path: "/gone", key: "7", title: "Old" }, { path: TAKEN, key: "88", title: "Fix crash" }] }),
			row("watcher", false),
			row("waiter", false, { state: "needs-approval", stateWords: "Needs approval", approved: false }),
			row("broken", false, { state: "invalid", stateWords: "Invalid", summary: null, problem: "Unknown key.", canSwitch: false, switchHint: null, approved: false }),
		] };
		let reads = 0;
		const asked: unknown[] = [];
		const answers: ((result: BotSettingResult) => void)[] = [];
		const handlers: PhoneHandlers = {
			...otherReads, listRepositories: async () => [repository], listTerminals: async () => [agent("a1", TAKEN), agent("a2", "/gone")],
			readTerminal: async () => ({ data: "", seq: 0, cols: 80, rows: 24 }),
			readBotOverview: async () => (reads += 1, overview),
			setBotEnabled: request => (asked.push(request), new Promise(resolve => answers.push(resolve))),
		};
		const desktop = startBridge({ handlers });
		/** The window's view of a bot changed, as it shares it. */
		const change = (name: string, next: BotOverviewRow) => {
			if (overview.state !== "listed") throw new Error("No bots.");
			overview = { state: "listed", bots: overview.bots.map(each => each.name === name ? next : each) };
			desktop.bridge.send("botsChanged", { repository: SAMPLE });
		};
		desktop.pairing.setEnabled(true);
		usePhone(await openPhonePage(desktop.link()));
		await onScreen("confirm");
		await tap(".button-main");
		await phone!.until(`document.querySelector("[data-worktree-path='${SAMPLE}'] button[data-worktree]")`, "the worktree showed");
		await tap(`[data-worktree-path="${SAMPLE}"] button[data-worktree]`);
		await onScreen("worktree");
		expect(reads).toBe(0);
		await openBots();
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-bot]")].map(each => [each.dataset.bot, each.querySelector(".bot-state").textContent, each.querySelector("[role=switch]") !== null])`))
			.toEqual([["bug-fixer", "On", true], ["watcher", "Off", true], ["waiter", "Needs approval", false], ["broken", "Invalid", false]]);
		expect(await text("[data-bot=bug-fixer] [data-bot-hint]")).toBe("Turn bug-fixer off. Its approval stays.");
		expect(await text("[data-bot=waiter]")).toContain("Approve waiter on the desktop to turn it on.");
		expect(await text("[data-bot=broken]")).toContain("Unknown key.");

		// Turned off on the desktop: it shows here.
		change("bug-fixer", row("bug-fixer", false, { worktrees: [{ path: "/gone", key: "7", title: "Old" }, { path: TAKEN, key: "88", title: "Fix crash" }] }));
		await phone!.until(`document.querySelector("${switchOf("bug-fixer")}").getAttribute("aria-checked") === "false"`, "the desktop's change showed");

		// Turned on here: the switch waits past the answer, until the desktop's own view has it.
		await tap(switchOf("watcher"));
		await phone!.until(`document.querySelector("${switchOf("bug-fixer")}").disabled`, "every switch waits for the answer");
		expect(asked).toEqual([{ repository: SAMPLE, name: "watcher", on: true }]);
		answers.shift()!({ ok: true });
		await phone!.until(`!document.querySelector("${switchOf("bug-fixer")}").disabled`, "the answer came");
		expect(await shownSwitch("watcher")).toEqual(["false", "true", true]);
		change("watcher", row("watcher", true));
		await phone!.until(`document.querySelector("${switchOf("watcher")}").getAttribute("aria-checked") === "true"`, "it is on");
		await phone!.until(`!document.querySelector("${switchOf("watcher")}").disabled`, "its switch takes a press again");
		expect(await text("[data-bot=watcher] .bot-state")).toBe("On");

		// Refused: the desktop's reason shows, and the switch is as it was.
		await tap(switchOf("bug-fixer"));
		await phone!.until(`document.querySelector("${switchOf("bug-fixer")}").disabled`, "the switch waits");
		answers.shift()!({ ok: false, message: "bug-fixer needs approval before it runs." });
		await phone!.until(`document.querySelector("[data-panel=bots] [role=alert]")?.textContent === "bug-fixer needs approval before it runs."`, "why it did not change showed");
		await phone!.until(`!document.querySelector("${switchOf("bug-fixer")}").disabled`, "the switch takes a press again");
		expect(await shownSwitch("bug-fixer")).toEqual(["false", "false", false]);

		// Its session, in the worktree it took. One in a worktree the phone does not list is not offered.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-panel=bots] [data-session]")].map(each => [each.dataset.session, each.querySelector(".row-name").textContent])`)).toEqual([["a1", "#88 Fix crash"]]);
		await tap("[data-panel=bots] [data-session=a1]");
		await onScreen("terminal");
		expect(await text("[data-screen=terminal] h1")).toBe("Agent a1");
		await phone!.evaluate(`document.querySelector("[data-screen=terminal] .back").click()`);
		await onScreen("worktree");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]").dataset.worktree`)).toBe(`id:${TAKEN}`);
	});

	test.each([["upright at 390", 390, null], ["upright at 320", 320, null], ["sideways at 844", 0, false], ["sideways at 568", 0, true]] as const)("in the demo, %s, the bots show, one turns off, and every target is at least 44px with no page scroll", async (name, width, small) => {
		await demoBots();
		if (small !== null) await phone!.turn("sideways", small);
		else if (width !== 390) await phone!.resize(width);
		await openBots();
		expect(await text("[data-action=views]")).toBe("Bots");
		expect([name, await phone!.evaluate(TOO_SMALL)]).toEqual([name, []]);
		await tap(switchOf("bug-fixer"));
		await phone!.until(`document.querySelector("[data-bot=bug-fixer] .bot-state").textContent === "Off"`, "it turned off");
		await phone!.until(`!document.querySelector("${switchOf("bug-fixer")}").disabled`, "its switch takes a press again");
		expect(await phone!.evaluate(`document.querySelectorAll("[data-panel=bots] [data-session]").length > 0`)).toBe(true);
	});
});
