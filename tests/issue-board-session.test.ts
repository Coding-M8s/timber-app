import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { boardKey, type IssueBoard } from "../src/mainview/store/issue-board";
import { createIssueBoardSession } from "../src/mainview/store/issue-board-session";
import { chooseIssueList, defaultLayout } from "../src/shared/layout";
import type { IssueList, IssueListRequest } from "../src/shared/issue-lists";

/**
 * The issues board's reads and changes on their own, with no store and no
 * window (issue 1288): the order of the reads, the rule that a change made
 * during a list read is read once more (issue 1282), and what an engine that
 * was replaced leaves behind.
 */

const TIMBER = "/work/timber";

type Mock = ReturnType<typeof createMockEngine>;

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

/** The board of one repository over plain holders, showing `list` of `tracker`. */
function board(list: IssueList = "open", tracker: "github" | "jira" = "github") {
	const boards: Record<string, IssueBoard> = {};
	let layout = chooseIssueList(defaultLayout(), TIMBER, list);
	const connection: { engine: Mock | null } = { engine: createMockEngine() };
	const session = createIssueBoardSession({
		engine: () => connection.engine,
		boards: { read: repository => boards[repository], write: (repository, next) => void (boards[repository] = next) },
		choices: { read: () => layout, save: next => void (layout = next) },
	});
	const key = boardKey(tracker, list);
	const now = () => boards[TIMBER]!;
	const listed = (issue: string) => {
		const result = now().good[key]?.result;
		return result?.outcome === "found" ? result.issues.find(one => one.key === issue) : undefined;
	};
	/** Open the board on the tracker the test reads. */
	const open = async () => {
		await session.refreshBoard(TIMBER);
		if (tracker === "jira") await session.pickBoardTracker(TIMBER, "jira");
	};
	return { session, connection, engine: connection.engine!, now, listed, open, layout: () => layout };
}

/** Every request the engine is asked, in order. */
function requests(engine: Mock): string[] {
	const asked: string[] = [];
	const names = ["readIssueTrackers", "listIssues", "listBoardFilters", "listSavedFilters", "listMilestones", "readIssueStatuses", "readMoveSupport", "readIssueDetails", "listIssuePeople"] as const;
	for (const name of names) {
		const ask = engine[name] as (...parts: unknown[]) => Promise<unknown>;
		Object.assign(engine, { [name]: (...parts: unknown[]) => (asked.push(name), ask(...parts)) });
	}
	return asked;
}

/** Holds each answer of a request as it was when asked, until released. */
function hold<Name extends "listIssues" | "updateIssue" | "readIssueTrackers">(engine: Mock, name: Name) {
	const ask = engine[name] as (...parts: unknown[]) => Promise<unknown>;
	const held: (() => void)[] = [];
	let holding = true;
	let asked = 0;
	Object.assign(engine, {
		[name]: async (...parts: unknown[]) => {
			asked++;
			const answer = structuredClone(await ask(...parts));
			if (holding) await new Promise<void>(resolve => held.push(resolve));
			return answer;
		},
	});
	return {
		asked: () => asked,
		release() {
			holding = false;
			for (const answer of held.splice(0)) answer();
		},
	};
}

const reads = (engine: Mock, list: IssueList) => engine.issueListReads().filter(read => read.list === list && read.label === undefined).length;

const jo = { assignee: "jo-park", name: "jo-park", current: false, me: false };
const issue42 = { tracker: "github" as const, key: "42" };
const done = { name: "Done", category: "closed" as const };

describe("the order the board reads in", () => {
	test("the trackers, then the list, then what its columns need", async () => {
		const { session, engine } = board("sprint", "jira");
		await session.refreshBoard(TIMBER);
		const asked = requests(engine);
		await session.pickBoardTracker(TIMBER, "jira");
		expect(asked.indexOf("listIssues")).toBeLessThan(asked.indexOf("readMoveSupport"));
		expect(asked.indexOf("listIssues")).toBeLessThan(asked.indexOf("readIssueStatuses"));
		asked.length = 0;
		await session.refreshBoard(TIMBER);
		expect(asked[0]).toBe("readIssueTrackers");
	});

	test("remembered ticks are read before the list, which is then read once with them", async () => {
		const { session, engine, open, layout } = board("open", "jira");
		await open();
		const filters = await engine.listBoardFilters({ repository: TIMBER, tracker: "jira" });
		if (!filters.ok || filters.outcome !== "found") throw new Error("no filters");
		await session.toggleBoardFilter(TIMBER, filters.filters[0]!);

		// Another run of the app: the ticks are remembered, the filters not read yet.
		const boards: Record<string, IssueBoard> = {};
		const next = createMockEngine();
		const asked = requests(next);
		const again = createIssueBoardSession({
			engine: () => next,
			boards: { read: repository => boards[repository], write: (repository, changed) => void (boards[repository] = changed) },
			choices: { read: layout, save: () => {} },
		});
		const lists: IssueListRequest[] = [];
		const listIssues = next.listIssues;
		next.listIssues = request => (lists.push(request), listIssues(request));
		await again.refreshBoard(TIMBER);
		await again.pickBoardTracker(TIMBER, "jira");
		const jira = lists.filter(request => request.tracker === "jira" && request.list === "open");
		expect(jira.map(request => request.boardFilters)).toEqual([[filters.filters[0]!.id]]);
		expect(asked.indexOf("listBoardFilters")).toBeLessThan(asked.lastIndexOf("listIssues"));
	});

	test("two refreshes at once ask once", async () => {
		const { session, engine } = board();
		const asked = requests(engine);
		await Promise.all([session.refreshBoard(TIMBER), session.refreshBoard(TIMBER)]);
		expect(asked.filter(name => name === "readIssueTrackers")).toHaveLength(1);
		expect(reads(engine, "open")).toBe(1);
	});
});

describe("a change made while a list is being read", () => {
	const changes: [string, (session: ReturnType<typeof board>["session"]) => unknown][] = [
		["an assignment", session => session.assignIssue(TIMBER, issue42, jo)],
		["a field change", session => session.changeIssueField(TIMBER, issue42, { field: "milestone", value: "4", name: "v0.4" })],
		["a new issue", session => session.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "" })],
		["a change made elsewhere", session => (session.changed(TIMBER), session.refreshBoard(TIMBER))],
	];

	test.each(changes)("%s is followed by one more read", async (_, change) => {
		const { session, engine, open } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const before = reads(engine, "open");
		const refresh = session.refreshBoard(TIMBER);
		await settle();
		const changed = change(session);
		await settle();
		lists.release();
		await Promise.all([refresh, changed]);
		await settle();
		expect(reads(engine, "open")).toBe(before + 2);
	});

	test("a move is over only when the list shows the new status", async () => {
		const { session, engine, open, listed } = board("sprint", "jira");
		await open();
		const issue = listed("TIM-88")!;
		await session.prepareMove(TIMBER, issue);
		const lists = hold(engine, "listIssues");
		const before = reads(engine, "sprint");
		const refresh = session.refreshBoard(TIMBER);
		await settle();
		const moved = session.moveIssue(TIMBER, issue, done);
		await settle();
		lists.release();
		expect(await moved).toEqual({ moved: true });
		await refresh;
		expect(listed("TIM-88")?.status.name).toBe("Done");
		expect(reads(engine, "sprint")).toBe(before + 2);
	});

	test("several changes during one read cause one more read, not several", async () => {
		const { session, engine, open, listed } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const before = reads(engine, "open");
		const refresh = session.refreshBoard(TIMBER);
		await settle();
		const writes = [
			session.assignIssue(TIMBER, issue42, jo),
			session.changeIssueField(TIMBER, issue42, { field: "milestone", value: "4", name: "v0.4" }),
		];
		await settle();
		lists.release();
		await refresh;
		for (const write of await Promise.all(writes)) await write!.settled;
		expect(listed("42")?.assignee).toBe("jo-park");
		expect(reads(engine, "open")).toBe(before + 2);
	});

	test("a write is answered before the board is read again", async () => {
		const { session, engine, open, listed } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const written = await session.assignIssue(TIMBER, issue42, jo);
		expect(written!.result.outcome).toBe("updated");
		expect(listed("42")?.assignee).not.toBe("jo-park");
		lists.release();
		await written!.settled;
		expect(listed("42")?.assignee).toBe("jo-park");
	});

	test("one assignment of an issue runs at a time", async () => {
		const { session, engine, open } = board();
		await open();
		const updates = hold(engine, "updateIssue");
		const first = session.assignIssue(TIMBER, issue42, jo);
		expect(await session.assignIssue(TIMBER, issue42, jo)).toBeNull();
		await settle();
		updates.release();
		await (await first)!.settled;
		expect(updates.asked()).toBe(1);
	});
});

describe("an engine that was replaced", () => {
	test("its answer lands nowhere, and the new engine reads without waiting for it", async () => {
		const { session, connection, engine, open, now } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const old = session.refreshBoard(TIMBER);
		await settle();
		const before = now().good;
		const next = createMockEngine();
		connection.engine = next;
		await session.refreshBoard(TIMBER);
		expect(reads(next, "open")).toBe(1);
		const after = now().good;
		expect(after).not.toBe(before);
		lists.release();
		await old;
		expect(now().good).toBe(after);
		expect(now().reading).toEqual([]);
	});

	test("a late answer leaves the new engine's read running and alone", async () => {
		const { session, connection, engine, open, now } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const old = session.refreshBoard(TIMBER);
		await settle();
		const next = createMockEngine();
		connection.engine = next;
		const nextLists = hold(next, "listIssues");
		const first = session.refreshBoard(TIMBER);
		await settle();
		const reading = now().reading;
		expect(reading).toContain(boardKey("github", "open"));
		lists.release();
		await old;
		expect(now().reading).toEqual(reading);
		const second = session.refreshBoard(TIMBER);
		await settle();
		expect(nextLists.asked()).toBe(1);
		nextLists.release();
		await Promise.all([first, second]);
	});

	test("a read waiting for one of its reads stops", async () => {
		const { session, connection, engine, open } = board();
		await open();
		const lists = hold(engine, "listIssues");
		const old = session.refreshBoard(TIMBER);
		await settle();
		session.changed(TIMBER);
		const waiting = session.refreshBoard(TIMBER);
		await settle();
		const next = createMockEngine();
		connection.engine = next;
		lists.release();
		await Promise.all([old, waiting]);
		expect(next.issueListReads()).toEqual([]);
		expect(lists.asked()).toBe(1);
	});

	test("a move it was asked is still answered, and the board is read from the new one", async () => {
		const { session, connection, engine, open, now, listed } = board("sprint", "jira");
		await open();
		const issue = listed("TIM-88")!;
		await session.prepareMove(TIMBER, issue);
		const updates = hold(engine, "updateIssue");
		const moved = session.moveIssue(TIMBER, issue, done);
		await settle();
		const next = createMockEngine();
		connection.engine = next;
		updates.release();
		expect(await moved).toEqual({ moved: true });
		expect(now().moving).toEqual({});
		expect(reads(next, "sprint")).toBe(1);
	});

	test("an assignment it was asked is still answered, and the board is read from the new one", async () => {
		const { session, connection, engine, open, now } = board();
		await open();
		const updates = hold(engine, "updateIssue");
		const assigned = session.assignIssue(TIMBER, issue42, jo);
		await settle();
		const next = createMockEngine();
		connection.engine = next;
		updates.release();
		const written = await assigned;
		expect(written!.result.outcome).toBe("updated");
		await written!.settled;
		expect(now().assigning).toEqual([]);
		expect(reads(next, "open")).toBe(1);
	});

	test("the panel stops reading, and its late answer is dropped", async () => {
		const { session, connection, open, now, listed } = board();
		await open();
		const issue = listed("42")!;
		const opened = session.openIssueDetails(TIMBER, { tracker: "github", key: "42", url: issue.url, title: issue.title });
		connection.engine = createMockEngine();
		await session.readBoardTrackers(TIMBER);
		await opened;
		expect(now().details).toMatchObject({ reading: false, found: null });
	});

	test("an error from it is dropped too, and one from the engine there is the caller's", async () => {
		const { session, connection, engine } = board();
		// A copy of the engine, so no stand-in answers for a request that was not heard.
		let fail = (_: Error) => {};
		connection.engine = { ...engine, listIssues: () => new Promise((_, reject) => (fail = reject)) };
		const old = session.readOpenIssues(TIMBER, "github");
		await settle();
		connection.engine = { ...engine, listIssues: () => Promise.reject(new Error("broken")) };
		fail(new Error("gone"));
		await old;
		await expect(session.readOpenIssues(TIMBER, "github")).rejects.toThrow("broken");
	});
});

describe("with no engine", () => {
	test("nothing is read, and each write says it was not sent", async () => {
		const { session, connection, open, listed, now } = board();
		await open();
		const issue = listed("42")!;
		await session.openIssueDetails(TIMBER, { tracker: "github", key: "42", url: issue.url, title: issue.title });
		const before = now();
		const engine = connection.engine!;
		const asked = requests(engine);
		connection.engine = null;
		await session.refreshBoard(TIMBER);
		const assigned = await session.assignIssue(TIMBER, issue42, jo);
		expect(assigned!.result).toMatchObject({ outcome: "failed", reason: "refused", message: "Timber is not connected, so the issue was not assigned." });
		await assigned!.settled;
		const changed = await session.changeIssueField(TIMBER, issue42, { field: "milestone", value: "4", name: "v0.4" });
		expect(changed!.result).toMatchObject({ message: "Timber is not connected, so the milestone was not changed." });
		expect(await session.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "" })).toEqual({ outcome: "failed", reason: "refused", message: "Timber is not connected, so no issue was made." });
		expect(await session.moveIssue(TIMBER, issue, done)).toBeNull();
		expect(await session.postIssueComment(TIMBER, "Done.")).toBe(false);
		expect(asked).toEqual([]);
		expect(now()).toBe(before);
	});
});

describe("what a host leaves out, or asks for (issue 1289)", () => {
	/** A session over this engine, with the Jira board shown. */
	function over(engine: Mock, parts: Partial<Parameters<typeof createIssueBoardSession>[0]> = {}) {
		const boards: Record<string, IssueBoard> = {};
		let layout = defaultLayout();
		const session = createIssueBoardSession({
			engine: () => engine,
			boards: { read: repository => boards[repository], write: (repository, next) => void (boards[repository] = next) },
			choices: { read: () => layout, save: next => void (layout = next) },
			...parts,
		});
		const jira = async () => {
			await session.refreshBoard(TIMBER);
			await session.pickBoardTracker(TIMBER, "jira");
		};
		return { session, jira, now: () => boards[TIMBER]! };
	}

	test("an engine without the window's own reads is not asked for them, and makes no issue", async () => {
		const engine = createMockEngine();
		const asked = requests(engine);
		const { listBoardFilters: _filters, listSavedFilters: _saved, listMilestones: _milestones, createIssue: _create, ...without } = engine;
		const { session, jira, now } = over(without as Mock, { engine: () => without });
		await jira();
		expect(asked).toContain("listIssues");
		expect(asked.filter(name => ["listBoardFilters", "listSavedFilters", "listMilestones"].includes(name))).toEqual([]);
		expect(now().reading).toEqual([]);
		expect(await session.createBoardIssue(TIMBER, { tracker: "github", title: "Fold long logs", body: "" })).toMatchObject({ outcome: "failed", reason: "refused" });
	});

	test.each([[false, 1], [true, 0]])("with listsFirst %p, the open issue is asked %p times while the list is still read", async (listsFirst, early) => {
		const engine = createMockEngine();
		const { session, now } = over(engine, { listsFirst });
		await session.refreshBoard(TIMBER);
		const result = now().good[boardKey("github", "sprint")]?.result;
		const issue = result?.outcome === "found" ? result.issues[0]! : undefined;
		await session.openIssueDetails(TIMBER, { tracker: "github", key: issue!.key, url: issue!.url, title: issue!.title });
		const lists = hold(engine, "listIssues");
		const asked = requests(engine);
		const refreshed = session.refreshBoard(TIMBER);
		await settle();
		expect(asked.filter(name => name === "readIssueDetails")).toHaveLength(early);
		lists.release();
		await refreshed;
		expect(asked.filter(name => name === "readIssueDetails")).toHaveLength(1);
	});

	test("people read before are read again only when asked for so", async () => {
		const engine = createMockEngine();
		const { session, jira } = over(engine);
		await jira();
		const asked = requests(engine);
		await session.readIssuePeople(TIMBER, "jira");
		await session.readIssuePeople(TIMBER, "jira");
		expect(asked).toEqual(["listIssuePeople"]);
		await session.readIssuePeople(TIMBER, "jira", true);
		expect(asked).toEqual(["listIssuePeople", "listIssuePeople"]);
	});
});
