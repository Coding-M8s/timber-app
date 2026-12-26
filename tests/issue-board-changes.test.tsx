import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { boardKey } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import { noQuickFilters } from "../src/shared/quick-filters";
import type { IssueListRequest } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";

/**
 * A change made while the board reads a list (issue 1282): the answer on
 * its way may hold the issue as it was, so the list is asked once more,
 * however many changes came in meanwhile.
 */

const TIMBER = "/work/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function githubList() {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	store.pickBoardView(TIMBER, "list");
	await store.pickBoardList(TIMBER, "open");
	await settle();
	return { store, engine };
}

async function jiraSprint() {
	const { store, engine } = await githubList();
	await store.pickBoardTracker(TIMBER, "jira");
	await store.pickBoardList(TIMBER, "sprint");
	await settle();
	return { store, engine };
}

/** Holds each list answer as it was when asked, as a tracker that read before a change does, until released. */
function holdLists(engine: ReturnType<typeof createMockEngine>, which: (request: IssueListRequest) => boolean = () => true) {
	const listIssues = engine.listIssues;
	const held: (() => void)[] = [];
	let holding = true;
	engine.listIssues = async request => {
		const answer = structuredClone(await listIssues(request));
		if (holding && which(request)) await new Promise<void>(resolve => held.push(resolve));
		return answer;
	};
	return {
		release() {
			holding = false;
			for (const answer of held.splice(0)) answer();
		},
	};
}

/** Holds the trackers read, which a Refresh makes before it asks for any list. */
function holdTrackers(engine: ReturnType<typeof createMockEngine>) {
	const readIssueTrackers = engine.readIssueTrackers;
	let release = () => {};
	const held = new Promise<void>(resolve => (release = resolve));
	engine.readIssueTrackers = async repository => {
		await held;
		return readIssueTrackers(repository);
	};
	return { release };
}

/** An issue as the kept answer under `key` has it. */
const listedUnder = (store: ReturnType<typeof createAppStore>, key: string, issue: string): SuggestedIssue | undefined => {
	const result = store.getState().issueBoards[TIMBER]!.good[key]?.result;
	return result?.outcome === "found" ? result.issues.find(one => one.key === issue) : undefined;
};
/** An issue as the list each test shows has it: GitHub's open issues, or Jira's sprint. */
const listed = (store: ReturnType<typeof createAppStore>, key: string) =>
	listedUnder(store, key.startsWith("TIM-") ? boardKey("jira", "sprint") : boardKey("github", "open"), key);
const readsOf = (engine: ReturnType<typeof createMockEngine>, list: string) => engine.issueListReads().filter(read => read.list === list && read.label === undefined).length;

const issue42 = { tracker: "github" as const, key: "42" };
const jo = { assignee: "jo-park", name: "jo-park", current: false, me: false };
const nobody = { assignee: "none", name: "Unassigned", current: false, me: false };

describe("a change made while a list is being read", () => {
	test("an assignment during a refresh ends with the new assignee, after one more read", async () => {
		const { store, engine } = await githubList();
		const lists = holdLists(engine);
		const reads = readsOf(engine, "open");
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const assigned = store.assignIssue(TIMBER, issue42, jo);
		await settle();
		lists.release();
		await Promise.all([refresh, assigned]);
		expect(listed(store, "42")?.assignee).toBe("jo-park");
		expect(readsOf(engine, "open")).toBe(reads + 2);
	});

	test("a field change during a refresh ends with the new value", async () => {
		const { store, engine } = await jiraSprint();
		const lists = holdLists(engine);
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const changed = store.changeIssueField(TIMBER, { tracker: "jira", key: "TIM-88" }, { field: "priority", value: "Low", name: "Low" });
		await settle();
		lists.release();
		await Promise.all([refresh, changed]);
		expect(listed(store, "TIM-88")?.priority).toBe("Low");
	});

	test("a move during a refresh is over only when the list shows the new status", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listed(store, "TIM-88")!;
		await store.prepareMove(TIMBER, issue);
		const lists = holdLists(engine);
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		let over = false;
		const moved = store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" }).finally(() => (over = true));
		await settle();
		expect(over).toBe(false);
		lists.release();
		expect(await moved).toBe(true);
		expect(listed(store, "TIM-88")?.status.name).toBe("Done");
		await refresh;
	});

	test("a move while a refresh reads the trackers is over only when the list shows the new status", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listed(store, "TIM-88")!;
		await store.prepareMove(TIMBER, issue);
		const trackers = holdTrackers(engine);
		const refresh = store.refreshBoard(TIMBER);
		let over = false;
		const moved = store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" }).finally(() => (over = true));
		await settle();
		expect(over).toBe(false);
		trackers.release();
		expect(await moved).toBe(true);
		expect(listed(store, "TIM-88")?.status.name).toBe("Done");
		await refresh;
	});

	test("an issue made during a refresh is listed", async () => {
		const { store, engine } = await githubList();
		const lists = holdLists(engine);
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const reads = readsOf(engine, "open");
		const made = await store.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "" });
		await settle();
		lists.release();
		await refresh;
		await settle();
		expect(made).toMatchObject({ outcome: "created", key: "101" });
		expect(listed(store, "101")).toBeDefined();
		expect(readsOf(engine, "open")).toBe(reads + 1);
	});

	test("Start work that assigns, during a refresh, ends with the new assignee", async () => {
		const { store, engine } = await githubList();
		const newWorktree = engine.newWorktree;
		// As `timber new --assign` does: the tracker is told while the command runs.
		engine.newWorktree = async request => {
			await engine.updateIssue(TIMBER, "42", { tracker: "github", assignee: "jo-park" });
			return newWorktree(request);
		};
		const lists = holdLists(engine);
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		await store.newWorktree({ repository: TIMBER, name: "github:42", base: null, assign: "assign" }, undefined, { stay: true });
		await settle();
		lists.release();
		await refresh;
		await settle();
		expect(listed(store, "42")?.assignee).toBe("jo-park");
	});

	test("several changes during one read cause one more read, not several", async () => {
		const { store, engine } = await githubList();
		const lists = holdLists(engine);
		const reads = readsOf(engine, "open");
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const changes = [
			store.assignIssue(TIMBER, issue42, jo),
			store.changeIssueField(TIMBER, issue42, { field: "milestone", value: "4", name: "v0.4" }),
		];
		await settle();
		changes.push(store.assignIssue(TIMBER, issue42, nobody));
		await settle();
		lists.release();
		await Promise.all([refresh, ...changes]);
		expect(listed(store, "42")?.assignee).toBeNull();
		expect(readsOf(engine, "open")).toBe(reads + 2);
	});

	test("two moves during one read cause one more read", async () => {
		const { store, engine } = await jiraSprint();
		const first = listed(store, "TIM-88")!;
		const second = listed(store, "TIM-80")!;
		await store.prepareMove(TIMBER, first);
		await store.prepareMove(TIMBER, second);
		const lists = holdLists(engine);
		const reads = readsOf(engine, "sprint");
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const moves = [store.moveIssue(TIMBER, first, { name: "Done", category: "closed" }), store.moveIssue(TIMBER, second, { name: "Done", category: "closed" })];
		await settle();
		lists.release();
		expect(await Promise.all(moves)).toEqual([true, true]);
		await refresh;
		expect(listed(store, "TIM-88")?.status.name).toBe("Done");
		expect(listed(store, "TIM-80")?.status.name).toBe("Done");
		expect(readsOf(engine, "sprint")).toBe(reads + 2);
	});

	test("a move whose own trackers read ends after the running list read still reads the list once more, not twice", async () => {
		const { store, engine } = await jiraSprint();
		const issue = listed(store, "TIM-88")!;
		await store.prepareMove(TIMBER, issue);
		const lists = holdLists(engine);
		const reads = readsOf(engine, "sprint");
		const refresh = store.refreshBoard(TIMBER);
		await settle();
		const trackers = holdTrackers(engine);
		const moved = store.moveIssue(TIMBER, issue, { name: "Done", category: "closed" });
		await settle();
		lists.release();
		await refresh;
		trackers.release();
		expect(await moved).toBe(true);
		expect(listed(store, "TIM-88")?.status.name).toBe("Done");
		expect(readsOf(engine, "sprint")).toBe(reads + 2);
	});

	test("a change during a label's read asks the label once more", async () => {
		const { store, engine } = await githubList();
		const open = await engine.listIssues({ repository: TIMBER, list: "open", tracker: "github" });
		if (!open.ok || open.outcome !== "found") throw new Error("no open issues");
		// Only a list that was cut off asks the tracker about a label.
		engine.setIssueList({ ...open, truncated: true }, "open");
		await store.refreshBoard(TIMBER);
		const labelReads = () => engine.issueListReads().filter(read => read.label === "ui").length;
		// Only the label's read is slow, so the list is read again while it still runs.
		const lists = holdLists(engine, request => request.label !== undefined);
		const reads = labelReads();
		const quick = store.setQuickFilters(TIMBER, { ...noQuickFilters(), label: "ui" });
		await settle();
		const changed = store.changeIssueField(TIMBER, issue42, { field: "labels", value: "ui", name: "ui", add: true });
		await settle();
		lists.release();
		await Promise.all([quick, changed]);
		const labelKey = Object.keys(store.getState().issueBoards[TIMBER]!.good).find(key => key.includes("ui"))!;
		expect(listedUnder(store, labelKey, "42")?.labels).toContain("ui");
		expect(labelReads()).toBe(reads + 2);
	});
});
