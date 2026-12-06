import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { UNSUPPORTED_FIELDS_MESSAGE } from "../src/shared/bots";

/**
 * Setting an issue's priority, sprint, milestone, and labels from the
 * issues board's details panel (issue 634), drawn over the mock engine as
 * the window draws it. The menus' keys and focus are those of Assign to,
 * tested in tests/issue-fields-browser.test.ts.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
async function boardOn(list: "open" | "sprint" = "open", tracker: "github" | "jira" = "github") {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	store.pickBoardView(TIMBER, "list");
	if (tracker !== "github") await store.pickBoardTracker(TIMBER, tracker);
	await store.pickBoardList(TIMBER, list);
	await settle();
	return { store, engine };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const panelOf = (store: ReturnType<typeof createAppStore>) => /<aside id="issue-details"[\s\S]*?<\/aside>/.exec(render(store))![0];
const toasts = (store: ReturnType<typeof createAppStore>) => store.getState().toasts.map(toast => toast.text);
const updates = (engine: ReturnType<typeof createMockEngine>) => engine.botCalls().filter(call => call.method === "updateIssue").map(call => call.args);
const issue41 = { tracker: "github" as const, key: "41" };
const target41 = { ...issue41, url: "https://github.com/example/timber/issues/41", title: "Look up GitHub issues by number" };

describe("the field chips of the details panel", () => {
	test("Milestone and the labels open their menus when the board lists the issue; Status stays text, and so does a Priority with nothing to choose", async () => {
		const { store } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		const panel = panelOf(store);
		expect(panel).toContain('<span class="visually-hidden">Status: </span>Open');
		// No GitHub issue on the sample board has a priority, so there is none to offer.
		expect(panel).toContain('<span class="visually-hidden">Priority: </span>No priority</li>');
		expect(panel).toMatch(/<span class="visually-hidden">Milestone: <\/span><span class="session-menu-anchor assignee-menu-anchor"><button type="button" class="issue-details-field" aria-haspopup="menu" aria-expanded="false" aria-label="Milestone: v0.3. Change it"/);
		expect(panel).toMatch(/aria-label="Labels: enhancement, area: issues. Change it"[^>]*>[\s\S]*?<span class="label-chip-name">enhancement<\/span>/);
	});

	test("an issue the board does not list shows its fields as text", async () => {
		const { store } = await boardOn();
		await store.openIssueDetails(TIMBER, { tracker: "github", key: "9", url: "https://github.com/example/timber/issues/9", title: "Not listed" });
		expect(panelOf(store)).not.toContain("issue-details-field");
	});

	test("on a sprint list, Sprint names the sprint the issue is in; a sprint read from a milestone stays text, one from a Project iteration opens its menu", async () => {
		const { store, engine } = await boardOn("sprint");
		await store.openIssueDetails(TIMBER, target41);
		expect(panelOf(store)).toContain('<span class="visually-hidden">Sprint: </span>v0.3</li>');
		const sprint = store.getState().issueBoards[TIMBER]!.good;
		const read = Object.values(sprint).find(each => each.result.outcome === "found" && each.result.sprint !== null)!;
		if (read.result.outcome !== "found") throw new Error("expected the sample sprint");
		engine.setIssueList({ ...read.result, sprint: { name: "Iteration 3", source: "github-iteration" } }, "sprint");
		await store.refreshBoard(TIMBER);
		await settle();
		expect(panelOf(store)).toContain('aria-label="Sprint: Iteration 3. Change it"');
	});
});

describe("priority on the board", () => {
	test("each Jira card shows its priority as bars beside the key, and the List has a Priority column with the name", async () => {
		const { store } = await boardOn("sprint", "jira");
		store.pickBoardView(TIMBER, "board");
		const cards = render(store);
		expect(cards).toMatch(/<span class="issue-priority high" title="High priority"><span class="issue-priority-bars" aria-hidden="true">(<span class="issue-priority-bar on"><\/span>){3}<\/span><span class="visually-hidden">High priority<\/span><\/span><span class="issue-card-key">TIM-91<\/span>/);
		expect(cards).toContain('<span class="issue-priority medium" title="Medium priority">');
		store.pickBoardView(TIMBER, "list");
		const list = render(store);
		expect(list).toContain('<th scope="col">Priority</th>');
		expect(list).toMatch(/<td class="issue-row-priority"><span class="issue-priority medium" title="Medium priority">[\s\S]*?<span class="issue-priority-name">Medium<\/span>/);
	});

	test("a GitHub issue with no priority has no mark", async () => {
		const { store } = await boardOn();
		expect(render(store)).not.toContain('class="issue-priority ');
	});
});

describe("setting fields through the store", () => {
	test("on a Jira sprint, sets the priority the details show, and takes the issue out of the sprint, which the board then lists without it", async () => {
		const { store, engine } = await boardOn("sprint", "jira");
		const target = { tracker: "jira" as const, key: "TIM-90", url: "https://example.atlassian.net/browse/TIM-90", title: "TIM-90" };
		expect(render(store)).toContain(`data-issue-url="${target.url}"`);
		await store.openIssueDetails(TIMBER, target);
		const before = panelOf(store);
		expect(before).toContain('aria-label="Priority: Medium. Change it"');
		expect(before).toMatch(/aria-label="Sprint: [^"]+\. Change it"/);
		await store.changeIssueField(TIMBER, target, { field: "priority", value: "High", name: "High" });
		await settle();
		expect(toasts(store)).toContain("Set TIM-90 to High priority in Jira.");
		expect(panelOf(store)).toContain('aria-label="Priority: High. Change it"');
		await store.changeIssueField(TIMBER, target, { field: "sprint", value: "none", name: "Backlog" });
		await settle();
		expect(toasts(store)).toContain("Took TIM-90 out of the sprint in Jira.");
		expect(render(store)).not.toContain(`data-issue-url="${target.url}"`);
		expect(updates(engine)).toEqual([["TIM-90", { tracker: "jira", priority: "High" }], ["TIM-90", { tracker: "jira", sprint: "none" }]]);
	});

	test("sets the milestone once, says so, and reads the board and the panel again, which show it", async () => {
		const { store, engine } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		const detailsBefore = engine.issueDetailsReads().length;
		const first = store.changeIssueField(TIMBER, issue41, { field: "milestone", value: "4", name: "v0.4" });
		// One change of a field of an issue at a time: the second is not sent, and the chip says it is setting.
		await store.changeIssueField(TIMBER, issue41, { field: "milestone", value: "4", name: "v0.4" });
		expect(panelOf(store)).toContain('aria-label="Milestone: v0.3. Setting"');
		await first;
		await settle();
		expect(updates(engine)).toEqual([["41", { tracker: "github", milestone: "4" }]]);
		expect(toasts(store)).toContain("Set the milestone of #41 to v0.4 in GitHub.");
		expect(engine.issueDetailsReads().length).toBe(detailsBefore + 1);
		expect(panelOf(store)).toContain('aria-label="Milestone: v0.4. Change it"');
	});

	test("adds and takes off a label, which the board then lists", async () => {
		const { store } = await boardOn();
		await store.openIssueDetails(TIMBER, target41);
		await store.changeIssueField(TIMBER, issue41, { field: "labels", value: "ui", name: "ui", add: true });
		await settle();
		expect(toasts(store)).toContain("Added ui to #41 in GitHub.");
		expect(panelOf(store)).toContain('aria-label="Labels: enhancement, area: issues, ui. Change it"');
		await store.changeIssueField(TIMBER, issue41, { field: "labels", value: "enhancement", name: "enhancement", add: false });
		await settle();
		expect(toasts(store)).toContain("Took enhancement off #41 in GitHub.");
		expect(panelOf(store)).toContain('aria-label="Labels: area: issues, ui. Change it"');
	});

	test("a priority the tracker does not have changes nothing, and says so", async () => {
		const { store } = await boardOn();
		await store.changeIssueField(TIMBER, issue41, { field: "priority", value: "P0", name: "P0" });
		expect(toasts(store)).toContain("GitHub has no priority P0 for #41. Nothing was changed.");
		expect(store.getState().toasts.at(-1)?.problem).toBe(true);
	});

	test("a Timber without --priority, --sprint, and --milestone says what it needs", async () => {
		const { store, engine } = await boardOn();
		engine.setMilestoneOption(false);
		await store.changeIssueField(TIMBER, issue41, { field: "sprint", value: "current", name: "Current sprint" });
		expect(toasts(store)).toContain(UNSUPPORTED_FIELDS_MESSAGE);
		expect(store.getState().toasts.at(-1)?.problem).toBe(true);
	});
});
