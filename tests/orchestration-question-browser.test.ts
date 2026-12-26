import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * Answering an agent's question on its card of the Orchestration board (issue 1228), in a real browser over the
 * mock engine: each card reads the question from the screen it draws, of prompts recorded from the real Claude Code
 * and Codex (tests/fixtures/agent-questions), and the engine gets one digit, or nothing.
 */

setDefaultTimeout(60_000);

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const BOARD = ".orchestration-board";
/** Longer than a new or moved question takes no press. */
const SETTLE = ANSWER_NEW_MILLISECONDS + 200;

/** The workers, by their branches, and the agent each runs. */
const WORKERS = { claude: "Claude Code", codex: "Codex", left: "Claude Code", right: "Claude Code", other: "OpenCode" } as const;
type Worker = keyof typeof WORKERS;
const pathOf = (worker: Worker) => `/work/timber-worktrees/${worker}`;
const tileOf = (worker: Worker) => `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-detail")?.textContent.endsWith(${JSON.stringify(worker)}))`;
const rowsOfTile = (worker: Worker) => `[...(${tileOf(worker)}?.querySelectorAll(".screen-tile-terminal .xterm-rows > div") ?? [])].map(row => row.textContent)`;

/** A recorded screen as the bytes that draw it, with the cursor where it was. */
function recorded(name: string): string {
	const { screen, cursor: [x, y] } = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "agent-questions", `${name}.json`), "utf8")) as { screen: string[]; cursor: [number, number] };
	return `\x1b[2J\x1b[H${screen.map(row => row.trimEnd()).join("\r\n")}\x1b[${y + 1};${x + 1}H`;
}
const report = (pairs: string) => `\x1b]7501;${pairs}\x1b\\`;

describe.skipIf(browserPath === null || process.platform === "win32")("answering an agent's question on its card", () => {
	let page: BrowserPage;
	const ids = {} as Record<Worker, string>;

	const print = (worker: Worker, data: string) => page.evaluate(`${ENGINE}.printInto(${JSON.stringify(ids[worker])}, ${JSON.stringify(data)})`);
	/** The agent asks: its screen, then that it waits. */
	const ask = (worker: Worker, name: string, kind: "permission" | "question") => print(worker, recorded(name) + report(`state=blocked:kind=${kind}`));
	const goOn = (worker: Worker) => print(worker, `\x1b[2J\x1b[H${report("state=working")}Going on.\r\n`);
	const typed = (worker: Worker) => page.evaluate<string>(`${ENGINE}.typedInto(${JSON.stringify(ids[worker])})`);
	const buttons = (worker: Worker) => page.evaluate<string[]>(`[...(${tileOf(worker)}?.querySelectorAll(".card-answer") ?? [])].map(button => button.textContent)`);
	const asked = (worker: Worker) => page.evaluate<string>(`${tileOf(worker)}?.querySelector(".card-question-asked")?.textContent ?? ""`);
	const words = (worker: Worker) => page.evaluate<string>(`${tileOf(worker)}.querySelector(".screen-tile-status").textContent`);
	const buttonsShow = (worker: Worker, count: number) => page.until(`${tileOf(worker)}?.querySelectorAll(".card-answer").length === ${count}`, `${count} buttons on ${worker}'s card`);
	const buttonsGo = (worker: Worker) => page.until(`${tileOf(worker)}?.querySelector(".card-answer") === null`, `no buttons on ${worker}'s card`);

	/** Bring a button into view, let the card's question settle where it is, and answer where it sits. */
	async function place(worker: Worker, key: string): Promise<{ x: number; y: number }> {
		await page.evaluate(`${tileOf(worker)}.querySelector('[data-answer="${key}"]').setAttribute("data-under-test", "")`);
		await page.middle("[data-under-test]");
		await Bun.sleep(SETTLE);
		const at = await page.middle("[data-under-test]");
		await page.evaluate(`document.querySelector("[data-under-test]").removeAttribute("data-under-test")`);
		return at;
	}
	const press = async (worker: Worker, key: string) => page.clickAt(await place(worker, key));

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 800);
		await page.evaluate(`(async () => {
			const repositories = structuredClone(${STORE}.getState().repositories);
			const timber = repositories.find(repository => repository.path === ${JSON.stringify(REPOSITORY)});
			const template = timber.worktrees.find(worktree => !worktree.primary);
			const workers = ${JSON.stringify(Object.keys(WORKERS))};
			for (const [index, branch] of workers.entries()) {
				const path = "/work/timber-worktrees/" + branch;
				timber.worktrees.push({ ...template, id: "/work/timber/.git\\0verified\\0" + path, path, canonicalPath: path, branch, issue: { kind: "linked", tracker: "github", key: String(index + 100), url: "https://github.com/example/timber/issues/" + (index + 100) } });
			}
			${ENGINE}.setRepositories(repositories);
			await ${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)});
			// Claude Code and Codex come with the app; the third is an agent whose questions are not read.
			await ${STORE}.savePreferences({ showOrchestration: true, agents: [...${STORE}.getState().preferences.agents, { name: "OpenCode", command: "opencode" }] });
		})()`);
		for (const [worker, agent] of Object.entries(WORKERS) as [Worker, string][]) {
			await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(pathOf(worker))}, cols: 80, rows: 30, agent: ${JSON.stringify(agent)} })`);
			ids[worker] = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.path === ${JSON.stringify(pathOf(worker))}).id`);
		}
		// Away from the sessions, so no pane fits one to itself, then each at the size the prompts were recorded at.
		await page.evaluate(`(async () => {
			${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)});
			await new Promise(done => setTimeout(done, 100));
			for (const id of ${JSON.stringify(Object.values(ids))}) ${ENGINE}.resizeTerminal(id, 80, 30);
		})()`);
		await page.until(`document.querySelectorAll("${BOARD} .screen-tile").length >= ${Object.keys(WORKERS).length}`, "a tile for every worker");
		for (const id of Object.values(ids)) expect(await page.evaluate<unknown>(`${ENGINE}.terminalSize(${JSON.stringify(id)})`)).toEqual({ cols: 80, rows: 30 });
	});

	afterAll(async () => {
		await page?.close();
	});

	test("Claude Code's question shows on its card with its words and choices, and a click answers it", async () => {
		await ask("claude", "claude-permission", "permission");
		await buttonsShow("claude", 4);
		expect(await asked("claude")).toContain("touch /tmp/orders-export-file && curl http://127.0.0.1:9/x");
		expect((await buttons("claude"))[0]).toBe("1Yes");
		expect(await words("claude")).toBe("Needs you: approval");
		await press("claude", "1");
		await buttonsGo("claude");
		expect(await typed("claude")).toBe("1");
	});

	test("Codex's question too", async () => {
		await ask("codex", "codex-permission", "permission");
		await buttonsShow("codex", 3);
		expect(await asked("codex")).toContain("$ touch /tmp/order-export-file");
		await press("codex", "3");
		await buttonsGo("codex");
		expect(await typed("codex")).toBe("3");
	});

	test("answered in the terminal, the question leaves the card, and the next one takes its place", async () => {
		await ask("claude", "claude-questions-first", "question");
		await buttonsShow("claude", 2);
		expect(await asked("claude")).toContain("Which color");
		await print("claude", recorded("claude-questions-second"));
		await page.until(`${tileOf("claude")}?.querySelector(".card-question-asked")?.textContent.includes("Which size?")`, "the second question");
		await goOn("claude");
		await buttonsGo("claude");
		expect(await typed("claude")).toBe("1");
	});

	test("a click on a question that just changed sends nothing to the new one", async () => {
		await ask("claude", "claude-permission", "permission");
		await buttonsShow("claude", 4);
		await place("claude", "1");
		// The agent asks something else, and the click comes before the card has read it.
		await page.evaluate(`(() => {
			const button = ${tileOf("claude")}.querySelector('[data-answer="1"]');
			${ENGINE}.printInto(${JSON.stringify(ids.claude)}, ${JSON.stringify(recorded("claude-edit"))});
			button.click();
		})()`);
		await page.until(`${tileOf("claude")}?.querySelector(".card-question-note")?.textContent === "The question changed. Nothing was sent."`, "why nothing was sent");
		await buttonsShow("claude", 3);
		expect(await typed("claude")).toBe("1");
		await goOn("claude");
		await buttonsGo("claude");
	});

	test("when an answered card leaves, a second click where it was does not answer the card that slid there", async () => {
		await ask("left", "claude-permission", "permission");
		await ask("right", "claude-permission", "permission");
		await buttonsShow("left", 4);
		await buttonsShow("right", 4);
		const at = await place("left", "1");
		// The second click is made in the page, on the first frame that has the other card's button at that spot:
		// a driver's own next click may come after the half second.
		await page.evaluate(`void (window.secondClick = new Promise(done => {
			const look = () => {
				const button = document.elementFromPoint(${at.x}, ${at.y})?.closest(".card-answer");
				if (!button || !${tileOf("right")}.contains(button)) return requestAnimationFrame(look);
				button.click();
				done(true);
			};
			look();
		}))`);
		await page.clickAt(at);
		await page.until(`${tileOf("left")}?.querySelector(".card-answer") === null`, "the first card answered");
		expect(await page.evaluate<boolean>(`window.secondClick`)).toBe(true);
		await Bun.sleep(SETTLE);
		expect(await typed("right")).toBe("");
		await page.clickAt(at);
		await buttonsGo("right");
		expect([await typed("left"), await typed("right")]).toEqual(["1", "1"]);
	});

	test("a question not read for certain, or of another agent, has no buttons and still says it needs you", async () => {
		await ask("claude", "claude-trust", "permission");
		await ask("other", "claude-permission", "permission");
		await page.until(`${tileOf("other")}?.querySelector(".screen-tile-status").textContent === "Needs you: approval"`, "the other agent needs you");
		await Bun.sleep(SETTLE);
		for (const worker of ["claude", "other"] as const) {
			expect(await words(worker)).toBe("Needs you: approval");
			expect(await buttons(worker)).toEqual([]);
			expect(await page.evaluate<boolean>(`[...${tileOf(worker)}.querySelectorAll("button")].some(button => button.textContent === "Open")`)).toBe(true);
		}
		await goOn("claude");
		await goOn("other");
	});

	test("a phone that lends columns changes the card's screen to that width, and the buttons stay", async () => {
		await ask("claude", "claude-permission", "permission");
		await buttonsShow("claude", 4);
		await page.evaluate(`${ENGINE}.widenTerminal(${JSON.stringify(ids.claude)}, 120)`);
		// A line wider than before, on the first row, with the cursor put back.
		await print("claude", `\x1b7\x1b[1;1H${"w".repeat(110)}\x1b8`);
		await page.until(`${rowsOfTile("claude")}.some(row => row.startsWith(${JSON.stringify("w".repeat(110))}))`, "the line whole on one row");
		await buttonsShow("claude", 4);
		await press("claude", "4");
		await buttonsGo("claude");
		expect(await typed("claude")).toBe("14");
	});

	test("the page stays the window's height with questions showing", async () => {
		await ask("claude", "claude-permission", "permission");
		await ask("codex", "codex-permission", "permission");
		await buttonsShow("claude", 4);
		await buttonsShow("codex", 3);
		expect(await page.evaluate<number[]>(`[document.documentElement.scrollHeight, innerHeight]`)).toEqual([800, 800]);
	});
});
