import { describe, expect, test } from "bun:test";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Repository } from "../src/shared/model";
import { emptyGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/** The phone's handler table as src/bun/index.ts builds it, over stand-ins that count what they are asked. */
describe("the phone's handlers", () => {
	const listed: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [{ ...sampleRepositories[0]!.worktrees[1]!, path: "/work/sample-feat", issue: { kind: "linked", tracker: "jira", key: "PROJ-1", url: "https://example.atlassian.net/browse/PROJ-1" } }] };
	const loaded: string[] = [];
	const changesAsked: unknown[] = [];
	const terminalsRead: string[] = [];
	const typed: [string, string][] = [];
	const writesAsked: Array<[string, unknown]> = [];
	const actionsAsked: Array<[string, unknown]> = [];
	const fetchAsked: string[] = [];
	const pullsAsked: string[] = [];
	const commentsAsked: unknown[] = [];
	const issuesAsked: unknown[] = [];
	const handlers = phoneHandlers({
		listRepositories: async () => [listed],
		listTerminals: () => [],
		listSidebarTags: async () => emptySidebarTags(),
		listTags: async () => [...DEFAULT_TAGS],
		includes: async path => path === listed.path,
		loadRepository: async path => (loaded.push(path), listed),
		fileChanges: {
			read: async request => (changesAsked.push(request), { outcome: "not-listed", message: "none" }),
			diff: async request => (changesAsked.push(request), { outcome: "failed", message: "none" }),
			readChangedFile: async request => (changesAsked.push(request), { outcome: "unavailable", message: "none" }),
			stage: async request => (writesAsked.push(["stage", request]), { outcome: "written", command: "git add" }),
			unstage: async request => (writesAsked.push(["unstage", request]), { outcome: "refused", message: "not listed" }),
			commit: async request => (writesAsked.push(["commit", request]), { outcome: "committed", command: "git commit", commit: "abc", short: "abc" }),
		},
		terminals: {
			read: id => (terminalsRead.push(id), id === "s1" ? { data: "hello", seq: 3, cols: 80, rows: 24 } : null),
			write: (id, data) => void typed.push([id, data]),
			open: async request => (actionsAsked.push(["open", request]), { outcome: "not-listed", message: "none" }),
		},
		runSyncAction: async request => (writesAsked.push(["sync", request]), { outcome: "done", action: request.action, moved: true, fetchFailure: null }),
		readPullSetting: async () => ({ ask: false, skip: [] }),
		listStartableAgents: async () => ["Claude"],
		readSetupWait: async path => (actionsAsked.push(["wait", path]), path === listed.path ? { agent: true, workflows: {} } : null),
		worktrees: {
			create: async request => (actionsAsked.push(["new", request]), { outcome: "cancelled" }),
			rebase: async request => (actionsAsked.push(["rebase", request]), { outcome: "failed", ran: false, failure: { command: null, diagnostic: "none", output: null } }),
			pullRequest: async request => (actionsAsked.push(["pr", request]), { outcome: "failed", ran: false, published: false, failure: { command: null, diagnostic: "none", output: null } }),
			headSubject: async request => (actionsAsked.push(["subject", request]), "Subject"),
		},
		sidebarTags: { setWorktreeTag: async request => (actionsAsked.push(["tag", request]), { outcome: "saved", tags: emptySidebarTags() }) },
		listRepositoryGroups: async () => emptyGroups(),
		readPullRequests: async path => (pullsAsked.push(path), { ok: true, worktrees: [] }),
		readPullRequestComments: async request => (commentsAsked.push(request), { ok: true, outcome: "none", branch: "feat/login" }),
		readIssue: async request => (issuesAsked.push(request), { ok: true, outcome: "none" }),
		readIssueDetails: async request => (issuesAsked.push(request), { ok: false, unsupported: true, message: "none" }),
		fetchStatuses: async () => [{ repository: listed.path, fetching: false, lastFetched: 5, failure: null }],
		fetchNow: async path => (fetchAsked.push(path), { outcome: "not-listed", message: "none" }),
	});

	test("read one repository again only when it is in the app's list, so no other folder is ever read", async () => {
		expect(await handlers.loadRepository(listed.path)).toEqual(listed);
		expect(await handlers.loadRepository("/home/someone/secret-project")).toBeNull();
		expect(await handlers.loadRepository("/work")).toBeNull();
		expect(loaded).toEqual([listed.path]);
	});

	test("answer the window's own reads", async () => {
		expect(await handlers.listRepositories(undefined)).toEqual([listed]);
		expect(await handlers.listTerminals(undefined)).toEqual([]);
		expect(await handlers.listTags(undefined)).toEqual([...DEFAULT_TAGS]);
	});

	test("the Changes reads run the window's own reads with the request as checked", async () => {
		const list = { repository: "/work/sample", worktree: "/work/sample", compare: "uncommitted" } as const;
		const file = { area: "staged", path: "a.txt", previousPath: null } as const;
		expect(await handlers.readFileChanges(list)).toEqual({ outcome: "not-listed", message: "none" });
		expect(await handlers.readFileDiff({ ...list, file })).toEqual({ outcome: "failed", message: "none" });
		expect(await handlers.readChangedFile({ ...list, file })).toEqual({ outcome: "unavailable", message: "none" });
		expect(changesAsked).toEqual([list, { ...list, file }, { ...list, file }]);
	});
	test("read a terminal and type into it through the sessions' own read and write, the write before anything is awaited", async () => {
		expect(await handlers.readTerminal("s1")).toEqual({ data: "hello", seq: 3, cols: 80, rows: 24 });
		expect(await handlers.readTerminal("gone")).toBeNull();
		expect(terminalsRead).toEqual(["s1", "gone"]);
		void handlers.writeTerminal({ id: "s1", data: "a" });
		void handlers.writeTerminal({ id: "s1", data: "b" });
		expect(typed).toEqual([["s1", "a"], ["s1", "b"]]);
	});

	test("the writes run the window's own functions with the request as checked, and the Pull setting is the saved one", async () => {
		const file = { area: "unstaged", path: "a.txt", previousPath: null } as const;
		const index = { repository: "/work/sample", worktree: "/work/sample", files: [file], shown: ["add", "--", "a.txt"] };
		const commit = { repository: "/work/sample", worktree: "/work/sample", message: "Fix", shown: ["commit", "-F", "-"] };
		const sync = { action: "pull", repository: "/work/sample", worktree: "/work/sample", target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } } as const;
		expect(await handlers.stageFiles(index)).toEqual({ outcome: "written", command: "git add" });
		expect(await handlers.unstageFiles(index)).toEqual({ outcome: "refused", message: "not listed" });
		expect(await handlers.commitStaged(commit)).toMatchObject({ outcome: "committed" });
		expect(await handlers.runSyncAction(sync)).toMatchObject({ outcome: "done", action: "pull" });
		expect(writesAsked).toEqual([["stage", index], ["unstage", index], ["commit", commit], ["sync", sync]]);
		expect(await handlers.readPullSetting(undefined)).toEqual({ ask: false, skip: [] });
	});

	test("the Actions run the window's own functions with the request as checked", async () => {
		const place = { repository: listed.path, worktree: `${listed.path}-feat` };
		expect(await handlers.listStartableAgents(undefined)).toEqual(["Claude"]);
		expect(await handlers.readSetupWait(listed.path)).toEqual({ agent: true, workflows: {} });
		expect(await handlers.readHeadSubject(place)).toBe("Subject");
		expect(await handlers.newWorktree({ repository: listed.path, name: "idea", base: null })).toEqual({ outcome: "cancelled" });
		expect(await handlers.openTerminal({ ...place, cols: 80, rows: 24 })).toMatchObject({ outcome: "not-listed" });
		expect(await handlers.rebaseWorktree({ ...place, onto: null })).toMatchObject({ outcome: "failed" });
		const pr = { ...place, title: "T", body: "", base: null, draft: true, reviewers: [] };
		expect(await handlers.createPullRequest(pr)).toMatchObject({ outcome: "failed" });
		expect(actionsAsked.map(([name]) => name)).toEqual(["wait", "subject", "new", "open", "rebase", "pr"]);
		expect(actionsAsked[5]).toEqual(["pr", pr]);
	});

	test("a tag is set only in a repository in the app's list, and is `unknown` for any other, without asking", async () => {
		const before = actionsAsked.length;
		expect(await handlers.setWorktreeTag({ repository: "/home/someone/secret", worktree: "/home/someone/secret-feat", tag: "work" })).toEqual({ outcome: "unknown" });
		expect(actionsAsked.length).toBe(before);
		const own = { repository: listed.path, worktree: `${listed.path}-feat`, tag: "work" };
		expect(await handlers.setWorktreeTag(own)).toMatchObject({ outcome: "saved" });
		expect(actionsAsked.at(-1)).toEqual(["tag", own]);
	});

	test("the pull requests, the fetch status and the groups are the window's own reads, and Fetch now is its own", async () => {
		expect(await handlers.listRepositoryGroups(undefined)).toEqual(emptyGroups());
		expect(await handlers.fetchStatuses(undefined)).toEqual([{ repository: listed.path, fetching: false, lastFetched: 5, failure: null }]);
		expect(await handlers.readPullRequests(listed.path)).toEqual({ ok: true, worktrees: [] });
		expect(await handlers.fetchNow(listed.path)).toEqual({ outcome: "not-listed", message: "none" });
		expect([pullsAsked, fetchAsked]).toEqual([[listed.path], [listed.path]]);
	});

	test("a path that is not in the app's list never reaches Fetch now or the pull request reader, which answer as they do for one they do not list", async () => {
		pullsAsked.length = 0;
		fetchAsked.length = 0;
		expect(await handlers.fetchNow("/home/someone/secret-project")).toEqual({ outcome: "not-listed", message: "/home/someone/secret-project is not a repository in this app's list. Nothing was fetched." });
		expect(await handlers.readPullRequests("/home/someone/secret-project")).toEqual({ ok: false, message: "/home/someone/secret-project is not a repository in this app's list." });
		expect([pullsAsked, fetchAsked]).toEqual([[], []]);
	});

	test("the pull request comments are the window's own read, asked with the repository and worktree the phone sent, since the reader refuses what is not listed", async () => {
		const request = { repository: listed.path, worktree: `${listed.path}-feat` };
		expect(await handlers.readPullRequestComments(request)).toEqual({ ok: true, outcome: "none", branch: "feat/login" });
		expect(commentsAsked).toEqual([request]);
	});

	test("the linked issue and its details are the window's own reads, asked with what the phone sent", async () => {
		const worktree = { repository: listed.path, worktree: `${listed.path}-feat` };
		const issue = { repository: listed.path, tracker: "jira" as const, key: "PROJ-1" };
		expect(await handlers.readIssue(worktree)).toEqual({ ok: true, outcome: "none" });
		expect(await handlers.readIssueDetails(issue)).toEqual({ ok: false, unsupported: true, message: "none" });
		expect(issuesAsked).toEqual([worktree, issue]);
	});

	test("a phone reads only the issue a listed worktree links to: any other worktree, repository, tracker, or key never reaches the tracker", async () => {
		issuesAsked.length = 0;
		expect(await handlers.readIssue({ repository: listed.path, worktree: "/home/someone/secret-project" })).toMatchObject({ ok: false });
		expect(await handlers.readIssue({ repository: "/home/someone/secret-project", worktree: `${listed.path}-feat` })).toMatchObject({ ok: false });
		const own = { repository: listed.path, tracker: "jira" as const, key: "PROJ-1" };
		for (const other of [{ ...own, key: "PROJ-2" }, { ...own, tracker: "linear" as const }, { ...own, repository: "/home/someone/secret-project" }]) {
			expect(await handlers.readIssueDetails(other)).toMatchObject({ ok: false, unsupported: false });
		}
		expect(issuesAsked).toEqual([]);
	});
});
