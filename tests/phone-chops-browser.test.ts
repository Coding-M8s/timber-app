import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import type { ChopList, ChopOptions, ListedChop, RunChopRequest, RunChopResult } from "../src/shared/chops";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { browserPath, openPhonePage } from "./support/browser";
import { passRunGuard } from "./support/page-clock";
import { otherReads } from "./support/phone";
import { onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * Chops on the phone and the Views sheet behind More (issue 916): the page as it ships in headless Chrome at a
 * phone's size, over the real bridge with a desktop whose chops the test changes, and in the demo.
 */

setUpPhonePage();

const SAMPLE = "/work/sample";
const WORKTREE = `id:${SAMPLE}`;
const repository: Repository = {
	path: SAMPLE, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{
		id: WORKTREE, path: SAMPLE, canonicalPath: SAMPLE, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}],
};
const session = (id: string, kind: "agent" | "terminal", name: string): TerminalSession => ({
	id, kind, name, repository: SAMPLE, worktree: WORKTREE, path: SAMPLE, shell: "/bin/sh", command: "x", state: { kind: "running" }, status: null, children: [],
});
const chop = (name: string, change: Partial<ListedChop> = {}): ListedChop => ({ name, kind: "command", text: `run ${name}`, description: "", agent: null, source: "personal-every", sound: null, ...change });

const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const groups = () => phone!.evaluate<[string, string[]][]>(`[...document.querySelectorAll("[data-chop-group]")].map(group => [group.dataset.chopGroup, [...group.querySelectorAll("[data-chop]")].map(row => row.dataset.chop)])`);
const noSheet = () => phone!.until(`document.querySelector("[data-sheet]") === null`, "no sheet showed");
const showsChops = () => phone!.until(`document.querySelector("[data-panel=chops] [data-chop]")`, "the chops showed");

async function openChops(): Promise<void> {
	await tap("[data-action=views]");
	await phone!.until(`document.querySelector("[data-sheet=views]")`, "the Views sheet showed");
	await tap("[data-action-row=chops]");
	await showsChops();
	await noSheet();
}

/** Run or Send, once the sheet takes a press. */
async function press(): Promise<void> {
	await passRunGuard(phone!, "[data-sheet=chop] [data-action=run]");
	await tap("[data-sheet=chop] [data-action=run]");
}

/** Every control that shows and is smaller than 44px either way, and whether the page is wider or taller than the window. */
const TOO_SMALL = `(() => {
	const small = [...document.querySelectorAll(".tabs-more, .tab, [data-panel=chops] button, [data-sheet] button")].filter(each => { const box = each.getBoundingClientRect(); return box.width > 0 && (box.height < 44 || box.width < 44); }).map(each => each.textContent);
	const page = document.scrollingElement;
	return page.scrollWidth > innerWidth || page.scrollHeight > innerHeight ? [...small, "the page scrolls"] : small;
})()`;

async function demoWorktree(): Promise<void> {
	usePhone(await openPhonePage(`${startBridge().origin}/`));
	await onScreen("welcome");
	await tap(".button-second");
	await onScreen("workspace");
	await phone!.until(`document.querySelector("button[data-path='/work/timber']")`, "the sample worktrees showed");
	await tap("button[data-path='/work/timber']");
	await onScreen("worktree");
}

describe.skipIf(browserPath === null)("chops on the phone", () => {
	test("list as the desktop does, follow its changes, show what runs, and open the session it runs in", async () => {
		let sessions: TerminalSession[] = [];
		let chops = [chop("Build"), chop("Test", { source: "repository-file", text: "bun test\nbun run lint" }), chop("Ask", { kind: "prompt", text: "Review the branch." })];
		let options: ChopOptions = { use: true, arrangement: { favorites: ["Test"], rest: [] }, newAgent: { name: "Prober", reason: null } };
		const ran: RunChopRequest[] = [];
		const answers: RunChopResult[] = [];
		const handlers: PhoneHandlers = {
			...otherReads, listRepositories: async () => [repository], listTerminals: async () => sessions,
			readTerminal: async () => ({ data: "", seq: 0, cols: 80, rows: 24 }),
			listChops: async (): Promise<ChopList> => ({ outcome: "listed", file: { state: "read" }, path: "/work/sample/.timber/chops.json", chops, overridden: [] }),
			readChopOptions: async () => options,
			runChop: async request => (ran.push(request), answers.shift()!),
		};
		const desktop = startBridge({ handlers });
		desktop.pairing.setEnabled(true);
		usePhone(await openPhonePage(desktop.link()));
		await onScreen("confirm");
		await tap(".button-main");
		await phone!.until(`document.querySelector("[data-worktree-path='${SAMPLE}'] button[data-worktree]")`, "the worktree showed");
		await tap(`[data-worktree-path="${SAMPLE}"] button[data-worktree]`);
		await onScreen("worktree");
		await openChops();
		expect(await groups()).toEqual([["Favorites", ["Test"]], ["Other chops", ["Build"]]]);

		// Live: the file, then the order.
		chops = [...chops, chop("Deploy")];
		desktop.bridge.send("chopsChanged", { repository: SAMPLE });
		await phone!.until(`document.querySelector("[data-chop=Deploy]")`, "the new chop showed");
		options = { ...options, arrangement: { favorites: [], rest: ["Deploy", "Build", "Test"] } };
		desktop.bridge.send("chopOptionsChanged", {});
		await phone!.until(`document.querySelector("[data-chop]").dataset.chop === "Deploy"`, "the new order showed");
		expect(await groups()).toEqual([["", ["Deploy", "Build", "Test"]]]);

		// A command: its whole text first. One that changed meanwhile shows the new text, and runs only on another press.
		await tap("[data-chop=Test]");
		expect(await text("[data-sheet=chop] .commands")).toBe("bun test\nbun run lint");
		expect(await text("[data-sheet=chop] .sheet-note")).toContain("/work/sample/.timber/chops.json, which anyone who can change the repository can change");
		expect(ran).toEqual([]);
		const changed = { ...chops[1]!, text: "bun test --all" };
		answers.push({ outcome: "changed", chop: changed, message: "Test changed since it was shown. Nothing was started." }, { outcome: "opened", session: session("c1", "terminal", "Test") });
		await press();
		await phone!.until(`document.querySelector("[data-sheet=chop] .commands").textContent === "bun test --all"`, "the changed text showed");
		expect(await text("[data-sheet=chop] [data-outcome]")).toContain("Test changed since it was shown.");
		await press();
		await onScreen("terminal");
		expect(await text("[data-screen=terminal] h1")).toBe("Test");
		const base = { repository: SAMPLE, worktree: SAMPLE, chop: "Test", cols: 80, rows: 24 };
		expect(ran).toEqual([{ ...base, shown: { kind: "command", text: "bun test\nbun run lint", agent: null } }, { ...base, shown: { kind: "command", text: "bun test --all", agent: null } }]);

		// A prompt, with two agents running: Send waits for a choice, and the agent's session opens. Back is still on Chops.
		sessions = [session("a1", "agent", "Prober one"), session("a2", "agent", "Prober two")];
		for (const each of sessions) desktop.bridge.send("terminalChanged", { id: each.id, session: each });
		await tap(`button[aria-label="Back to sample"]`);
		await showsChops();
		await tap("[data-chop-kind=prompt]");
		await phone!.until(`document.querySelector("[data-chop=Ask]")`, "the prompts showed");
		await tap("[data-chop=Ask]");
		await phone!.until(`document.querySelectorAll("[data-place]").length === 3`, "both agents and a new one showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-place]")].map(each => [each.textContent, each.getAttribute("aria-pressed")])`)).toEqual([["Prober one", "false"], ["Prober two", "false"], ["A new Prober", "false"]]);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=chop] [data-action=run]").disabled`)).toBe(true);
		await tap("[data-place=a2]");
		answers.push({ outcome: "sent", session: sessions[1]! });
		await press();
		await onScreen("terminal");
		expect(await text("[data-screen=terminal] h1")).toBe("Prober two");
		expect(ran.at(-1)).toEqual({ ...base, chop: "Ask", session: "a2", shown: { kind: "prompt", text: "Review the branch.", agent: null } });
	});

	test("in the demo, More opens every view, the tabs stay one tap away, the back gesture closes a sheet, and both kinds run", async () => {
		await demoWorktree();
		await tap("[data-action=views]");
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sheet=views] .row-name")].map(each => each.textContent)`)).toEqual(["Files", "Changes", "Chops", "Bots", "Workflows", "Containers"]);
		await tap("[data-action-row=files]");
		await phone!.until(`document.querySelector("[data-panel=files]")`, "Files showed");
		expect(await text(".tab[aria-selected=true]")).toBe("Files");
		await noSheet();
		await openChops();
		expect(await text("[data-action=views]")).toBe("Chops");
		expect(await text(".tab[aria-selected=true]")).toBeNull();
		// The sheet catches the gesture once it has pushed its own history entry.
		await phone!.evaluate(`(() => { const push = history.pushState; history.pushState = function (...entry) { push.apply(this, entry); window.entryPushed = true; }; })()`);
		await tap("[data-chop=Test]");
		await phone!.until("window.entryPushed === true", "the sheet catches the back gesture");
		await phone!.evaluate("history.back()");
		await noSheet();
		await onScreen("worktree");
		await tap("[data-chop=Test]");
		await press();
		await onScreen("terminal");
		expect(await text("[data-screen=terminal] h1")).toBe("Test");
		await phone!.evaluate(`document.querySelector("[data-screen=terminal] .back").click()`);
		await showsChops();
		await tap("[data-chop-kind=prompt]");
		await phone!.until(`document.querySelector("[data-chop='Review the diff']")`, "the prompts showed");
		await tap("[data-chop='Review the diff']");
		await phone!.until(`document.querySelector("[data-sheet=chop]")`, "the sheet showed");
		if (await phone!.evaluate<boolean>(`document.querySelector("[data-sheet=chop] [data-action=run]").disabled`)) await tap("[data-place=new]");
		await press();
		await onScreen("terminal");
	});

	test.each([["upright at 390", 390, null], ["upright at 320", 320, null], ["sideways at 844", 0, false], ["sideways at 568", 0, true]] as const)("%s, More is in view on every tab, and every target is at least 44px with no page scroll", async (name, width, small) => {
		await demoWorktree();
		if (small !== null) await phone!.turn("sideways", small);
		else if (width !== 390) await phone!.resize(width);
		const inView = () => phone!.evaluate<boolean>(`(() => { const box = document.querySelector(".tabs-more").getBoundingClientRect(); return box.right <= innerWidth && box.left >= 0; })()`);
		await tap("[data-tab=pull-request]");
		expect([name, await inView(), await phone!.evaluate(TOO_SMALL)]).toEqual([name, true, []]);
		await tap("[data-action=views]");
		expect([name, "views", await phone!.evaluate(TOO_SMALL)]).toEqual([name, "views", []]);
		await tap("[data-action-row=chops]");
		await showsChops();
		await noSheet();
		expect([name, "chops", await inView(), await phone!.evaluate(TOO_SMALL)]).toEqual([name, "chops", true, []]);
		await tap("[data-chop=Test]");
		expect([name, "sheet", await phone!.evaluate(TOO_SMALL)]).toEqual([name, "sheet", []]);
	});
});
