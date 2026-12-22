import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { boardView } from "../src/mainview/store/issue-board";
import { createPhoneIssueBoard } from "../src/phone/issue-board";
import { ISSUES_TEXT, placeOnBoard } from "../src/phone/issue-screen-format";
import { NO_COMMENT, WRITES_TEXT, type WritesEngine, commentBlocker, createIssueWrites, newIssueBlocker, newIssueOf } from "../src/phone/issue-writes";
import { NOT_CONNECTED, NO_ANSWER_IN_TIME, writeUnknown } from "../src/phone/socket-engine";
import type { IssueList } from "../src/shared/issue-lists";
import type { IssueAttempt } from "../src/shared/phone/issue-params";

/** Making an issue and commenting on one from the phone (issue 1166), over the mock engine: what stays typed, and that nothing is sent twice. */
const TIMBER = "/work/timber";
const LOST = writeUnknown(NOT_CONNECTED);

function open(over: Partial<WritesEngine> = {}) {
	const engine = createMockEngine();
	const sent: string[] = [];
	const asked: string[] = [];
	const phone = {
		createIssue: async (...given: Parameters<WritesEngine["createIssue"]>) => (sent.push(given[2] ?? "none"), engine.createIssue(given[0], given[1])),
		updateIssue: async (...given: Parameters<WritesEngine["updateIssue"]>) => (sent.push(given[3] ?? "none"), engine.updateIssue(given[0], given[1], given[2])),
		readIssueAttempt: async (id: string): Promise<IssueAttempt> => (asked.push(id), { state: "unknown" }),
		...over,
	};
	let now: WritesEngine | null = phone;
	const board = createPhoneIssueBoard(TIMBER, () => engine, 0);
	let made = 0;
	const writes = createIssueWrites(TIMBER, board, () => now, () => `attempt-${made += 1}`);
	const view = () => boardView(board.getState().board, board.getState().list);
	const comment = (url: string) => writes.getState().comments[url] ?? NO_COMMENT;
	return { engine, board, writes, sent, asked, view, comment, disconnect: () => { now = null; }, connect: () => { now = phone; } };
}

const request = { tracker: "github" as const, title: "Dark icons", body: "On the bar" };
const typed = { title: request.title, body: request.body };
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

describe("a new issue", () => {
	test("is made once, clears what was typed, and shows in the column that holds it", async () => {
		const { board, writes, sent, view } = open();
		await board.refresh();
		await board.pickList("open");
		writes.typeIssue(typed);
		expect(await writes.create(newIssueOf(view(), "github", writes.getState().issue).request)).toBe(true);
		await board.readAgain();
		await settle();
		expect(sent).toEqual(["attempt-1"]);
		expect(writes.getState().issue).toEqual({ title: "", body: "", sending: "no", problem: null });
		const listed = view().good?.result;
		const issue = listed?.outcome === "found" ? listed.issues.find(each => each.title === "Dark icons") : undefined;
		expect(writes.getState().made).toEqual({ text: `Created #${issue!.key} in GitHub.`, problem: false });
		expect(placeOnBoard(board.getState(), issue!.url)).toBe(board.getState().column);
	});

	test("is told as made before the board was read again, however long that takes", async () => {
		const { engine, board, writes } = open();
		await board.refresh();
		const read = Promise.withResolvers<never>();
		engine.listIssues = () => read.promise;
		writes.typeIssue(typed);
		expect(await writes.create(request)).toBe(true);
		expect(writes.getState().made?.text).toStartWith("Created #");
		expect(writes.getState().issue.sending).toBe("no");
		read.reject(new Error("Not connected."));
		await settle();
	});

	test("that the list shown does not hold says so beside what was made, until an issue is opened", async () => {
		const { board, writes } = open();
		await board.refresh();
		await board.pickList("open");
		await board.setQuick({ ...board.getState().quick, text: "nothing has these words" });
		expect(await writes.create(request)).toBe(true);
		await board.readAgain();
		await settle();
		expect(writes.getState().made?.text).toMatch(/^Created #\d+ in GitHub\. /);
		expect(writes.getState().made?.text).toEndWith(ISSUES_TEXT.gone);
		writes.forgetMade();
		expect(writes.getState().made).toBeNull();
	});

	test("that Timber refuses, or that never left the phone, keeps what was typed and says why, and the next press is another attempt", async () => {
		const { engine, writes, sent, asked, disconnect, connect } = open();
		writes.typeIssue(typed);
		engine.setIssueCreates({ outcome: "failed", reason: "failed", message: "GitHub takes no issues here." });
		expect(await writes.create(request)).toBe(false);
		expect(writes.getState().issue).toEqual({ title: request.title, body: request.body, sending: "no", problem: "GitHub takes no issues here." });
		disconnect();
		expect(await writes.create(request)).toBe(false);
		expect(writes.getState().issue).toMatchObject({ title: request.title, problem: NOT_CONNECTED });
		connect();
		engine.setIssueCreates({ outcome: "unsupported" });
		expect(await writes.create(request)).toBe(false);
		expect(writes.getState().issue.problem).toContain("New issue needs Timber");
		expect(sent).toEqual(["attempt-1", "attempt-2"]);
		expect(asked).toEqual([]);
		writes.typeIssue({ title: "Dark icon" });
		expect(writes.getState().issue).toMatchObject({ title: "Dark icon", body: request.body, problem: null });
	});

	test("whose answer was lost is never sent again: the next connection says it was made", async () => {
		const answers: (IssueAttempt | Error)[] = [new Error(NOT_CONNECTED), new Error(NO_ANSWER_IN_TIME)];
		const asked: string[] = [];
		let sent = 0;
		const { writes } = open({
			createIssue: async () => {
				sent += 1;
				throw new Error(LOST);
			},
			readIssueAttempt: async id => {
				asked.push(id);
				const answer = answers.shift() ?? { state: "ended", result: { outcome: "created", key: "101", url: "https://github.com/example/timber/issues/101", title: request.title, bodyCut: false, labels: [], notSet: [], problem: null } };
				if (answer instanceof Error) throw answer;
				return answer;
			},
		});
		writes.typeIssue(typed);
		const made = writes.create(request);
		await settle();
		expect(writes.getState().issue).toMatchObject({ title: request.title, body: request.body, sending: "waiting" });
		expect(await writes.create(request)).toBe(false);
		writes.resume();
		await settle();
		expect(writes.getState().issue.sending).toBe("waiting");
		writes.resume();
		expect(await made).toBe(true);
		expect(asked).toEqual(["attempt-1", "attempt-1", "attempt-1"]);
		expect(sent).toBe(1);
		expect(writes.getState().issue.title).toBe("");
		expect(writes.getState().made?.text).toStartWith("Created #101 in GitHub.");
	});

	test("whose attempt the desktop does not know, or that failed there, keeps what was typed and says to look first", async () => {
		for (const [answer, why] of [[{ state: "unknown" }, WRITES_TEXT.lost], [{ state: "failed", message: "Broken." }, "Broken."]] as const) {
			const { writes } = open({ createIssue: async () => { throw new Error(LOST); }, readIssueAttempt: async () => answer });
			writes.typeIssue(typed);
			expect(await writes.create(request)).toBe(false);
			expect(writes.getState().issue).toEqual({ title: request.title, body: request.body, sending: "no", problem: `${why} ${WRITES_TEXT.look}` });
		}
	});
});

describe("the parts of a new issue", () => {
	const lists: [IssueList, object, number][] = [["open", {}, 0], ["assigned", { assignee: "me" }, 1], ["sprint", { sprint: "current" }, 1], ["my-sprint", { assignee: "me", sprint: "current" }, 2]];
	test.each(lists)("follow the toggles of the %s list, each with a line", async (list, parts, notes) => {
		const { board, view } = open();
		await board.refresh();
		await board.pickTracker("jira");
		await board.pickList(list);
		const made = newIssueOf(view(), "jira", { title: " A bug ", body: "" });
		expect(made.request).toEqual({ tracker: "jira", title: made.request.title, body: "", ...parts });
		expect(made.request.title.trim()).toBe("A bug");
		expect(made.notes).toHaveLength(notes);
	});

	test("leave out a sprint that Timber cannot set, and say why", async () => {
		const { board, view } = open();
		await board.refresh();
		await board.pickList("sprint");
		const shown = view();
		const good = shown.good!;
		const result = { ...good.result, sprint: { name: "v2", source: "github-milestone" } } as typeof good.result;
		const made = newIssueOf({ ...shown, good: { ...good, result } }, "github", { title: "A", body: "" });
		expect(made.request).not.toHaveProperty("sprint");
		expect(made.notes.join()).toContain("milestone");
	});

	test("are not sent without a title, a connection, or room, or while an answer is awaited", () => {
		const draft = { title: "A", body: "", sending: "no", problem: null } as const;
		expect(newIssueBlocker(draft, true)).toBeNull();
		expect(newIssueBlocker(draft, false)).toBe(ISSUES_TEXT.notConnected);
		expect(newIssueBlocker({ ...draft, title: " " }, true)).toBe(WRITES_TEXT.noTitle);
		expect(newIssueBlocker({ ...draft, title: "x".repeat(1001) }, true)).toBe(WRITES_TEXT.tooLong);
		expect(newIssueBlocker({ ...draft, body: "\u{1F600}".repeat(8000) }, true)).toBeNull();
		expect(newIssueBlocker({ ...draft, body: "\u3042".repeat(15_900) }, true)).toBe(WRITES_TEXT.tooLong);
		expect(newIssueBlocker({ ...draft, sending: "waiting" }, true)).toBe(WRITES_TEXT.waiting);
	});
});

describe("a comment", () => {
	const target = { tracker: "jira" as const, key: "TIM-88", url: "https://example.atlassian.net/browse/TIM-88", title: "An issue" };

	test("is posted once, clears its box, and shows on the open issue", async () => {
		const { board, writes, sent, comment } = open();
		await board.refresh();
		await board.pickTracker("jira");
		await board.openIssue(target);
		writes.typeComment(target.url, "Seen on the phone");
		await writes.comment(target);
		expect(sent).toEqual(["attempt-1"]);
		expect(comment(target.url)).toMatchObject({ text: "", sending: "no", said: { failed: false } });
		expect(JSON.stringify(board.getState().board.details)).toContain("Seen on the phone");
	});

	test("that failed or whose answer was lost stays typed, on its own issue only", async () => {
		const { engine, writes, comment } = open();
		writes.typeComment(target.url, "Hi");
		writes.typeComment("other", "Another");
		engine.setIssueUpdates({ outcome: "failed", reason: "refused", message: "Jira takes no comments here.", detail: null });
		await writes.comment(target);
		expect(comment(target.url)).toEqual({ text: "Hi", sending: "no", said: { text: "Jira takes no comments here.", failed: true } });
		expect(comment("other")).toEqual({ text: "Another", sending: "no", said: null });
		writes.typeComment(target.url, "Hi there");
		expect(comment(target.url).said).toBeNull();
		const lost = open({ updateIssue: async () => { throw new Error(LOST); }, readIssueAttempt: async () => { throw new Error(NOT_CONNECTED); } });
		lost.writes.typeComment(target.url, "Hi");
		void lost.writes.comment(target);
		await settle();
		expect(lost.comment(target.url)).toMatchObject({ text: "Hi", sending: "waiting" });
		expect(commentBlocker(lost.comment(target.url))).toBe(WRITES_TEXT.waiting);
	});

	test("with nothing in it, or while one is sent, sends nothing, and one too long says so", async () => {
		const { writes, sent } = open();
		await writes.comment(target);
		writes.typeComment(target.url, "  ");
		await writes.comment(target);
		expect(sent).toEqual([]);
		writes.typeComment(target.url, "Hi");
		await Promise.all([writes.comment(target), writes.comment(target)]);
		expect(sent).toEqual(["attempt-1"]);
		expect(commentBlocker({ ...NO_COMMENT, text: "x".repeat(16_001) })).toBe(WRITES_TEXT.tooLong);
		expect(commentBlocker(NO_COMMENT)).toBeNull();
	});
});
