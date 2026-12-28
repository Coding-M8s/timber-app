import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { describeListFailure } from "../src/mainview/issue-board-format";
import { moveChoices } from "../src/mainview/issue-move-format";
import { createAppStore } from "../src/mainview/store/store";
import { type PhoneIssueBoard, createPhoneIssueBoard } from "../src/phone/issue-board";
import { choiceIssues, filtersSet, shownColumn } from "../src/phone/issue-screen-format";
import { type IssueWrites, createIssueWrites } from "../src/phone/issue-writes";
import { IssueAssignSheet, assignTitle } from "../src/phone/screens/IssueAssignSheet";
import { NewIssueSheet } from "../src/phone/screens/NewIssueSheet";
import { assigneeMenu } from "../src/mainview/issue-assign-format";
import { boardView } from "../src/mainview/store/issue-board";
import { IssueFilters } from "../src/phone/screens/IssueFilters";
import { IssueMoveSheet } from "../src/phone/screens/IssueMoveSheet";
import { IssueRow } from "../src/phone/screens/IssueRow";
import { IssuesScreen } from "../src/phone/screens/IssuesScreen";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { IssueList } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker } from "../src/shared/model";
import { type QuickFilters, noQuickFilters } from "../src/shared/quick-filters";

/** The phone's issues screens (issue 919) as markup, over the mock engine, beside the window's own board where they must say the same. */
const TIMBER = "/work/timber";
const repository = sampleRepositories.find(each => each.path === TIMBER)!;
const ignore = () => undefined;

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
const draw = (issues: PhoneIssueBoard, status: "connected" | "not-connected" = "connected", writes: IssueWrites | null = null) => renderToStaticMarkup(
	<IssuesScreen repository={repository} issues={issues} writes={writes} engine={{}} status={status} onBack={ignore} onStart={ignore} onOpenWorktree={ignore} />,
);
const phoneBoard = (engine = createMockEngine()) => ({ engine, issues: createPhoneIssueBoard(TIMBER, () => engine) });
/** The phone's tabs: each column's name and count. */
const tabsOf = (markup: string) => [...markup.matchAll(/data-column="[^"]*"[^>]*>([^<]*) <span class="issue-count">(\d+)<\/span>/g)].map(match => [match[1], match[2]]);
/** The window's columns: each one's name and count. */
const columnsOf = (markup: string) => [...markup.matchAll(/<span class="board-column-name">([^<]*)<\/span><span class="board-column-count">(\d+)<\/span>/g)].map(match => [match[1], match[2]]);

const issue = (over: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key: "12", url: "https://github.com/example/timber/issues/12", title: "An issue", status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...over,
});

/** The address of an issue the board lists now. */
function urlOf(issues: PhoneIssueBoard, key: string): string {
	const result = boardView(issues.getState().board, issues.getState().list).good?.result;
	return (result?.outcome === "found" ? result.issues.find(each => each.key === key)?.url : undefined) ?? "";
}

describe("making and changing issues (issue 1166)", () => {
	const CONTROLS = ["data-action=\"new-issue\"", "data-action=\"assign\"", "id=\"issue-comment\""];
	const writesOf = ({ engine, issues }: ReturnType<typeof phoneBoard>) => createIssueWrites(TIMBER, issues, () => ({ ...engine, readIssueAttempt: async () => ({ state: "unknown" }) }));

	test("shows nothing of it while the desktop does not allow it, and all three once it does", async () => {
		const board = phoneBoard();
		await board.issues.refresh();
		await board.issues.pickTracker("jira");
		await board.issues.openIssue({ tracker: "jira", key: "TIM-88", url: urlOf(board.issues, "TIM-88"), title: "x" });
		const off = draw(board.issues);
		for (const control of CONTROLS) expect(off).not.toContain(control);
		const on = draw(board.issues, "connected", writesOf(board));
		for (const control of CONTROLS) expect(on).toContain(control);
		// Without the new controls it is the same screen.
		expect(tabsOf(on)).toEqual(tabsOf(off));
		expect(on).toContain("timber __app-issue-update --tracker=jira");
	});

	test("New issue shows its command and where it goes before it runs", async () => {
		const board = phoneBoard();
		await board.issues.refresh();
		await board.issues.pickTracker("jira");
		await board.issues.pickList("assigned");
		const { board: state, list } = board.issues.getState();
		const writes = writesOf(board);
		const sheet = (title: string) => {
			writes.typeIssue({ title });
			return renderToStaticMarkup(<NewIssueSheet repository="timber" tracker="jira" view={boardView(state, list)} draft={writes.getState().issue} writes={writes} connected onClose={ignore} />);
		};
		expect(sheet("")).toContain("The issue needs a title.");
		const markup = sheet("A bug");
		expect(markup).toContain("New Jira issue in timber");
		expect(markup).toContain("timber __app-issue-create");
		expect(markup).toContain("Assigned to you.");
		expect(markup).not.toContain("The issue needs a title.");
	});

	test("Assign to lists the people and nobody, with the one who has it off, or why they could not be read", () => {
		const people = { ok: true, outcome: "found", truncated: false, people: [{ id: "a1", name: "Alex Doe", me: true }, { id: "s1", name: "Sam Okafor", me: false }] } as never;
		const sheet = (menu: ReturnType<typeof assigneeMenu>) => renderToStaticMarkup(<IssueAssignSheet issue={issue({ tracker: "jira", key: "ENG-1", assignee: "Sam Okafor" })} menu={menu} onAssign={async () => null} onRunning={ignore} onClose={ignore} />);
		const markup = sheet(assigneeMenu(people, "Sam Okafor", "jira"));
		for (const name of ["Alex Doe", "Sam Okafor", "Unassigned"]) expect(markup).toContain(name);
		expect(markup.match(/disabled/g)).toHaveLength(1);
		expect(sheet(assigneeMenu({ ok: false, unsupported: false, message: "Jira is offline." }, null, "jira"))).toContain("Jira is offline.");
		const choice = { assignee: "s1", name: "Sam Okafor", current: false, me: false };
		const jira = { tracker: "jira", key: "ENG-1" } as const;
		expect(assignTitle(jira, choice)).toBe("Assign ENG-1 to Sam Okafor");
		expect(assignTitle(jira, { ...choice, me: true })).toBe("Assign ENG-1 to you");
		expect(assignTitle(jira, { ...choice, assignee: "none" })).toBe("Unassign ENG-1");
	});

	test("an issue of another GitHub repository says why it takes neither, in the desktop's words", async () => {
		const board = phoneBoard();
		await board.issues.refresh();
		const view = boardView(board.issues.getState().board, board.issues.getState().list).good!.result;
		if (view.outcome !== "found") throw new Error("no list");
		const elsewhere = { ...view.issues[0]!, url: "https://github.com/other/place/issues/12", key: "12" };
		board.engine.setIssueList({ ...view, ok: true, issues: [elsewhere] } as never);
		await board.issues.refresh();
		await board.issues.openIssue({ tracker: "github", key: "12", url: elsewhere.url, title: elsewhere.title });
		const markup = draw(board.issues, "connected", writesOf(board));
		expect(markup).toContain("data-blocker=\"assign\"");
		expect(markup).not.toContain("data-action=\"assign\"");
	});
});

describe("the phone's columns beside the window's", () => {
	const cases: [string, IssueTracker, IssueList, Partial<QuickFilters>, string | null][] = [
		["GitHub's sprint", "github", "sprint", {}, null],
		["GitHub's open issues with a label", "github", "open", { label: "ui" }, null],
		["a GitHub Project's", "github", "sprint", {}, "example/5"],
		["Jira's sprint", "jira", "sprint", {}, null],
		["Jira's sprint, searched", "jira", "sprint", { text: "login" }, null],
		["Jira's open issues that are blocked", "jira", "open", { blocked: true }, null],
		["Jira's sprint of one person and nobody", "jira", "sprint", { people: ["Alex Doe", null] }, null],
		["my issues in Jira's sprint", "jira", "my-sprint", {}, null],
	];
	test.each(cases)("%s have the same names and counts", async (_name, tracker, list, filters, project) => {
		const quick = { ...noQuickFilters(), ...filters };
		const made = () => {
			const engine = createMockEngine();
			if (project !== null) engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project } });
			return engine;
		};
		const store = createAppStore(made());
		store.start();
		await settle();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		await store.pickBoardTracker(TIMBER, tracker);
		await store.pickBoardList(TIMBER, list);
		await store.setQuickFilters(TIMBER, quick);
		await settle();
		const { issues } = phoneBoard(made());
		await issues.refresh();
		await issues.pickTracker(tracker);
		await issues.pickList(list);
		await issues.setQuick(quick);
		const window = columnsOf(renderToStaticMarkup(<App store={store} />));
		expect(window.length).toBeGreaterThan(0);
		expect(tabsOf(draw(issues))).toEqual(window);
	});
});

describe("the issues screen", () => {
	test("shows one column at a time: the first with issues, then the one chosen", async () => {
		const { issues } = phoneBoard();
		await issues.refresh();
		await issues.pickTracker("jira");
		const keys = (markup: string) => [...markup.matchAll(/data-issue="([^"]+)"/g)].map(match => match[1]);
		expect(keys(draw(issues))).toEqual(["TIM-91", "TIM-8"]);
		const done = /data-column="([^"]*)" aria-selected="[^"]*">Done/.exec(draw(issues))![1]!;
		issues.pickColumn(done);
		expect(keys(draw(issues))).toEqual(["TIM-70"]);
		expect(draw(issues).match(/aria-selected="true"/g)).toHaveLength(1);
	});

	test.each(["sign-in-needed", "offline", "forbidden"] as const)("a tracker that is %s shows the window's words, Timber's own, and the command that signs in", async reason => {
		const { engine, issues } = phoneBoard();
		engine.setIssueList({ ok: true, outcome: "failed", reason, diagnostic: "Timber said this." });
		await issues.refresh();
		const markup = draw(issues);
		const words = describeListFailure(reason, "github");
		expect(markup).toContain(renderToStaticMarkup(<h2>{words.title}</h2>));
		expect(markup).toContain(renderToStaticMarkup(<p>{words.text}</p>));
		expect(markup).toContain("<p>Timber said this.</p>");
		expect(markup.includes('<pre class="commands">')).toBe(words.command !== null);
		expect(tabsOf(markup)).toEqual([]);
	});

	test("says it is reading, or not connected, before anything was read, and that nothing matches a search", async () => {
		const { issues } = phoneBoard();
		expect(draw(issues)).toContain("Reading the issues...");
		expect(draw(issues, "not-connected")).toContain("Not connected to Timber.");
		await issues.refresh();
		await issues.setQuick({ ...noQuickFilters(), text: "no such issue" });
		expect(draw(issues)).toContain('class="issues-quiet"');
	});
});

describe("an issue's words are text only", () => {
	const hostile = `<img src=x onerror="alert(1)"><script>alert(2)</script>`;
	test("in a row, with its labels and person, and an address that is no web link is no link", () => {
		const markup = renderToStaticMarkup(<IssueRow issue={issue({ title: hostile, assignee: hostile, labels: [hostile], url: "javascript:alert(3)" })} showStatus githubRepository="example/timber" onOpen={ignore} />);
		expect(markup).not.toContain("<img");
		expect(markup).not.toContain("<script");
		expect(markup).not.toContain("href=");
		expect(markup).toContain("&lt;script&gt;");
	});

	test("in an open issue's title, description, comments, and blockers", async () => {
		const { engine, issues } = phoneBoard();
		const bad = issue({ key: "41", title: hostile, url: "https://github.com/example/timber/issues/41", blocked: true, blockedBy: [{ key: "9", title: hostile, url: "javascript:alert(3)" }], pullRequests: [{ number: 3, url: "javascript:alert(4)", branch: hostile, fromFork: false, draft: false }] });
		engine.setIssueList({ ok: true, outcome: "found", issues: [bad], truncated: false, sprint: null });
		const sample = await engine.readIssueDetails({ repository: TIMBER, tracker: "github", key: "41" });
		if (!sample.ok || sample.outcome !== "found") throw new Error("no sample details");
		engine.setIssueDetails({ ...sample, details: { ...sample.details, title: hostile, description: `${hostile} [x](javascript:alert(5))`, comments: [{ id: "1", author: hostile, createdAt: null, body: hostile }] } });
		await issues.refresh();
		await issues.openIssue({ tracker: "github", key: "41", url: bad.url, title: bad.title });
		const markup = draw(issues);
		expect(markup).toContain('data-screen="issue"');
		expect(markup).not.toContain("<img");
		expect(markup).not.toContain("<script");
		expect(markup).not.toContain('href="javascript');
		expect(markup.split("&lt;script&gt;").length - 1).toBeGreaterThanOrEqual(5);
	});
});

describe("an open issue", () => {
	const opened = async (over: Partial<SuggestedIssue>) => {
		const { engine, issues } = phoneBoard();
		const one = issue({ key: "44", url: "https://github.com/example/timber/issues/44", ...over });
		engine.setIssueList({ ok: true, outcome: "found", issues: [one], truncated: false, sprint: null });
		await issues.refresh();
		await issues.openIssue({ tracker: "github", key: "44", url: one.url, title: one.title });
		return issues;
	};
	const button = (markup: string, action: string) => new RegExp(`<button[^>]*data-action="${action}"[^>]*>`).exec(markup)?.[0] ?? null;

	test("offers Start work and Move to while connected, and neither while not", async () => {
		const issues = await opened({});
		expect(button(draw(issues), "start-work")).not.toContain("disabled");
		expect(button(draw(issues), "move")).not.toContain("disabled");
		expect(button(draw(issues, "not-connected"), "start-work")).toContain("disabled");
		expect(button(draw(issues, "not-connected"), "move")).toContain("disabled");
	});

	test("a closed one offers no Start work, since that asks first on the desktop", async () => {
		expect(button(draw(await opened({ status: { name: "Closed", category: "closed" } })), "start-work")).toBeNull();
	});

	test("one that left the list says so and offers nothing to do", async () => {
		const { issues } = phoneBoard();
		await issues.refresh();
		await issues.openIssue({ tracker: "github", key: "46", url: "https://github.com/example/timber/issues/460", title: "Gone" });
		const markup = draw(issues);
		expect(markup).toContain("This issue is not in the list shown now.");
		expect(button(markup, "start-work")).toBeNull();
		expect(button(markup, "move")).toBeNull();
	});
});

describe("the sheets", () => {
	test("Filters offers the list's labels and people, marks those chosen, and the tracker only when there are two", () => {
		const issues = [issue({ labels: ["bug"], assignee: "jo" }), issue({ key: "13", labels: ["ui"] })];
		const sheet = (available: IssueTracker[], quick: QuickFilters) => renderToStaticMarkup(
			<IssueFilters quick={quick} issues={issues} tracker="github" trackers={{ ok: true, defaultTracker: "github", available, githubRepository: "example/timber", githubProject: null }} onQuick={ignore} onTracker={ignore} onClose={ignore} />,
		);
		const plain = sheet(["github"], noQuickFilters());
		expect(plain).toContain('<option value="bug">bug</option>');
		expect(plain).not.toContain('id="issue-tracker"');
		expect(plain).not.toContain('data-action="clear"');
		const set = sheet(["github", "jira"], { text: "", label: "ui", blocked: true, people: ["jo"] });
		expect(set).toContain('id="issue-tracker"');
		expect(set).toContain('<option value="ui" selected="">');
		expect(set).toContain('data-action="clear"');
		expect(set.match(/aria-pressed="true"/g)).toHaveLength(1);
	});

	test("Move to offers the window's statuses, one off with its reason", () => {
		const jira = issue({ tracker: "jira", key: "ENG-1", url: "https://example.atlassian.net/browse/ENG-1", status: { name: "In Progress", category: "in-progress" } });
		const statuses = [{ name: "To Do", category: "open" }, { name: "In Progress", category: "in-progress" }, { name: "Done", category: "closed" }] as const;
		const choices = moveChoices(jira, { tracker: "jira", support: { ok: true, support: "forward-only" }, githubProject: null, statuses, allowed: undefined, githubRepository: null });
		const markup = renderToStaticMarkup(<IssueMoveSheet issue={jira} choices={choices} onMove={async () => null} onRunning={ignore} onClose={ignore} />);
		const rows = [...markup.matchAll(/<button[^>]*data-action-row="([^"]+)"([^>]*)>/g)].map(match => [match[1], match[2]!.includes("disabled")]);
		expect(rows).toEqual([["To Do", true], ["Done", false]]);
	});
});

describe("what the screen decides", () => {
	test("the column shown is the one chosen while the board has it, else the first with issues, else the first", () => {
		const column = (id: string, count: number) => ({ id, label: id, category: null, statuses: [], issues: Array.from({ length: count }, () => issue()) }) as Parameters<typeof shownColumn>[0][number];
		const columns = [column("a", 0), column("b", 2), column("c", 1)];
		expect(shownColumn(columns, "c")?.id).toBe("c");
		expect(shownColumn(columns, "gone")?.id).toBe("b");
		expect(shownColumn([column("a", 0)], null)?.id).toBe("a");
		expect(shownColumn([], null)).toBeNull();
	});

	test("the Filters button counts the label, Blocked, and each person, and not the search", () => {
		expect(filtersSet({ text: "x", label: null, blocked: false, people: [] })).toBe(0);
		expect(filtersSet({ text: "", label: "ui", blocked: true, people: ["jo", null] })).toBe(4);
	});

	test("the filters' choices take in the label's own issues once", () => {
		const read = (...issues: SuggestedIssue[]) => ({ result: { ok: true, outcome: "found", issues, truncated: false, sprint: null }, at: 1 }) as const;
		const one = issue();
		const two = issue({ key: "13", url: "https://github.com/example/timber/issues/13" });
		const view = { good: read(one) } as unknown as Parameters<typeof choiceIssues>[0];
		const label = { good: read(one, two) } as unknown as Parameters<typeof choiceIssues>[1];
		expect(choiceIssues(view, label).map(each => each.key)).toEqual(["12", "13"]);
		expect(choiceIssues(view, null).map(each => each.key)).toEqual(["12"]);
	});
});
