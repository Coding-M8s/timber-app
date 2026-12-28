import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { SuggestedIssue } from "../src/shared/issue-search";

/**
 * Assigning and reassigning on the issues board (issue 633), drawn over the
 * mock engine as the window draws it: the List's assignee menu, a card's
 * Assign to me, and the details panel's Assignee chip. The menu's keys and
 * focus are in tests/issue-assign-browser.test.ts.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
async function boardOn(view: "list" | "board" = "list") {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	store.pickBoardView(TIMBER, view);
	await store.pickBoardList(TIMBER, "open");
	await settle();
	return { store, engine };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const toasts = (store: ReturnType<typeof createAppStore>) => store.getState().toasts.map(toast => toast.text);
const issue42 = { tracker: "github" as const, key: "42" };
const me = { assignee: "me", name: "Me", current: false, me: true };
const jo = { assignee: "jo-park", name: "jo-park", current: false, me: false };

describe("the assign controls on the board", () => {
	test("each List row's assignee opens the Assign to menu; a card nobody has offers Assign to me with its command", async () => {
		const { store } = await boardOn("list");
		const list = render(store);
		expect(list).toMatch(/class="issue-row-assignee" aria-haspopup="menu" aria-expanded="false" aria-label="Assignee of #44: jo-park. Change it"/);
		expect(list).toMatch(/aria-label="Assignee of #42: Unassigned. Change it"/);
		store.pickBoardView(TIMBER, "board");
		const board = render(store);
		expect(board).toContain('class="issue-card-assign-me" title="Runs timber __app-issue-update --tracker=github --assignee=me -- 42"');
		// A card someone has shows them, as before.
		expect(board).toMatch(/<span class="issue-card-assignee"><span class="issue-assignee" title="jo-park">/);
	});

	test("a GitHub issue of another repository cannot be assigned here: its assignee is text, and no Assign to me", async () => {
		const { store, engine } = await boardOn("board");
		const theirs: SuggestedIssue = {
			tracker: "github", key: "42", url: "https://github.com/other/timber/issues/42", title: "Theirs", status: { name: "Open", category: "open" }, assignee: null,
			worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
		};
		engine.setIssueList({ ok: true, outcome: "found", truncated: false, sprint: null, issues: [theirs] }, "open");
		await store.refreshBoard(TIMBER);
		await settle();
		const markup = render(store);
		expect(markup).not.toContain("issue-card-assign-me");
		store.pickBoardView(TIMBER, "list");
		expect(render(store)).not.toContain('aria-haspopup="menu" aria-expanded="false" aria-label="Assignee of');
	});

	test("the panel's Assignee chip opens the same menu", async () => {
		const { store } = await boardOn("list");
		await store.openIssueDetails(TIMBER, { ...issue42, url: "https://github.com/example/timber/issues/42", title: "Show the linked issue in the header" });
		const panel = /<aside id="issue-details"[\s\S]*?<\/aside>/.exec(render(store))![0];
		expect(panel).toMatch(/<span class="visually-hidden">Assignee: <\/span><span class="session-menu-anchor assignee-menu-anchor"><button type="button" class="issue-details-assignee" aria-haspopup="menu"/);
	});
});

describe("assigning through the store", () => {
	test("assigns once, says so, and reads the board and the panel again, which show who has it", async () => {
		const { store, engine } = await boardOn("list");
		await store.openIssueDetails(TIMBER, { ...issue42, url: "https://github.com/example/timber/issues/42", title: "Show the linked issue in the header" });
		const detailsBefore = engine.issueDetailsReads().length;
		const listsBefore = engine.issueListReads().length;
		const first = store.assignIssue(TIMBER, issue42, jo);
		// One assignment of an issue at a time: the second is not sent.
		await store.assignIssue(TIMBER, issue42, jo);
		expect(render(store)).toContain("Assignee of #42: Unassigned. Assigning");
		await first;
		await settle();
		expect(engine.botCalls().filter(call => call.method === "updateIssue").map(call => call.args)).toEqual([["42", { tracker: "github", assignee: "jo-park" }]]);
		expect(toasts(store)).toContain("Assigned #42 to jo-park in GitHub.");
		expect(engine.issueListReads().length).toBeGreaterThan(listsBefore);
		expect(engine.issueDetailsReads().length).toBe(detailsBefore + 1);
		const markup = render(store);
		expect(markup).toContain("Assignee of #42: jo-park. Change it");
		expect(markup).not.toContain("Assigning");
	});

	test("Assign to me, then Unassigned, each says so", async () => {
		const { store } = await boardOn("board");
		await store.assignIssue(TIMBER, issue42, me);
		expect(toasts(store)).toContain("Assigned #42 to you in GitHub.");
		const cards = render(store);
		expect(cards).not.toContain("--assignee=me -- 42");
		expect(cards).toContain('<span class="issue-card-assignee"><span class="issue-assignee" title="octo-sam">');
		await store.assignIssue(TIMBER, issue42, { assignee: "none", name: "Unassigned", current: false, me: false });
		expect(toasts(store)).toContain("Unassigned #42 in GitHub.");
	});

	test("the people are read once per tracker when a menu asks, and again on Refresh", async () => {
		const { store, engine } = await boardOn("list");
		await store.readIssuePeople(TIMBER, "github");
		await store.readIssuePeople(TIMBER, "github");
		expect(engine.issuePeopleReads()).toHaveLength(1);
		await store.refreshBoard(TIMBER);
		await settle();
		expect(engine.issuePeopleReads()).toHaveLength(2);
	});

	test("a Timber without people or --assignee offers Assign to me and Unassigned, and says what assigning needs", async () => {
		const { store, engine } = await boardOn("list");
		engine.setPeopleOption(false);
		await store.readIssuePeople(TIMBER, "github");
		expect(store.getState().issueBoards[TIMBER]?.people.github).toMatchObject({ ok: false, unsupported: true });
		await store.assignIssue(TIMBER, issue42, me);
		expect(toasts(store)).toContain("This Timber cannot assign issues. A Timber built from its main branch can. Nothing was changed.");
		expect(store.getState().toasts.at(-1)?.problem).toBe(true);
	});
});
