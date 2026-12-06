import { describe, expect, test } from "bun:test";
import { EDITING_CAVEAT, describeEditing, describeReview, describeSubagents } from "../src/mainview/row-activity-format";
import type { ChildStatus } from "../src/shared/program-status";
import { reviewChildren } from "../src/shared/session-status";
import type { TerminalSession } from "../src/shared/terminal";

type State = "idle" | "working" | "done" | "blocked" | "error";
const child = (id: string, state: State, more: Partial<Omit<ChildStatus, "id" | "state">> = {}): ChildStatus =>
	({ id, state, kind: null, progress: null, app: null, title: null, message: null, ...more });
const running = (children: ChildStatus[]): Pick<TerminalSession, "state" | "children"> => ({ state: { kind: "running" }, children });
const exited = (children: ChildStatus[]): Pick<TerminalSession, "state" | "children"> => ({ state: { kind: "exited", exitCode: 0, signal: null }, children });

describe("the subagents mark (issue 559)", () => {
	test("counts the children that run, in the most urgent one's status, each named in its tooltip", () => {
		const marks = describeSubagents("Issue lookup", running([child("review", "working", { title: "review" }), child("tests", "working", { title: "tests" })]));
		expect(marks).toEqual({
			count: 2,
			status: { kind: "working", progress: null },
			title: "Issue lookup: 2 subagents running.\nreview: working\ntests: working",
			sentence: "2 subagents running: review working; tests working",
		});
	});

	test("takes the Needs you status of a child that needs you, says so, and names a child without a title by its path", () => {
		const marks = describeSubagents("Portability", running([
			child("review", "blocked", { kind: "permission", title: "review" }),
			child("explore", "working", { title: "explore" }),
			child("agent-2/lint", "working"),
		]));
		expect(marks?.count).toBe(3);
		expect(marks?.status).toEqual({ kind: "needs-you", reason: "permission" });
		expect(marks?.title).toBe("Portability: 3 subagents, 1 needs you.\nreview: needs you: approval\nexplore: working\nagent-2/lint: working");
		expect(marks?.sentence).toBe("3 subagents, 1 needs you: review needs you: approval; explore working; agent-2/lint working");
	});

	test("counts a child that reported an error, as the chip does, but not a Done or Idle one", () => {
		const marks = describeSubagents("Codex", running([child("a", "done"), child("b", "idle"), child("c", "error", { title: "lint" })]));
		expect(marks).toEqual({ count: 1, status: { kind: "error" }, title: "Codex: 1 subagent, 1 error.\nlint: error", sentence: "1 subagent, 1 error: lint error" });
	});

	test("is not there with no child, only finished ones, or once the session exited", () => {
		expect(describeSubagents("Codex", running([]))).toBeNull();
		expect(describeSubagents("Codex", running([child("a", "done")]))).toBeNull();
		expect(describeSubagents("Codex", exited([child("a", "working")]))).toBeNull();
		expect(describeSubagents("Codex", { state: { kind: "running" } })).toBeNull();
	});
});

describe("the review mark (issue 559)", () => {
	test("a running child whose title or path has the word review or reviewer, in any case, reviews", () => {
		const children = [
			child("a", "working", { title: "Review the diff" }),
			child("b", "working", { title: "code reviewer" }),
			child("agent-3/review", "working"),
			child("c", "working", { title: "preview server" }),
			child("d", "working", { title: "reviews" }),
			child("e", "working", { title: "tests" }),
			child("code_review", "working"),
			child("f", "working", { title: "codeReview" }),
			child("g", "working", { title: "ReviewAgent" }),
			child("h", "working", { title: "REVIEWER" }),
		];
		expect(reviewChildren(running(children)).map(found => found.id)).toEqual(["a", "b", "agent-3/review", "code_review", "f", "g", "h"]);
	});

	test("only while it runs: a Done or Error reviewer, or one of an exited session, does not review", () => {
		expect(reviewChildren(running([child("review", "done"), child("review/2", "error"), child("reviewer", "idle")]))).toEqual([]);
		expect(reviewChildren(exited([child("review", "working")]))).toEqual([]);
	});

	test("says the review in words, with what the reviewer said", () => {
		const review = describeReview("Issue lookup", running([child("review", "working", { title: "review", message: "Reading the diff" }), child("tests", "working")]));
		expect(review).toEqual({
			status: { kind: "working", progress: null },
			title: "Issue lookup: reviewing.\nreview: working, Reading the diff",
			sentence: "Reviewing",
		});
	});

	test("takes the most urgent reviewer's status, so one that needs you colors it", () => {
		const review = describeReview("Portability", running([
			child("review", "working", { title: "review" }),
			child("review/2", "blocked", { kind: "permission", title: "second review", message: "approve Bash: bun run test" }),
		]));
		expect(review?.status).toEqual({ kind: "needs-you", reason: "permission" });
		expect(review?.title).toBe("Portability: the review needs you.\nreview: working\nsecond review: needs you: approval, approve Bash: bun run test");
		expect(review?.sentence).toBe("The review needs you");
	});

	test("is not there with no reviewer", () => {
		expect(describeReview("Codex", running([child("tests", "working")]))).toBeNull();
	});
});

describe("the editing mark (issue 559)", () => {
	test("says how many files changed this turn, and that the watcher cannot tell whose edit it is", () => {
		expect(describeEditing(3)).toEqual({ count: 3, title: `Editing: 3 files changed this turn.\n${EDITING_CAVEAT}`, sentence: "Editing: 3 files changed this turn" });
		expect(describeEditing(1)?.sentence).toBe("Editing: 1 file changed this turn");
	});

	test("is not there for none, or when it is not known", () => {
		expect(describeEditing(0)).toBeNull();
		expect(describeEditing(null)).toBeNull();
	});
});
