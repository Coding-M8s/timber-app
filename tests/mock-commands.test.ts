import { describe, expect, test } from "bun:test";
import { actOutOpen, issueAssignmentFor, linkFound, newBranchProblem } from "../src/mainview/engine/mock-commands";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Issue } from "../src/shared/issues";
import type { BranchSuggestion, IssueLink, NewWorktreeRequest, OpenWorktreeRequest, Worktree } from "../src/shared/model";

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

describe("actOutOpen and the base", () => {
	const branches: BranchSuggestion[] = [{ selector: "feat/new", kind: "local" }, { selector: "main", kind: "local" }, { selector: "origin/main", kind: "remote" }];
	const bare = { ...repository, worktrees: repository.worktrees.filter(worktree => worktree.branch !== "main") };
	const open = (extra: Partial<OpenWorktreeRequest>, on = repository) => actOutOpen(on, { repository: on.path, selector: "feat/new", ...extra }, "succeeds", branches);

	test("a branch opened here saves the base asked for, else Timber's default", () => {
		expect(open({ base: "origin/release/0.2" }).created?.base).toEqual({ kind: "assigned", ref: "refs/remotes/origin/release/0.2" });
		expect(open({}).created?.base).toEqual({ kind: "assigned", ref: "refs/remotes/origin/main" });
	});

	test("the local branch itself is refused as a base; its remote branch is a base like any other", () => {
		const refused = actOutOpen(bare, { repository: bare.path, selector: "main", base: "refs/heads/main" }, "succeeds", branches);
		expect(refused.created).toBeNull();
		expect(refused.result.outcome === "failed" && refused.result.failure.diagnostic).toContain("Cannot use the branch main as its own base");
		expect(actOutOpen(bare, { repository: bare.path, selector: "main" }, "succeeds", branches).created?.base).toEqual({ kind: "assigned", ref: "refs/remotes/origin/main" });
	});

	test("a base for a worktree that is there is refused before the issue is looked up, and names timber base", () => {
		const acted = open({ selector: linked.path, base: "origin/main", issue: "github:999999" });
		expect(acted.created).toBeNull();
		expect(acted.result.outcome === "failed" && acted.result.failure.diagnostic).toBe(`--base applies only when timber open creates a worktree; ${linked.path} already exists and nothing was changed. Change its base with: timber base --set <ref> -- ${linked.path}`);
	});
});
