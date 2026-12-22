import { describe, expect, test } from "bun:test";
import type { EngineCoreParts } from "../src/bun/engine-core";
import { createMockEngine } from "../src/mainview/engine/mock";
import { assigneeMenu } from "../src/mainview/issue-assign-format";
import { boardView, labelRead, shownIssues } from "../src/mainview/store/issue-board";
import { moveStatusKey } from "../src/mainview/store/issue-moves";
import { type BoardEngine, createPhoneIssueBoard } from "../src/phone/issue-board";
import { writeUnknown } from "../src/phone/socket-engine";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { READS_BUSY } from "../src/shared/phone/protocol";
import { noQuickFilters } from "../src/shared/quick-filters";
import { phoneTable } from "./support/engine-parts";

/** The phone's issues board (issue 919) over the mock engine: what it reads, in which order, and what it does when a read or a move fails. */
const TIMBER = "/work/timber";
const DONE = { name: "Done", category: "closed" } as const;

function open(engine = createMockEngine(), over: Partial<BoardEngine> = {}) {
	let now: BoardEngine | null = { ...engine, ...over };
	const issues = createPhoneIssueBoard(TIMBER, () => now, 0);
	const view = () => boardView(issues.getState().board, issues.getState().list);
	return { engine, issues, view, replace: (next: BoardEngine | null) => { now = next; } };
}

function listed({ view }: ReturnType<typeof open>, key: string): SuggestedIssue {
	const result = view().good?.result;
	const issue = result?.outcome === "found" ? result.issues.find(each => each.key === key) : undefined;
	if (issue === undefined) throw new Error(`${key} is not listed`);
	return issue;
}

async function jira(board = open()) {
	await board.issues.refresh();
	await board.issues.pickTracker("jira");
	return board;
}

describe("reading the board", () => {
	test("reads the trackers, then the list, then where its issues can move, one at a time", async () => {
		const engine = createMockEngine();
		const asked: string[] = [];
		let running = 0;
		let most = 0;
		const noted = <Arguments extends unknown[], Result>(name: string, call: (...parts: Arguments) => Promise<Result>) => async (...parts: Arguments) => {
			asked.push(name);
			running += 1;
			most = Math.max(most, running);
			const result = await call(...parts);
			running -= 1;
			return result;
		};
		const board = open(engine, {
			readIssueTrackers: noted("trackers", engine.readIssueTrackers), listIssues: noted("list", engine.listIssues),
			readMoveSupport: noted("support", engine.readMoveSupport), readIssueStatuses: noted("statuses", engine.readIssueStatuses),
		});
		await board.issues.refresh();
		expect(asked.slice(0, 2)).toEqual(["trackers", "list"]);
		// GitHub with no Project has nowhere to move an issue, so nothing is asked about it.
		expect(asked).not.toContain("support");
		asked.length = 0;
		await board.issues.pickTracker("jira");
		expect(asked).toEqual(["list", "support", "statuses"]);
		expect(most).toBe(1);
		expect(board.issues.getState().board.reading).toEqual([]);
		expect(board.view().good?.result.outcome).toBe("found");
	});

	test("a refresh asked while one runs is that one, and with no engine nothing is read", async () => {
		const board = open();
		const first = board.issues.refresh();
		expect(board.issues.refresh()).toBe(first);
		await first;
		const reads = board.engine.issueListReads().length;
		board.replace(null);
		await board.issues.refresh();
		expect(board.engine.issueListReads()).toHaveLength(reads);
	});

	test("a read the desktop was too busy for is asked again, and gives up with its words", async () => {
		const engine = createMockEngine();
		let tries = 0;
		const twice = open(engine, { listIssues: async request => {
			tries += 1;
			if (tries < 3) throw new Error(READS_BUSY);
			return engine.listIssues(request);
		} });
		await twice.issues.refresh();
		expect(tries).toBeGreaterThanOrEqual(3);
		expect(twice.view().good?.result.outcome).toBe("found");
		const never = open(engine, { listIssues: async () => { throw new Error(READS_BUSY); } });
		await never.issues.refresh();
		expect(never.view().latest?.result).toEqual({ ok: false, unsupported: false, message: READS_BUSY });
	});

	test("a failed read keeps the last list on screen, with the trackers read before", async () => {
		const board = open();
		await board.issues.refresh();
		const engine: BoardEngine = { ...board.engine, readIssueTrackers: async () => { throw new Error("Not connected."); }, listIssues: async () => { throw new Error("Not connected."); } };
		board.replace(engine);
		await board.issues.refresh();
		expect(board.view().good?.result.outcome).toBe("found");
		expect(board.view().latest?.result).toMatchObject({ ok: false, message: "Not connected." });
	});

	test("an engine replaced while a read runs: that answer is dropped, and the new engine's is shown", async () => {
		const engine = createMockEngine();
		let answer = (_: IssueListResult) => {};
		const board = open(engine, { listIssues: () => new Promise(resolve => { answer = resolve; }) });
		const asked = new Promise<void>(resolve => {
			board.issues.subscribe(() => { if (board.view().list !== null && board.view().reading) setTimeout(resolve, 0); });
		});
		const first = board.issues.refresh();
		await asked;
		board.replace({ ...engine });
		const second = board.issues.refresh();
		answer({ ok: true, outcome: "none" });
		await Promise.all([first, second]);
		expect(board.view().good?.result.outcome).toBe("found");
		expect(board.issues.getState().board.reading).toEqual([]);
	});
});

describe("choosing what shows", () => {
	test("a toggle turned to a list that is not set up goes back to the list before, also while the board is read again", async () => {
		const board = open();
		board.engine.setIssueList({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No sprint is configured." }, "sprint");
		board.engine.setIssueList({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No sprint is configured." }, "my-sprint");
		await board.issues.refresh();
		await board.issues.pickList("assigned");
		expect(board.view().list).toBe("assigned");
		const refreshing = board.issues.refresh();
		await Promise.all([board.issues.pickList("my-sprint"), refreshing]);
		expect(board.view()).toMatchObject({ list: "assigned" });
		expect(board.view().hidden).toContain("sprint");
	});

	test("a chosen label is asked of the tracker when the open issues were cut off, and of no other list", async () => {
		const board = open();
		const cut = await board.engine.listIssues({ repository: TIMBER, tracker: "github", list: "open" });
		if (!cut.ok || cut.outcome !== "found") throw new Error("no sample issues");
		board.engine.setIssueList({ ...cut, truncated: true }, "open");
		await board.issues.refresh();
		await board.issues.pickList("open");
		const reads = () => board.engine.issueListReads().filter(read => read.label !== undefined);
		expect(reads()).toEqual([]);
		await board.issues.setQuick({ ...noQuickFilters(), label: "ui" });
		expect(reads()).toEqual([{ repository: TIMBER, tracker: "github", list: "open", label: "ui" }]);
		const { board: held, quick } = board.issues.getState();
		const view = board.view();
		expect(shownIssues(view.good!, labelRead(held, view, quick), quick).issues.every(issue => issue.labels?.includes("ui"))).toBe(true);
	});

	test("an issue opens at once with its title, then with its text, and is read again by a refresh until it is closed", async () => {
		const board = open();
		await board.issues.refresh();
		const issue = listed(board, "41");
		const reading = board.issues.openIssue({ tracker: "github", key: "41", url: issue.url, title: issue.title });
		expect(board.issues.getState().board.details).toMatchObject({ target: { key: "41" }, reading: true, found: null });
		await reading;
		expect(board.issues.getState().board.details?.found).toMatchObject({ key: "41" });
		await board.issues.refresh();
		expect(board.engine.issueDetailsReads()).toHaveLength(2);
		board.issues.closeIssue();
		await board.issues.refresh();
		expect(board.engine.issueDetailsReads()).toHaveLength(2);
	});
});

describe("over the desktop's own handlers, which answer only for issues a phone listed", () => {
	test("what a board reads, opens, and moves is always listed first, also by a new connection after the desktop forgot", async () => {
		const engine = createMockEngine();
		/** The desktop's side, as after the bridge started: no issue listed yet. */
		const desktop = (): BoardEngine => {
			const handlers = phoneTable({
				// Only whether a repository is listed is asked of the list here.
				repositories: { includes: async (path: string) => path === TIMBER } as Partial<EngineCoreParts["repositories"]> as EngineCoreParts["repositories"],
				shown: { list: () => engine.listRepositories(), reload: path => engine.loadRepository(path) },
				reads: engine,
			});
			return {
				readIssueTrackers: handlers.readIssueTrackers, listIssues: handlers.listIssues, readIssueDetails: handlers.readIssueDetails, readIssueStatuses: handlers.readIssueStatuses,
				readMoveSupport: (repository, tracker) => handlers.readMoveSupport({ repository, tracker }),
				updateIssue: (repository, key, update) => handlers.updateIssue({ repository, key, update: update as Parameters<typeof handlers.updateIssue>[0]["update"] }, () => null),
				listIssuePeople: handlers.listIssuePeople,
			};
		};
		const board = await jira(open(engine, desktop()));
		const issue = listed(board, "TIM-88");
		const read = () => board.issues.getState().board;
		await board.issues.openIssue({ tracker: "jira", key: issue.key, url: issue.url, title: issue.title });
		await board.issues.prepareMove(issue);
		expect(read().moveStatuses[moveStatusKey("jira", "TIM-88")]).toMatchObject({ ok: true });
		board.replace(desktop());
		await board.issues.refresh();
		expect(read().details?.latest).toMatchObject({ ok: true, outcome: "found" });
		expect(read().moveStatuses[moveStatusKey("jira", "TIM-88")]).toMatchObject({ ok: true });
		expect(await board.issues.move(issue, DONE)).toBeNull();
		expect(engine.issueMoves()).toHaveLength(1);
	});
});

describe("assigning an issue (issue 1166)", () => {
	const SAM = { assignee: "sam", name: "Sam Okafor", current: false, me: false };
	const choices = (board: Awaited<ReturnType<typeof jira>>, issue: SuggestedIssue) => assigneeMenu(board.issues.getState().board.people.jira, issue.assignee, "jira").choices;

	test("the people are read once asked for, and an assignment, and one taken off, show on the board read again", async () => {
		const board = await jira();
		await board.issues.readPeople("jira");
		expect(board.issues.getState().board.reading).toEqual([]);
		const other = choices(board, listed(board, "TIM-88")).find(each => !each.current && each.assignee !== "none")!;
		expect(await board.issues.assign(listed(board, "TIM-88"), other)).toBeNull();
		expect(listed(board, "TIM-88").assignee).toBe(other.name);
		expect(board.issues.getState().board.moveNote).toMatchObject({ failed: false, text: expect.stringContaining("Assigned TIM-88") });
		const nobody = choices(board, listed(board, "TIM-88")).find(each => each.assignee === "none")!;
		expect(await board.issues.assign(listed(board, "TIM-88"), nobody)).toBeNull();
		expect(listed(board, "TIM-88").assignee).toBeNull();
	});

	test("one that fails says why, only a lost answer says it may have been made, and one runs at a time", async () => {
		const board = await jira();
		const issue = listed(board, "TIM-88");
		const failing = (message: string): BoardEngine => ({ ...board.engine, updateIssue: async () => { throw new Error(message); } });
		board.replace(failing("Assigning is off."));
		expect(await board.issues.assign(issue, SAM)).toBe("Assigning is off.");
		board.replace(failing(writeUnknown("Not connected.")));
		expect(await board.issues.assign(issue, SAM)).toContain("It may have been assigned");
		expect(board.issues.getState().board.assigning).toEqual([]);
		const answer = Promise.withResolvers<never>();
		board.replace({ ...board.engine, updateIssue: () => answer.promise });
		const first = board.issues.assign(issue, SAM);
		expect(await board.issues.assign(issue, SAM)).toBe("TIM-88 is being assigned.");
		answer.reject(new Error("Off."));
		expect(await first).toBe("Off.");
		board.replace(null);
		expect(await board.issues.assign(issue, SAM)).toBe("Not connected to Timber.");
	});
});

describe("moving an issue", () => {
	test("runs one update of its status alone, reads the board again, and says where it went", async () => {
		const board = await jira();
		const issue = listed(board, "TIM-88");
		await board.issues.prepareMove(issue);
		expect(await board.issues.move(issue, DONE)).toBeNull();
		expect(board.engine.issueMoves()).toEqual([{ repository: TIMBER, key: "TIM-88", update: { tracker: "jira", status: "Done", anyDirection: true } }]);
		expect(listed(board, "TIM-88").status.name).toBe("Done");
		expect(board.issues.getState().board.moveNote).toEqual({ text: "Moved TIM-88 to Done.", failed: false });
		expect(board.issues.getState().board.moving).toEqual({});
	});

	test("one that fails says why, leaves the issue where it was, and reads where it can move again while that is offered", async () => {
		const board = await jira();
		const issue = listed(board, "TIM-88");
		await board.issues.prepareMove(issue);
		board.engine.setMoveResult({ outcome: "failed", reason: "failed", message: "No transition reaches Done.", detail: null });
		const before = board.engine.issueStatusReads().filter(read => read.key === "TIM-88").length;
		expect(await board.issues.move(issue, DONE)).toContain("No transition reaches Done.");
		expect(listed(board, "TIM-88").status.name).toBe("In Review");
		expect(board.issues.getState().board.moveNote?.failed).toBe(true);
		const after = () => board.engine.issueStatusReads().filter(read => read.key === "TIM-88").length;
		expect(after()).toBe(before + 1);
		expect(board.issues.getState().board.moveStatuses[moveStatusKey("jira", "TIM-88")]).toMatchObject({ ok: true });
		board.issues.endMove();
		await board.issues.refresh();
		expect(after()).toBe(before + 1);
	});

	test("a call that breaks off is a failure, a second move of one that runs is refused, and one is refused before Timber said which moves it makes", async () => {
		const engine = createMockEngine();
		let fail = (_: Error) => {};
		const board = await jira(open(engine, { updateIssue: () => new Promise((_, reject) => { fail = reject; }) }));
		const issue = listed(board, "TIM-88");
		const first = board.issues.move(issue, DONE);
		expect(await board.issues.move(issue, DONE)).toBe("TIM-88 is being moved.");
		fail(new Error("The connection was lost."));
		expect(await first).toContain("The connection was lost.");
		expect(board.issues.getState().board.moving).toEqual({});
		const unread = open();
		expect(await unread.issues.move(issue, DONE)).toBe("Timber has not said which moves it makes.");
		expect(unread.engine.issueMoves()).toEqual([]);
	});
});
