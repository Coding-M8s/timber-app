import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Orchestration board (issue 1090) in a real browser, over the mock
 * engine: the Settings switch shows its row under Issues, the row opens the
 * board, twelve workers each draw their agent's screen only while their
 * tile is in view, only the groups scroll, Open lands in the worker's
 * session with the keyboard in it, and turning the switch off hides the row
 * and shows the selected worktree again. Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const WORKERS = 12;
const BOARD = ".orchestration-board";
const ROW = `[data-repository="${REPOSITORY}"] .orchestration-row`;
const tileOf = (branch: string) => `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-detail")?.textContent.endsWith(${JSON.stringify(branch)}))`;
const screenText = (branch: string) => `(${tileOf(branch)}?.querySelector(".screen-tile-terminal .xterm-rows")?.textContent ?? "")`;
const branchOf = (index: number) => `issue-${index + 100}`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Orchestration board in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		// Twelve worktrees linked to issues, each with an agent at work.
		await page.evaluate(`(async () => {
			const repositories = structuredClone(${STORE}.getState().repositories);
			const timber = repositories.find(repository => repository.path === ${JSON.stringify(REPOSITORY)});
			const template = timber.worktrees.find(worktree => !worktree.primary);
			for (let index = 0; index < ${WORKERS}; index++) {
				const branch = "issue-" + (index + 100);
				const path = "/work/timber-worktrees/" + branch;
				timber.worktrees.push({ ...template, id: "/work/timber/.git\\0verified\\0" + path, path, canonicalPath: path, branch, issue: { kind: "linked", tracker: "github", key: String(index + 100), url: "https://github.com/example/timber/issues/" + (index + 100) } });
			}
			${ENGINE}.setRepositories(repositories);
			await ${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)});
			for (let index = 0; index < ${WORKERS}; index++) {
				await ${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: "/work/timber-worktrees/issue-" + (index + 100), cols: 80, rows: 24, agent: "Claude Code" });
			}
		})()`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("off at first: no row under Issues", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(ROW)}) === null`)).toBe(true);
	});

	test("turned on, the row sits under Issues and opens the board", async () => {
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: true })`);
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null`, "the Orchestration row");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[data-repository="${REPOSITORY}"] .row')].slice(0, 2).map(row => row.className.split(" ")[1])`))
			.toEqual(["issues-row", "orchestration-row"]);
		await page.click(ROW);
		await page.until(`document.querySelector("${BOARD}") !== null`, "the board");
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(ROW)}).getAttribute("aria-current")`)).toBe("true");
		await page.until(`document.querySelectorAll("${BOARD} .screen-tile").length >= ${WORKERS}`, "a tile for every worker");
	});

	test("only the groups scroll: the page stays the window's height", async () => {
		const sizes = await page.evaluate<{ page: number; window: number; scrolls: boolean; position: string }>(`({
			page: document.documentElement.scrollHeight, window: innerHeight,
			scrolls: document.querySelector(".orchestration-groups").scrollHeight > document.querySelector(".orchestration-groups").clientHeight,
			position: getComputedStyle(document.querySelector(".orchestration-groups")).position,
		})`);
		expect(sizes).toEqual({ page: 640, window: 640, scrolls: true, position: "relative" });
	});

	test("with twelve workers, a tile scrolled out of view draws no screen until it comes into view", async () => {
		const first = branchOf(0);
		const last = branchOf(WORKERS - 1);
		// Under the orchestrator's tile (issue 1229). The sample workers share files with each other, which makes their
		// cards taller than the board (issue 1234), so the card's top, where its screen is, is what has to be in view.
		await page.until(`${tileOf(first)}.querySelector(".card-overlap") !== null`, "the first tile's overlaps");
		await page.evaluate(`${tileOf(first)}.scrollIntoView()`);
		await page.until(`${screenText(first)}.trim() !== ""`, "the first tile's screen drawn");
		expect((await page.evaluate<string>(screenText(last))).trim()).toBe("");
		await page.evaluate(`${tileOf(last)}.scrollIntoView()`);
		await page.until(`${screenText(last)}.trim() !== ""`, "the last tile's screen drawn once in view");
		await page.evaluate(`document.querySelector(".orchestration-groups").scrollTop = 0`);
	});

	test("Open lands in the worker's session with the keyboard in it", async () => {
		const branch = branchOf(0);
		await page.evaluate(`${tileOf(branch)}.querySelector('button[aria-label="Open ${branch}"]').setAttribute("data-under-test", "")`);
		await page.click("[data-under-test]");
		await page.until(`document.querySelector("${BOARD}") === null`, "the worker's workspace");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the keyboard in the session");
		expect(await page.evaluate<string | undefined>(`${STORE}.getState().terminals.find(session => session.id === ${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree])?.path`))
			.toBe(`/work/timber-worktrees/${branch}`);
	});

	test("two workers that change the same file both say so, naming the other, until one no longer does (issue 1234)", async () => {
		await page.click(ROW);
		await page.until(`document.querySelector("${BOARD}") !== null`, "the board again");
		const [one, two] = [branchOf(0), branchOf(1)];
		const changes = (branch: string, files: string[]) => `${ENGINE}.setFileChanges("/work/timber-worktrees/${branch}", ${JSON.stringify(files.map(path => ({ change: { area: "unstaged", kind: "modified", path, previousPath: null, added: null, removed: null, version: "" }, patch: "" })))})`;
		const warning = (branch: string, other: string) => `(${tileOf(branch)}?.querySelector('.card-overlaps [aria-label="Also changed by ${other}"]')?.textContent ?? "")`;
		for (let index = 0; index < WORKERS; index++) await page.evaluate(changes(branchOf(index), index < 2 ? ["src/both.ts"] : []));
		await page.evaluate(`${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)})`);
		await page.until(`${warning(one, two)}.includes("src/both.ts") && ${warning(two, one)}.includes("src/both.ts")`, "both cards to name the file and the other worker");
		await page.evaluate(changes(two, []));
		await page.evaluate(`${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)})`);
		await page.until(`${warning(one, two)} === "" && ${warning(two, one)} === ""`, "the warning gone");
	}, 30_000);

	test("beside Issues, the two rows share one line, each name whole, in the sidebar's width", async () => {
		await page.evaluate(`${STORE}.savePreferences({ orchestrationPlace: "beside" })`);
		await Bun.sleep(100);
		const rows = await page.evaluate<{ sameLine: boolean; whole: boolean; inside: boolean }>(`(() => {
			const pair = document.querySelector('[data-repository="${REPOSITORY}"] .board-rows');
			const [issues, orchestration] = [pair.querySelector(".issues-row"), pair.querySelector(".orchestration-row")];
			const names = [...pair.querySelectorAll(".row-name")];
			const one = issues.getBoundingClientRect(), other = orchestration.getBoundingClientRect(), box = pair.getBoundingClientRect();
			return {
				sameLine: Math.abs(one.top - other.top) < 1,
				whole: names.every(name => name.scrollWidth <= name.clientWidth),
				inside: other.right <= box.right + 0.5,
			};
		})()`);
		expect(rows).toEqual({ sameLine: true, whole: true, inside: true });
		await page.evaluate(`${STORE}.savePreferences({ orchestrationPlace: "below" })`);
	});

	test("the orchestrator is the first tile, and Plan sends ticked issues and a goal to it (issue 1229)", async () => {
		await page.click(ROW);
		const TILE = `document.querySelector(".group-orchestrator")`;
		await page.until(`${TILE}?.querySelector('[aria-label="Command that Start runs"]') != null`, "the command shown before anything starts");
		expect(await page.evaluate<boolean>(`document.querySelector(".orchestration-groups").firstElementChild.classList.contains("group-orchestrator")`)).toBe(true);
		await page.evaluate(`${TILE}.querySelector('button[aria-label="Plan orchestrator"]').click()`);
		const DIALOG = `document.querySelector(".plan-dialog")`;
		await page.until(`${DIALOG}?.querySelector("textarea") != null`, "the Plan box");
		await page.evaluate(`(() => {
			const goal = ${DIALOG}.querySelector("textarea");
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(goal, Array(60).fill("Make the login faster.").join("\\n"));
			goal.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		await page.until(`${DIALOG}.querySelector(".plan-message") !== null`, "the message that will be sent");
		await page.until(`${DIALOG}.querySelector('.plan-issues input') !== null`, "the open issues");
		await page.evaluate(`${DIALOG}.querySelector('.plan-issues input').click()`);
		expect(await page.evaluate<{ page: number; scrolls: boolean; position: string }>(`(() => {
			const body = ${DIALOG}.querySelector(".dialog-body");
			return { page: document.documentElement.scrollHeight, scrolls: body.scrollHeight > body.clientHeight, position: getComputedStyle(body).position };
		})()`)).toEqual({ page: 640, scrolls: true, position: "relative" });
		await page.evaluate(`[...${DIALOG}.querySelectorAll("button")].find(button => button.textContent === "Plan").click()`);
		await page.until(`${DIALOG} === null`, "the Plan box closed");
		await page.until(`${TILE}.querySelector('button[aria-label="Stop orchestrator"]') !== null`, "the orchestrator running");
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.filter(session => session.orchestrator).length`)).toBe(1);
		expect(await page.evaluate<number>(`document.documentElement.scrollHeight`)).toBe(640);
		await page.evaluate(`${TILE}.querySelector('button[aria-label="Stop orchestrator"]').click()`);
		await page.until(`${TILE}.querySelector('button[aria-label="Start orchestrator"]') !== null`, "the orchestrator stopped");
	}, 30_000);

	test("turning the switch off while the board shows hides the row and shows the selected worktree again", async () => {
		await page.click(ROW);
		await page.until(`document.querySelector("${BOARD}") !== null`, "the board again");
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: false })`);
		await page.until(`document.querySelector("${BOARD}") === null && document.querySelector(${JSON.stringify(ROW)}) === null`, "the board and the row gone");
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.filter(session => session.state.kind === "running").length`)).toBeGreaterThanOrEqual(WORKERS);
	});

	test("the provider rules scroll inside Settings, save the sign-in and a switch, and open a provider's page (issue 1227)", async () => {
		const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
		const card = (name: string) => `[...${PANEL}.querySelectorAll(".settings-card")].find(card => card.querySelector(".settings-card-title")?.textContent === ${JSON.stringify(name)})`;
		const followUps = (name: string) => `${card(name)}.querySelector('input[role="switch"]')`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "orchestration" })`);
		await page.until(`${PANEL}?.querySelector(".settings-card") != null`, "the provider rules");
		expect(await page.evaluate<{ page: number; window: number; scrolls: boolean }>(`({ page: document.documentElement.scrollHeight, window: innerHeight, scrolls: ${PANEL}.scrollHeight > ${PANEL}.clientHeight })`))
			.toEqual({ page: 640, window: 640, scrolls: true });
		expect(await page.evaluate<boolean>(`${followUps("OpenCode")}.disabled`)).toBe(true);
		await page.evaluate(`(() => {
			const select = ${card("OpenCode")}.querySelector("select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "own");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`!${followUps("OpenCode")}.disabled && ${followUps("OpenCode")}.checked`, "OpenCode's switch followed the sign-in before Save");
		await page.evaluate(`${followUps("Codex")}.click()`);
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save").click()`);
		await page.until(`${STORE}.getState().preferences.agentSignInKinds.opencode === "own" && ${STORE}.getState().preferences.agentFollowUpsOff.join() === "codex"`, "both choices were saved");
		await page.evaluate(`${card("Claude Code")}.querySelector(".provider-rule-source").click()`);
		await page.until(`${ENGINE}.openedLinks().includes("https://code.claude.com/docs/en/legal-and-compliance")`, "the provider's page was opened");
		expect(await page.evaluate<number>(`document.documentElement.scrollHeight`)).toBe(640);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
