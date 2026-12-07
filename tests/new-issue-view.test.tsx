import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";

/**
 * New issue on the issues board (issue 635), drawn over the mock engine as
 * the window draws it: the button, the dialog's fields and the command it
 * shows, and the board reading its lists again once the issue is made.
 * Typing and pressing Create issue are in tests/new-issue-browser.test.ts.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
async function boardOn(list: "open" | "sprint" | "my-sprint" = "open", tracker: "github" | "jira" = "github") {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	if (tracker !== "github") await store.pickBoardTracker(TIMBER, tracker);
	await store.pickBoardList(TIMBER, list);
	await settle();
	return { store, engine };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const dialogOf = (store: ReturnType<typeof createAppStore>) => /<dialog[\s\S]*?<\/dialog>/.exec(render(store))?.[0] ?? "";
const keysOnBoard = (store: ReturnType<typeof createAppStore>) => {
	const board = store.getState().issueBoards[TIMBER]!;
	return Object.values(board.good).flatMap(read => read?.result.outcome === "found" ? read.result.issues.map(issue => issue.key) : []);
};

describe("New issue on the issues board", () => {
	test("the board's title line has New issue for its tracker", async () => {
		const { store } = await boardOn();
		expect(render(store)).toMatch(/<button type="button" class="button primary board-new-issue" title="Create an issue in GitHub">[\s\S]*?New issue<\/button>/);
	});

	test("the dialog offers the board's labels and milestones, and shows the command before it runs", async () => {
		const { store } = await boardOn();
		store.openDialog({ kind: "new-issue", repository: TIMBER, tracker: "github" });
		// The dialog reads the people as it opens, which a page drawn once does not run (see the browser test).
		await store.readIssuePeople(TIMBER, "github");
		const dialog = dialogOf(store);
		expect(dialog).toContain("New GitHub issue in");
		for (const name of ["title", "body", "assignee", "priority", "milestone"]) expect(dialog).toContain(`name="${name}"`);
		expect(dialog).toContain('value="enhancement"');
		expect(dialog).toContain(">v0.3</option>");
		expect(dialog).toContain("timber __app-issue-create --tracker=github --title=&lt;title&gt;");
		expect(dialog).toContain(">octo-sam (you)</option>");
		// A GitHub sprint read from a milestone is set with Milestone.
		expect(dialog).toContain("The sprint is a milestone here: set it with Milestone.");
	});

	test("on the person's issues in a Jira sprint, the new issue is put in the sprint and assigned to them, as the command shows", async () => {
		const { store } = await boardOn("my-sprint", "jira");
		store.openDialog({ kind: "new-issue", repository: TIMBER, tracker: "jira" });
		await store.readIssuePeople(TIMBER, "jira");
		const dialog = dialogOf(store);
		expect(dialog).toContain('<input type="checkbox" name="sprint" checked=""/><span>Put it in TIM Sprint 14</span>');
		expect(dialog).toMatch(/<option value="me" selected="">Alex Doe \(you\)<\/option>/);
		expect(dialog).toContain("timber __app-issue-create --tracker=jira --title=&lt;title&gt; --assignee=me --sprint=current");
	});

	test("an issue made shows on the board's next read", async () => {
		const { store } = await boardOn();
		expect(keysOnBoard(store)).not.toContain("101");
		const made = await store.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "", labels: ["ui"] });
		expect(made).toMatchObject({ outcome: "created", key: "101" });
		await settle();
		expect(keysOnBoard(store)).toContain("101");
	});

	test("a Timber without the command makes nothing, and the board reads nothing again", async () => {
		const { store, engine } = await boardOn();
		engine.setSlackSupport(false);
		const reads = engine.issueListReads().length;
		expect(await store.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "" })).toEqual({ outcome: "unsupported" });
		await settle();
		expect(engine.issueListReads()).toHaveLength(reads);
	});
});
