import type { DispatchState } from "../src/shared/dispatch";
import { describe, expect, test } from "bun:test";
import { NOT_LISTED_ISSUE } from "../src/bun/phone-handlers";
import { defaultPreferences } from "../src/shared/preferences";
import { type PartsOverrides, phoneTable } from "./support/engine-parts";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker, Repository } from "../src/shared/model";
import { emptyGroups } from "../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

const suggested = (tracker: IssueTracker, key: string, url: string): SuggestedIssue => ({
	tracker, key, url, title: "An issue", status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: null, assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus: null, milestone: null, generatedBranch: null,
});

/** The phone's handler table as src/bun/index.ts builds it, over stand-ins that count what they are asked. */
describe("the phone's handlers", () => {
	const listed: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [{ ...sampleRepositories[0]!.worktrees[1]!, path: "/work/sample-feat", issue: { kind: "linked", tracker: "jira", key: "PROJ-1", url: "https://example.atlassian.net/browse/PROJ-1" } }] };
	const loaded: string[] = [];
	const changesAsked: unknown[] = [];
	const terminalsRead: string[] = [];
	const typed: [string, string][] = [];
	const commitsAsked: unknown[] = [];
	const writesAsked: Array<[string, unknown]> = [];
	const actionsAsked: Array<[string, unknown]> = [];
	const fetchAsked: string[] = [];
	const pullsAsked: string[] = [];
	const workflowsAsked: Array<[string, string]> = [];
	const botsAsked: unknown[][] = [];
	const commentsAsked: unknown[] = [];
	const issuesAsked: unknown[] = [];
	const sourcesAsked: Array<[string, unknown]> = [];
	const movesAsked: Array<[string, unknown]> = [];
	/** What the tracker lists to the next `listIssues`. */
	let tracked: SuggestedIssue[] = [];
	const filesAsked: Array<[string, unknown]> = [];
	const chopsAsked: Array<[string, unknown]> = [];
	let useChops = true;
	const placesAsked: unknown[][] = [];
	const arenasAsked: Array<[string, unknown]> = [];
	const branches = [{ selector: "main", kind: "local" }, { selector: "feat", kind: "local" }, { selector: "origin/remote-only", kind: "remote" }] as const;
	const sources: PartsOverrides = {
		shown: { list: async () => [listed], reload: async path => (loaded.push(path), listed) },
		repositories: {
			includes: async path => path === listed.path,
			agentOf: async () => null,
			listGroups: async () => emptyGroups(),
			reorder: async (...args) => (placesAsked.push(["repositories", ...args]), { outcome: "saved" }),
			reorderWorktrees: async (...args) => (placesAsked.push(["worktrees", ...args]), { outcome: "saved" }),
			place: async (...args) => (placesAsked.push(["place", ...args]), { outcome: "overridden" }),
			moveGroup: async (...args) => (placesAsked.push(["group", ...args]), { outcome: "too-deep" }),
		},
		readBranches: async path => (sourcesAsked.push(["branches", path]), path === listed.path ? [...branches] : null),
		preferences: { load: async () => ({ ...defaultPreferences(), useChops }), save: async () => ({ outcome: "failed", message: "not used" }) },
		fileChanges: {
			read: async request => (changesAsked.push(request), { outcome: "not-listed", message: "none" }),
			diff: async request => (changesAsked.push(request), { outcome: "failed", message: "none" }),
			image: async request => (changesAsked.push(request), { outcome: "absent" }),
			readChangedFile: async request => (changesAsked.push(request), { outcome: "unavailable", message: "none" }),
			stage: async request => (writesAsked.push(["stage", request]), { outcome: "written", command: "git add" }),
			unstage: async request => (writesAsked.push(["unstage", request]), { outcome: "refused", message: "not listed" }),
			commit: async request => (writesAsked.push(["commit", request]), { outcome: "committed", command: "git commit", commit: "abc", short: "abc" }),
			resolveConflict: async request => (writesAsked.push(["resolveConflict", request]), { outcome: "written", command: "git add" }),
			finishOperation: async request => (writesAsked.push(["finishOperation", request]), { outcome: "finished", command: "git rebase --continue" }),
			discard: async request => (writesAsked.push(["discard", request]), { outcome: "refused", message: "none" }),
		},
		phone: {
			commitHistory: {
				read: async request => (commitsAsked.push(request), { outcome: "empty" }),
				files: async request => (commitsAsked.push(request), { outcome: "read", message: "One", files: [], more: false }),
				fileDiff: async request => (commitsAsked.push(request), { outcome: "failed", message: "none" }),
				image: async request => (commitsAsked.push(request), { outcome: "absent" }),
			},
			textSearch: { search: async request => (filesAsked.push(["text", request]), { outcome: "found", matches: [], cut: null }) },
		},
		terminals: {
			list: () => [],
			read: id => (terminalsRead.push(id), id === "s1" ? { data: "hello", seq: 3, cols: 80, rows: 24 } : null),
			write: (id, data) => void typed.push([id, data]),
			open: async request => (actionsAsked.push(["open", request]), { outcome: "not-listed", message: "none" }),
			close: async id => void actionsAsked.push(["close", id]),
			rename: () => null,
			sessionStarts: async () => ({ agents: [{ name: "Claude", program: "claude" }], multiplexers: ["tmux"] }),
			locateAgents: async () => [],
		},
		done: { preview: async () => ({ outcome: "failed", failure: { command: null, diagnostic: "none", output: null } }), apply: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "none", output: null } }) },
		runSyncAction: async request => (writesAsked.push(["sync", request]), { outcome: "done", action: request.action, moved: true, fetchFailure: null }),
		find: { known: async () => null, fresh: async () => null },
		files: { stamp: async () => "missing", read: async request => (filesAsked.push(["read", request]), { outcome: "missing", path: request.path, message: "none" }), readImage: async request => (filesAsked.push(["image", request]), { outcome: "missing", path: request.path, message: "none" }) },
		folders: { list: async request => (filesAsked.push(["folder", request]), { outcome: "listed", folder: request.folder, entries: [], more: 0 }) },
		fileList: { list: async request => (filesAsked.push(["files", request]), { outcome: "listed", files: [], complete: true }) },
		worktrees: {
			create: async request => (actionsAsked.push(["new", request]), { outcome: "cancelled" }),
			open: async request => (actionsAsked.push(["open-worktree", request]), { outcome: "cancelled" }),
			rebase: async request => (actionsAsked.push(["rebase", request]), { outcome: "failed", ran: false, failure: { command: null, diagnostic: "none", output: null } }),
			headSubject: async request => (actionsAsked.push(["subject", request]), "Subject"),
		},
		createPullRequest: async request => (actionsAsked.push(["pr", request]), { outcome: "failed", ran: false, published: false, failure: { command: null, diagnostic: "none", output: null } }),
		sidebarTags: {
			list: async () => emptySidebarTags(),
			setWorktreeTag: async request => (actionsAsked.push(["tag", request]), { outcome: "saved", tags: emptySidebarTags() }),
			setHeaderColor: async (target, color) => (actionsAsked.push(["color", { target, color }]), { outcome: "saved", tags: emptySidebarTags() }),
		},
		chops: { run: async request => (chopsAsked.push(["run", request]), { outcome: "no-chop", message: "none" }) },
		reads: {
			listTags: async () => [...DEFAULT_TAGS],
			readPullSetting: async () => ({ ask: false, skip: [] }),
			readShowIgnoredFiles: async () => true,
			listStartableAgents: async () => ["Claude"],
			readSetupWait: async path => (actionsAsked.push(["wait", path]), path === listed.path ? { agent: true, workflows: {} } : null),
			listWorkflows: async path => (workflowsAsked.push(["list", path]), { ok: true, workflows: [{ name: "review", description: null, agent: { kind: "command", command: "claude", args: ["--x"] } }] }),
			listChops: async request => (chopsAsked.push(["list", request]), { outcome: "not-listed", message: "none" }),
			readIssueTrackers: async path => (sourcesAsked.push(["trackers", path]), { ok: true, defaultTracker: "github", available: ["github"], githubRepository: "o/r", githubProject: null }),
			listIssues: async request => (sourcesAsked.push(["list", request]), { ok: true, outcome: "found", issues: tracked, truncated: false, sprint: null }),
			searchIssues: async request => (sourcesAsked.push(["search", request]), { ok: true, outcome: "found", issues: [], truncated: false }),
			readPullRequests: async path => (pullsAsked.push(path), { ok: true, worktrees: [] }),
			readPullRequestComments: async request => (commentsAsked.push(request), { ok: true, outcome: "none", branch: "feat/login" }),
			readIssue: async request => (issuesAsked.push(request), { ok: true, outcome: "none" }),
			readIssueDetails: async request => (issuesAsked.push(request), { ok: false, unsupported: true, message: "none" }),
			readMoveSupport: async (repository, tracker) => (movesAsked.push(["support", [repository, tracker]]), { ok: true, support: "any-direction" }),
			readIssueStatuses: async request => (movesAsked.push(["statuses", request]), { ok: true, outcome: "found", statuses: [] }),
			createIssue: async (repository, request) => (movesAsked.push(["create", [repository, request]]), { outcome: "unsupported" }),
			listIssuePeople: async () => ({ ok: false, unsupported: false, message: "none" }),
			updateIssue: async (repository, key, update) => (movesAsked.push(["update", [repository, key, update]]), { outcome: "failed", reason: "failed", message: "none", detail: null }),
			fetchStatuses: async () => [{ repository: listed.path, fetching: false, lastFetched: 5, failure: null }],
			fetchNow: async path => (fetchAsked.push(path), { outcome: "not-listed", message: "none" }),
			listHostFolders: async () => ({ outcome: "failed", message: "not used" }),
			listSleepingAgents: async () => (arenasAsked.push(["sleeping", null]), ["w1"]),
		},
		unsavedWorktrees: () => [],
		changed: () => undefined,
		unsavedOnDesktop: () => 0,
		addRepositoryFolder: async () => ({ outcome: "failed", message: "not used" }),
		removeRepository: async () => ({ outcome: "failed", message: "not used" }),
		listArenas: async repository => (arenasAsked.push(["list", repository]), { state: "listed", arenas: [] }),
		arenas: {
			inspect: async request => (arenasAsked.push(["inspect", request]), { state: "failed", message: "none" }),
			pick: async () => { throw new Error("A phone's pick goes through the window."); },
		},
		windowPick: {
			pick: async request => (arenasAsked.push(["pick", request]), { outcome: "picked", pick: { name: request.arena, winner: request.winner, attempts: [], rename: null, renameReason: null } }),
			whyNot: () => () => null,
		},
		botOverviews: { read: async path => (botsAsked.push(["read", path]), { state: "listed", bots: [] }), share: async () => undefined },
		botSwitch: {
			byWindow: async () => { throw new Error("A phone's switch is byPhone."); },
			byPhone: async (repository, name, on, whyGone) => (botsAsked.push(["switch", repository, name, on, whyGone()]), { ok: true }),
		},
	};
	const handlers = phoneTable(sources);

	test("read one repository again only when it is in the app's list, so no other folder is ever read", async () => {
		expect(await handlers.loadRepository(listed.path)).toEqual(listed);
		expect(await handlers.loadRepository("/home/someone/secret-project")).toBeNull();
		expect(await handlers.loadRepository("/work")).toBeNull();
		expect(loaded).toEqual([listed.path]);
	});

	test("chops are listed and run by the window's own functions, only for a listed repository, and none runs while Use chops is off (issue 916)", async () => {
		const request = { repository: listed.path, worktree: listed.path, chop: "Test", cols: 80, rows: 24, shown: { kind: "command", text: "bun test", agent: null } } as const;
		expect(await handlers.listChops({ repository: listed.path })).toEqual({ outcome: "not-listed", message: "none" });
		expect(await handlers.readChopOptions(listed.path)).toMatchObject({ use: true });
		expect(await handlers.readChopOptions("/elsewhere")).toBeNull();
		expect(await handlers.runChop(request)).toEqual({ outcome: "no-chop", message: "none" });
		expect(chopsAsked).toEqual([["list", { repository: listed.path }], ["run", request]]);
		chopsAsked.length = 0;
		// A repository that is not listed goes to the chops, which answer `not-listed` themselves (tests/chops.test.ts).
		const elsewhere = { ...request, repository: "/elsewhere" };
		await handlers.runChop(elsewhere);
		expect(chopsAsked).toEqual([["run", elsewhere]]);
		chopsAsked.length = 0;
		useChops = false;
		expect(await handlers.runChop(request)).toMatchObject({ outcome: "unsupported", message: expect.stringContaining("Use chops is off") });
		expect(chopsAsked).toEqual([]);
		useChops = true;
	});

	test("a move runs the window's own call, with what the phone sent as its arguments, and answers what it answers (issue 913)", async () => {
		expect(await handlers.reorderRepositories({ order: ["/b", "/a"] })).toEqual({ outcome: "saved" });
		expect(await handlers.reorderWorktrees({ repository: "/a", order: ["/a/2", "/a/1"] })).toEqual({ outcome: "saved" });
		expect(await handlers.placeRepository({ path: "/a", group: null, order: ["/b", "/a"] })).toEqual({ outcome: "overridden" });
		expect(await handlers.moveRepositoryGroup({ id: "g1", parent: "g2", before: null })).toEqual({ outcome: "too-deep" });
		expect(placesAsked).toEqual([["repositories", ["/b", "/a"]], ["worktrees", "/a", ["/a/2", "/a/1"]], ["place", "/a", null, ["/b", "/a"]], ["group", "g1", "g2", null]]);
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
	test("the commit history reads run the main process's own with the request as checked", async () => {
		const place = { repository: "/work/sample", worktree: "/work/sample" };
		const commit = "a".repeat(40);
		const file = { kind: "modified" as const, path: "a.txt", previousPath: null };
		const page = { ...place, scope: "branch" as const, ref: null, tips: null, skip: 0 };
		expect(await handlers.readCommitHistory(page)).toEqual({ outcome: "empty" });
		expect(await handlers.readCommitFiles({ ...place, commit })).toEqual({ outcome: "read", message: "One", files: [], more: false });
		expect(await handlers.readCommitFileDiff({ ...place, commit, file })).toEqual({ outcome: "failed", message: "none" });
		expect(commitsAsked).toEqual([page, { ...place, commit }, { ...place, commit, file }]);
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

	test("workflows are the window's own read (issue 918)", async () => {
		expect(await handlers.listWorkflows(listed.path)).toEqual({ ok: true, workflows: [{ name: "review", description: null, agent: { kind: "command", command: "claude", args: ["--x"] } }] });
		expect(workflowsAsked).toEqual([["list", listed.path]]);
	});

	test("the Actions run the window's own functions with the request as checked", async () => {
		const place = { repository: listed.path, worktree: `${listed.path}-feat` };
		expect(await handlers.listStartableAgents(undefined)).toEqual(["Claude"]);
		expect(await handlers.listSessionStarts(undefined)).toEqual({ agents: [{ name: "Claude", program: "claude" }], multiplexers: ["tmux"] });
		expect(await handlers.readSetupWait(listed.path)).toEqual({ agent: true, workflows: {} });
		expect(await handlers.readHeadSubject(place)).toBe("Subject");
		expect(await handlers.newWorktree({ repository: listed.path, name: "idea", base: null })).toEqual({ outcome: "cancelled" });
		expect(await handlers.openTerminal({ ...place, cols: 80, rows: 24 }, () => null)).toMatchObject({ outcome: "not-listed" });
		expect(await handlers.rebaseWorktree({ ...place, onto: null })).toMatchObject({ outcome: "failed" });
		const pr = { ...place, title: "T", body: "", base: null, draft: true, reviewers: [] };
		expect(await handlers.createPullRequest(pr)).toMatchObject({ outcome: "failed" });
		expect(actionsAsked.map(([name]) => name)).toEqual(["wait", "subject", "new", "open", "rebase", "pr"]);
		expect(actionsAsked[5]).toEqual(["pr", pr]);
		// Issue 820: the base named goes on as it is.
		await handlers.rebaseWorktree({ ...place, onto: "refs/heads/main" });
		await handlers.newWorktree({ repository: listed.path, name: "idea", base: "refs/heads/feat" });
		expect(actionsAsked.slice(6)).toEqual([["rebase", { ...place, onto: "refs/heads/main" }], ["new", { repository: listed.path, name: "idea", base: "refs/heads/feat" }]]);
	});

	test("closeTerminal runs the sessions' own close with the id (issue 813)", async () => {
		const before = actionsAsked.length;
		expect(await handlers.closeTerminal("s1")).toBeUndefined();
		expect(actionsAsked.slice(before)).toEqual([["close", "s1"]]);
	});

	test("a tag is the window's own", async () => {
		const own = { repository: listed.path, worktree: `${listed.path}-feat`, tag: "work" };
		expect(await handlers.setWorktreeTag(own)).toMatchObject({ outcome: "saved" });
		expect(actionsAsked.at(-1)).toEqual(["tag", own]);
	});

	test("a header color is the window's own, for a repository or a group", async () => {
		const own = { target: { kind: "repository", path: listed.path }, color: "#12ab34" } as const;
		expect(await handlers.setHeaderColor(own)).toMatchObject({ outcome: "saved" });
		expect(actionsAsked.at(-1)).toEqual(["color", own]);
		const group = { target: { kind: "group", id: "g-1" }, color: null } as const;
		expect(await handlers.setHeaderColor(group)).toMatchObject({ outcome: "saved" });
		expect(actionsAsked.at(-1)).toEqual(["color", group]);
	});

	test("the file browser's reads run the window's own readers with the request as checked, and the ignored setting is the saved one", async () => {
		filesAsked.length = 0;
		const place = { repository: listed.path, worktree: listed.path };
		expect(await handlers.readShowIgnoredFiles(undefined)).toBe(true);
		expect(await handlers.listWorktreeFolder({ ...place, folder: "src", ignored: true })).toEqual({ outcome: "listed", folder: "src", entries: [], more: 0 });
		expect(await handlers.listWorktreeFiles({ ...place, ignored: false })).toEqual({ outcome: "listed", files: [], complete: true });
		expect(await handlers.readWorktreeFile({ ...place, path: "a.ts" })).toMatchObject({ outcome: "missing" });
		expect(await handlers.readImageFile({ ...place, path: "a.png" })).toMatchObject({ outcome: "missing" });
		expect(await handlers.searchWorktreeText({ ...place, query: "needle" })).toEqual({ outcome: "found", matches: [], cut: null });
		expect(filesAsked.map(([name]) => name)).toEqual(["folder", "files", "read", "image", "text"]);
		expect(filesAsked[3]).toEqual(["image", { ...place, path: "a.png" }]);
	});

	test("the pull requests, the fetch status and the groups are the window's own reads, and Fetch now is its own", async () => {
		expect(await handlers.listRepositoryGroups(undefined)).toEqual(emptyGroups());
		expect(await handlers.fetchStatuses(undefined)).toEqual([{ repository: listed.path, fetching: false, lastFetched: 5, failure: null }]);
		expect(await handlers.readPullRequests(listed.path)).toEqual({ ok: true, worktrees: [] });
		expect(await handlers.fetchNow(listed.path)).toEqual({ outcome: "not-listed", message: "none" });
		expect([pullsAsked, fetchAsked]).toEqual([[listed.path], [listed.path]]);
	});

	test("a repository that is not in the app's list goes to the window's own parts, which refuse it themselves, as they do for the window (issue 1036)", async () => {
		const other = "/home/someone/secret-project";
		for (const asked of [pullsAsked, fetchAsked, workflowsAsked, movesAsked, sourcesAsked, arenasAsked, botsAsked, actionsAsked]) asked.length = 0;
		await handlers.fetchNow(other);
		await handlers.readPullRequests(other);
		await handlers.listWorkflows(other);
		await handlers.readMoveSupport({ repository: other, tracker: "jira" });
		await handlers.readIssueTrackers(other);
		await handlers.listIssues({ repository: other, tracker: "github", list: "open" });
		await handlers.searchIssues({ repository: other, tracker: "github", text: "x" });
		await handlers.listArenas(other);
		await handlers.inspectArena({ repository: other, arena: "demo" });
		await handlers.pickArena({ repository: other, arena: "demo", winner: "codex-1", takeName: false }, () => null);
		await handlers.setBotEnabled({ repository: other, name: "bug-fixer", on: true }, () => null);
		await handlers.setWorktreeTag({ repository: other, worktree: `${other}-feat`, tag: "work" });
		await handlers.setHeaderColor({ target: { kind: "repository", path: other }, color: 2 });
		expect([pullsAsked, fetchAsked, workflowsAsked, movesAsked.map(([name]) => name)]).toEqual([[other], [other], [["list", other]], ["support"]]);
		expect(sourcesAsked.map(([name]) => name)).toEqual(["trackers", "list", "search"]);
		expect(arenasAsked.map(([name]) => name)).toEqual(["list", "inspect", "pick"]);
		expect(botsAsked).toEqual([["switch", other, "bug-fixer", true, null]]);
		expect(actionsAsked.map(([name]) => name)).toEqual(["tag", "color"]);
		// The branch list is the core's own check: Git is never asked of a folder that is not listed.
		sourcesAsked.length = 0;
		expect(await handlers.listBranches(other)).toBeNull();
		expect(sourcesAsked).toEqual([]);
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

	test("before any list is read, a phone reads only the issue a listed worktree links to: any other worktree, repository, tracker, or key never reaches the tracker", async () => {
		issuesAsked.length = 0;
		expect(await handlers.readIssue({ repository: listed.path, worktree: "/home/someone/secret-project" })).toMatchObject({ ok: false });
		expect(await handlers.readIssue({ repository: "/home/someone/secret-project", worktree: `${listed.path}-feat` })).toMatchObject({ ok: false });
		const own = { repository: listed.path, tracker: "jira" as const, key: "PROJ-1" };
		for (const other of [{ ...own, key: "PROJ-2" }, { ...own, tracker: "linear" as const }, { ...own, repository: "/home/someone/secret-project" }]) {
			expect(await handlers.readIssueDetails(other)).toMatchObject({ ok: false, unsupported: false });
		}
		expect(issuesAsked).toEqual([]);
	});

	test("an issue a phone has listed can be read, have its statuses read, and be moved, and no other can (issue 919)", async () => {
		movesAsked.length = 0;
		const asks = { repository: listed.path, tracker: "jira" as const, key: "ENG-7" };
		const update = { tracker: "jira" as const, status: "Done", anyDirection: true };
		expect(await handlers.readIssueStatuses(asks)).toMatchObject({ ok: false, unsupported: false, message: NOT_LISTED_ISSUE });
		expect(await handlers.updateIssue({ repository: listed.path, key: "ENG-7", update }, () => null)).toMatchObject({ outcome: "failed", message: `${NOT_LISTED_ISSUE} Nothing was changed.` });
		expect(movesAsked).toEqual([]);
		tracked = [suggested("jira", "ENG-7", "https://example.atlassian.net/browse/ENG-7")];
		await handlers.listIssues({ repository: listed.path, tracker: "jira", list: "sprint" });
		issuesAsked.length = 0;
		await handlers.readIssueDetails(asks);
		expect(issuesAsked).toEqual([asks]);
		expect(await handlers.readIssueStatuses(asks)).toMatchObject({ ok: true });
		await handlers.updateIssue({ repository: listed.path, key: "ENG-7", update }, () => null);
		expect(movesAsked).toEqual([["statuses", asks], ["update", [listed.path, "ENG-7", update]]]);
		// Neither another tracker's issue of that key, nor another repository's.
		for (const other of [{ ...asks, tracker: "linear" as const }, { ...asks, repository: "/home/someone/secret-project" }, { ...asks, key: "ENG-8" }]) expect(await handlers.readIssueStatuses(other)).toMatchObject({ ok: false });
		expect(movesAsked).toHaveLength(2);
	});

	test("a GitHub issue of another repository on the Project never stands for this repository's issue of the same number", async () => {
		movesAsked.length = 0;
		const update = { tracker: "github" as const, status: "Done", anyDirection: true };
		tracked = [suggested("github", "12", "https://github.com/other/place/issues/12")];
		await handlers.listIssues({ repository: listed.path, tracker: "github", list: "sprint" });
		expect(await handlers.updateIssue({ repository: listed.path, key: "12", update }, () => null)).toMatchObject({ outcome: "failed" });
		expect(await handlers.readIssueStatuses({ repository: listed.path, tracker: "github", key: "12" })).toMatchObject({ ok: false });
		expect(movesAsked).toEqual([]);
		tracked = [suggested("github", "12", "https://github.com/o/r/issues/12")];
		await handlers.listIssues({ repository: listed.path, tracker: "github", list: "sprint" });
		await handlers.updateIssue({ repository: listed.path, key: "12", update }, () => null);
		expect(movesAsked).toHaveLength(1);
		tracked = [];
	});

	test("making an issue, and a comment or an assignee, ask whether they may still run after the read before them (issue 1166)", async () => {
		movesAsked.length = 0;
		const request = { tracker: "jira" as const, title: "A bug", body: "" };
		const create = (repository: string, why: string | null, attempt: string) => handlers.createIssue({ repository, request, attempt }, () => why);
		expect(await create("/home/someone/secret-project", null, "a".repeat(16))).toMatchObject({ outcome: "failed", reason: "refused", message: expect.stringContaining("No issue was made.") });
		expect(await create(listed.path, "Off now.", "b".repeat(16))).toEqual({ outcome: "failed", reason: "refused", message: "Off now. No issue was made." });
		expect(movesAsked).toEqual([]);
		// The same attempt again is the first one's answer; another attempt makes another issue.
		const made = [create(listed.path, null, "c".repeat(16)), create(listed.path, null, "c".repeat(16))];
		expect(await Promise.all(made)).toEqual([{ outcome: "unsupported" }, { outcome: "unsupported" }]);
		expect(movesAsked).toEqual([["create", [listed.path, request]]]);
		tracked = [suggested("jira", "ENG-7", "https://example.atlassian.net/browse/ENG-7")];
		await handlers.listIssues({ repository: listed.path, tracker: "jira", list: "sprint" });
		movesAsked.length = 0;
		const comment = { repository: listed.path, key: "ENG-7", update: { tracker: "jira" as const, comment: "Hi" }, attempt: "d".repeat(16) };
		expect(await handlers.updateIssue({ ...comment, attempt: "e".repeat(16) }, () => "Off now.")).toMatchObject({ outcome: "failed", reason: "refused", message: "Off now. Nothing was changed." });
		expect(movesAsked).toEqual([]);
		await handlers.updateIssue(comment, () => null);
		await handlers.updateIssue(comment, () => null);
		expect(movesAsked).toEqual([["update", [listed.path, "ENG-7", comment.update]]]);
		// An assignment carries no attempt: the same one again changes nothing more.
		await handlers.updateIssue({ repository: listed.path, key: "ENG-7", update: { tracker: "jira", assignee: "none" } }, () => null);
		expect(movesAsked).toHaveLength(2);
		tracked = [];
	});

	test("which moves Timber makes is the window's own read", async () => {
		expect(await handlers.readMoveSupport({ repository: listed.path, tracker: "jira" })).toEqual({ ok: true, support: "any-direction" });
	});

	test("the issue reads and the branch list are the window's own", async () => {
		sourcesAsked.length = 0;
		const list = { repository: listed.path, tracker: "github", list: "open" } as const;
		expect(await handlers.readIssueTrackers(listed.path)).toMatchObject({ ok: true });
		expect(await handlers.listIssues(list)).toMatchObject({ ok: true, outcome: "found" });
		expect(await handlers.searchIssues({ repository: listed.path, tracker: "github", text: "x" })).toMatchObject({ ok: true });
		expect(await handlers.listBranches(listed.path)).toEqual([...branches]);
		expect(sourcesAsked.map(([name]) => name)).toEqual(["trackers", "list", "search", "branches"]);
	});

	test("opening a branch runs only for a listed local or remote branch of a listed repository, and refuses a path, a ticket, or an unlisted name without running", async () => {
		actionsAsked.length = 0;
		const refused = (diagnostic: string) => ({ outcome: "failed" as const, failure: { command: null, diagnostic, output: null }, worktree: null, created: false, setupSkipped: false });
		for (const selector of [`${listed.path}-feat`, "/etc", "github:42", "ENG-42", "origin/missing", "fea", "Main"]) {
			expect(await handlers.openWorktree({ repository: listed.path, selector })).toEqual(refused(`${selector} is not a branch of this repository. Nothing was run.`));
		}
		expect(await handlers.openWorktree({ repository: "/home/someone/secret", selector: "main" })).toEqual(refused("/home/someone/secret is not a repository in this app's list. Nothing was run."));
		expect(actionsAsked).toEqual([]);
		for (const selector of ["feat", "origin/remote-only"]) expect(await handlers.openWorktree({ repository: listed.path, selector })).toEqual({ outcome: "cancelled" });
		expect(actionsAsked).toEqual([["open-worktree", { repository: listed.path, selector: "feat" }], ["open-worktree", { repository: listed.path, selector: "origin/remote-only" }]]);
	});

	test("opening a branch refuses, without running, when the branches cannot be read", async () => {
		actionsAsked.length = 0;
		const unreadable = phoneTable({ ...sources, readBranches: async () => null });
		expect(await unreadable.openWorktree({ repository: listed.path, selector: "main" })).toMatchObject({ outcome: "failed", failure: { diagnostic: "Could not read the branches of the repository. Nothing was run." } });
		expect(actionsAsked).toEqual([]);
	});

	test("the arena reads and the pick run the window's own functions with the request as checked, for a repository in the list (issue 920)", async () => {
		arenasAsked.length = 0;
		const pick = { repository: listed.path, arena: "demo", winner: "codex-1", takeName: true };
		expect(await handlers.listArenas(listed.path)).toEqual({ state: "listed", arenas: [] });
		expect(await handlers.inspectArena({ repository: listed.path, arena: "demo" })).toEqual({ state: "failed", message: "none" });
		expect(await handlers.listSleepingAgents(undefined)).toEqual(["w1"]);
		expect(await handlers.pickArena(pick, () => null)).toMatchObject({ outcome: "picked", pick: { name: "demo", winner: "codex-1" } });
		expect(arenasAsked).toEqual([["list", listed.path], ["inspect", { repository: listed.path, arena: "demo" }], ["sleeping", null], ["pick", pick]]);
	});

	test("a repository's bots and a bot's switch run the window's own, the switch as a phone presses it (issue 917)", async () => {
		botsAsked.length = 0;
		expect(await handlers.readBotOverview(listed.path)).toEqual({ state: "listed", bots: [] });
		expect(await handlers.setBotEnabled({ repository: listed.path, name: "bug-fixer", on: false }, () => "gone")).toEqual({ ok: true });
		expect(botsAsked).toEqual([["read", listed.path], ["switch", listed.path, "bug-fixer", false, "gone"]]);
	});

	test("the saved agents' commands are answered only while Orchestration is on (issue 1237)", async () => {
		const table = (showOrchestration: boolean) => phoneTable({
			...sources,
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration, agents: [{ name: "Codex", command: "codex --search" }] }) },
			terminals: { locateAgents: async () => [] },
		});
		expect(await table(true).readDispatchAgents(undefined)).toEqual([{ name: "Codex", command: "codex --search", lookup: { state: "not-found" } }]);
		expect(await table(false).readDispatchAgents(undefined)).toEqual([]);
	});

	test("where Dispatch stands is answered without its failures, only while Orchestration is on, and never for a repository not listed (issue 1093)", async () => {
		const state: DispatchState = { repository: listed.path, starting: [], failures: [{ tracker: "github", key: "51", kind: "not-created", message: "what a command printed" }], workers: [], queue: [], limit: 3, taken: 0, notOffered: [] };
		const table = (showOrchestration: boolean) => phoneTable({
			...sources,
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration }) },
			dispatches: { read: async (path: string) => path === listed.path ? state : null },
		});
		expect(await table(true).readShowOrchestration(undefined)).toBe(true);
		expect(await table(true).readDispatches(listed.path)).toEqual({ ...state, failures: [] });
		expect(await table(true).readDispatches("/not/listed")).toBeNull();
		expect(await table(false).readShowOrchestration(undefined)).toBe(false);
		expect(await table(false).readDispatches(listed.path)).toBeNull();
		// Issue 1560: a task of the plan that did not start is told by its name alone.
		state.failures.push({ tracker: "github", key: "52", delegated: "GH-52", kind: "agent", message: "what a command printed", worktree: "/w" });
		expect(await table(true).readDispatches(listed.path)).toEqual({ ...state, failures: [], notStarted: ["GH-52"] });
	});
});
