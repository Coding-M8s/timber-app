import { describe, expect, test } from "bun:test";
import { COMMAND_TEXT_LIMIT } from "../src/shared/terminal";
import { MAX_BODY_LENGTH, MAX_COMMAND_LENGTH, MAX_NAME_LENGTH, MAX_PATH_LENGTH, readHeadSubjectParams, readHeaderColorParams, readIssueListParams, readIssueMoveParams, readIssueSearchParams, readMoveSupportParams, readNewWorktreeParams, readOpenTerminalParams, readOpenWorktreeParams, readPullRequestParams, readRebaseParams, readRepositoryParam, readWorktreeTagParams } from "../src/shared/phone/action-params";
import { SEARCH_TEXT_LIMIT } from "../src/shared/issue-search";
import { PHONE_METHODS } from "../src/shared/phone/methods";

const place = { repository: "/r", worktree: "/r-feat" };
const pr = { ...place, title: "Add it", body: "Why", base: "main", draft: false, reviewers: [] as string[] };
const shell = { ...place, cols: 80, rows: 24 };

/** The reason a reader gives for a request it does not take. */
function reason(read: (params: unknown) => unknown, params: unknown): string {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("The reader took a request it should refuse.");
}

describe("what a phone may send for the Actions", () => {
	test("a head subject and a repository take exactly their shapes", () => {
		expect(readHeadSubjectParams(place)).toEqual(place);
		expect(reason(readHeadSubjectParams, { ...place, extra: 1 })).toContain("extra");
		expect(reason(readHeadSubjectParams, { repository: "/r" })).toContain("worktree");
		expect(readRepositoryParam("/r")).toBe("/r");
		expect(reason(readRepositoryParam, "")).toContain("path");
		expect(reason(readRepositoryParam, { repository: "/r" })).toContain("path");
		expect(reason(readRepositoryParam, "x".repeat(MAX_PATH_LENGTH + 1))).toContain(String(MAX_PATH_LENGTH));
	});

	test("a new worktree takes a name on Timber's base, or the base named, and nothing else", () => {
		expect(readNewWorktreeParams({ repository: "/r", name: "  my idea ", base: null })).toEqual({ repository: "/r", name: "  my idea ", base: null });
		for (const extra of ["branch", "assign", "allowClosed"]) expect(reason(readNewWorktreeParams, { repository: "/r", name: "n", base: null, [extra]: "x" })).toContain(extra);
		// Issue 820: any base the window's Start from can send, as typed. Timber judges it.
		for (const base of ["main", "origin/main", "refs/heads/feat", "a".repeat(40)]) expect(readNewWorktreeParams({ repository: "/r", name: "n", base })).toEqual({ repository: "/r", name: "n", base });
		for (const base of ["", "  ", 4, ["main"], "x".repeat(MAX_NAME_LENGTH + 1)]) expect(reason(readNewWorktreeParams, { repository: "/r", name: "n", base })).toContain("base");
		expect(reason(readNewWorktreeParams, { repository: "/r", name: "n" })).toContain("base");
		expect(reason(readNewWorktreeParams, { repository: "/r", name: "   ", base: null })).toContain("name");
		expect(reason(readNewWorktreeParams, { repository: "/r", name: "x".repeat(MAX_NAME_LENGTH + 1), base: null })).toContain("name");
		expect(readNewWorktreeParams({ repository: "/r", name: "x".repeat(MAX_NAME_LENGTH), base: null }).name).toHaveLength(MAX_NAME_LENGTH);
		expect(reason(readNewWorktreeParams, { name: "n", base: null })).toContain("repository");
	});

	test("a tag takes three non-empty texts and a path of at most 4096", () => {
		expect(readWorktreeTagParams({ ...place, tag: "review" })).toEqual({ ...place, tag: "review" });
		expect(reason(readWorktreeTagParams, { ...place, tag: "" })).toContain("tag");
		expect(reason(readWorktreeTagParams, { ...place, tag: "a", extra: 1 })).toContain("extra");
		expect(reason(readWorktreeTagParams, { ...place, worktree: "x".repeat(MAX_PATH_LENGTH + 1), tag: "a" })).toContain("worktree");
		expect(reason(readWorktreeTagParams, { ...place, tag: 3 })).toContain("tag");
	});

	test("a terminal is a shell, one saved agent, or setup, at 80 by 24", () => {
		expect(readOpenTerminalParams(shell)).toEqual(shell);
		expect(readOpenTerminalParams({ ...shell, agent: "Claude" })).toEqual({ ...shell, agent: "Claude" });
		expect(readOpenTerminalParams({ ...shell, timberWorktreeSetup: {} })).toEqual({ ...shell, timberWorktreeSetup: {} });
		expect(reason(readOpenTerminalParams, { ...shell, cols: 100 })).toContain("80");
		expect(reason(readOpenTerminalParams, { ...shell, rows: 30 })).toContain("24");
		expect(reason(readOpenTerminalParams, { ...place })).toContain("80");
		expect(reason(readOpenTerminalParams, { ...shell, agent: "" })).toContain("agent");
		expect(reason(readOpenTerminalParams, { ...shell, agent: 4 })).toContain("agent");
	});

	test("a terminal refuses every other field of the window's OpenTerminalRequest, and an agent with setup", () => {
		const others: Record<string, unknown> = {
			arenaAttempt: { arena: "a", attempt: "b" },
			resume: "00000000-0000-4000-8000-000000000000",
			name: "Mine",
			restore: { worktree: "w", index: 0 },
			review: "text",
			future: true,
		};
		for (const [key, value] of Object.entries(others)) expect(reason(readOpenTerminalParams, { ...shell, [key]: value })).toContain(key);
		expect(reason(readOpenTerminalParams, { ...shell, timberWorktreeSetup: null })).toContain("setup");
		expect(reason(readOpenTerminalParams, { ...shell, timberWorktreeSetup: [] })).toContain("setup");
		expect(reason(readOpenTerminalParams, { ...shell, agent: "Claude", timberWorktreeSetup: {} })).toContain("not more");
	});

	test("a terminal may be one saved multiplexer or one typed command, alone (issue 950)", () => {
		expect(readOpenTerminalParams({ ...shell, multiplexer: "tmux" })).toEqual({ ...shell, multiplexer: "tmux" });
		expect(readOpenTerminalParams({ ...shell, command: "npm run dev" })).toEqual({ ...shell, command: "npm run dev" });
		expect(readOpenTerminalParams({ ...shell, command: "x".repeat(COMMAND_TEXT_LIMIT) }).command).toHaveLength(COMMAND_TEXT_LIMIT);
		expect(reason(readOpenTerminalParams, { ...shell, multiplexer: "" })).toContain("multiplexer");
		expect(reason(readOpenTerminalParams, { ...shell, multiplexer: 3 })).toContain("multiplexer");
		expect(reason(readOpenTerminalParams, { ...shell, multiplexer: "x".repeat(MAX_NAME_LENGTH + 1) })).toContain("multiplexer");
		for (const bad of ["", "   ", 7, null, ["ls"], "x".repeat(COMMAND_TEXT_LIMIT + 1), "ls\nrm -rf x", "ls\r", "ls\tx", "ls\u0007", "ls\u202e"]) {
			expect(reason(readOpenTerminalParams, { ...shell, command: bad })).toContain("command");
		}
		for (const both of [{ agent: "Claude", command: "ls" }, { multiplexer: "tmux", command: "ls" }, { agent: "Claude", multiplexer: "tmux" }, { timberWorktreeSetup: {}, command: "ls" }]) {
			expect(reason(readOpenTerminalParams, { ...shell, ...both })).toContain("not more");
		}
	});

	const badNames = ["", " ", "Review", "-x", "--agent", "a b", "x;y", "../x", 4, null, undefined, ["review"], "x".repeat(MAX_NAME_LENGTH + 1)];

	test("a workflow is a name in Timber's form wherever a request takes one, and never an option (issue 918)", () => {
		expect(readNewWorktreeParams({ repository: "/r", name: "n", base: null, workflow: "review" })).toEqual({ repository: "/r", name: "n", base: null, workflow: "review" });
		expect(readOpenWorktreeParams({ repository: "/r", selector: "foo", workflow: "review" })).toEqual({ repository: "/r", selector: "foo", workflow: "review" });
		expect(readOpenTerminalParams({ ...shell, timberWorktreeSetup: { workflow: "review" } })).toEqual({ ...shell, timberWorktreeSetup: { workflow: "review" } });
		for (const workflow of badNames) {
			expect(reason(readNewWorktreeParams, { repository: "/r", name: "n", base: null, workflow })).toContain("workflow");
			expect(reason(readOpenWorktreeParams, { repository: "/r", selector: "foo", workflow })).toContain("workflow");
			expect(reason(readOpenTerminalParams, { ...shell, timberWorktreeSetup: { workflow } })).toContain("workflow");
			expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow } })).toContain("workflow");
		}
		expect(reason(readOpenTerminalParams, { ...shell, timberWorktreeSetup: { workflow: "review", force: true } })).toContain("force");
	});

	test("a workflow's agent is the workflow and the agent for one that sets none, never another agent in its place or a prompt (issue 918)", () => {
		for (const workflowAgent of [{ workflow: "review", shown: "claude --x" }, { workflow: "review", agent: "Claude", shown: null }]) expect(readOpenTerminalParams({ ...shell, workflowAgent })).toEqual({ ...shell, workflowAgent });
		for (const [key, value] of [["override", true], ["prompt", "rm -rf"], ["command", "sh"]] as const) expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review", agent: "Claude", shown: null, [key]: value } })).toContain(key);
		for (const value of [null, [], "review", {}]) expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: value })).toContain("workflow");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review", agent: "", shown: null } })).toContain("agent");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review" }, agent: "Claude" })).toContain("not more");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review" }, timberWorktreeSetup: {} })).toContain("not more");
	});

	test("a workflow's agent says what the phone showed: a command, or null with the agent to start (issue 918)", () => {
		for (const shown of [undefined, "", " ", 3, ["claude"], "x".repeat(MAX_COMMAND_LENGTH + 1)]) expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review", shown } })).toContain("shown");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review" } })).toContain("shown");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review", shown: null } })).toContain("agent");
		expect(reason(readOpenTerminalParams, { ...shell, workflowAgent: { workflow: "review", agent: "Claude", shown: "claude" } })).toContain("agent");
	});

	test("listWorkflows is a read of one repository's path (issue 918)", () => {
		expect(PHONE_METHODS.listWorkflows).toMatchObject({ kind: "engine", writes: false });
		expect(PHONE_METHODS.listWorkflows.params("/r")).toEqual({ ok: true, value: "/r" });
		for (const bad of [undefined, null, "", 4, ["/r"], { repository: "/r" }, "x".repeat(MAX_PATH_LENGTH + 1)]) expect(PHONE_METHODS.listWorkflows.params(bad)).toMatchObject({ ok: false, reason: expect.stringContaining("path") });
	});

	test("a rebase is onto Timber's choice or the base named, and nothing else (issue 820)", () => {
		expect(readRebaseParams({ ...place, onto: null })).toEqual({ ...place, onto: null });
		for (const onto of ["main", "origin/main", "refs/heads/feat", "a".repeat(40)]) expect(readRebaseParams({ ...place, onto })).toEqual({ ...place, onto });
		for (const onto of ["", "  ", 4, ["main"], "x".repeat(MAX_NAME_LENGTH + 1)]) expect(reason(readRebaseParams, { ...place, onto })).toContain("onto");
		for (const extra of ["resolve", "note", "force"]) expect(PHONE_METHODS.rebaseWorktree.params({ ...place, onto: "main", [extra]: true })).toMatchObject({ ok: false, reason: expect.stringContaining(extra) });
		expect(reason(readRebaseParams, place)).toContain("onto");
		expect(reason(readRebaseParams, { ...place, onto: null, extra: 1 })).toContain("extra");
	});

	test("a pull request has a title, a body, a base or null, a draft flag, and no reviewers", () => {
		expect(readPullRequestParams(pr)).toEqual(pr);
		expect(readPullRequestParams({ ...pr, title: "", body: "", base: null, draft: true }).title).toBe("");
		expect(reason(readPullRequestParams, { ...pr, reviewers: ["octo"] })).toContain("reviewers");
		expect(reason(readPullRequestParams, { ...pr, reviewers: undefined })).toContain("reviewers");
		expect(reason(readPullRequestParams, { ...pr, draft: "yes" })).toContain("draft");
		expect(reason(readPullRequestParams, { ...pr, title: "x".repeat(MAX_NAME_LENGTH + 1) })).toContain("title");
		expect(reason(readPullRequestParams, { ...pr, body: "x".repeat(MAX_BODY_LENGTH + 1) })).toContain("body");
		expect(reason(readPullRequestParams, { ...pr, base: "x".repeat(MAX_NAME_LENGTH + 1) })).toContain("base");
		expect(reason(readPullRequestParams, { ...pr, base: 4 })).toContain("base");
		expect(reason(readPullRequestParams, { ...pr, assignees: [] })).toContain("assignees");
		expect(readPullRequestParams({ ...pr, body: "x".repeat(MAX_BODY_LENGTH) }).body).toHaveLength(MAX_BODY_LENGTH);
	});

	test("closeTerminal takes only a session's id (issue 813)", () => {
		expect(PHONE_METHODS.closeTerminal.params("s1")).toEqual({ ok: true, value: "s1" });
		for (const bad of [undefined, null, "", 3, {}, { id: "s1" }, ["s1"]]) expect(PHONE_METHODS.closeTerminal.params(bad)).toEqual({ ok: false });
	});

	test("a header color takes one repository or group and one color or null, and nothing else (issue 912)", () => {
		const repository = { kind: "repository", path: "/r" } as const;
		const group = { kind: "group", id: "g-1" } as const;
		for (const color of [1, 2, 3, 4, 5, "#0a1b2c", null] as const) expect(readHeaderColorParams({ target: repository, color })).toEqual({ target: repository, color });
		expect(readHeaderColorParams({ target: group, color: 4 })).toEqual({ target: group, color: 4 });
		for (const color of [0, 6, 1.5, "1", "#0A1B2C", "#abc", "#12345g", "red", undefined, [], {}, true]) expect(reason(readHeaderColorParams, { target: repository, color })).toContain("color");
		expect(reason(readHeaderColorParams, { target: repository })).toContain("color");
		expect(reason(readHeaderColorParams, { target: repository, color: 1, extra: 1 })).toContain("extra");
		expect(reason(readHeaderColorParams, { target: { ...repository, id: "g" }, color: 1 })).toContain("id");
		expect(reason(readHeaderColorParams, { target: { ...group, path: "/r" }, color: 1 })).toContain("path");
		expect(reason(readHeaderColorParams, { target: { kind: "worktree", path: "/r" }, color: 1 })).toContain("repository or a group");
		expect(reason(readHeaderColorParams, { target: { path: "/r" }, color: 1 })).toContain("repository or a group");
		// An arena's header has a color on the desktop (issue 891), but never from a phone.
		expect(reason(readHeaderColorParams, { target: { kind: "arena", repository: "/r", name: "a" }, color: 1 })).toContain("repository or a group");
		expect(reason(readHeaderColorParams, { target: { kind: "repository", path: "" }, color: 1 })).toContain("path");
		expect(reason(readHeaderColorParams, { target: { kind: "repository", path: "x".repeat(MAX_PATH_LENGTH + 1) }, color: 1 })).toContain("path");
		expect(reason(readHeaderColorParams, { target: { kind: "group", id: "" }, color: 1 })).toContain("id");
		expect(reason(readHeaderColorParams, { target: { kind: "group", id: "x".repeat(MAX_NAME_LENGTH + 1) }, color: 1 })).toContain("id");
		expect(reason(readHeaderColorParams, { target: "/r", color: 1 })).toContain("fields");
		expect(reason(readHeaderColorParams, null)).toContain("fields");
		expect(PHONE_METHODS.setHeaderColor).toMatchObject({ kind: "engine", writes: true });
		expect(PHONE_METHODS.setHeaderColor.params({ target: repository, color: 2 })).toEqual({ ok: true, value: { target: repository, color: 2 } });
		expect(PHONE_METHODS.setHeaderColor.params({ target: repository, color: 9 })).toMatchObject({ ok: false });
	});

	test("the allowlist lists them as reads and writes, and its params keep the reasons", () => {
		for (const method of ["listStartableAgents", "listSessionStarts", "readSetupWait", "readHeadSubject"] as const) expect(PHONE_METHODS[method]).toMatchObject({ kind: "engine", writes: false });
		for (const method of ["newWorktree", "setWorktreeTag", "openTerminal", "closeTerminal", "rebaseWorktree", "createPullRequest"] as const) expect(PHONE_METHODS[method]).toMatchObject({ kind: "engine", writes: true });
		expect(PHONE_METHODS.listStartableAgents.params()).toEqual({ ok: true, value: undefined });
		expect(PHONE_METHODS.listSessionStarts.params()).toEqual({ ok: true, value: undefined });
		expect(PHONE_METHODS.openTerminal.params({ ...shell, command: "ls\nrm" })).toMatchObject({ ok: false, reason: expect.stringContaining("one line") });
		expect(PHONE_METHODS.readSetupWait.params("/r")).toEqual({ ok: true, value: "/r" });
		expect(PHONE_METHODS.readSetupWait.params("")).toMatchObject({ ok: false });
		expect(PHONE_METHODS.openTerminal.params({ ...shell, arenaAttempt: {} })).toMatchObject({ ok: false, reason: expect.stringContaining("arenaAttempt") });
		// A saved multiplexer starts from a phone only by name in openTerminal (issue 950), never with a new worktree, and no method writes settings (issue 131).
		expect(PHONE_METHODS.openTerminal.params({ ...shell, multiplexer: "tmux" })).toEqual({ ok: true, value: { ...shell, multiplexer: "tmux" } });
		expect(PHONE_METHODS.newWorktree.params({ repository: "/r", name: "n", base: null, multiplexer: "tmux" })).toMatchObject({ ok: false });
		expect(Object.keys(PHONE_METHODS).filter(name => /preferences|settings|multiplexer/i.test(name))).toEqual([]);
		expect(PHONE_METHODS.newWorktree.params({ repository: "/r", name: "n", base: null })).toEqual({ ok: true, value: { repository: "/r", name: "n", base: null } });
	});

	test("an issue list takes a repository, a tracker, and one of the board's lists, a label only with the open issues (issue 919), and refuses every other key of the window's request", () => {
		for (const list of ["open", "assigned", "my-sprint", "sprint"] as const) expect(readIssueListParams({ repository: "/r", tracker: "jira", list })).toEqual({ repository: "/r", tracker: "jira", list });
		for (const tracker of ["github", "jira", "linear"] as const) expect(readIssueListParams({ repository: "/r", tracker, list: "open" }).tracker).toBe(tracker);
		for (const extra of ["boardFilters", "savedFilters", "milestone", "sprint", "assignee"]) expect(reason(readIssueListParams, { repository: "/r", tracker: "github", list: "open", [extra]: ["1"] })).toContain(extra);
		expect(readIssueListParams({ repository: "/r", tracker: "github", list: "open", label: "bug" })).toEqual({ repository: "/r", tracker: "github", list: "open", label: "bug" });
		expect(reason(readIssueListParams, { repository: "/r", tracker: "github", list: "sprint", label: "bug" })).toBe("A phone asks for a label only with the open issues.");
		for (const label of ["", 7, null, ["bug"], "a\nb", "x".repeat(1000)]) expect(reason(readIssueListParams, { repository: "/r", tracker: "github", list: "open", label })).toContain("label");
		expect(reason(readIssueListParams, { repository: "/r", tracker: "github", list: "closed" })).toContain("list");
		expect(reason(readIssueListParams, { repository: "/r", tracker: "github" })).toContain("list");
		expect(reason(readIssueListParams, { repository: "/r", tracker: "gitlab", list: "open" })).toContain("tracker");
		expect(reason(readIssueListParams, { repository: "/r", list: "open" })).toContain("tracker");
		expect(reason(readIssueListParams, { tracker: "github", list: "open" })).toContain("repository");
		expect(reason(readIssueListParams, "/r")).toContain("fields");
	});

	test("which moves Timber makes is asked with a repository and a tracker, and nothing else (issue 919)", () => {
		expect(readMoveSupportParams({ repository: "/r", tracker: "jira" })).toEqual({ repository: "/r", tracker: "jira" });
		expect(reason(readMoveSupportParams, { repository: "/r", tracker: "gitlab" })).toContain("tracker");
		expect(reason(readMoveSupportParams, { tracker: "jira" })).toContain("repository");
		expect(reason(readMoveSupportParams, { repository: "/r", tracker: "jira", key: "ENG-1" })).toContain("key");
		expect(reason(readMoveSupportParams, null)).toContain("fields");
	});

	test("a phone's issue update is a move and no other write: an assignee, a comment, or a field is refused (issue 919)", () => {
		const update = { tracker: "jira", status: "In Review", anyDirection: true };
		const move = { repository: "/r", key: "ENG-1", update };
		expect(readIssueMoveParams(move)).toEqual(move as ReturnType<typeof readIssueMoveParams>);
		for (const extra of ["comment", "assign", "labels", "priority", "sprint", "milestone"]) expect(reason(readIssueMoveParams, { ...move, update: { ...update, [extra]: "x" } })).toContain(extra);
		for (const status of ["", 3, null, "a\nb", "x".repeat(101)]) expect(reason(readIssueMoveParams, { ...move, update: { ...update, status } })).toContain("status");
		for (const key of ["", "--help", "../x", "12", 12, "ENG-1; rm"]) expect(reason(readIssueMoveParams, { ...move, key })).toContain("key");
		for (const anyDirection of [undefined, "true", 1]) expect(reason(readIssueMoveParams, { ...move, update: { ...update, anyDirection } })).toContain("anyDirection");
		expect(reason(readIssueMoveParams, { ...move, update: { status: "Done", anyDirection: true } })).toContain("tracker");
		expect(reason(readIssueMoveParams, { ...move, update: "Done" })).toBeTruthy();
		expect(reason(readIssueMoveParams, { ...move, repository: "" })).toContain("repository");
		expect(reason(readIssueMoveParams, { ...move, force: true })).toContain("force");
		expect(PHONE_METHODS.updateIssue).toMatchObject({ kind: "engine", writes: true });
	});

	test("an issue search takes a repository, a tracker, and text of 1 to SEARCH_TEXT_LIMIT characters, counted as characters", () => {
		expect(readIssueSearchParams({ repository: "/r", tracker: "linear", text: "login bug" })).toEqual({ repository: "/r", tracker: "linear", text: "login bug" });
		expect(readIssueSearchParams({ repository: "/r", tracker: "github", text: "\u{1F600}".repeat(SEARCH_TEXT_LIMIT) }).text).toHaveLength(SEARCH_TEXT_LIMIT * 2);
		expect(reason(readIssueSearchParams, { repository: "/r", tracker: "github", text: "\u{1F600}".repeat(SEARCH_TEXT_LIMIT + 1) })).toContain(String(SEARCH_TEXT_LIMIT));
		expect(reason(readIssueSearchParams, { repository: "/r", tracker: "github", text: "" })).toContain("text");
		expect(reason(readIssueSearchParams, { repository: "/r", tracker: "github", text: "  " })).toContain("text");
		expect(reason(readIssueSearchParams, { repository: "/r", tracker: "github", text: 4 })).toContain("text");
		expect(reason(readIssueSearchParams, { repository: "/r", tracker: "github", text: "x", limit: 500 })).toContain("limit");
		expect(reason(readIssueSearchParams, { repository: "/r", text: "x" })).toContain("tracker");
	});

	test("opening a branch takes a repository and a selector and nothing else", () => {
		expect(readOpenWorktreeParams({ repository: "/r", selector: "origin/foo" })).toEqual({ repository: "/r", selector: "origin/foo" });
		for (const extra of ["base", "issue", "assign"]) expect(reason(readOpenWorktreeParams, { repository: "/r", selector: "foo", [extra]: "x" })).toContain(extra);
		expect(reason(readOpenWorktreeParams, { repository: "/r", selector: "" })).toContain("selector");
		expect(reason(readOpenWorktreeParams, { repository: "/r", selector: "  " })).toContain("selector");
		expect(reason(readOpenWorktreeParams, { repository: "/r", selector: "x".repeat(MAX_NAME_LENGTH + 1) })).toContain("selector");
		expect(reason(readOpenWorktreeParams, { repository: "/r" })).toContain("selector");
		expect(readOpenWorktreeParams({ repository: "/r", selector: "x".repeat(MAX_NAME_LENGTH) }).selector).toHaveLength(MAX_NAME_LENGTH);
	});

	test("a new worktree takes a branch only beside a whole issue selector (issue 1469)", () => {
		const request = { repository: "/r", name: "jira:ENG-42", base: null, branch: "ENG-42-login" };
		expect(readNewWorktreeParams(request)).toEqual(request);
		for (const name of ["ENG-42", "fix login", "jira:nope", "github:0"]) expect(reason(readNewWorktreeParams, { ...request, name })).toContain("branch");
		for (const branch of ["", "  ", "--base", 4, null, "x".repeat(MAX_NAME_LENGTH + 1)]) expect(reason(readNewWorktreeParams, { ...request, branch })).toContain("branch");
		for (const extra of ["assign", "allowClosed"]) expect(reason(readNewWorktreeParams, { ...request, [extra]: "x" })).toContain(extra);
	});

	test("the allowlist lists the issue and branch reads as reads, openWorktree as a write, and an issue worktree is newWorktree with the issue as the name", () => {
		for (const method of ["readIssueTrackers", "listIssues", "searchIssues", "listBranches"] as const) expect(PHONE_METHODS[method]).toMatchObject({ kind: "engine", writes: false });
		expect(PHONE_METHODS.openWorktree).toMatchObject({ kind: "engine", writes: true });
		expect(PHONE_METHODS.readIssueTrackers.params("/r")).toEqual({ ok: true, value: "/r" });
		expect(PHONE_METHODS.listBranches.params("")).toMatchObject({ ok: false });
		expect(PHONE_METHODS.listIssues.params({ repository: "/r", tracker: "github", list: "assigned", label: "bug" })).toMatchObject({ ok: false, reason: expect.stringContaining("label") });
		expect(PHONE_METHODS.openWorktree.params({ repository: "/r", selector: "foo", base: "main" })).toMatchObject({ ok: false, reason: expect.stringContaining("base") });
		expect(PHONE_METHODS.newWorktree.params({ repository: "/r", name: "github:42", base: null })).toEqual({ ok: true, value: { repository: "/r", name: "github:42", base: null } });
		for (const extra of ["assign", "allowClosed", "issue"]) expect(PHONE_METHODS.newWorktree.params({ repository: "/r", name: "github:42", base: null, [extra]: "x" })).toMatchObject({ ok: false });
	});
});
