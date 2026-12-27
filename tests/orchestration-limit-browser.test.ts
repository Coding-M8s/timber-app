import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * A worker stopped at its plan limit on its card of the Orchestration board
 * (issue 1247), in a real browser over the mock engine: the card says when the
 * limit resets and who can take over, and one press hands the worktree over.
 * The orchestrator's tile does the same for the orchestrator (issue 1249).
 */

setDefaultTimeout(60_000);

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const PATH = "/work/timber-worktrees/limited";
const CARD = `document.querySelector(".orchestration-board .worker-limit")`;
const LEAD = `document.querySelector('.orchestration-board [aria-label="Switch orchestrator"]')`;
/** Longer than a new or moved card takes no press. */
const SETTLE = ANSWER_NEW_MILLISECONDS + 200;
const report = (state: string) => `\x1b]7501;state=${state}\x1b\\`;

describe.skipIf(browserPath === null || process.platform === "win32")("a worker at its plan limit", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 700);
		await page.evaluate(`(async () => {
			const repositories = structuredClone(${STORE}.getState().repositories);
			const timber = repositories.find(repository => repository.path === ${JSON.stringify(REPOSITORY)});
			const template = timber.worktrees.find(worktree => !worktree.primary);
			const path = ${JSON.stringify(PATH)};
			timber.worktrees.push({ ...template, id: "/work/timber/.git\\0verified\\0" + path, path, canonicalPath: path, branch: "limited", issue: { kind: "linked", tracker: "github", key: "100", url: "https://github.com/example/timber/issues/100" } });
			${ENGINE}.setRepositories(repositories);
			await ${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)});
			await ${STORE}.savePreferences({ showOrchestration: true });
			${ENGINE}.setUsage("codex", { state: "read", windows: [{ label: "5-hour", percentUsed: 100, resetsAt: new Date(Date.now() + 3600000).toISOString(), model: null }] });
			await ${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: path, cols: 80, rows: 24, agent: "Codex" });
			const id = ${STORE}.getState().terminals.find(session => session.path === path).id;
			${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)});
			${ENGINE}.printInto(id, ${JSON.stringify(report("working"))});
			${ENGINE}.printInto(id, ${JSON.stringify(report("error"))});
		})()`);
		await page.until(`${CARD}?.textContent.includes("is used up")`, "the limit on the card");
	});

	afterAll(async () => {
		await page?.close();
	});

	test("the card says why it stopped and what would start, and the window keeps its height", async () => {
		const text = await page.evaluate<string>(`${CARD}.textContent`);
		for (const part of ["Codex's 5-hour limit is used up.", "Resets ", "Continue with Claude Code", "Wait for the reset"]) expect(text).toContain(part);
		expect(await page.evaluate<boolean>("document.scrollingElement.scrollHeight <= window.innerHeight")).toBe(true);
	});

	test("one press hands the worktree to the other agent, and the card says who worked on it", async () => {
		const button = `[...${CARD}.querySelectorAll("button")].find(button => button.textContent === "Continue with Claude Code")`;
		await page.evaluate(`${button}.setAttribute("data-under-test", "")`);
		await page.middle("[data-under-test]");
		await Bun.sleep(SETTLE);
		await page.clickAt(await page.middle("[data-under-test]"));
		await page.until(`${CARD}?.textContent.includes("Worked on by Codex, then Claude Code.")`, "who worked on it");
		expect(await page.evaluate<string[]>(`${STORE}.getState().terminals.filter(session => session.path === ${JSON.stringify(PATH)} && session.state.kind === "running").map(session => session.name)`)).toEqual(["Claude Code"]);
	});

	test("an orchestrator stopped at its limit offers another by itself, and one press switches it", async () => {
		const running = `${STORE}.getState().terminals.filter(session => session.orchestrator && session.state.kind === "running")`;
		// The plan that stopped the worker is read again as the orchestrator's: Codex is still used up.
		await page.evaluate(`(async () => {
			await ${STORE}.runOrchestrator(${JSON.stringify(REPOSITORY)}, { kind: "new", agent: "Codex" }, null);
			${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)});
		})()`);
		await page.until(`${running}.length === 1`, "the orchestrator");
		await page.evaluate(`(() => {
			const id = ${running}[0].id;
			${ENGINE}.printInto(id, ${JSON.stringify(report("working"))});
			${ENGINE}.printInto(id, ${JSON.stringify(report("error"))});
		})()`);
		await page.until(`${LEAD}?.textContent.includes("is used up")`, "the limit under the tile");
		expect(await page.evaluate<boolean>("document.scrollingElement.scrollHeight <= window.innerHeight")).toBe(true);
		await page.evaluate(`[...${LEAD}.querySelectorAll("button")].find(button => button.textContent === "Continue with Claude Code").setAttribute("data-switch", "")`);
		await page.middle("[data-switch]");
		await Bun.sleep(SETTLE);
		await page.clickAt(await page.middle("[data-switch]"));
		await page.until(`${running}.length === 1 && ${running}[0].program === "claude"`, "the new orchestrator");
	});
});
