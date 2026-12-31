/*
 * One Issues for every repository (issue 1655): what the dashboard reads and
 * how many at a time, what a card and the row say, opening an issue from a
 * card, and the way back from a worktree.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { titleBarNames } from "../src/mainview/components/TitleBar";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { allIssues, dashboardStatus, describeMore, opensHere, repositoryIssues, totalIssues, worktreeAgentMark } from "../src/mainview/issues-dashboard";
import { coverOf, onScreen } from "../src/mainview/on-screen";
import { DASHBOARD_AT_ONCE } from "../src/mainview/store/issue-board-session";
import { emptyBoard } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import type { Repository } from "../src/shared/model";
import { manualClock } from "./support/clock";

const [timber, api] = sampleRepositories as [Repository, Repository];
const another = (name: string): Repository => {
	const path = `/work/${name}`;
	return { ...api, path, name, worktrees: [{ ...api.worktrees[0]!, id: `${path}/.git`, path }] };
};
const docs = another("docs-site");
const many = [timber, api, docs, another("one"), another("two"), another("three"), another("four")];
const [TIMBER, API, DOCS] = [timber.path, api.path, docs.path];

const settle = async () => {
	for (let round = 0; round < 40; round++) await Bun.sleep(0);
};

async function started(repositories: Repository[] = [timber, api, docs], engine = createMockEngine(repositories)) {
	engine.setGithubRemote(DOCS, false);
	engine.setTimberConfig(DOCS, { default_tracker: "none" });
	const store = createAppStore(engine, manualClock().schedule);
	store.start();
	await settle();
	return { engine, store };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const cardOf = (store: ReturnType<typeof createAppStore>, path: string) => allIssues(store.getState()).find(card => card.path === path)!;
const openReads = (engine: ReturnType<typeof createMockEngine>) => engine.issueListReads().filter(read => read.list === "open").map(read => read.repository);

describe("what the Issues dashboard reads", () => {
	test("nothing until it opens, then each repository's open issues, and again only on opening or Refresh", async () => {
		const { store, engine } = await started();
		expect(engine.issueListReads()).toEqual([]);
		expect(render(store)).not.toContain('class="global-count"');

		store.openBoard(null);
		await settle();
		// docs-site has no tracker, so it has nothing to list.
		expect(openReads(engine).sort()).toEqual([API, TIMBER].sort());
		await settle();
		expect(openReads(engine)).toHaveLength(2);

		store.readIssues();
		await settle();
		expect(openReads(engine)).toHaveLength(4);
	});

	test("only a few repositories at a time, however often it is opened", async () => {
		const engine = createMockEngine(many);
		const list = engine.listIssues.bind(engine);
		const running = new Set<string>();
		let most = 0;
		engine.listIssues = async request => {
			running.add(request.repository);
			most = Math.max(most, running.size);
			await Bun.sleep(5);
			try {
				return await list(request);
			} finally {
				running.delete(request.repository);
			}
		};
		const { store } = await started(many, engine);
		engine.setGithubRemote(DOCS, true);
		store.openBoard(null);
		store.openBoard(null);
		store.readIssues();
		while (allIssues(store.getState()).some(card => card.reading)) await Bun.sleep(5);
		expect(most).toBe(DASHBOARD_AT_ONCE);
		expect(allIssues(store.getState()).every(card => card.count !== null)).toBe(true);
	});

	test("what was read before shows at once while it is read again", async () => {
		const { store, engine } = await started();
		store.openBoard(null);
		await settle();
		const before = cardOf(store, TIMBER);
		engine.setIssueListDelay(20);
		store.readIssues();
		const during = cardOf(store, TIMBER);
		expect(during.reading).toBe(true);
		expect(during.issues).toEqual(before.issues);
		await Bun.sleep(60);
		expect(cardOf(store, TIMBER).reading).toBe(false);
	});

	test("a read that fails shows on its repository's card, and the others load", async () => {
		const engine = createMockEngine([timber, api]);
		const list = engine.listIssues.bind(engine);
		engine.listIssues = request => request.repository === TIMBER ? Promise.reject(new Error("broken")) : list(request);
		const { store } = await started([timber, api], engine);
		store.openBoard(null);
		await settle();
		expect(cardOf(store, TIMBER)).toMatchObject({ reading: false, count: null, complete: false });
		expect(cardOf(store, TIMBER).quiet?.detail).toContain("broken");
		expect(cardOf(store, API).issues.length).toBeGreaterThan(0);
		expect(render(store)).toContain("broken");
	});

	test("a failed read keeps the issues read before, says so, and no longer counts them as all", async () => {
		const { store, engine } = await started();
		store.openBoard(null);
		await settle();
		const before = cardOf(store, TIMBER).count!;
		engine.setIssueList({ ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." }, "open");
		store.readIssues();
		await settle();
		const card = cardOf(store, TIMBER);
		expect(card).toMatchObject({ count: before, complete: false, quiet: null });
		expect(card.failed?.title).toBe("No network.");
		expect(totalIssues(allIssues(store.getState()))?.complete).toBe(false);
	});

	test("a repository with no tracker says so, with a way to its Issue tracking settings, and is not counted as missing", async () => {
		const { store } = await started();
		store.openBoard(null);
		await settle();
		expect(cardOf(store, DOCS)).toMatchObject({ untracked: true, complete: true, count: null });
		expect(cardOf(store, DOCS).quiet).toMatchObject({ title: "No issue tracker is set up", settings: true });
		expect(render(store)).toContain(">Open Issue tracking settings</button>");
		expect(totalIssues(allIssues(store.getState()))?.complete).toBe(true);
	});
});

describe("when the dashboard reads more", () => {
	test("with a GitHub Project it reads the sprint too, whose Statuses put what is in progress first", async () => {
		const engine = createMockEngine([timber, api, docs]);
		engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project: "example/5" } });
		const { store } = await started([timber, api, docs], engine);
		store.openBoard(null);
		await settle();
		// The open list itself carries no Project Status, as Timber's does not.
		expect(cardOf(store, TIMBER).issues.slice(0, 2).map(one => [one.issue.key, one.status.name, one.status.look])).toEqual([["41", "In progress", "in-progress"], ["44", "In review", "review"]]);
	});

	/** The dashboard's sprint read is held while timber's board opens, then answered. */
	async function openedDuringSprintRead(engine: ReturnType<typeof createMockEngine>) {
		engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project: "example/5" } });
		const held = Promise.withResolvers<void>();
		const list = engine.listIssues.bind(engine);
		engine.listIssues = async request => {
			if (request.repository === TIMBER && request.list === "sprint") await held.promise;
			return list(request);
		};
		const moves = engine.readMoveSupport!.bind(engine);
		const asked: string[] = [];
		engine.readMoveSupport = async (...args) => {
			asked.push(args[0]);
			return moves(...args);
		};
		const { store } = await started([timber, api, docs], engine);
		store.openBoard(null);
		await settle();
		store.openBoard(TIMBER);
		await settle();
		held.resolve();
		await settle();
		return { board: () => store.getState().issueBoards[TIMBER]!, asked };
	}

	test("a board opened while the dashboard reads its sprint reads what moving a card needs", async () => {
		const { board, asked } = await openedDuringSprintRead(createMockEngine([timber, api, docs]));
		expect(board().reading).toEqual([]);
		expect(asked).toContain(TIMBER);
	});

	test("a board opened while the dashboard reads a sprint that is not set up goes on to the list it shows instead", async () => {
		const engine = createMockEngine([timber, api, docs]);
		engine.setIssueList({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No iteration field." }, "sprint");
		const { board } = await openedDuringSprintRead(engine);
		expect(board().reading).toEqual([]);
		expect(board().good["github assigned"]).toBeDefined();
	});

	test("Issue tracking settings saved while it shows read the repository saved, or for machine defaults every one", async () => {
		const { store, engine } = await started();
		store.openBoard(null);
		await settle();
		const save = async (scope: "repository" | "machine") => {
			const repository = scope === "repository" ? API : null;
			const read = await store.readTimberSettings({ scope, repository });
			if (read.outcome !== "read") throw new Error("not read");
			const before = openReads(engine).length;
			expect(await store.saveTimberSettings({ scope, repository, revision: read.settings.revision, values: read.settings.values, editTracked: false })).toMatchObject({ outcome: "saved" });
			await settle();
			return openReads(engine).slice(before).sort();
		};
		expect(await save("repository")).toEqual([API]);
		expect(await save("machine")).toEqual([API, TIMBER].sort());
	});

	test("the dashboard goes with the last repository", async () => {
		const { store } = await started([api]);
		store.openBoard(null);
		await settle();
		await store.removeRepository(API);
		await settle();
		expect(onScreen(store.getState()).kind).not.toBe("board");
		expect(render(store)).not.toContain("issues-row-icon");
	});
});

describe("what a card and the row say", () => {
	const issue = (key: string, projectStatus: string | null) => ({
		tracker: "github" as const, key, url: `https://github.com/example/timber/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" as const }, assignee: null,
		worktree: null, pullRequests: null, assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus, milestone: null, generatedBranch: null,
	});
	const read = (issues: ReturnType<typeof issue>[], truncated = false) => {
		const result = { ok: true as const, outcome: "found" as const, issues, truncated, sprint: null };
		const board = emptyBoard();
		return {
			...board,
			trackers: { ok: true as const, defaultTracker: "github" as const, available: ["github" as const], githubRepository: "example/timber", githubProject: "example/1" },
			foundStatuses: [{ name: "Todo", category: "open" as const }, { name: "In progress", category: "in-progress" as const }, { name: "In review", category: "in-progress" as const }],
			latest: { "github open": { result, at: 1 } }, good: { "github open": { result, at: 1 } },
		};
	};

	test("those in progress come first, by the Project's status, then those in review", () => {
		const board = read([issue("1", "Todo"), issue("2", "In review"), issue("3", "In progress")]);
		// The very same answer object is the latest and the last good one, as after a read that worked.
		board.latest["github open"] = board.good["github open"];
		expect(repositoryIssues(board, { path: TIMBER, name: "timber" }, null).issues.map(one => [one.issue.key, one.status.look])).toEqual([["3", "in-progress"], ["2", "review"], ["1", "open"]]);
		expect(dashboardStatus(issue("4", null), null)).toEqual({ name: "Open", look: "open" });
	});

	test("a list that was cut off is not all of them", () => {
		const board = read([issue("1", null)], true);
		board.latest["github open"] = board.good["github open"];
		expect(repositoryIssues(board, { path: TIMBER, name: "timber" }, null)).toMatchObject({ count: 1, complete: false });
		expect(totalIssues([{ count: 3, complete: true }, { count: 50, complete: false }])).toEqual({ count: 53, complete: false });
		expect(totalIssues([{ count: null, complete: false }])).toBeNull();
		expect(describeMore(4, 50, false)).toBe("46+ more");
		expect(describeMore(4, 5, true)).toBe("1 more");
		expect(describeMore(3, 3, true)).toBeNull();
		expect(describeMore(3, 3, false)).toBe("More on the board");
	});

	test("a failed read is said after one that found none, and a list cut off stays cut off after one", () => {
		const offline = { result: { ok: true as const, outcome: "failed" as const, reason: "offline" as const, diagnostic: "No network." }, at: 2 };
		const none = repositoryIssues({ ...read([]), latest: { "github open": offline } }, { path: TIMBER, name: "timber" }, null);
		expect(none).toMatchObject({ count: 0, complete: false, quiet: { title: "No open issues" } });
		expect(none.failed?.title).toBe("No network.");
		const cut = repositoryIssues({ ...read([issue("1", null)], true), latest: { "github open": offline } }, { path: TIMBER, name: "timber" }, null);
		expect(cut).toMatchObject({ count: 1, complete: false, cut: true });
		expect(describeMore(1, cut.count!, !cut.cut)).toBe("More on the board");
	});

	test("a GitHub issue of another repository is not one whose details are read here", () => {
		const board = read([issue("1", null)]);
		expect(opensHere(board, issue("1", null))).toBe(true);
		expect(opensHere(board, { tracker: "github", url: "https://github.com/elsewhere/other/issues/1" })).toBe(false);
	});

	test("an open list that is not set up is never answered with another list", () => {
		const trackers = { ok: true as const, defaultTracker: "jira" as const, available: ["jira" as const], githubRepository: null, githubProject: null };
		const failed = { result: { ok: true as const, outcome: "failed" as const, reason: "not-configured" as const, diagnostic: "No project." }, at: 1 };
		const card = repositoryIssues({ ...emptyBoard(), trackers, latest: { "jira open": failed } }, { path: TIMBER, name: "timber" }, null);
		expect(card).toMatchObject({ count: null, complete: false, issues: [] });
		expect(card.quiet).toMatchObject({ detail: "No project.", settings: true });
	});

	test("the row counts what was read, and the header says among how many repositories", async () => {
		const { store } = await started();
		store.openBoard(null);
		await settle();
		const total = totalIssues(allIssues(store.getState()))!;
		const markup = render(store);
		expect(markup).toContain(`class="global-count" aria-label="${total.count} open issues">${total.count}</span>`);
		expect(markup).toContain(`${total.count} open in 3 repositories`);
		expect(markup).toContain('aria-label="Open the Issues board of api-server"');
	});

	test("an issue with a worktree shows the mark of its agent", async () => {
		const { store } = await started();
		store.select(timber.worktrees[1]!.id);
		await store.openTerminal({ repository: TIMBER, worktree: timber.worktrees[1]!.path, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		expect(worktreeAgentMark(store.getState(), timber.worktrees[1]!.id)?.words).toContain("Claude Code");
		store.openBoard(null);
		await settle();
		expect(render(store)).toContain('class="issue-agent" role="img" aria-label="Claude Code');
	});
});

describe("opening an issue and going back", () => {
	test("an issue opens on its repository's board with its details, even one the board's list leaves out, and it can be started", async () => {
		const { store } = await started();
		// The board shows the current sprint; the open issue picked below is not in it.
		store.openBoard(TIMBER);
		await settle();
		const sprint = store.getState().issueBoards[TIMBER]!.good["github sprint"]!.result;
		store.openBoard(null);
		await settle();
		const left = cardOf(store, TIMBER).issues.find(one => one.issue.worktree === null && sprint.outcome === "found" && !sprint.issues.some(other => other.url === one.issue.url))!.issue;
		store.openIssue(TIMBER, { tracker: left.tracker, key: left.key, url: left.url, title: left.title });
		expect(onScreen(store.getState())).toEqual({ kind: "board", repository: TIMBER });
		await settle();
		expect(store.getState().issueBoards[TIMBER]!.details?.target.url).toBe(left.url);
		expect(store.getState().issueBoards[TIMBER]!.details?.found).not.toBeNull();
		expect(render(store)).toContain("issue-card-start-work");
	});

	test("a write to an issue the board's list leaves out reads the open issues again, so its details show it", async () => {
		const { store } = await started();
		store.openBoard(TIMBER);
		await settle();
		store.openBoard(null);
		await settle();
		const board = () => store.getState().issueBoards[TIMBER]!;
		const listed = (list: "sprint" | "open") => {
			const result = board().good[`github ${list}`]!.result;
			return result.outcome === "found" ? result.issues : [];
		};
		const left = listed("open").find(one => one.assignee === null && !listed("sprint").some(other => other.url === one.url))!;
		store.openIssue(TIMBER, { tracker: left.tracker, key: left.key, url: left.url, title: left.title });
		await settle();
		await store.assignIssue(TIMBER, { tracker: left.tracker, key: left.key }, { assignee: "jo-park", name: "jo-park", current: false, me: false });
		await settle();
		expect(listed("open").find(one => one.url === left.url)?.assignee).toContain("jo-park");
	});

	test("the title bar and notifications know the dashboard and the board", async () => {
		const { store } = await started();
		store.openBoard(null);
		expect([titleBarNames(store.getState()).repository?.name, titleBarNames(store.getState()).branch]).toEqual(["Issues", null]);
		expect(coverOf(onScreen(store.getState()))).toEqual({ kind: "board", repository: null });
		store.openBoard(TIMBER);
		expect([titleBarNames(store.getState()).repository?.name, titleBarNames(store.getState()).branch]).toEqual(["Issues", "timber"]);
	});

	test("a worktree opened from Issues has a way back, with Orchestration off too", async () => {
		const { store } = await started();
		store.openBoard(TIMBER);
		store.select(timber.worktrees[1]!.id);
		expect(store.getState().viewReturn).toEqual({ view: "issues", repository: TIMBER });
		expect(render(store)).toContain(">Back to Issues</button>");
		store.returnToView();
		expect(onScreen(store.getState())).toEqual({ kind: "board", repository: TIMBER });
		expect(store.getState().viewReturn).toBeNull();
	});
});
