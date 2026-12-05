import { describe, expect, test } from "bun:test";
import { issueAssignmentFor, linkFound, newBranchProblem } from "../src/mainview/engine/mock-commands";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Issue } from "../src/shared/issues";
import type { IssueLink, NewWorktreeRequest, Worktree } from "../src/shared/model";

const repository = sampleRepositories[0]!;
const primary = repository.worktrees.find(worktree => worktree.primary)!;
const linked = repository.worktrees.find(worktree => !worktree.primary && worktree.branch !== null)!;
const issue = (extra: Partial<Issue> = {}): Issue => ({
	tracker: "github", key: "12", url: "https://github.com/acme/app/issues/12", title: "A thing", status: { name: "Open", category: "open" }, assignee: null, ...extra,
});
const request = (extra: Partial<NewWorktreeRequest> = {}): NewWorktreeRequest => ({ repository: repository.path, name: "github:12", base: null, ...extra });
const link = (key: string): Extract<IssueLink, { kind: "linked" }> => ({ kind: "linked", tracker: "github", key, url: `https://github.com/acme/app/issues/${key}` });

describe("issueAssignmentFor", () => {
	test("a closed issue is refused unless closed issues are allowed", () => {
		const closed = issue({ status: { name: "Closed", category: "closed" } });
		expect(issueAssignmentFor(closed, request())).toEqual({ refused: "GitHub issue GH-12 is closed. Rerun with -c to start work on it anyway. Nothing was created." });
		expect(issueAssignmentFor(closed, request({ allowClosed: true }))).toEqual({ assignment: undefined });
	});

	test("a branch must start with the issue's id", () => {
		expect(issueAssignmentFor(issue({ tracker: "jira", key: "TIM-3" }), request({ branch: "other" })))
			.toEqual({ refused: "Branch name other must start with TIM-3-. No worktree was created." });
		expect(issueAssignmentFor(issue(), request({ branch: "GH-12-a-thing" }))).toEqual({ assignment: undefined });
	});

	test("an issue assigned to someone else is refused when asked to assign, with the assignment not attempted, in Timber's words", () => {
		const refusal = {
			refused: "GitHub issue GH-12 is assigned to someone. Nothing was created.\nTo replace them with you, rerun with --reassign.",
			fields: { assignment: { tracker: "github", key: "12", result: "not-attempted", me: "octo-sam", previous: ["someone"], diagnostic: null } },
		};
		expect(issueAssignmentFor(issue({ assignee: "someone" }), request({ assign: "assign" }))).toEqual(refusal);
		// --reassign replaces them, as Timber does.
		expect(issueAssignmentFor(issue({ assignee: "someone" }), request({ assign: "reassign" }))).toEqual({ assignment: { result: "reassigned", me: "octo-sam", previous: ["someone"], diagnostic: null } });
	});

	test("the assignment says whose the issue was", () => {
		expect(issueAssignmentFor(issue(), request({ assign: "assign" }))).toEqual({ assignment: { result: "assigned", me: "octo-sam", previous: [], diagnostic: null } });
		expect(issueAssignmentFor(issue({ assignee: "octo-sam" }), request({ assign: "assign" })))
			.toEqual({ assignment: { result: "already-mine", me: "octo-sam", previous: ["octo-sam"], diagnostic: null } });
	});
});

describe("newBranchProblem", () => {
	test("a blank branch is refused", () => {
		expect(newBranchProblem(repository, "")).toBe("Invalid branch name: branch name must not be blank.");
	});

	test("a branch checked out already is refused", () => {
		expect(newBranchProblem(repository, linked.branch!)).toBe(`Branch ${linked.branch} is already checked out at ${linked.path}. Use timber open instead.`);
	});

	test("a new branch goes on", () => {
		expect(newBranchProblem(repository, "brand-new")).toBeNull();
	});
});

describe("linkFound", () => {
	const unlinked: Worktree = { ...linked, issue: { kind: "none" } };

	test("nothing changes without a worktree or a link", () => {
		expect(linkFound(undefined, link("1"))).toEqual({ found: undefined, replaced: undefined });
		expect(linkFound(unlinked, null)).toEqual({ found: unlinked, replaced: undefined });
	});

	test("the primary worktree is refused", () => {
		expect(linkFound(primary, link("1"))).toEqual({ refused: "The primary worktree cannot be linked to an issue." });
	});

	test("a worktree linked to another issue is refused", () => {
		expect(linkFound({ ...linked, issue: link("2") }, link("1"))).toEqual({
			refused: "This worktree is already linked to github:2; nothing was changed. Rerun with --replace-issue to replace the link.",
		});
	});

	test("the link is saved on the worktree, also when it is the same one", () => {
		const replaced = { ...unlinked, issue: link("1") };
		expect(linkFound(unlinked, link("1"))).toEqual({ found: replaced, replaced });
		expect(linkFound({ ...linked, issue: link("1") }, link("1"))).toEqual({ found: replaced, replaced });
	});
});
