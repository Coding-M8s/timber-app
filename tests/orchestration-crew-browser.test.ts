import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * Answering a question of `timber crew ask` on its card of the Orchestration board (issue 1235), in a real browser
 * over the mock engine: the question, its choices, the person's own words, and what stays while the card is away.
 */

setDefaultTimeout(60_000);

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const BOARD = ".orchestration-board";
/** Longer than a new or moved button takes no press. */
const SETTLE = ANSWER_NEW_MILLISECONDS + 200;

/** A worktree linked to an issue, and one that is not. */
const WORKERS = { asker: true, loose: false } as const;
type Worker = keyof typeof WORKERS;
const pathOf = (worker: Worker) => `/work/timber-worktrees/${worker}`;
const tileOf = (worker: Worker) => `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-detail")?.textContent.endsWith(${JSON.stringify(worker)}))`;

describe.skipIf(browserPath === null || process.platform === "win32")("answering a crew question on its card", () => {
	let page: BrowserPage;
	const ids = {} as Record<Worker, string>;

	const ask = (worker: Worker, text: string) => page.evaluate(`${ENGINE}.askCrew(${JSON.stringify(ids[worker])}, ${JSON.stringify(text)})`);
	const answers = () => page.evaluate<string[]>(`${ENGINE}.crewAnswers().map(answer => answer.text)`);
	const questionOf = (worker: Worker) => `${tileOf(worker)}?.querySelector(".crew-question")`;
	const shows = (worker: Worker) => page.until(`${questionOf(worker)}`, `a question on ${worker}'s card`);
	const gone = (worker: Worker) => page.until(`!${questionOf(worker)}`, `no question on ${worker}'s card`);
	const field = (worker: Worker) => page.evaluate<string>(`${questionOf(worker)}.querySelector("textarea").value`);
	const groupOf = (worker: Worker) => page.evaluate<string>(`${tileOf(worker)}.closest(".orchestration-group").querySelector(".orchestration-group-title").textContent`);
	/** Click an element of a worker's question once it has kept its place. */
	async function press(worker: Worker, selector: string): Promise<void> {
		await page.evaluate(`${questionOf(worker)}.querySelector(${JSON.stringify(selector)}).setAttribute("data-under-test", "")`);
		await page.middle("[data-under-test]");
		await Bun.sleep(SETTLE);
		const at = await page.middle("[data-under-test]");
		await page.evaluate(`document.querySelector("[data-under-test]").removeAttribute("data-under-test")`);
		await page.clickAt(at);
	}

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 800);
		await page.evaluate(`(async () => {
			const repositories = structuredClone(${STORE}.getState().repositories);
			const timber = repositories.find(repository => repository.path === ${JSON.stringify(REPOSITORY)});
			const template = timber.worktrees.find(worktree => !worktree.primary);
			for (const [index, [branch, linked]] of Object.entries(${JSON.stringify(WORKERS)}).entries()) {
				const path = "/work/timber-worktrees/" + branch;
				timber.worktrees.push({ ...template, id: "/work/timber/.git\\0verified\\0" + path, path, canonicalPath: path, branch, issue: linked ? { kind: "linked", tracker: "github", key: String(index + 100), url: "https://github.com/example/timber/issues/100" } : { kind: "none" } });
			}
			${ENGINE}.setRepositories(repositories);
			await ${STORE}.reloadRepository(${JSON.stringify(REPOSITORY)});
			await ${STORE}.savePreferences({ showOrchestration: true });
		})()`);
		for (const worker of Object.keys(WORKERS) as Worker[]) {
			await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(pathOf(worker))}, cols: 80, rows: 30, agent: "Claude Code" })`);
			ids[worker] = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.path === ${JSON.stringify(pathOf(worker))}).id`);
		}
		await page.evaluate(`${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)})`);
		await page.until(`document.querySelectorAll("${BOARD} .screen-tile").length >= 2`, "the board");
	});

	afterAll(async () => {
		await page?.close();
	});

	test("a question shows on its asker's card, in Needs you, and a choice answers it", async () => {
		await ask("asker", "Which port?\n1. 8080\n2. 3000");
		await shows("asker");
		expect(await page.evaluate<string>(`${tileOf("asker")}.querySelector(".screen-tile-status").textContent`)).toBe("Asks a question");
		expect(await groupOf("asker")).toStartWith("Needs you");
		expect(await page.evaluate<string>(`${questionOf("asker")}.querySelector(".crew-question-text").textContent`)).toBe("Which port?\n1. 8080\n2. 3000");
		expect(await page.evaluate<string[]>(`[...${questionOf("asker")}.querySelectorAll(".card-answer")].map(button => button.textContent)`)).toEqual(["8080", "3000"]);
		await press("asker", ".card-answer");
		await gone("asker");
		expect(await answers()).toEqual(["8080"]);
	});

	test("your own words are kept while the board is away, Shift+Enter breaks the line, and Enter sends", async () => {
		await ask("asker", "What should the flag be called?");
		await shows("asker");
		await page.click(".crew-question textarea");
		await page.type("--dry-run");
		await page.evaluate(`${STORE}.select(${STORE}.getState().terminals.find(session => session.id === ${JSON.stringify(ids.asker)}).worktree)`);
		await page.until(`!document.querySelector("${BOARD}")`, "the board went");
		await page.evaluate(`${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)})`);
		await shows("asker");
		expect(await field("asker")).toBe("--dry-run");
		await page.click(".crew-question textarea");
		await page.press("End");
		await page.press("Enter", "shift");
		expect(await answers()).toEqual(["8080"]);
		// WebKit's Shift+Enter types the line break itself and Chrome's carries no text, so it is put in where it is
		// missing. Not with `type`, which sends a real Enter for it in WebKit.
		await page.evaluate(`document.activeElement.value.endsWith("\\n") || document.execCommand("insertText", false, "\\n")`);
		await page.type("or --preview");
		await page.press("Enter");
		await gone("asker");
		expect(await answers()).toEqual(["8080", "--dry-run\nor --preview"]);
	});

	test("a worktree with no issue has a card while its agent asks", async () => {
		expect(await page.evaluate<boolean>(`!${tileOf("loose")}`)).toBe(true);
		await ask("loose", "Should I push?");
		await shows("loose");
		await page.click(".crew-question textarea");
		await page.type("Not yet.");
		await press("loose", ".crew-question-send");
		await page.until(`!${tileOf("loose")}`, "the card went");
		expect((await answers()).at(-1)).toBe("Not yet.");
	});

	test("a long question scrolls in its own box, and the page stays the window's height", async () => {
		await ask("asker", Array.from({ length: 200 }, (_, line) => `Line ${line}`).join("\n"));
		await shows("asker");
		const [box, content] = await page.evaluate<number[]>(`(text => [text.clientHeight, text.scrollHeight])(${questionOf("asker")}.querySelector(".crew-question-text"))`);
		expect(content!).toBeGreaterThan(box! * 3);
		expect(await page.evaluate<number[]>(`[document.documentElement.scrollHeight, innerHeight]`)).toEqual([800, 800]);
	});

	test("a long report scrolls in its own box, and the page stays the window's height", async () => {
		await page.evaluate(`${STORE}.dispatchIssues({ repository: ${JSON.stringify(REPOSITORY)}, issues: [{ tracker: "github", key: "42", workflow: null, agent: "Claude Code" }] })`);
		await page.until(`(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]?.workers ?? []).some(worker => ${STORE}.getState().terminals.some(session => session.path === worker.worktree && session.kind === "agent"))`, "the worker's agent");
		const report = Array.from({ length: 200 }, (_, line) => `Line ${line}`).join("\n");
		expect(await page.evaluate<boolean>(`(async () => {
			const [worker] = ${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}].workers;
			const session = ${STORE}.getState().terminals.find(one => one.path === worker.worktree && one.kind === "agent");
			return ${ENGINE}.reportCrew(session.id, ${JSON.stringify(report)});
		})()`)).toBe(true);
		await page.until(`document.querySelector(".card-report-text")`, "the report on its card");
		const [box, content] = await page.evaluate<number[]>(`(text => [text.clientHeight, text.scrollHeight])(document.querySelector(".card-report-text"))`);
		expect(content!).toBeGreaterThan(box! * 3);
		expect(await page.evaluate<number[]>(`[document.documentElement.scrollHeight, innerHeight]`)).toEqual([800, 800]);
	});

	test("a follow-up written on the card waits with its reason, scrolls when long, and is typed once the agent is done", async () => {
		const report = (state: string) => page.evaluate(`${ENGINE}.printInto(${JSON.stringify(ids.asker)}, "\\x1b]7501;state=${state}\\x1b\\\\")`);
		const card = `${tileOf("asker")}?.querySelector(".follow-ups")`;
		const long = Array.from({ length: 200 }, (_, line) => `Step ${line}`).join("\n");
		await report("working");
		await page.evaluate(`${card}.querySelector(".follow-up-open").click()`);
		await page.click(".follow-ups textarea");
		await page.type("Fix the check.");
		await page.press("Enter");
		await page.until(`${card}.querySelector(".follow-up")`, "the message on the card");
		expect(await page.evaluate<string>(`${card}.querySelector(".card-question-note").textContent`)).toBe("It is working. The message goes when it is done.");
		const id = await page.evaluate<string>(`${STORE}.getState().followUps[${JSON.stringify(REPOSITORY)}][0].id`);
		await page.evaluate(`${STORE}.changeFollowUp({ repository: ${JSON.stringify(REPOSITORY)}, change: { kind: "edit", id: ${JSON.stringify(id)}, text: ${JSON.stringify(long)} } })`);
		await page.until(`${card}.querySelector(".follow-up-text").textContent.startsWith("Step 0")`, "the long message");
		const [box, content] = await page.evaluate<number[]>(`(text => [text.clientHeight, text.scrollHeight])(${card}.querySelector(".follow-up-text"))`);
		expect(content!).toBeGreaterThan(box! * 3);
		expect(await page.evaluate<number[]>(`[document.documentElement.scrollHeight, innerHeight]`)).toEqual([800, 800]);
		await report("done");
		await page.until(`!${card}.querySelector(".follow-up")`, "the message went");
		expect(await page.evaluate<string[]>(`${ENGINE}.pastedInto(${JSON.stringify(ids.asker)})`)).toEqual([long]);
	});

	test("a session that closes takes its question with it", async () => {
		await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(ids.asker)})`);
		await page.until(`!document.querySelector(".crew-question")`, "no question left");
	});
});
