import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import { PRIMARY_NO_SETUP } from "../src/mainview/setup-format";
import type { ChopOptions } from "../src/shared/chops";
import type { Repository } from "../src/shared/model";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalSession } from "../src/shared/terminal";
import type { Workflow } from "../src/shared/workflows";
import { browserPath, openPhonePage } from "./support/browser";
import { passRunGuard } from "./support/page-clock";
import { otherReads } from "./support/phone";
import { onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * Workflows on the phone (issue 918): the page as it ships in headless Chrome at a phone's size, over the real bridge
 * with a desktop whose workflows the test changes, and in the demo.
 */

setUpPhonePage();

const SAMPLE = "/work/sample";
const FEATURE = "/work/sample-feature";
const WORKTREE = `id:${FEATURE}`;
const repository: Repository = {
	path: SAMPLE, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{
		id: WORKTREE, path: FEATURE, canonicalPath: FEATURE, branch: "feature", head: "abc", primary: false, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}],
};
const session = (id: string, kind: "agent" | "terminal", name: string): TerminalSession => ({
	id, kind, name, repository: SAMPLE, worktree: WORKTREE, path: FEATURE, shell: "/bin/sh", command: "x", state: { kind: "running" }, status: null, children: [],
});

const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent)`);
const noSheet = () => phone!.until(`document.querySelector("[data-sheet]") === null`, "no sheet showed");
const showsWorkflows = () => phone!.until(`document.querySelector("[data-panel=workflows] [data-workflow]")`, "the workflows showed");
const commands = () => texts("[data-sheet=workflow] .commands");

async function openWorkflows(): Promise<void> {
	await tap("[data-action=views]");
	await phone!.until(`document.querySelector("[data-sheet=views]")`, "the Views sheet showed");
	await tap("[data-action-row=workflows]");
	await showsWorkflows();
	await noSheet();
}

async function startHere(workflow: string): Promise<void> {
	// A worktree opened again reads the list again, and the row is not there until it has.
	await showsWorkflows();
	await tap(`[data-workflow=${workflow}] [data-action=start-here]`);
	await phone!.until(`document.querySelector("[data-sheet=workflow]")`, "the sheet showed");
}

/** Run, once the sheet takes a press. */
async function press(): Promise<void> {
	await passRunGuard(phone!, "[data-sheet=workflow] [data-action=run]");
	await tap("[data-sheet=workflow] [data-action=run]");
}

/** Every control that shows and is smaller than 44px either way, and whether the page is wider or taller than the window. */
const TOO_SMALL = `(() => {
	const small = [...document.querySelectorAll(".tabs-more, .tab, [data-panel=workflows] button, [data-panel=workflows] a, [data-sheet] button")].filter(each => { const box = each.getBoundingClientRect(); return box.width > 0 && (box.height < 44 || box.width < 44); }).map(each => each.textContent);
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

describe.skipIf(browserPath === null)("workflows on the phone", () => {
	test("list as the desktop does, show each command, start nothing once the agent changed, and open the session", async () => {
		const agentOf = (args: string[]): Workflow => ({ name: "review", description: "Check a pull request", agent: { kind: "command", command: "claude", args } });
		let workflows: Workflow[] = [agentOf(["--plan"]), { name: "triage", description: null, agent: { kind: "none" } }, { name: "explore", description: null, agent: { kind: "not-set" } }];
		let newAgent: ChopOptions["newAgent"] = { name: "Prober", reason: null };
		const opened: Partial<OpenTerminalRequest>[] = [];
		const answers: OpenTerminalResult[] = [];
		const handlers: PhoneHandlers = {
			...otherReads, listRepositories: async () => [repository], listTerminals: async () => [],
			readTerminal: async () => ({ data: "", seq: 0, cols: 80, rows: 24 }),
			listWorkflows: async () => ({ ok: true, workflows }),
			readChopOptions: async () => ({ use: true, arrangement: { favorites: [], rest: [] }, newAgent }),
			openTerminal: async ({ timberWorktreeSetup, workflowAgent }) => (opened.push(timberWorktreeSetup === undefined ? { workflowAgent: workflowAgent! } : { timberWorktreeSetup }), answers.shift()!),
		};
		const desktop = startBridge({ handlers });
		desktop.pairing.setEnabled(true);
		usePhone(await openPhonePage(desktop.link()));
		await onScreen("confirm");
		await tap(".button-main");
		await phone!.until(`document.querySelector("[data-worktree-path='${FEATURE}'] button[data-worktree]")`, "the worktree showed");
		await tap(`[data-worktree-path="${FEATURE}"] button[data-worktree]`);
		await onScreen("worktree");
		await openWorkflows();
		expect(await texts("[data-workflow] .row-name")).toEqual(["review", "triage", "explore"]);
		expect(await texts("[data-workflow] [data-agent]")).toEqual(["Starts claude", "No agent", "Starts Prober, the default agent"]);

		// Live: the repository's default agent, and why there is none in the desktop's words.
		newAgent = { name: null, reason: "None of the agents in Settings, Agents was found." };
		desktop.bridge.send("chopOptionsChanged", {});
		await phone!.until(`document.querySelector("[data-workflow=explore] [data-agent]").textContent.includes("None of the agents")`, "the reason showed");

		// Every command first. An agent that changed meanwhile does not start, and the sheet shows the new one with setup, which ran, off.
		await startHere("review");
		const setup = (await commands())[0]!;
		expect(setup).toContain("--setup");
		expect(setup).toContain("--workflow review");
		expect(await commands()).toEqual([setup, "claude --plan"]);
		// The switch takes setup off and back.
		await tap("[data-switch=setup] input");
		expect(await commands()).toEqual(["claude --plan"]);
		await tap("[data-switch=setup] input");
		expect(await commands()).toEqual([setup, "claude --plan"]);
		expect(opened).toEqual([]);
		workflows = [agentOf(["--edit"]), ...workflows.slice(1)];
		answers.push({ outcome: "opened", session: session("s1", "terminal", "Setup") }, { outcome: "not-configured", message: "The agent of the review workflow changed after it was shown. Nothing was started." });
		await press();
		await phone!.until(`document.querySelector("[data-sheet=workflow] .commands").textContent === "claude --edit"`, "the new command showed");
		expect(await commands()).toEqual(["claude --edit"]);
		expect(await text("[data-sheet=workflow] [data-outcome]")).toContain("Setup is running in its own terminal.");
		answers.push({ outcome: "opened", session: session("a1", "agent", "review") });
		await press();
		await onScreen("terminal");
		expect(await text("[data-screen=terminal] h1")).toBe("review");
		expect(opened).toEqual([
			{ timberWorktreeSetup: { workflow: "review" } },
			{ workflowAgent: { workflow: "review", shown: "claude --plan" } },
			{ workflowAgent: { workflow: "review", shown: "claude --edit" } },
		]);
	});

	test("setup that does not start still opens the agent, and Workspace says so until a later start goes through (issue 1406)", async () => {
		const answers: OpenTerminalResult[] = [];
		const handlers: PhoneHandlers = {
			...otherReads, listRepositories: async () => [repository], listTerminals: async () => [],
			readTerminal: async () => ({ data: "", seq: 0, cols: 80, rows: 24 }),
			listWorkflows: async () => ({ ok: true, workflows: [{ name: "review", description: null, agent: { kind: "command", command: "claude", args: [] } }] }),
			readChopOptions: async () => ({ use: true, arrangement: { favorites: [], rest: [] }, newAgent: { name: "Prober", reason: null } }),
			openTerminal: async () => answers.shift()!,
		};
		const desktop = startBridge({ handlers });
		desktop.pairing.setEnabled(true);
		usePhone(await openPhonePage(desktop.link()));
		await onScreen("confirm");
		await tap(".button-main");
		await phone!.until(`document.querySelector("[data-worktree-path='${FEATURE}'] button[data-worktree]")`, "the worktree showed");
		const open = async () => {
			await tap(`[data-worktree-path="${FEATURE}"] button[data-worktree]`);
			await onScreen("worktree");
		};
		const refused: OpenTerminalResult = { outcome: "failed", message: "No terminal." };
		const agent: OpenTerminalResult = { outcome: "opened", session: session("a1", "agent", "review") };
		const run = async (...next: OpenTerminalResult[]) => {
			answers.push(...next);
			await startHere("review");
			await press();
			await onScreen("terminal");
		};
		const toWorkspace = async () => {
			await tap("[data-screen=terminal] .back");
			await onScreen("worktree");
			await tap("[data-screen=worktree] .back");
			await onScreen("workspace");
		};
		const notes = () => texts("[data-note=new-worktree]");

		await open();
		await openWorkflows();
		await run(refused, agent);
		await toWorkspace();
		expect(await notes()).toEqual(["Setup did not start in feature: No terminal."]);

		// A later start that goes through replaces the note of the one before it, before Workspace is left.
		await open();
		await run(refused, agent);
		await tap("[data-screen=terminal] .back");
		await onScreen("worktree");
		await run({ outcome: "opened", session: session("s2", "terminal", "Setup") }, { outcome: "opened", session: session("a2", "agent", "review") });
		await toWorkspace();
		expect(await notes()).toEqual([]);
	});

	test("in the demo, a workflow starts here or goes to New worktree, whose Back returns to the list, and the back gesture closes the sheet", async () => {
		await demoWorktree();
		await openWorkflows();
		expect(await text("[data-action=views]")).toBe("Workflows");
		// The sheet catches the gesture once it has pushed its own history entry.
		await phone!.evaluate(`(() => { const push = history.pushState; history.pushState = function (...entry) { push.apply(this, entry); window.entryPushed = true; }; })()`);
		await startHere("review");
		await phone!.until("window.entryPushed === true", "the sheet catches the back gesture");
		await phone!.evaluate("history.back()");
		await noSheet();
		await onScreen("worktree");
		await tap("[data-workflow=review] [data-action=new-worktree]");
		await onScreen("new-worktree");
		await phone!.until(`document.querySelector("select[name=workflow]")?.value === "review"`, "the workflow is picked");
		expect(await text("[data-commands=new]")).toContain("--workflow review");
		expect(await text("[data-commands=workflow-agent]")).toBe("claude --permission-mode plan");
		await tap("[data-screen=new-worktree] .back");
		await onScreen("worktree");
		await showsWorkflows();
		await startHere("review");
		// The demo's row opened here is its primary checkout.
		expect(await phone!.evaluate<boolean[]>(`[...document.querySelectorAll("[data-switch=setup] input")].flatMap(each => [each.checked, each.disabled])`)).toEqual([false, true]);
		expect(await text("[data-sheet=workflow]")).toContain(PRIMARY_NO_SETUP);
		expect(await commands()).toEqual(["claude --permission-mode plan"]);
		await press();
		await onScreen("terminal");
		await phone!.evaluate(`document.querySelector("[data-screen=terminal] .back").click()`);
		await showsWorkflows();
	});

	test.each([["upright at 390", 390, null], ["upright at 320", 320, null], ["sideways at 844", 0, false], ["sideways at 568", 0, true]] as const)("%s, every target is at least 44px with no page scroll", async (name, width, small) => {
		await demoWorktree();
		if (small !== null) await phone!.turn("sideways", small);
		else if (width !== 390) await phone!.resize(width);
		await openWorkflows();
		expect([name, "workflows", await phone!.evaluate(TOO_SMALL)]).toEqual([name, "workflows", []]);
		await startHere("review");
		expect([name, "sheet", await phone!.evaluate(TOO_SMALL)]).toEqual([name, "sheet", []]);
	});
});
