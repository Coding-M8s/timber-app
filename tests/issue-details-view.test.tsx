import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { SuggestedIssue } from "../src/shared/issue-search";

/**
 * The issues board's details panel (issue 632), drawn over the mock engine
 * as the window draws it. Focus, typing, and layout are in
 * tests/issue-details-browser.test.ts.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
async function boardOn(list: "open" | "sprint" = "open") {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	store.pickBoardView(TIMBER, "list");
	await store.pickBoardList(TIMBER, list);
	await settle();
	return { store, engine };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const panelOf = (markup: string) => /<aside id="issue-details"[\s\S]*?<\/aside>/.exec(markup)?.[0] ?? null;
const target41 = { tracker: "github" as const, key: "41", url: "https://github.com/example/timber/issues/41", title: "Look up GitHub issues by number" };

describe("the details panel in the window", () => {
	test("shows the issue's description, read-only fields, comments, and the command Comment runs", async () => {
		const { store } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		const markup = render(store);
		const panel = panelOf(markup)!;
		expect(panel).toContain('aria-label="Details of #41"');
		expect(panel).toContain("Open in GitHub");
		expect(panel).toContain('<h2 class="issue-details-title" tabindex="-1">Look up GitHub issues by number</h2>');
		expect(panel).toContain("<strong>Create</strong>");
		expect(panel).toContain('<span class="visually-hidden">Status: </span>Open');
		expect(panel).toContain('<span class="label-chip-name">enhancement</span>');
		expect([...panel.matchAll(/<span class="issue-comment-author">([^<]*)<\/span>/g)].map(match => match[1])).toEqual(["jo-park", "octo-sam"]);
		expect(panel).toContain("Comment runs timber __app-issue-update --tracker=github --comment=&lt;comment&gt; -- 41");
		// The row of the issue shown is marked, and its title says the panel is open.
		expect(markup).toContain('<tr class="issue-row shown">');
		expect(markup).toMatch(/aria-expanded="true" aria-controls="issue-details"[^>]*>Look up GitHub issues by number</);
	});

	test("a blocked issue lists its blockers, and one opens in the panel", async () => {
		const { store } = await boardOn();
		await store.openIssueDetails(TIMBER, { ...target41, key: "46", url: "https://github.com/example/timber/issues/46", title: "Show the header's issue on the board" });
		const panel = panelOf(render(store))!;
		expect(panel).toContain('<h3 class="issue-details-subtitle">Blocked</h3>');
		expect(panel).toMatch(/class="issue-details-blocker" title="Show the issue&#x27;s details"><span class="issue-card-key">#42<\/span>/);
		await store.openIssueDetails(TIMBER, { ...target41, key: "42", url: "https://github.com/example/timber/issues/42", title: "Show the linked issue in the header" });
		expect(panelOf(render(store))).toContain('aria-label="Details of #42"');
	});

	test("older comments point to the tracker, and an issue with neither description nor comments says so", async () => {
		const { store, engine } = await boardOn();
		const read = await engine.readIssueDetails({ repository: TIMBER, tracker: "github", key: "41" });
		if (!read.ok || read.outcome !== "found") throw new Error("the sample was not found");
		engine.setIssueDetails({ ...read, details: { ...read.details, moreComments: true } });
		await store.openIssueDetails(TIMBER, target41);
		expect(panelOf(render(store))).toContain("Older comments are not shown. Open the issue in GitHub to read them.");
		engine.setIssueDetails({ ...read, details: { ...read.details, description: null, comments: [] } });
		await store.openIssueDetails(TIMBER, target41);
		const panel = panelOf(render(store))!;
		expect(panel).toContain("No description.");
		expect(panel).toContain("No comments yet.");
	});

	test("a task in the description or a comment cannot be ticked, and its tooltip says where to", async () => {
		const { store, engine } = await boardOn();
		const read = await engine.readIssueDetails({ repository: TIMBER, tracker: "github", key: "41" });
		if (!read.ok || read.outcome !== "found") throw new Error("the sample was not found");
		const comment = { ...read.details.comments[0]!, body: "- [x] commented\n" };
		engine.setIssueDetails({ ...read, details: { ...read.details, description: "- [ ] described\n", comments: [comment] } });
		await store.openIssueDetails(TIMBER, target41);
		const boxes = [...panelOf(render(store))!.matchAll(/<input type="checkbox" class="markdown-checkbox"[^>]*>/g)].map(match => match[0]);
		expect(boxes).toHaveLength(2);
		expect(boxes[0]).toContain('disabled="" readOnly="" aria-label="Not done" title="Not done. An issue&#x27;s tasks are ticked in its tracker."');
		expect(boxes[1]).toContain('disabled="" readOnly="" aria-label="Done" title="Done. An issue&#x27;s tasks are ticked in its tracker."');
	});

	test("Refresh reads the panel again; a failed read keeps the details and says why", async () => {
		const { store, engine } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		const before = engine.issueDetailsReads().length;
		engine.setIssueDetails({ ok: true, outcome: "failed", reason: "offline", diagnostic: "GitHub could not be reached." });
		await store.refreshBoard(TIMBER);
		await settle();
		expect(engine.issueDetailsReads().length).toBe(before + 1);
		const panel = panelOf(render(store))!;
		expect(panel).toContain("GitHub could not be reached.");
		expect(panel).toContain("<strong>Create</strong>");
	});

	test("Comment while one is posting runs nothing more, and a posted comment shows after the read again", async () => {
		const { store, engine } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		const first = store.postIssueComment(TIMBER, "Looks good");
		const second = await store.postIssueComment(TIMBER, "Looks good");
		expect(second).toBe(false);
		expect(await first).toBe(true);
		await settle();
		expect(engine.botCalls().filter(call => call.method === "updateIssue")).toHaveLength(1);
		const panel = panelOf(render(store))!;
		expect(panel).toContain("Comment posted.");
		expect(panel).toContain("<p>Looks good</p>");
		expect(await store.postIssueComment(TIMBER, "   ")).toBe(false);
	});

	test("a Timber without --details says what the panel needs and offers no comment box", async () => {
		const { store, engine } = await boardOn();
		engine.setDetailsOption(false);
		await store.openIssueDetails(TIMBER, target41);
		const panel = panelOf(render(store))!;
		expect(panel).toContain("This Timber has no timber __app-issue --details. An issue&#x27;s details need a Timber built from its main branch.");
		expect(panel).not.toContain("issue-comment-box");
		store.closeIssueDetails(TIMBER);
		expect(panelOf(render(store))).toBeNull();
	});

	test("a GitHub issue of another repository on the board opens in the browser, and is never taken for this repository's issue of the same number", async () => {
		const { store, engine } = await boardOn();
		const listed = (url: string, title: string): SuggestedIssue => ({
			tracker: "github", key: "41", url, title, status: { name: "Open", category: "open" }, assignee: null,
			worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
		});
		engine.setIssueList({ ok: true, outcome: "found", truncated: false, sprint: null, issues: [listed(target41.url, "Ours"), listed("https://github.com/other/timber/issues/41", "Theirs")] }, "open");
		await store.refreshBoard(TIMBER);
		await settle();
		await store.openIssueDetails(TIMBER, target41);
		const markup = render(store);
		expect(markup).toMatch(/aria-expanded="true" aria-controls="issue-details"[^>]*>Ours</);
		expect(markup).toMatch(/title="Open the issue in the browser: its details are read for this repository&#x27;s issues only">Theirs</);
		expect([...markup.matchAll(/<tr class="issue-row shown">/g)]).toHaveLength(1);
	});
});
