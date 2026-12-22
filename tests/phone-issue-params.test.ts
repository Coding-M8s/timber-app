import { describe, expect, test } from "bun:test";
import { MAX_BODY_LENGTH, MAX_NAME_LENGTH } from "../src/shared/phone/action-params";
import { issueUpdatePermission, readIssueAttemptParams, readIssueCreateParams, readIssuePeopleParams, readIssueUpdateParams } from "../src/shared/phone/issue-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";

/** What a phone may send to make an issue, comment on one, and assign one (issue 1166). */
const attempt = "attempt-0123456789";

function reason(read: (params: unknown) => unknown, params: unknown): string {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("The reader took a request it should refuse.");
}

describe("a new issue", () => {
	const request = { tracker: "github", title: "A bug", body: "" };
	const create = { repository: "/r", request, attempt };
	const withRequest = (change: object) => ({ ...create, request: { ...request, ...change } });

	test("takes a tracker, a title, and a description, for the person and in the sprint or not", () => {
		for (const good of [create, withRequest({ assignee: "me" }), withRequest({ sprint: "current", body: "Steps\n1. x" })]) expect(readIssueCreateParams(good)).toEqual(good as ReturnType<typeof readIssueCreateParams>);
	});

	test("takes nothing else of the window's, and no bad text", () => {
		for (const extra of ["labels", "priority", "milestone", "status", "type"]) expect(reason(readIssueCreateParams, withRequest({ [extra]: "x" }))).toContain(extra);
		for (const assignee of ["sam", "none", null, 1]) expect(reason(readIssueCreateParams, withRequest({ assignee }))).toContain("assignee");
		for (const sprint of ["none", "Sprint 4", null]) expect(reason(readIssueCreateParams, withRequest({ sprint }))).toContain("sprint");
		for (const title of ["", "  ", 3, null, "a\0b", "x".repeat(MAX_NAME_LENGTH + 1)]) expect(reason(readIssueCreateParams, withRequest({ title }))).toContain("title");
		for (const body of [undefined, null, 3, "x".repeat(MAX_BODY_LENGTH + 1)]) expect(reason(readIssueCreateParams, withRequest({ body }))).toContain("body");
		for (const tracker of [undefined, null, "gitlab"]) expect(reason(readIssueCreateParams, withRequest({ tracker }))).toContain("tracker");
		expect(reason(readIssueCreateParams, { ...create, repository: "" })).toContain("repository");
		expect(reason(readIssueCreateParams, { ...create, force: true })).toContain("force");
		for (const bad of [null, "x", { repository: "/r", attempt }, { ...create, request: "A bug" }]) expect(reason(readIssueCreateParams, bad)).toBeTruthy();
	});

	test("carries an attempt of its own", () => {
		for (const bad of [undefined, "", "short", 12, "x".repeat(65), "attempt 0123456789", "../../etc/passwd-x"]) expect(reason(readIssueCreateParams, { ...create, attempt: bad })).toContain("attempt");
		expect(readIssueAttemptParams(attempt)).toBe(attempt);
		expect(reason(readIssueAttemptParams, { attempt })).toContain("attempt");
	});
});

describe("a change of an issue", () => {
	const comment = { repository: "/r", key: "ENG-1", update: { tracker: "jira", comment: "Hi\nthere" }, attempt };
	const assign = { repository: "/r", key: "ENG-1", update: { tracker: "jira", assignee: "none" } };
	const move = { repository: "/r", key: "ENG-1", update: { tracker: "jira", status: "Done", anyDirection: true } };

	test("is a move, a comment, or an assignment, and only a move needs no permission", () => {
		for (const [good, needs] of [[move, null], [comment, "issues"], [assign, "issues"]] as const) {
			const read = readIssueUpdateParams(good);
			expect(read).toEqual(good as typeof read);
			expect(issueUpdatePermission(read)).toBe(needs);
		}
	});

	test("is one of them at a time, with no other part", () => {
		for (const extra of ["status", "assignee", "labels", "priority", "sprint", "milestone", "anyDirection"]) expect(reason(readIssueUpdateParams, { ...comment, update: { ...comment.update, [extra]: "x" } })).toContain(extra);
		for (const extra of ["status", "labels", "priority", "sprint", "milestone", "anyDirection"]) expect(reason(readIssueUpdateParams, { ...assign, update: { ...assign.update, [extra]: "x" } })).toContain(extra);
		for (const extra of ["labels", "priority", "sprint", "milestone"]) expect(reason(readIssueUpdateParams, { ...move, update: { ...move.update, [extra]: "x" } })).toContain(extra);
		for (const good of [comment, assign, move]) expect(reason(readIssueUpdateParams, { ...good, force: true })).toContain("force");
		for (const good of [assign, move]) expect(reason(readIssueUpdateParams, { ...good, attempt })).toContain("attempt");
		for (const bad of [null, "x", {}, { ...assign, update: null }, { ...assign, update: {} }]) expect(reason(readIssueUpdateParams, bad)).toBeTruthy();
	});

	test("takes no bad text, key, or tracker", () => {
		for (const bad of ["", " \n", 3, null, undefined, "a\0b", "x".repeat(MAX_BODY_LENGTH + 1)]) expect(reason(readIssueUpdateParams, { ...comment, update: { ...comment.update, comment: bad } })).toContain("comment");
		for (const bad of ["", " ", 3, null, undefined, "a\0b", "x".repeat(MAX_NAME_LENGTH + 1)]) expect(reason(readIssueUpdateParams, { ...assign, update: { ...assign.update, assignee: bad } })).toContain("assignee");
		expect(reason(readIssueUpdateParams, { ...comment, attempt: undefined })).toContain("attempt");
		for (const good of [comment, assign]) {
			for (const key of ["", "--help", "../x", "12", 12, "ENG-1; rm"]) expect(reason(readIssueUpdateParams, { ...good, key })).toContain("key");
			expect(reason(readIssueUpdateParams, { ...good, repository: "" })).toContain("repository");
			expect(reason(readIssueUpdateParams, { ...good, update: { ...good.update, tracker: "gitlab" } })).toContain("tracker");
		}
	});
});

test("the people an issue can be assigned to are asked with a repository and a tracker, and nothing else", () => {
	expect(readIssuePeopleParams({ repository: "/r", tracker: "linear" })).toEqual({ repository: "/r", tracker: "linear" });
	for (const [bad, why] of [[{ repository: "/r", tracker: "gitlab" }, "tracker"], [{ tracker: "jira" }, "repository"], [{ repository: "/r", tracker: "jira", text: "sam" }, "text"]] as const) expect(reason(readIssuePeopleParams, bad)).toContain(why);
});

test("each new call is on the allowlist with the permission, and reading how an attempt went writes nothing", () => {
	expect(PHONE_METHODS.createIssue).toMatchObject({ kind: "engine", writes: true, permission: "issues", asksAgain: "paired" });
	expect(PHONE_METHODS.listIssuePeople).toMatchObject({ kind: "engine", writes: false, permission: "issues" });
	expect(PHONE_METHODS.readIssueAttempt).toMatchObject({ kind: "socket", writes: false });
});
