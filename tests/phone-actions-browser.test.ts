import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { setupCommandFor } from "../src/phone/action-plan";
import { RESOLVE_YOURSELF_STEPS } from "../src/mainview/rebase-format";
import { describeDoneApply } from "../src/shared/timber-done";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * New worktree, and the Rebase, Run setup, and pull request sheets of issue 455, and where the actions live since
 * issue 807: Start a session at the end of the Sessions tab, and the Branch sheet behind the Branch button of the
 * Worktree and Terminal headers, which the phone's back gesture closes. In the phone page's demo (the mock engine, on
 * sample data), in headless Chrome at a phone's size. The page is built as it ships. The bridge only serves it: the
 * demo opens no socket.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-actions-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/** The page, in the demo, on the Workspace screen. */
async function openWorkspace(): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
	return page;
}

/** The page, in the demo, on a worktree's Sessions tab. */
async function openSessions(branch: string): Promise<PhonePage> {
	const page = await openWorkspace();
	await page.tap(`button[data-path="${worktreeAt(branch).path}"]`);
	await screen("worktree");
	await page.until(`document.querySelector("[data-start-session]")`, "the plus showed");
	return page;
}

/** Opens the start sheet with the Sessions tab's plus (issue 950), and waits until a press in it is taken (see `runTooSoon`). */
async function openStart(page: PhonePage): Promise<void> {
	await page.tap("[data-start-session]");
	await page.until(`document.querySelector("[data-sheet=start]")`, "the start sheet opened");
	await Bun.sleep(RUN_GUARD_MS + 100);
}

/** Opens the start sheet and presses one of its rows. */
async function startFrom(page: PhonePage, row: string): Promise<void> {
	await openStart(page);
	await page.until(`document.querySelector(${JSON.stringify(`[data-sheet=start] [data-action-row="${row}"]`)})`, `the ${row} row showed`);
	await page.tap(`[data-sheet=start] [data-action-row="${row}"]`);
}

/** The page, in the demo, on a new worktree's form, opened with the + on the repository's header. */
async function openNewWorktree(): Promise<PhonePage> {
	const page = await openWorkspace();
	await page.tap(`[data-new-worktree="${timber.path}"]`);
	await screen("new-worktree");
	return page;
}

const BRANCH = "feat/github-issue-lookup";
/** A worktree with no changes, which the mock Timber rebases. */
const CLEAN = "fix/macos-portability";
const sheetOpen = (name: string) => phone!.until(`document.querySelector("[data-sheet=${name}]")`, `the ${name} sheet opened`);
const noSheet = () => phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
/** Opens the Branch sheet with the Branch button of the screen shown. */
async function openBranch(page: PhonePage, shown: "worktree" | "terminal"): Promise<void> {
	await page.tap(`[data-screen=${shown}] .branch-button`);
	await sheetOpen("branch");
}
/** Run, once the sheet has been up long enough for it to answer (a press in the first moments is ignored, see `runTooSoon`). */
async function tapRun(page: PhonePage): Promise<void> {
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=run]");
}
const historyLength = () => phone!.evaluate<number>(`history.length`);
const goBack = () => phone!.evaluate(`history.back()`);

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const style = (selector: string) => phone!.evaluate<Record<string, string>>(`(() => {
	const computed = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
	return { height: computed.height, radius: computed.borderTopLeftRadius, size: computed.fontSize, weight: computed.fontWeight, family: computed.fontFamily, border: computed.borderTopWidth, minHeight: computed.minHeight };
})()`);

test.skipIf(browserPath === null)("the worktree has four tabs, and the Sessions tab's plus opens the start sheet: a command field, Terminal, each saved agent with its icon, each multiplexer, and Run setup apart, each tall enough to tap, and Terminal goes to a terminal (issue 950)", async () => {
	const page = await openSessions(BRANCH);
	expect(await phone!.evaluate(`[...document.querySelectorAll("[role=tab]")].map(tab => tab.textContent)`)).toEqual(["Sessions", "Changes", "Files", "Pull request"]);
	// No list of starts on the tab itself: the plus at the end of the Sessions heading, at least 44px.
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree] [data-action-row]")`)).toBeNull();
	expect(await phone!.evaluate(`document.querySelector("[data-start-session]").dataset.startSession`)).toBe("small");
	expect(await phone!.evaluate(`(() => { const box = document.querySelector("[data-start-session]").getBoundingClientRect(); return box.width >= 44 && box.height >= 44; })()`)).toBe(true);
	expect(await phone!.evaluate(`document.querySelector(".sessions-head .group-name").textContent`)).toBe("Sessions");
	await openStart(page);
	// The saved agents the demo finds, in its order, then the saved multiplexers.
	const { agents, multiplexers } = await createMockEngine().listSessionStarts();
	expect(agents.length).toBeGreaterThan(0);
	expect(multiplexers.length).toBeGreaterThan(0);
	const rows = 1 + agents.length + multiplexers.length;
	await page.until(`document.querySelectorAll("[data-rows=start] [data-action-row]").length === ${rows}`, "the agents' rows showed");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-rows=start] [data-action-row]")].map(row => row.querySelector(".row-name").textContent)`)).toEqual(["Terminal", ...agents.map(agent => agent.name), ...multiplexers]);
	// Each agent the registry knows has its own icon, as the desktop draws it.
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-rows=start] [data-action-row^='agent:']")].every(row => row.querySelector("svg, img") !== null)`)).toBe(true);
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-rows=setup] [data-action-row]")].map(row => row.dataset.actionRow)`)).toEqual(["setup"]);
	expect(await phone!.evaluate(`document.querySelector("[data-note=no-agent]")`)).toBeNull();
	for (const row of ["shell", ...agents.map(agent => `agent:${agent.name}`), ...multiplexers.map(name => `multiplexer:${name}`), "setup"]) {
		expect(await phone!.evaluate(`document.querySelector(${JSON.stringify(`[data-action-row="${row}"]`)}).getBoundingClientRect().height >= 44`)).toBe(true);
	}
	for (const part of ["[data-field=command]", "[data-action=run-command]"]) {
		expect(await phone!.evaluate(`document.querySelector(${JSON.stringify(part)}).getBoundingClientRect().height >= 44`)).toBe(true);
	}
	expect(await style("[data-action-row=shell]")).toMatchObject({ minHeight: "56px" });
	await page.tap("[data-action-row=shell]");
	await screen("terminal");
	expect(await phone!.evaluate(`document.querySelector("[data-sheet]")`)).toBeNull();
});

test.skipIf(browserPath === null)("a typed command starts in a new terminal named after it, which opens at once with its field taking the focus (issue 950)", async () => {
	const page = await openSessions(BRANCH);
	await openStart(page);
	expect(await phone!.evaluate(`document.querySelector("[data-action=run-command]").disabled`)).toBe(true);
	await page.tap("[data-field=command]");
	await page.type("npm run dev");
	await page.tap("[data-action=run-command]");
	await screen("terminal");
	expect(await text(".terminal-name")).toBe("npm run dev");
	await page.until(`document.activeElement?.id === "terminal-typing"`, "the terminal's field took the focus");
	// The pretend shell had the command typed into it.
	await page.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes("npm run dev")`, "the command was typed into the shell");
});

test.skipIf(browserPath === null)("a multiplexer's row starts it at once and opens its terminal, and the back gesture closes the start sheet (issue 950)", async () => {
	const page = await openSessions(BRANCH);
	const before = await historyLength();
	await openStart(page);
	expect(await historyLength()).toBe(before + 1);
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
	const [multiplexer] = (await createMockEngine().listSessionStarts()).multiplexers;
	await startFrom(page, `multiplexer:${multiplexer}`);
	await screen("terminal");
	expect(await text(".terminal-name")).toBe(multiplexer!);
	await page.until(`document.activeElement?.id === "terminal-typing"`, "the terminal's field took the focus");
});

test.skipIf(browserPath === null)("with no session open the plus is large in the middle of the tab", async () => {
	// A worktree the demo opened no session in.
	const page = await openSessions("spike/new-idea");
	expect(await sessionIds()).toEqual([]);
	await page.until(`document.querySelector("[data-start-session=large]")`, "the large plus showed");
	const placed = await phone!.evaluate<{ size: number[]; middle: boolean; scrolls: boolean }>(`(() => {
		const plus = document.querySelector("[data-start-session=large]").getBoundingClientRect();
		const panel = document.querySelector("[role=tabpanel]").getBoundingClientRect();
		const centre = plus.top + plus.height / 2;
		return { size: [plus.width, plus.height], middle: Math.abs(plus.left + plus.width / 2 - (panel.left + panel.width / 2)) < 2 && centre > panel.top + panel.height * 0.3 && centre < panel.top + panel.height * 0.7, scrolls: document.documentElement.scrollHeight > innerHeight };
	})()`);
	expect(placed).toEqual({ size: [72, 72], middle: true, scrolls: false });
	await page.tap("[data-start-session=large]");
	await page.until(`document.querySelector("[data-sheet=start]")`, "the start sheet opened");
});

test.skipIf(browserPath === null)("the Branch button on the Worktree header opens the Branch sheet with exactly Rebase, New branch, Open pull request and Done, and Cancel and a tap on the backdrop close it", async () => {
	const page = await openSessions(BRANCH);
	// The button keeps its line: the plain icon buttons have none.
	expect(await style(".branch-button")).toMatchObject({ height: "36px", border: "1px" });
	await openBranch(page, "worktree");
	expect(await text(".sheet-title")).toBe("Branch");
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=branch] .sheet").getAttribute("aria-label")`)).toBe("Branch");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sheet=branch] [data-action-row]")].map(row => [row.dataset.actionRow, row.querySelector(".row-name").textContent, row.getBoundingClientRect().height >= 44])`)).toEqual([
		["rebase", "Rebase…", true], ["new-branch", "New branch from this one…", true], ["pull-request", "Open pull request…", true], ["done", "Done", true],
	]);
	await page.tap("[data-sheet=branch] [data-action=cancel]");
	await noSheet();
	await openBranch(page, "worktree");
	// The backdrop above the sheet.
	await page.tap("[data-sheet=branch]");
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
});

test.skipIf(browserPath === null)("Rebase from the Branch sheet shows its command, runs, and says how it ended", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	// The Rebase sheet replaces the Branch sheet; a tap on its backdrop does not close it.
	expect(await phone!.evaluate(`document.querySelectorAll("[data-sheet]").length`)).toBe(1);
	expect(await text(".sheet-title")).toBe(`Rebase ${BRANCH}`);
	// Onto starts as the saved base, which the command passes, as in the desktop's dialog (issue 820).
	expect(await phone!.evaluate(`document.querySelector("[data-field=onto] input").value`)).toBe("origin/main");
	expect(await text("[data-commands=sheet]")).toBe(`timber rebase --base origin/main --result-file <temporary file> -- ${worktreeAt(BRANCH).path}`);
	expect(await style(".sheet")).toMatchObject({ radius: "16px" });
	await phone!.evaluate(`document.querySelector("[data-sheet=rebase]").click()`);
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=rebase]") !== null`)).toBe(true);
	await tapRun(page);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome]")`, "the rebase ended");
	await page.tap("[data-action=cancel]");
	await noSheet();
});

/** The branches Onto lists, the one in the field marked. */
const ontoRows = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-field=onto] .branch-name")].map(name => name.textContent)`);

test.skipIf(browserPath === null)("Onto offers the saved base first, then the other branches but not its own, each 44px, narrows as it is typed, and a pick goes into the command (issue 820)", async () => {
	const page = await openSessions(CLEAN);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	await page.until(`document.querySelector("[data-field=onto] .branch-option")`, "the branches showed");
	const all = await ontoRows();
	expect(all[0]).toBe("origin/main");
	// A local branch is listed by its name (issue 855).
	expect(all).toContain("main");
	expect(all).not.toContain(CLEAN);
	expect(await text("[data-field=onto] .branch-option.chosen .branch-kind")).toBe("saved base, remote");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-field=onto] .branch-option")].every(row => row.getBoundingClientRect().height >= 44)`)).toBe(true);
	// The list scrolls inside its box, and the sheet stays inside the screen without moving the page.
	expect(await phone!.evaluate(`(() => { const box = document.querySelector(".sheet").getBoundingClientRect(); return [box.top >= 0, box.bottom <= innerHeight, document.documentElement.scrollHeight <= innerHeight, document.documentElement.scrollWidth <= innerWidth, document.querySelector("[data-field=onto] .branch-list").getBoundingClientRect().height <= 186]; })()`)).toEqual([true, true, true, true, true]);

	await phone!.evaluate(`document.querySelector("[data-field=onto] input").select()`);
	await page.tap("[data-field=onto] input");
	await phone!.evaluate(`document.querySelector("[data-field=onto] input").select()`);
	await page.type("refs/heads/ma");
	// The list matches the full ref too, and still shows the name.
	await page.until(`(() => { const names = [...document.querySelectorAll("[data-field=onto] .branch-name")].map(name => name.textContent); return names.length > 0 && names.every(name => name === "main"); })()`, "the list narrowed");
	await page.tap("[data-field=onto] .branch-option");
	await page.until(`document.querySelector("[data-commands=sheet]").textContent.includes("--base refs/heads/main ")`, "the command followed the pick");
	// The field shows the name, marked local, and Timber gets the full ref, as in the desktop's dialog (issue 855).
	expect(await phone!.evaluate(`[document.querySelector("[data-field=onto] input").value, document.querySelector("[data-field=onto] .branch-input-kind")?.textContent]`)).toEqual(["main", "local"]);
	// A pick puts the keyboard away, so the command and Run are not under it.
	expect(await phone!.evaluate(`document.activeElement.tagName`)).toBe("BODY");
	await tapRun(page);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome=done]")`, "the rebase ended");
	expect(await text("[data-outcome]")).toBe(`Rebased ${CLEAN} onto main`);
	// Over: Onto is off, and there is no Run.
	expect(await phone!.evaluate(`[document.querySelector("[data-field=onto]").disabled, document.querySelector("[data-action=run]"), document.querySelector("[data-sheet=rebase] .sheet-note")]`)).toEqual([true, null, null]);
});

test.skipIf(browserPath === null)("a refused rebase stays in the sheet with Run, and editing Onto takes the refusal away (issue 820)", async () => {
	// This worktree has changes, so Timber refuses it.
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	await tapRun(page);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome=refused]")`, "Timber refused");
	expect(await text("[data-action=run]")).toBe("Run");
	await page.tap("[data-field=onto] input");
	await page.type("x");
	await page.until(`!document.querySelector("[data-outcome]")`, "the refusal went");
});

/** Makes the demo's next rebase stop on conflicts: its answer is changed as the mock hands it out. */
const REBASE_CONFLICTS = `(() => {
	const real = structuredClone;
	window.structuredClone = value => value && typeof value === "object" && value.outcome === "rebased"
		? { outcome: "conflicts", base: value.base, baseCommit: null, originalTip: null, baseSaved: true, conflicts: ["src/app.ts"], failure: { command: null, diagnostic: "Timber left it paused.", output: null } }
		: real(value);
})()`;

test.skipIf(browserPath === null)("a rebase that stops on conflicts shows only that: the files, what to do next, and a shell, with no Run (issue 820)", async () => {
	const page = await openSessions(CLEAN);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	await phone!.evaluate(REBASE_CONFLICTS);
	await tapRun(page);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome=failed]")`, "the rebase stopped");
	expect(await text("[data-outcome-title]")).toBe(`Rebase of ${CLEAN} stopped on conflicts`);
	expect(await text("[data-conflicts]")).toBe("src/app.ts");
	expect(await text("[data-outcome]")).toContain(RESOLVE_YOURSELF_STEPS);
	expect(await phone!.evaluate(`["[data-action=run]", "[data-field=onto]", "[data-commands=sheet]"].map(part => document.querySelector(part))`)).toEqual([null, null, null]);
	expect(await text("[data-sheet=rebase] [data-action=cancel]")).toBe("Close");
	await page.tap("[data-action=open-shell]");
	await screen("terminal");
	await noSheet();
});

test.skipIf(browserPath === null)("New branch from this one opens New worktree starting from the worktree's branch, Cancel goes back to where it was opened, and Create makes it from there (issue 820)", async () => {
	const page = await openSessions(BRANCH);
	const before = await historyLength();
	const openForm = async (shown: "worktree" | "terminal") => {
		await openBranch(page, shown);
		await page.tap("[data-action-row=new-branch]");
		await screen("new-worktree");
		await noSheet();
		expect(await phone!.evaluate(`document.querySelector("[name=base]").value`)).toBe(`refs/heads/${BRANCH}`);
	};
	await openForm("worktree");
	expect(await text("[data-field=base] .field-hint")).toContain("Changes that are not committed stay in that worktree.");
	// No name yet: Create is off, as on the desktop.
	expect(await phone!.evaluate(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
	await page.tap("[data-action=cancel]");
	await screen("worktree");
	// The sheet's own history entry went with it.
	await Bun.sleep(200);
	expect(await historyLength()).toBe(before + 1);

	await openStart(page);
	await page.tap("[data-action-row=shell]");
	await screen("terminal");
	const session = await phone!.evaluate<string>(`document.querySelector("[data-screen=terminal]").dataset.session`);
	await openForm("terminal");
	await page.tap("[data-action=cancel]");
	await screen("terminal");
	expect(await phone!.evaluate(`document.querySelector("[data-screen=terminal]").dataset.session`)).toBe(session);

	await openForm("terminal");
	await page.tap("[data-field=name] input");
	await page.type("feat/stacked");
	await page.until(`document.querySelector("[data-commands=new]").textContent.includes("feat/stacked")`, "the command followed the name");
	expect(await text("[data-commands=new]")).toBe(`timber new --base refs/heads/${BRANCH} --no-setup --result-file <temporary file> --no-editor --no-agent -- feat/stacked`);
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("[data-worktree][data-path*='feat-stacked'], [data-worktree][data-path*='feat/stacked']")`, "the new branch's worktree showed");
});

test.skipIf(browserPath === null)("Open pull request from the Branch sheet starts with the last commit's subject, shows the command, and links the new pull request in a new tab", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=pull-request]");
	await sheetOpen("pull-request");
	await page.until(`document.querySelector("#pr-title").value !== ""`, "the title was filled");
	expect(await phone!.evaluate(`document.querySelector("#pr-title").value`)).toBe("Work on feat/github-issue-lookup");
	expect(await text("[data-commands=sheet]")).toContain("--title 'Work on feat/github-issue-lookup'");
	await page.tap("[data-switch=draft] input");
	await page.until(`document.querySelector("[data-commands=sheet]").textContent.includes("--draft")`, "Draft showed in the command");
	await tapRun(page);
	await page.until(`document.querySelector("[data-link=pull-request]")`, "the pull request linked");
	expect(await phone!.evaluate(`document.querySelector("[data-link=pull-request]").target`)).toBe("_blank");
	expect(await phone!.evaluate(`document.querySelector("[data-link=pull-request]").rel`)).toBe("noopener noreferrer");
});

test.skipIf(browserPath === null)("the Branch sheet opens over the Terminal screen too: Rebase runs there, the sheet closes, and the terminal is still shown", async () => {
	const page = await openSessions(BRANCH);
	await startFrom(page, "shell");
	await screen("terminal");
	const session = await phone!.evaluate<string>(`document.querySelector("[data-screen=terminal]").dataset.session`);
	await openBranch(page, "terminal");
	// The sheet lies over what the terminal draws on top of itself: the selection handles at z-index 3, and the pane's scrollbar, which Chrome draws over everything unless the pane is a layer of its own.
	expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).isolation`)).toBe("isolate");
	expect(await phone!.evaluate(`Number(getComputedStyle(document.querySelector("[data-sheet=branch]")).zIndex)`)).toBeGreaterThan(3);
	// The sheet is over the screen, not inside its header.
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=branch]").closest("header") === null`)).toBe(true);
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	await tapRun(page);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome]")`, "the rebase ended");
	await page.tap("[data-action=cancel]");
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=terminal]")?.dataset.session`)).toBe(session);
	// Stop and Aa are still there, and the Branch button comes last, after Stop.
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-screen=terminal] header > *:not(.settings-gear):not(.limits-open)")].slice(-3).map(child => child.className.split(" ")[0])`)).toEqual(["text-size-open", "stop", "icon-button"]);
});

test.skipIf(browserPath === null)("New worktree shows its command as you type, then creates the worktree with its tag, and Workspace shows it", async () => {
	const page = await openNewWorktree();
	// The header names the repository: there is no heading repeating it in the form.
	expect(await phone!.evaluate(`document.querySelector(".commit-title") === null && document.querySelector("[data-screen=new-worktree] header").textContent.includes("timber")`)).toBe(true);
	expect(await style("[data-field=name] input")).toMatchObject({ height: "44px", radius: "10px" });
	expect(await style(".chip")).toMatchObject({ height: "44px", radius: "10px" });
	expect(await phone!.evaluate(`document.querySelector("[data-tag=work]").style.borderColor`)).not.toBe("");
	expect(await style("[data-tag=work]")).toMatchObject({ border: "2px" });
	// The agents saved and found on the desktop come first, the first one chosen; Shell and None follow.
	await page.until(`document.querySelectorAll("[data-start]").length > 2`, "the agents showed");
	expect(await phone!.evaluate(`document.querySelector("[data-start][aria-pressed=true]").dataset.start.startsWith("agent:")`)).toBe(true);
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-start]")].slice(-2).map(chip => chip.dataset.start)`)).toEqual(["shell", "none"]);
	expect(await style("[data-start][aria-pressed=true]")).toMatchObject({ border: "2px" });
	expect(await style("[data-start]:not([aria-pressed=true])")).toMatchObject({ border: "1px" });
	expect(await phone!.evaluate(`document.querySelector("[data-switch=setup] input").checked`)).toBe(true);
	expect(await phone!.evaluate(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
	expect(await text("[data-commands=setup]")).toContain("timber open --setup");

	await page.tap("[data-field=name] input");
	await page.type("fix the login");
	await page.until(`document.querySelector("[data-commands=new]").textContent.includes("fix the login")`, "the command followed the name");
	expect(await text("[data-commands=new]")).toMatch(/^timber new /);
	expect(await phone!.evaluate(`document.querySelector("[data-action=create]").disabled`)).toBe(false);

	await page.tap("[data-tag=review]");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	// The demo's sample rows have tags of their own (issue 912), so the new row is found by its path.
	await page.until(`document.querySelector("[data-worktree][data-path*='fix-the-login']")`, "the new worktree showed");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-worktree][data-path*='fix-the-login']")].map(row => row.dataset.tag)`)).toEqual(["review"]);
});

test.skipIf(browserPath === null)("Cancel and Create sit side by side in a bar at the bottom, at least 44px high and inside the 390 by 844 screen, while the form scrolls above", async () => {
	const page = await openNewWorktree();
	const boxes = () => phone!.evaluate<Array<{ top: number; bottom: number; left: number; right: number; height: number }>>(`["[data-action=cancel]", "[data-action=create]"].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height }; })`);
	const check = async () => {
		const [cancel, create] = await boxes();
		expect(await phone!.evaluate(`[innerWidth, innerHeight]`)).toEqual([390, 844]);
		for (const box of [cancel!, create!]) {
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.top).toBeGreaterThanOrEqual(0);
			expect(box.left).toBeGreaterThanOrEqual(0);
			expect(box.bottom).toBeLessThanOrEqual(844);
			expect(box.right).toBeLessThanOrEqual(390);
		}
		expect(cancel!.top).toBe(create!.top);
		expect(cancel!.right).toBeLessThanOrEqual(create!.left);
	};
	await check();
	// The form scrolls above the bar, which does not move: the bar is below the form's last line.
	expect(await phone!.evaluate(`document.querySelector(".scroller").getBoundingClientRect().bottom <= document.querySelector(".form-foot").getBoundingClientRect().top + 1`)).toBe(true);
	// The form scrolled to its end still leaves the buttons where they were.
	await page.tap("[data-field=name] input");
	await page.type("a name");
	await phone!.evaluate(`document.querySelector(".scroller").scrollTop = 10000`);
	await check();
});

test.skipIf(browserPath === null)("the + on a repository header opens New worktree, Back and Cancel return to Workspace, and Create shows the new row in view", async () => {
	const page = await openWorkspace();
	const plus = `[data-new-worktree="${timber.path}"]`;
	const inTimber = JSON.stringify(`section[data-repository="${timber.path}"]`).slice(1, -1);
	// The header is the fold button (the arrow and the name), then Fetch, then the +, the last two each 36px by 36px.
	expect(await phone!.evaluate(`[...document.querySelector("${inTimber} .repository-head").querySelectorAll("button")].map(button => button.className.split(" ").find(name => name === "repository-fold" || name === "group-fetch" || name === "group-new"))`)).toEqual(["repository-fold", "group-fetch", "group-new"]);
	for (const selector of [plus, `[data-fetch="${timber.path}"]`]) {
		expect(await phone!.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.width, box.height]; })()`)).toEqual([36, 36]);
	}
	await page.tap(plus);
	await screen("new-worktree");
	// Back, and then Cancel, return to Workspace, not to a worktree.
	await page.tap("button[aria-label=Back]");
	await screen("workspace");
	await page.tap(plus);
	await screen("new-worktree");
	await page.tap("[data-action=cancel]");
	await screen("workspace");

	const before = await phone!.evaluate<number>(`document.querySelectorAll("${inTimber} [data-worktree-path]").length`);
	await page.tap(plus);
	await screen("new-worktree");
	await page.tap("[data-field=name] input");
	await page.type("from the plus");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelectorAll("${inTimber} [data-worktree-path]").length === ${before + 1}`, "the new row showed under its repository");
	expect(await phone!.evaluate(`(() => {
		const row = document.querySelector("${inTimber} [data-worktree-path*='from-the-plus']").getBoundingClientRect();
		const scroller = document.querySelector(".scroller").getBoundingClientRect();
		return row.top >= scroller.top - 1 && row.bottom <= scroller.bottom + 1 && window.scrollY === 0;
	})()`)).toBe(true);
});

test.skipIf(browserPath === null)("in the demo a repository folds by tapping its name, the + on a folded one opens it for the new row, and nothing is saved", async () => {
	const page = await openWorkspace();
	const section = `section[data-repository="${timber.path}"]`;
	const inTimber = JSON.stringify(section).slice(1, -1);
	const rows = () => page.evaluate<number>(`document.querySelectorAll("${inTimber} [data-worktree-path]").length`);
	const total = await rows();
	expect(total).toBeGreaterThan(0);
	await page.tap(`${section} .repository-fold`);
	await page.until(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded") === "false"`, "the repository folded");
	expect(await rows()).toBe(0);
	// The other repositories stay open, and the demo keeps its folds in memory only.
	expect(await page.evaluate<number>(`document.querySelectorAll("[data-repository]:not(${inTimber}) [data-worktree-path]").length`)).toBeGreaterThan(0);
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();

	await page.tap(`[data-new-worktree="${timber.path}"]`);
	await screen("new-worktree");
	await page.tap("[data-field=name] input");
	await page.type("opens the fold");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("${inTimber} [data-worktree-path*='opens-the-fold']")`, "the new row showed under its opened repository");
	expect(await page.evaluate(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded")`)).toBe("true");
	expect(await page.evaluate(`(() => {
		const row = document.querySelector("${inTimber} [data-worktree-path*='opens-the-fold']").getBoundingClientRect();
		const scroller = document.querySelector(".scroller").getBoundingClientRect();
		return row.top >= scroller.top - 1 && row.bottom <= scroller.bottom + 1;
	})()`)).toBe(true);
	expect(await rows()).toBe(total + 1);
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();

	// Leaving the demo forgets its folds: a new demo starts open.
	await page.tap(`${section} .repository-fold`);
	await page.until(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded") === "false"`, "the repository folded again");
	await page.tap("button.settings-open");
	await page.until(`document.querySelector("[data-action=disconnect]")`, "Settings opened");
	await page.tap("[data-action=disconnect]");
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("${inTimber} [data-worktree-path]")`, "the new demo started open");
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();
});

test.skipIf(browserPath === null)("Create worktree with a shell opens the setup terminal and the shell in the new worktree", async () => {
	const page = await openNewWorktree();
	await page.tap("[data-field=name] input");
	await page.type("add a shell");
	await page.tap("[data-start=shell]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("[data-worktree][data-path*='add-a-shell']")`, "the new worktree showed");
	await page.tap("[data-worktree][data-path*='add-a-shell']");
	await screen("worktree");
	await page.until(`document.querySelectorAll("[data-session]").length >= 2`, "the setup session and the shell showed");
});

test.skipIf(browserPath === null)("Run setup shows its command and starts setup in a terminal, and Back from the terminal leaves no sheet", async () => {
	const page = await openSessions(BRANCH);
	await startFrom(page, "setup");
	await sheetOpen("setup");
	expect(await text("[data-commands=sheet]")).toBe(setupCommandFor(worktreeAt(BRANCH).path));
	await tapRun(page);
	await screen("terminal");
	// Setup's output is read first: its field does not take the focus (issue 950).
	await page.until(`!document.querySelector("#terminal-typing").disabled`, "the terminal took input");
	expect(await phone!.evaluate(`document.activeElement?.id`)).not.toBe("terminal-typing");
	await page.tap("button[aria-label^='Back to']");
	await screen("worktree");
	expect(await phone!.evaluate(`document.querySelector("[data-sheet]")`)).toBeNull();
});

test.skipIf(browserPath === null)("the phone's back gesture closes the Branch, Rebase and Setup sheets and the page stays on its screen", async () => {
	const page = await openSessions(BRANCH);
	const before = await historyLength();
	await openBranch(page, "worktree");
	expect(await historyLength()).toBe(before + 1);
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);

	// Branch, then Rebase in its place: one entry for both, and back closes the Rebase sheet.
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	expect(await historyLength()).toBe(before + 1);
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);

	await startFrom(page, "setup");
	await sheetOpen("setup");
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
	expect(await historyLength()).toBe(before + 1);
});

test.skipIf(browserPath === null)("a sheet closed with Cancel and opened again at once stays open, back still closes it, and history does not grow", async () => {
	const page = await openSessions(BRANCH);
	const before = await historyLength();
	await openBranch(page, "worktree");
	// Both clicks in one call: the second sheet opens before the first one's entry has gone from history.
	await phone!.evaluate(`(() => { document.querySelector("[data-sheet=branch] [data-action=cancel]").click(); document.querySelector("[data-screen=worktree] .branch-button").click(); })()`);
	await Bun.sleep(400);
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=branch]") !== null`)).toBe(true);
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
	// Open and close several times, by Cancel and by back: the same one entry is used.
	for (let round = 0; round < 3; round += 1) {
		await openBranch(page, "worktree");
		await page.tap("[data-sheet=branch] [data-action=cancel]");
		await noSheet();
		await Bun.sleep(200);
		await openBranch(page, "worktree");
		await goBack();
		await noSheet();
	}
	expect(await historyLength()).toBe(before + 1);
});

/** Whether the Branch button of the header on screen is inside it, clear of its neighbours, at least 36px, and the page does not scroll sideways. */
const BUTTON_FITS = (shown: string) => `(() => {
	const header = document.querySelector("[data-screen=${shown}] header");
	const box = element => element.getBoundingClientRect();
	const button = box(header.querySelector(".branch-button"));
	const others = [...header.children].filter(child => !child.classList.contains("branch-button") && box(child).width > 0).map(box);
	const clear = others.every(other => button.right <= other.left + 0.5 || button.left >= other.right - 0.5 || button.bottom <= other.top + 0.5 || button.top >= other.bottom - 0.5);
	return {
		inside: button.left >= 0 && button.right <= innerWidth && button.top >= 0 && button.bottom <= innerHeight,
		clear, size: [button.width, button.height], title: box(header.querySelector(".worktree-title")).width,
		sideways: document.documentElement.scrollWidth - innerWidth,
	};
})()`;

test.skipIf(browserPath === null)("at 390 and 320 wide the Branch button of both headers is inside the screen, clear of its neighbours, at least 36px, and the page does not scroll sideways", async () => {
	const page = await openSessions(BRANCH);
	for (const small of [false, true]) {
		await page.turn("upright", small);
		const width = await phone!.evaluate<number>(`innerWidth`);
		expect(width).toBe(small ? 320 : 390);
		for (const shown of ["worktree", "terminal"]) {
			if (shown === "terminal" && await phone!.evaluate(`document.querySelector("[data-screen=terminal]") === null`)) {
				await startFrom(page, "shell");
				await screen("terminal");
			}
			const fit = await phone!.evaluate<{ inside: boolean; clear: boolean; size: number[]; title: number; sideways: number }>(BUTTON_FITS(shown));
			expect(fit.inside).toBe(true);
			expect(fit.clear).toBe(true);
			expect(fit.size[0]).toBeGreaterThanOrEqual(36);
			expect(fit.size[1]).toBeGreaterThanOrEqual(36);
			expect(fit.title).toBeGreaterThanOrEqual(40);
			expect(fit.sideways).toBeLessThanOrEqual(0);
		}
		await page.tap("button[aria-label^='Back to']");
		await screen("worktree");
	}
});

/** Presses the button of this selector inside the page the moment it is drawn, as the second tap of a double tap can, and sets `window.pressedEarly`. */
const pressAsItDraws = (selector: string) => phone!.evaluate(`void new MutationObserver((_, observer) => {
	const button = document.querySelector(${JSON.stringify(selector)});
	if (button === null) return;
	observer.disconnect();
	button.click();
	window.pressedEarly = true;
}).observe(document.body, { childList: true, subtree: true })`);

test.skipIf(browserPath === null)("a double tap on Open pull request does not run it: Run ignores a press just after its sheet drew, and works later", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await pressAsItDraws("[data-sheet=pull-request] [data-action=run]");
	await page.tap("[data-action-row=pull-request]");
	await page.until(`window.pressedEarly`, "Run was pressed as it drew");
	expect(await phone!.evaluate(`[document.querySelector("[data-sheet=pull-request]") !== null, document.querySelector("[data-outcome]"), document.querySelector("[data-action=run]").textContent]`)).toEqual([true, null, "Run"]);
	await tapRun(page);
	await page.until(`document.querySelector("[data-link=pull-request]")`, "Run worked once the sheet had been up a while");
});

test.skipIf(browserPath === null)("Remove worktree ignores a press as soon as the preview draws it, and works once it has been up a while (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await pressAsItDraws("[data-action=remove]");
	await page.tap("[data-action-row=done]");
	await page.until(`window.pressedEarly`, "Remove worktree was pressed as it drew");
	expect(await phone!.evaluate(`(() => { const remove = document.querySelector("[data-action=remove]"); return [remove.textContent, remove.disabled]; })()`)).toEqual(["Remove worktree", false]);
	// The sheet scrolls rather than squeezing its buttons.
	expect(await phone!.evaluate(`document.querySelector("[data-action=remove]").getBoundingClientRect().height`)).toBe(48);
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=remove]");
	await screen("workspace");
});

test.skipIf(browserPath === null)("Remove worktree waits while this phone has an edit there that is not saved: the sheet names the file, and Discard these edits drops it (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await page.tap(".tabs .tab:nth-child(3)");
	await page.until(`document.querySelector("button[data-tree-path='README.md']")`, "the tree was read");
	await page.tap("button[data-tree-path='README.md']");
	await page.until(`document.querySelector(".file-edit")?.disabled === false`, "Edit could be pressed");
	await page.tap(".file-edit");
	await page.until(`document.querySelector(".cm-content .cm-line")`, "the editor opened");
	await page.tap(".cm-content .cm-line");
	await page.until(`document.activeElement?.classList.contains("cm-content")`, "the text has the keyboard");
	await page.type("kept ");
	await page.until(`document.querySelector("[data-label=edit-state]")?.textContent === "Unsaved edits"`, "the edit is not saved");
	await page.tap("button[aria-label='Stop editing']");
	await page.until(`document.querySelector("[data-label=draft]")`, "the phone kept the edit");
	await page.tap("[data-screen=file] .back");
	await screen("worktree");
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=done]");
	await page.until(`document.querySelector("[data-action=remove]")`, "the preview showed");
	expect(await text("[data-sheet=done] [data-blocker=sheet]")).toBe("This phone has edits in README.md that are not saved. Save or discard them first.");
	expect(await phone!.evaluate(`document.querySelector("[data-action=remove]").disabled`)).toBe(true);
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=discard-edits]");
	await page.until(`document.querySelector("[data-action=discard-edits]") === null && !document.querySelector("[data-action=remove]").disabled`, "the edit went and Remove worktree is on");
	// Only the edit went: the sheet and its preview stay.
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=done] [data-removals]") !== null`)).toBe(true);
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=remove]");
	await screen("workspace");
});

/** Holds the demo's rebase open until `release` is called: its answer is a promise that waits. */
const HOLD_REBASE = `(() => {
	const real = structuredClone;
	window.structuredClone = value => {
		if (window.holdRebase && value && typeof value === "object" && typeof value.outcome === "string") {
			return new Promise(done => { window.releaseRebase = () => done(real(value)); });
		}
		return real(value);
	};
	window.holdRebase = true;
})()`;

test.skipIf(browserPath === null)("back is refused while an action runs: the sheet stays, says Running…, history is as it was, and back closes it once the action ended", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=rebase]");
	await sheetOpen("rebase");
	await phone!.evaluate(HOLD_REBASE);
	await tapRun(page);
	await page.until(`document.querySelector("[data-action=run]")?.textContent === "Running…"`, "the rebase ran");
	const length = await historyLength();
	await goBack();
	await Bun.sleep(400);
	expect(await phone!.evaluate(`[document.querySelector("[data-sheet=rebase]") !== null, document.querySelector("[data-action=run]").textContent, document.querySelector("[data-action=cancel]").disabled]`)).toEqual([true, "Running…", true]);
	expect(await historyLength()).toBe(length);
	await phone!.evaluate(`window.holdRebase = false; window.releaseRebase()`);
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome]")`, "the rebase ended");
	await goBack();
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
});

test.skipIf(browserPath === null)("opening the Branch sheet on the Terminal screen takes the focus off the terminal's field", async () => {
	const page = await openSessions(BRANCH);
	await startFrom(page, "shell");
	await screen("terminal");
	await page.until(`!document.querySelector("#terminal-typing").disabled`, "the terminal took input");
	await page.tap(".keyboard-toggle");
	expect(await phone!.evaluate(`document.activeElement.id`)).toBe("terminal-typing");
	// A click from the page, which does not move the focus by itself.
	await phone!.evaluate(`document.querySelector("[data-screen=terminal] .branch-button").click()`);
	await sheetOpen("branch");
	expect(await phone!.evaluate(`document.activeElement.id`)).not.toBe("terminal-typing");
});

/** The ids of the session rows on the Sessions tab, in order. */
const sessionIds = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-session]")].map(row => row.dataset.session)`);

test.skipIf(browserPath === null)("a saved agent's row starts it at once and opens its terminal (issue 813)", async () => {
	const page = await openSessions(BRANCH);
	const [agent] = await createMockEngine().listStartableAgents();
	const before = (await sessionIds()).length;
	await startFrom(page, `agent:${agent}`);
	await screen("terminal");
	await page.tap("[data-screen=terminal] .back");
	await screen("worktree");
	await page.until(`document.querySelectorAll("[data-session]").length === ${before + 1}`, "the agent's session joined the list");
});

test.skipIf(browserPath === null)("the x of a running session asks first: Cancel keeps it, Close session removes the row and the sheet, and the page never scrolls (issue 813)", async () => {
	const page = await openSessions(BRANCH);
	// A shell beside the sessions the demo has, so there is a running one to close and others to keep.
	const had = (await sessionIds()).length;
	await startFrom(page, "shell");
	await screen("terminal");
	await page.tap("[data-screen=terminal] .back");
	await screen("worktree");
	await page.until(`document.querySelectorAll("[data-close-session]").length === ${had + 1}`, "every session has an x");
	const kept = await sessionIds();
	const second = kept.at(-1)!;
	const box = await phone!.evaluate<{ width: number; height: number; right: number }>(`(() => { const box = document.querySelector("[data-close-session]").getBoundingClientRect(); return { width: box.width, height: box.height, right: box.right }; })()`);
	expect(box.width).toBeGreaterThanOrEqual(44);
	expect(box.height).toBeGreaterThanOrEqual(44);
	expect(box.right).toBeLessThanOrEqual(390);
	expect(await phone!.evaluate(`document.querySelector("[data-close-session]").getAttribute("aria-label").startsWith("Close ")`)).toBe(true);
	expect(await phone!.evaluate(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);

	await page.tap(`[data-close-session="${second}"]`);
	await sheetOpen("close-session");
	expect(await text("[data-sheet=close-session] .sheet-title")).toMatch(/^Close .+\?$/);
	expect(await phone!.evaluate(`document.querySelector("[data-sheet=close-session] .sheet").getAttribute("role")`)).toBe("dialog");
	expect(await phone!.evaluate(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);
	await page.tap("[data-sheet=close-session] [data-action=cancel]");
	await noSheet();
	expect(await sessionIds()).toEqual(kept);

	await page.tap(`[data-close-session="${second}"]`);
	await sheetOpen("close-session");
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=close-session]");
	await noSheet();
	await page.until(`document.querySelectorAll("[data-session]").length === ${had}`, "the closed session's row went");
	expect(await sessionIds()).toEqual(kept.slice(0, -1));
});

test.skipIf(browserPath === null)("the back gesture closes the close sheet and keeps the session (issue 813)", async () => {
	const page = await openSessions(BRANCH);
	const kept = await sessionIds();
	const before = await historyLength();
	await page.tap(`[data-close-session="${kept[0]}"]`);
	await sheetOpen("close-session");
	expect(await historyLength()).toBe(before + 1);
	await goBack();
	await noSheet();
	expect(await sessionIds()).toEqual(kept);
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
});

/** Whether the page is as tall as the window: it never scrolls, only panels inside it (docs/decision-window-never-scrolls.md). */
const pageStaysWindowHeight = () => phone!.evaluate<boolean>(`document.documentElement.scrollHeight <= window.innerHeight`);
const rowFor = (branch: string) => `button[data-path="${worktreeAt(branch).path}"]`;

test.skipIf(browserPath === null)("Done from the Branch sheet shows Timber's preview with the keep choices and the command, a box asks again, and Remove worktree goes to Workspace with the row gone (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await openBranch(page, "worktree");
	expect(await text("[data-action-row=done] .row-detail")).toBe("Remove this worktree through Timber");
	await page.tap("[data-action-row=done]");
	await sheetOpen("done");
	await page.until(`document.querySelector("[data-removals]")`, "the preview showed");
	expect(await text(".sheet-title")).toMatch(/^Done with /);
	expect(await text("[data-commands=sheet]")).toBe(describeDoneApply(worktreeAt(BRANCH).path));
	expect(await text("[data-commands=preview]")).toStartWith("timber __ide-done preview");
	expect(await text("[data-note=review]")).toBe("The review stays on the remote for its author.");
	const kinds = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-removal]")].map(item => item.dataset.removal)`);
	expect(await kinds()).toContain("folder");
	expect(await kinds()).toContain("local branch");
	// The list scrolls inside the sheet, and the page keeps the window's height.
	expect(await phone!.evaluate(`(() => { const list = getComputedStyle(document.querySelector(".removal-list")); return [list.position, list.overflowY]; })()`)).toEqual(["relative", "auto"]);
	expect(await pageStaysWindowHeight()).toBe(true);
	// A keep box asks for a new preview, which no longer lists the branch.
	await page.tap("[data-switch=keep-branch] input");
	await page.until(`document.querySelector("[data-removals]") && !document.querySelector("[data-removal='local branch']")`, "the new preview showed");
	expect(await kinds()).toContain("folder");
	await Bun.sleep(RUN_GUARD_MS + 100);
	// A press at once after the sheet drew is ignored; this one is later.
	await page.tap("[data-action=remove]");
	await screen("workspace");
	await page.until(`!document.querySelector(${JSON.stringify(rowFor(BRANCH))})`, "the removed worktree's row went");
	await noSheet();
});

test.skipIf(browserPath === null)("Done is not offered for the primary checkout, Cancel leaves the worktree where it is, and the back gesture closes the Done sheet (issue 458)", async () => {
	const primary = timber.worktrees.find(worktree => worktree.primary)!;
	const page = await openWorkspace();
	await page.tap(`button[data-path="${primary.path}"]`);
	await screen("worktree");
	await openBranch(page, "worktree");
	expect(await phone!.evaluate(`document.querySelector("[data-action-row=done]")`)).toBeNull();
	await page.tap("[data-sheet=branch] [data-action=cancel]");
	await noSheet();
	await page.tap("[data-screen=worktree] .back");
	await screen("workspace");
	await page.tap(rowFor(BRANCH));
	await screen("worktree");
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=done]");
	await page.until(`document.querySelector("[data-removals]")`, "the preview showed");
	const before = await historyLength();
	await goBack();
	await noSheet();
	expect(await historyLength()).toBeLessThanOrEqual(before);
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
	await openBranch(page, "worktree");
	await page.tap("[data-action-row=done]");
	await page.until(`document.querySelector("[data-removals]")`, "the preview showed");
	await page.tap("[data-sheet=done] [data-action=cancel]");
	await noSheet();
	expect(await phone!.evaluate(`document.querySelector("[data-screen=worktree]") !== null`)).toBe(true);
});

test.skipIf(browserPath === null)("Discard on a Changes group lists the files and the command, arms on the first tap, and discards them on the second (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await page.tap("[role=tab]:nth-child(2)");
	await page.until(`document.querySelector("[data-area]")`, "the changes showed");
	expect(await phone!.evaluate(`document.querySelector("[data-area=conflicted] [data-discard]") === null`)).toBe(true);
	const area = await phone!.evaluate<string | null>(`document.querySelector("[data-discard]")?.dataset.discard ?? null`);
	expect(area).not.toBeNull();
	const files = await phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-area=${area}] [data-file-path]")].map(row => row.dataset.filePath)`);
	await page.tap(`[data-discard=${area}]`);
	await sheetOpen("discard");
	expect(await text(".sheet-title")).toBe(`Discard ${files.length} ${area} ${files.length === 1 ? "file" : "files"}`);
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-lost-file]")].map(item => item.dataset.lostFile)`)).toEqual(files);
	expect(await text("[data-commands=sheet]")).toMatch(/^git (restore|clean -f)/);
	expect(await phone!.evaluate(`(() => { const list = getComputedStyle(document.querySelector(".removal-list")); return [list.position, list.overflowY]; })()`)).toEqual(["relative", "auto"]);
	expect(await pageStaysWindowHeight()).toBe(true);
	expect(await text("[data-action=discard]")).toBe("Discard");
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=discard]");
	await page.until(`document.querySelector("[data-action=discard]")?.dataset.armed === "true"`, "the button armed");
	expect(await text("[data-action=discard]")).toBe(`Discard ${files.length} ${files.length === 1 ? "file" : "files"}`);
	expect(await text("[data-note=tap-again]")).toBe("Tap again to discard.");
	// Nothing was discarded by the first tap.
	expect(await phone!.evaluate(`document.querySelectorAll("[data-area=${area}] [data-file-path]").length`)).toBe(files.length);
	// A tap in the first moments after the button armed is ignored, so a double tap cannot arm and fire.
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=discard]");
	await noSheet();
	await page.until(`document.querySelectorAll("[data-area=${area}] [data-file-path]").length === 0`, "the discarded files left the list");
});

test.skipIf(browserPath === null)("Done from an open terminal lands on Workspace, not on the terminal of the worktree that is gone, and Back does not bring it back (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await startFrom(page, "shell");
	await screen("terminal");
	await openBranch(page, "terminal");
	await page.tap("[data-action-row=done]");
	await page.until(`document.querySelector("[data-action=remove]")`, "the preview showed");
	// The shell that was just started ends with the worktree, and the sheet says so.
	expect(await text("[data-warning=sessions]")).toContain("session");
	await Bun.sleep(RUN_GUARD_MS + 100);
	await page.tap("[data-action=remove]");
	await screen("workspace");
	await page.until(`!document.querySelector(${JSON.stringify(rowFor(BRANCH))})`, "the removed worktree's row went");
	expect(await phone!.evaluate(`[document.querySelector("[data-screen=terminal]"), document.querySelector("[data-screen=worktree]"), document.querySelector("[data-sheet]")]`)).toEqual([null, null, null]);
});

test.skipIf(browserPath === null)("at 390 and 320 wide each group's Discard is inside the screen, clear of the group's name, at least 44px, and the page does not scroll sideways (issue 458)", async () => {
	const page = await openSessions(BRANCH);
	await page.tap("[role=tab]:nth-child(2)");
	await page.until(`document.querySelector("[data-discard]")`, "the Discard buttons showed");
	for (const small of [false, true]) {
		await page.turn("upright", small);
		expect(await phone!.evaluate(`innerWidth`)).toBe(small ? 320 : 390);
		const fits = await phone!.evaluate<{ size: number[]; gap: number; right: number; lines: boolean; sideways: number }[]>(`[...document.querySelectorAll(".group-head")].map(head => {
			const range = document.createRange();
			range.selectNodeContents(head.querySelector(".group-name"));
			const name = range.getBoundingClientRect();
			const button = head.querySelector("[data-discard]").getBoundingClientRect();
			return { size: [button.width, button.height], gap: button.left - name.right, right: innerWidth - button.right, lines: name.height < 24, sideways: document.documentElement.scrollWidth - innerWidth };
		})`);
		expect(fits.length).toBeGreaterThan(0);
		for (const fit of fits) {
			expect(Math.min(...fit.size)).toBeGreaterThanOrEqual(44);
			expect(fit.gap).toBeGreaterThanOrEqual(8);
			expect(fit.right).toBeGreaterThanOrEqual(0);
			expect(fit.lines).toBe(true);
			expect(fit.sideways).toBeLessThanOrEqual(0);
		}
	}
});
