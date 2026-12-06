import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { FORWARD_ONLY_MESSAGE, UNSUPPORTED_MOVES_MESSAGE } from "../src/shared/issue-moves";
import type { SuggestedIssue } from "../src/shared/issue-search";

/**
 * Moving an issue on the board (issue 631), through the store and the mock
 * engine: getting ready reads once, a move shows the card in its new place
 * while it runs, the board reads again after any outcome, and a failure puts
 * the card back with Timber's reason.
 */

const TIMBER = "/work/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function jiraSprint(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	store.pickBoardView(TIMBER, "board");
	await settle();
	await store.pickBoardTracker(TIMBER, "jira");
	await store.pickBoardList(TIMBER, "sprint");
	await settle();
	return { store, engine };
}

const board = (store: ReturnType<typeof createAppStore>) => store.getState().issueBoards[TIMBER]!;
const listedIssue = (store: ReturnType<typeof createAppStore>, key: string): SuggestedIssue => {
	const view = board(store);
	const read = Object.values(view.good).find(one => one.result.outcome === "found" && one.result.issues.some(issue => issue.key === key));
	if (read?.result.outcome !== "found") throw new Error(`${key} is not on the board`);
	return read.result.issues.find(issue => issue.key === key)!;
};
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
/** The Board's column names, in order, from the markup. */
const columnNames = (markup: string) => [...markup.matchAll(/<span class="board-column-name">([^<]*)<\/span>/g)].map(match => match[1]);
/** The keys of a Board column's cards, from the markup. */
const columnKeys = (markup: string, name: string) => {
	const start = markup.indexOf(`<span class="board-column-name">${name}</span>`);
	const end = markup.indexOf("</section>", start);
	return [...markup.slice(start, end).matchAll(/<span class="issue-card-key">([A-Z0-9#-]+)<\/span>/g)].map(match => match[1]);
};

describe("getting ready to move", () => {
	test("as soon as a list shows, the board reads which moves Timber makes and the board's statuses, so a card dragged at once can drop", async () => {
		const { store, engine } = await jiraSprint();
		expect(engine.moveSupportReads()).toHaveLength(1);
		expect(board(store).moveSupport).toEqual({ ok: true, support: "any-direction" });
		// Where the first issue listed can move names the statuses no issue is in, such as Done here.
		expect(engine.issueStatusReads()).toHaveLength(1);
		expect(board(store).trackerStatuses.jira?.ordered).toBe(true);
		expect(columnNames(render(store))).toEqual(["To Do", "Selected for Dev", "In Progress", "In Review", "Done", "Won&#x27;t Do"]);
	});

	test("the columns stay as they were after a move and the read after it", async () => {
		const { store } = await jiraSprint();
		const before = columnNames(render(store));
		expect(await store.moveIssue(TIMBER, listedIssue(store, "TIM-88"), { name: "Done", category: "closed" })).toBe(true);
		expect(columnNames(render(store))).toEqual(before);
		expect(columnKeys(render(store), "In Review")).toEqual([]);
	});

	test("reads which moves Timber makes once for the run, and where a Jira issue can move once until the board is read again", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		await store.prepareMove(TIMBER, issue);
		expect(engine.moveSupportReads()).toHaveLength(1);
		expect(engine.issueStatusReads().filter(read => read.key === "TIM-88")).toHaveLength(1);
		expect(board(store).moveSupport).toEqual({ ok: true, support: "any-direction" });
		await store.refreshBoard(TIMBER);
		await store.prepareMove(TIMBER, issue);
		expect(engine.moveSupportReads()).toHaveLength(1);
		expect(engine.issueStatusReads().filter(read => read.key === "TIM-88")).toHaveLength(2);
	});
});

describe("which moves Timber makes", () => {
	test("is read again on Refresh unless it moves both ways, so a newer Timber is noticed without a restart", async () => {
		const engine = createMockEngine();
		engine.setMoveSupport("forward-only");
		const { store } = await jiraSprint(engine);
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		expect(board(store).moveSupport).toEqual({ ok: true, support: "forward-only" });
		engine.setMoveSupport("any-direction");
		await store.refreshBoard(TIMBER);
		await store.prepareMove(TIMBER, issue);
		expect(board(store).moveSupport).toEqual({ ok: true, support: "any-direction" });
		await store.refreshBoard(TIMBER);
		await store.prepareMove(TIMBER, issue);
		expect(engine.moveSupportReads()).toHaveLength(2);
	});
});

describe("a move", () => {
	test("two quick moves both land: the second's read waits for the first's, so it never shows the issue as it was", async () => {
		const { store, engine } = await jiraSprint();
		const first = listedIssue(store, "TIM-88");
		const second = listedIssue(store, "TIM-80");
		await store.prepareMove(TIMBER, first);
		await store.prepareMove(TIMBER, second);
		engine.setIssueListDelay(40);
		engine.setMoveDelay(10);
		const one = store.moveIssue(TIMBER, first, { name: "Done", category: "closed" });
		await Bun.sleep(25);
		const two = store.moveIssue(TIMBER, second, { name: "Done", category: "closed" });
		// Once the second says it moved, its card is in Done: never back in its old column under "Moved".
		expect(await two).toBe(true);
		expect(columnKeys(render(store), "Done")).toContain("TIM-80");
		expect(await one).toBe(true);
		expect(listedIssue(store, "TIM-88").status.name).toBe("Done");
		expect(listedIssue(store, "TIM-80").status.name).toBe("Done");
		expect(columnKeys(render(store), "Done")).toEqual(expect.arrayContaining(["TIM-88", "TIM-80"]));
	});

	test("runs the command shown, shows the card in its new column while it runs, reads the board again, and says it moved", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		expect(columnKeys(render(store), "In Review")).toContain("TIM-88");
		// Long enough that the move is still running when settle() returns on a slow runner.
		engine.setMoveDelay(500);
		const reads = engine.issueListReads().length;
		const moving = store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" });
		await settle();
		const during = render(store);
		expect(columnKeys(during, "Done")).toContain("TIM-88");
		expect(during).toContain('aria-busy="true"');
		expect(await moving).toBe(true);
		expect(engine.issueMoves()).toEqual([{ repository: TIMBER, key: "TIM-88", update: { tracker: "jira", status: "Done", anyDirection: true } }]);
		expect(engine.issueListReads().length).toBeGreaterThan(reads);
		const after = render(store);
		expect(columnKeys(after, "Done")).toContain("TIM-88");
		expect(columnKeys(after, "In Review")).not.toContain("TIM-88");
		expect(board(store).moving).toEqual({});
		expect(board(store).moveNote).toEqual({ text: "Moved TIM-88 to Done.", failed: false });
		expect(after).toContain('role="status">Moved TIM-88 to Done.</p>');
	});

	test("a failure puts the card back, says Timber's reason, and the board is still read again", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		engine.setMoveResult({ outcome: "failed", reason: "offline", message: "timber __app-issue-update failed: Could not reach Jira.", detail: null });
		const reads = engine.issueListReads().length;
		expect(await store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" })).toBe(false);
		expect(engine.issueListReads().length).toBeGreaterThan(reads);
		const markup = render(store);
		expect(columnKeys(markup, "In Review")).toContain("TIM-88");
		expect(columnKeys(markup, "Done")).not.toContain("TIM-88");
		expect(markup).toContain('role="alert">TIM-88 was not moved to Done. timber __app-issue-update failed: Could not reach Jira.</p>');
	});

	test("with a Timber that moves only forward, a move sends no --any-direction, and a backward one says why", async () => {
		const engine = createMockEngine();
		engine.setMoveSupport("forward-only");
		const { store } = await jiraSprint(engine);
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		expect(await store.moveIssue(TIMBER, issue, { name: "To Do", category: "open" })).toBe(false);
		expect(engine.issueMoves()[0]!.update).toEqual({ tracker: "jira", status: "To Do", anyDirection: false });
		expect(board(store).moveNote).toEqual({ text: `TIM-88 was not moved to To Do: it is further along already. ${FORWARD_ONLY_MESSAGE}`, failed: true });
	});

	test("a Timber without __app-issue-update moves nothing, and the menu says what it needs", async () => {
		const engine = createMockEngine();
		engine.setMoveSupport("unsupported");
		const { store } = await jiraSprint(engine);
		const issue = listedIssue(store, "TIM-88");
		await store.prepareMove(TIMBER, issue);
		expect(await store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" })).toBe(false);
		expect(engine.issueMoves()).toEqual([]);
		expect(UNSUPPORTED_MOVES_MESSAGE).toContain("Timber 0.3.0 or newer can.");
	});

	test("nothing moves while the board cannot tell which moves Timber makes", async () => {
		const engine = createMockEngine();
		engine.setMoveSupport({ ok: false, message: "Timber stopped." });
		const { store } = await jiraSprint(engine);
		expect(await store.moveIssue(TIMBER, listedIssue(store, "TIM-88"), { name: "Done", category: "closed" })).toBe(false);
		expect(engine.issueMoves()).toEqual([]);
	});

	test("a drop that moves nothing says why in the line about moves, and runs nothing", async () => {
		const { store, engine } = await jiraSprint();
		store.refuseMove(TIMBER, "TIM-88 cannot move to No status.");
		expect(board(store).moveNote).toEqual({ text: "TIM-88 cannot move to No status.", failed: true });
		expect(render(store)).toContain('role="alert">TIM-88 cannot move to No status.</p>');
		expect(engine.issueMoves()).toEqual([]);
	});
});

describe("the Board and List", () => {
	test("each card has a Move to button named with the issue, and each List row's status opens the menu", async () => {
		const { store } = await jiraSprint();
		const cards = render(store);
		expect(cards).toContain('aria-label="Move to: TIM-88, now In Review"');
		expect(cards).toContain('aria-haspopup="menu"');
		store.pickBoardView(TIMBER, "list");
		const rows = render(store);
		expect(rows).toMatch(/<button type="button" class="issue-row-status" aria-label="Move to: TIM-88, now In Review"/);
	});
});
