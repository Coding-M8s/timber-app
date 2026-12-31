import { describe, expect, test } from "bun:test";
import type { RowArrangement } from "../src/shared/row-sort";
import type { ArenaList } from "../src/shared/arenas";
import type { CrewQuestion } from "../src/shared/crew";
import type { DispatchState } from "../src/shared/dispatch";
import type { FetchResult, RepositoryFetch } from "../src/shared/git-fetch";
import type { MergedNameColor } from "../src/shared/merged-name";
import type { PlanLimitsShown } from "../src/shared/plan-limits-shown";
import type { Repository } from "../src/shared/model";
import type { PullRequestList } from "../src/shared/pull-requests";
import { emptyGroups } from "../src/shared/repository-groups";
import type { TerminalSession } from "../src/shared/terminal";
import { DEFAULT_TAGS, type SidebarTags, type Tag, emptySidebarTags } from "../src/shared/worktree-tags";
import type { SidebarState } from "../src/shared/sidebar-state";
import { EMPTY, type ReadingEngine, type Workspace, createWorkspaceReads, withSidebarState } from "../src/phone/workspace-reads";

/** A promise and the hands that settle it, so a test says when each read answers. */
function held<T>() {
	let answer!: (value: T) => void;
	let fail!: (error: Error) => void;
	const promise = new Promise<T>((resolve, reject) => {
		answer = resolve;
		fail = reject;
	});
	return { promise, answer, fail };
}

const repository = (path: string, name = path): Repository => ({ path, name, worktrees: [] }) as unknown as Repository;
const available = (path: string): Repository => ({ path, name: path, available: true, worktrees: [] }) as unknown as Repository;
const fetchOf = (path: string, over: Partial<RepositoryFetch> = {}): RepositoryFetch => ({ repository: path, fetching: false, lastFetched: null, failure: null, ...over });
const found: PullRequestList = { ok: true, worktrees: [] };
const session = (id: string): TerminalSession => ({ id }) as unknown as TerminalSession;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** An engine whose every read waits until the test answers it, counting what was asked. */
function heldEngine() {
	const asked = {
		repositories: [] as ReturnType<typeof held<Repository[]>>[],
		terminals: [] as ReturnType<typeof held<TerminalSession[]>>[],
		loads: [] as { path: string; read: ReturnType<typeof held<Repository | null>> }[],
		statuses: [] as ReturnType<typeof held<RepositoryFetch[]>>[],
		pulls: [] as { path: string; read: ReturnType<typeof held<PullRequestList>> }[],
		fetches: [] as { path: string; read: ReturnType<typeof held<FetchResult>> }[],
		/** How many pull request reads were in flight at the most. */
		mostPulls: 0,
		pullsNow: 0,
		/** Whether the groups read fails. */
		groupsFail: false,
		/** The tag reads, held when `holdTags` is set. */
		sidebarTagReads: [] as ReturnType<typeof held<SidebarTags>>[],
		tagReads: [] as ReturnType<typeof held<Tag[]>>[],
		holdTags: false,
		/** Whether the fetch statuses wait for the test; they answer none at once otherwise. */
		holdStatuses: false,
		/** Every repository whose arenas were asked, in order, and the held reads when `holdArenas` is set; they answer an empty list at once otherwise. */
		arenaAsks: [] as string[],
		arenas: [] as { path: string; read: ReturnType<typeof held<ArenaList>> }[],
		holdArenas: false,
		arenasNow: 0,
		mostArenas: 0,
		/** What listArenas answers when it is not held, or null to throw. */
		arenaAnswer: { state: "listed", arenas: [] } as ArenaList | null,
		/** The sleeping agents' reads, held when `holdSleeping` is set; they answer none at once otherwise. */
		sleepingReads: [] as ReturnType<typeof held<string[]>>[],
		holdSleeping: false,
		sleepingFails: false,
		/** Whether Orchestration is on at the desktop: each read waits for the test when `holdOrchestration` is set. */
		orchestrationReads: [] as ReturnType<typeof held<boolean>>[],
		holdOrchestration: false,
		/** The desktop's plan limits: each read waits for the test when `holdPlanLimits` is set. */
		planLimits: { accounts: null, colors: {} } as PlanLimitsShown,
		planLimitsReads: [] as ReturnType<typeof held<PlanLimitsShown>>[],
		holdPlanLimits: false,
		/** The desktop's color of a merged name: each read waits for the test when `holdMergedName` is set. */
		mergedName: "purple" as MergedNameColor,
		rowArrangement: { groupByTag: true, sort: "my-order" } as RowArrangement | null,
		mergedNameAsks: 0,
		mergedNameReads: [] as ReturnType<typeof held<MergedNameColor>>[],
		holdMergedName: false,
		/** The crew questions' reads, held when `holdQuestions` is set; they answer none at once otherwise. */
		questionReads: [] as ReturnType<typeof held<CrewQuestion[]>>[],
		holdQuestions: false,
		/** Every repository whose dispatches were asked, and what each answers: null as a desktop with Orchestration off does. */
		dispatchAsks: [] as string[],
		dispatchAnswer: null as DispatchState | null,
	};
	const engine: ReadingEngine = {
		listRepositories: () => {
			const read = held<Repository[]>();
			asked.repositories.push(read);
			return read.promise;
		},
		listTerminals: () => {
			const read = held<TerminalSession[]>();
			asked.terminals.push(read);
			return read.promise;
		},
		listSleepingWorktrees: async () => [],
		listSidebarTags: () => {
			if (!asked.holdTags) return Promise.resolve(emptySidebarTags());
			const read = held<SidebarTags>();
			asked.sidebarTagReads.push(read);
			return read.promise;
		},
		listTags: () => {
			if (!asked.holdTags) return Promise.resolve([...DEFAULT_TAGS]);
			const read = held<Tag[]>();
			asked.tagReads.push(read);
			return read.promise;
		},
		loadRepository: path => {
			const read = held<Repository | null>();
			asked.loads.push({ path, read });
			return read.promise;
		},
		listRepositoryGroups: async () => {
			if (asked.groupsFail) throw new Error("no groups");
			return emptyGroups();
		},
		fetchStatuses: () => {
			if (!asked.holdStatuses) return Promise.resolve([]);
			const read = held<RepositoryFetch[]>();
			asked.statuses.push(read);
			return read.promise;
		},
		readPullRequests: path => {
			const read = held<PullRequestList>();
			asked.pulls.push({ path, read });
			asked.pullsNow += 1;
			asked.mostPulls = Math.max(asked.mostPulls, asked.pullsNow);
			return read.promise.finally(() => void (asked.pullsNow -= 1));
		},
		fetchNow: path => {
			const read = held<FetchResult>();
			asked.fetches.push({ path, read });
			return read.promise;
		},
		listArenas: path => {
			asked.arenaAsks.push(path);
			if (!asked.holdArenas) return asked.arenaAnswer === null ? Promise.reject(new Error("no arenas")) : Promise.resolve(asked.arenaAnswer);
			const read = held<ArenaList>();
			asked.arenas.push({ path, read });
			asked.arenasNow += 1;
			asked.mostArenas = Math.max(asked.mostArenas, asked.arenasNow);
			return read.promise.finally(() => void (asked.arenasNow -= 1));
		},
		listSleepingAgents: () => {
			if (asked.sleepingFails) return Promise.reject(new Error("no sleeping"));
			if (!asked.holdSleeping) return Promise.resolve([]);
			const read = held<string[]>();
			asked.sleepingReads.push(read);
			return read.promise;
		},
		readRowArrangement: () => (asked.rowArrangement === null ? Promise.reject(new Error("unknown method")) : Promise.resolve(asked.rowArrangement)),
		readMergedName: () => {
			asked.mergedNameAsks += 1;
			if (!asked.holdMergedName) return Promise.resolve(asked.mergedName);
			const read = held<MergedNameColor>();
			asked.mergedNameReads.push(read);
			return read.promise;
		},
		readPlanLimits: () => {
			if (!asked.holdPlanLimits) return Promise.resolve(asked.planLimits);
			const read = held<PlanLimitsShown>();
			asked.planLimitsReads.push(read);
			return read.promise;
		},
		readShowOrchestration: () => {
			if (!asked.holdOrchestration) return Promise.resolve(false);
			const read = held<boolean>();
			asked.orchestrationReads.push(read);
			return read.promise;
		},
		readCrewQuestions: () => {
			const read = held<CrewQuestion[]>();
			asked.questionReads.push(read);
			if (!asked.holdQuestions) read.answer([]);
			return read.promise;
		},
		readDispatches: path => {
			asked.dispatchAsks.push(path);
			return Promise.resolve(asked.dispatchAnswer === null ? null : { ...asked.dispatchAnswer, repository: path });
		},
	};
	return { engine, asked };
}

/** The reads over one engine, with the workspace they keep. */
function reading(start: Workspace = EMPTY) {
	const { engine, asked } = heldEngine();
	let current: ReadingEngine | null = engine;
	let workspace = start;
	const reads = createWorkspaceReads({
		engine: () => current,
		update: change => void (workspace = change(workspace)),
		shown: () => workspace.repositories,
	});
	return { engine, asked, reads, workspace: () => workspace, current: () => current, replace: () => { const next = heldEngine(); current = next.engine; return next; } };
}

describe("reading the whole workspace", () => {
	test("shows the repositories, sessions, and tags, and says it refreshes only over a list already shown", async () => {
		const page = reading();
		const loaded = page.reads.load();
		expect(page.workspace().refreshing).toBe(false);
		page.asked.terminals[0]!.answer([session("s")]);
		page.asked.repositories[0]!.answer([repository("/a")]);
		await loaded;
		expect(page.workspace()).toMatchObject({ repositories: [repository("/a")], sessions: [session("s")], problem: null, refreshing: false });
		expect(page.workspace().tags).toEqual(DEFAULT_TAGS);

		const again = page.reads.load();
		expect(page.workspace().refreshing).toBe(true);
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([]);
		await again;
		expect(page.workspace().refreshing).toBe(false);
	});

	test("says why a read failed, and an engine since replaced only stops refreshing", async () => {
		const page = reading();
		const failed = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.fail(new Error("Timber could not list"));
		await failed;
		expect(page.workspace().problem).toBe("Timber could not list");

		const page2 = reading({ ...EMPTY, repositories: [repository("/old")] });
		const late = page2.reads.load();
		page2.replace();
		page2.asked.terminals[0]!.answer([session("late")]);
		page2.asked.repositories[0]!.answer([repository("/new")]);
		await late;
		expect(page2.workspace()).toMatchObject({ repositories: [repository("/old")], sessions: [], refreshing: false });
	});

	test("does nothing without an engine", async () => {
		let workspace = EMPTY;
		const reads = createWorkspaceReads({ engine: () => null, update: change => void (workspace = change(workspace)), shown: () => null });
		await reads.load();
		expect(workspace).toBe(EMPTY);
	});
});

describe("the crew questions (issue 1236)", () => {
	const asked = (id: string) => ({ session: "s1", id, repository: "/a", worktree: "w", path: "/a/w", name: "Claude Code", text: "Go on?", askedAt: 1, waiting: null }) satisfies CrewQuestion;

	test("are read after the list, so a load never asks for more at once than the bridge takes, and one told meanwhile is newer", async () => {
		const page = reading();
		page.asked.holdQuestions = true;
		const loaded = page.reads.load();
		await settle();
		expect(page.asked.questionReads).toHaveLength(0);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		await settle();
		expect(page.asked.questionReads).toHaveLength(1);
		page.reads.crewQuestionsChanged(page.engine, [asked("told")]);
		page.asked.questionReads[0]!.answer([asked("older")]);
		await settle();
		expect(page.workspace().crewQuestions.map(each => each.id)).toEqual(["told"]);
	});

	test("leave when Orchestration is turned off, and are read again when it comes on", async () => {
		const page = reading({ ...EMPTY, repositories: [], crewQuestions: [asked("before")] });
		page.reads.orchestrationChanged(page.engine, false);
		expect(page.workspace().crewQuestions).toEqual([]);
		page.asked.holdQuestions = true;
		page.reads.orchestrationChanged(page.engine, true);
		await settle();
		page.asked.questionReads[0]!.answer([asked("again")]);
		await settle();
		expect(page.workspace().crewQuestions.map(each => each.id)).toEqual(["again"]);
	});
});

describe("reading one repository again", () => {
	test("puts it in place of the one shown", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a"), repository("/b")] });
		const reloaded = page.reads.reload(page.engine, "/b");
		await settle();
		page.asked.loads[0]!.read.answer(repository("/b", "B again"));
		await reloaded;
		expect(page.workspace().repositories?.map(each => each.name)).toEqual(["/a", "B again"]);
	});

	test("reads the whole list for a repository the page does not have, or one gone", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const unknown = page.reads.reload(page.engine, "/new");
		await settle();
		page.asked.loads[0]!.read.answer(repository("/new"));
		await unknown;
		expect(page.asked.repositories).toHaveLength(1);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a"), repository("/new")]);
		await settle();
		expect(page.workspace().repositories?.map(each => each.path)).toEqual(["/a", "/new"]);

		const gone = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[1]!.read.answer(null);
		await gone;
		expect(page.asked.repositories).toHaveLength(2);
	});

	test("counts only the newest read, never one of an engine since replaced, and shrugs off a failed one", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const first = page.reads.reload(page.engine, "/a");
		const second = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[1]!.read.answer(repository("/a", "newest"));
		await second;
		page.asked.loads[0]!.read.answer(repository("/a", "older"));
		await first;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");

		const failed = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[2]!.read.fail(new Error("gone"));
		await failed;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");

		const replaced = page.reads.reload(page.engine, "/a");
		await settle();
		page.replace();
		page.asked.loads[3]!.read.answer(repository("/a", "replaced"));
		await replaced;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");
	});

	test("waits for a whole list being read, and is read again once it answers", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const loaded = page.reads.load();
		await page.reads.reload(page.engine, "/a");
		expect(page.asked.loads).toHaveLength(0);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a", "listed")]);
		await loaded;
		expect(page.asked.loads.map(each => each.path)).toEqual(["/a"]);
		await settle();
		page.asked.loads[0]!.read.answer(repository("/a", "after the list"));
		await settle();
		expect(page.workspace().repositories?.[0]?.name).toBe("after the list");
	});

	test("a read that answers while a whole list is read waits for it too", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const reloaded = page.reads.reload(page.engine, "/a");
		await settle();
		const loaded = page.reads.load();
		page.asked.loads[0]!.read.answer(repository("/a", "before the list"));
		await reloaded;
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a", "listed")]);
		await loaded;
		expect(page.workspace().repositories?.[0]?.name).toBe("listed");
		expect(page.asked.loads).toHaveLength(2);
	});
});

describe("the pull requests, the fetch status, and the groups", () => {
	type Page = ReturnType<typeof reading>;
	/** A page whose list answered with these repositories; the pull request reads it asked are held. */
	async function listed(paths: string[], hold = false) {
		const page = reading();
		page.asked.holdStatuses = hold;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer(paths.map(available));
		await loaded;
		await settle();
		return page;
	}
	/** Answer every pull request read asked so far, and those asked after, until none is left. */
	async function answerAll(page: Page, list: PullRequestList = found) {
		let answered = 0;
		for (let round = 0; round < 8; round += 1) {
			await settle();
			for (const each of page.asked.pulls.slice(answered)) each.read.answer(list);
			answered = page.asked.pulls.length;
		}
	}

	test("reads each repository's pull requests after the list has answered, two at a time, never all at once, and load does not wait for them", async () => {
		const page = await listed(["/a", "/b", "/c", "/d"]);
		expect(page.workspace().repositories).toHaveLength(4);
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a", "/b"]);
		page.asked.pulls[0]!.read.answer(found);
		await settle();
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a", "/b", "/c"]);
		await answerAll(page);
		expect(Object.keys(page.workspace().pullRequests).sort()).toEqual(["/a", "/b", "/c", "/d"]);
		expect(page.asked.mostPulls).toBe(2);
	});

	test("one repository's read that answered it cannot is its own problem text and never fails the list; one that threw with no list yet is too", async () => {
		const page = await listed(["/a", "/b"]);
		page.asked.pulls[0]!.read.fail(new Error("Timber is not ready"));
		page.asked.pulls[1]!.read.answer({ ok: false, message: "Not signed in." });
		await settle();
		expect(page.workspace().pullRequests).toEqual({ "/a": { ok: false, message: "Timber is not ready" }, "/b": { ok: false, message: "Not signed in." } });
		expect(page.workspace().problem).toBeNull();
	});

	test("a read that threw leaves the list kept before as it was; a newer answer that says it cannot read replaces it", async () => {
		const page = await listed(["/a"]);
		await answerAll(page);
		const first = page.reads.readPulls(page.engine, "/a");
		await settle();
		page.asked.pulls[1]!.read.fail(new Error("Timber did not answer in time."));
		await first;
		expect(page.workspace().pullRequests["/a"]).toEqual(found);
		const second = page.reads.readPulls(page.engine, "/a");
		await settle();
		page.asked.pulls[2]!.read.answer({ ok: false, message: "Not signed in." });
		await second;
		expect(page.workspace().pullRequests["/a"]).toEqual({ ok: false, message: "Not signed in." });
	});

	test("a whole list read again reads pull requests only for a repository that has none yet", async () => {
		const page = await listed(["/a", "/b"]);
		await answerAll(page);
		expect(page.asked.pulls).toHaveLength(2);
		const again = page.reads.load();
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer(["/a", "/b", "/c"].map(available));
		await again;
		await answerAll(page);
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a", "/b", "/c"]);
		// A repository that left forgets its list, and comes back with a read of its own.
		const third = page.reads.load();
		page.asked.terminals[2]!.answer([]);
		page.asked.repositories[2]!.answer(["/a"].map(available));
		await third;
		expect(Object.keys(page.workspace().pullRequests)).toEqual(["/a"]);
	});

	test("a whole list read again reads pull requests again for a repository whose list could not be read", async () => {
		const page = await listed(["/a", "/b"]);
		page.asked.pulls[0]!.read.fail(new Error("The desktop is busy."));
		page.asked.pulls[1]!.read.answer({ ok: false, message: "Timber is not ready" });
		await settle();
		const again = page.reads.load();
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer(["/a", "/b"].map(available));
		await again;
		await answerAll(page);
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a", "/b", "/a", "/b"]);
		expect(page.workspace().pullRequests).toEqual({ "/a": found, "/b": found });
	});

	test("reads pull requests of no repository that is unavailable", async () => {
		const page = reading();
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([available("/a"), { ...available("/b"), available: false }]);
		await loaded;
		await settle();
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a"]);
	});

	test("a fetch that ended reads that repository's pull requests again, one that is not over or that changed nothing does not", async () => {
		const page = await listed(["/a"]);
		await answerAll(page);
		page.reads.fetchChanged(page.engine, fetchOf("/a", { fetching: true }));
		expect(page.asked.pulls).toHaveLength(1);
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 5 }));
		await settle();
		expect(page.asked.pulls).toHaveLength(2);
		page.asked.pulls[1]!.read.answer({ ok: false, message: "later" });
		await settle();
		expect(page.workspace().pullRequests["/a"]).toEqual({ ok: false, message: "later" });
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 5 }));
		expect(page.asked.pulls).toHaveLength(2);
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 5, failure: { kind: "offline", message: "no", at: 9 } }));
		await settle();
		expect(page.asked.pulls).toHaveLength(3);
		expect(page.workspace().fetches["/a"]?.failure?.kind).toBe("offline");
	});

	test("reads of one repository never overlap: one asked meanwhile runs after, once", async () => {
		const page = await listed(["/a"]);
		await answerAll(page);
		const first = page.reads.readPulls(page.engine, "/a");
		await settle();
		void page.reads.readPulls(page.engine, "/a");
		void page.reads.readPulls(page.engine, "/a");
		expect(page.asked.pulls).toHaveLength(2);
		page.asked.pulls[1]!.read.answer(found);
		await settle();
		expect(page.asked.pulls).toHaveLength(3);
		page.asked.pulls[2]!.read.answer(found);
		await first;
		expect(page.asked.pulls).toHaveLength(3);
	});

	test("an engine that replaced another starts from nothing: its reads are never swallowed by one the old engine still has running, and the old lists and fetches go", async () => {
		const page = await listed(["/a"]);
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 3 }));
		await settle();
		// The old engine's read of /a is still running when the new engine reads the same repository.
		expect(page.asked.pulls).toHaveLength(1);
		const fresh = page.replace();
		const loaded = page.reads.load();
		fresh.asked.terminals[0]!.answer([]);
		fresh.asked.repositories[0]!.answer([available("/a")]);
		await loaded;
		await settle();
		expect(page.workspace().pullRequests).toEqual({});
		expect(page.workspace().fetches).toEqual({});
		expect(fresh.asked.pulls.map(each => each.path)).toEqual(["/a"]);
		fresh.asked.pulls[0]!.read.answer(found);
		await settle();
		expect(page.workspace().pullRequests["/a"]).toEqual(found);
		// What the old engine answers late counts for nothing.
		for (const each of page.asked.pulls) each.read.answer({ ok: false, message: "old" });
		await settle();
		expect(page.workspace().pullRequests["/a"]).toEqual(found);
	});

	test("a fetch event heard before the statuses answer is newer than they are", async () => {
		const page = reading();
		page.asked.holdStatuses = true;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer(["/a", "/b"].map(available));
		await settle();
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 20 }));
		page.asked.statuses[0]!.answer([fetchOf("/a", { lastFetched: 10 }), fetchOf("/b", { lastFetched: 10 })]);
		await loaded;
		await settle();
		expect(page.workspace().fetches["/a"]?.lastFetched).toBe(20);
		expect(page.workspace().fetches["/b"]?.lastFetched).toBe(10);
	});

	test("Fetch now shows the status of its answer, and one the desktop says it could not run as a failed fetch", async () => {
		const page = await listed(["/a"]);
		await answerAll(page);
		const fetched = page.reads.fetchNow(page.engine, "/a");
		page.asked.fetches[0]!.read.answer({ outcome: "fetched", fetch: fetchOf("/a", { lastFetched: 7 }) });
		expect(await fetched).toMatchObject({ outcome: "fetched" });
		expect(page.workspace().fetches["/a"]?.lastFetched).toBe(7);
		await settle();
		expect(page.asked.pulls).toHaveLength(2);
		page.asked.pulls[1]!.read.answer(found);

		const refused = page.reads.fetchNow(page.engine, "/a");
		page.asked.fetches[1]!.read.answer({ outcome: "not-listed", message: "Not in the list." });
		expect(await refused).toMatchObject({ outcome: "not-listed" });
		expect(page.workspace().fetches["/a"]).toMatchObject({ fetching: false, lastFetched: 7, failure: { kind: "failed", message: "Not in the list." } });
	});

	test("a Fetch now that threw is not a failed fetch: the status stays as it was known, and the answer says it was not heard", async () => {
		const page = await listed(["/a"]);
		await answerAll(page);
		page.reads.fetchChanged(page.engine, fetchOf("/a", { lastFetched: 7 }));
		await settle();
		const before = page.workspace().fetches["/a"];
		const lost = page.reads.fetchNow(page.engine, "/a");
		page.asked.fetches[0]!.read.fail(new Error("Not connected to Timber."));
		expect(await lost).toEqual({ outcome: "unheard", message: "Not connected to Timber." });
		expect(page.workspace().fetches["/a"]).toBe(before);
	});

	test("the groups are read with the list, and kept when their read fails", async () => {
		const page = reading();
		page.asked.groupsFail = true;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		expect(page.workspace().groups).toEqual(emptyGroups());
		expect(page.workspace().problem).toBeNull();
	});
});

describe("how rows are grouped and sorted (issue 1635)", () => {
	const answer = async (page: ReturnType<typeof reading>, loaded: Promise<void>) => {
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a")]);
		await loaded;
	};

	test("is read with the list", async () => {
		const page = reading();
		page.asked.rowArrangement = { groupByTag: false, sort: "name" };
		await answer(page, page.reads.load());
		expect(page.workspace().rowArrangement).toEqual({ groupByTag: false, sort: "name" });
	});

	test("a desktop older than it still answers the list, drawn as before", async () => {
		const page = reading();
		page.asked.rowArrangement = null;
		await answer(page, page.reads.load());
		expect(page.workspace().repositories).toEqual([repository("/a")]);
		expect(page.workspace()).toMatchObject({ rowArrangement: { groupByTag: true, sort: "my-order" }, problem: null });
	});

	test("what the desktop says while the list is read wins over the answer", async () => {
		const page = reading();
		const loaded = page.reads.load();
		page.reads.sidebarChanged(page.engine, { repositories: ["/a"], worktreeOrders: {}, groups: emptyGroups(), sidebarTags: emptySidebarTags(), tags: [...DEFAULT_TAGS], mergedName: "purple", rowArrangement: { groupByTag: true, sort: "issue" } });
		await answer(page, loaded);
		expect(page.workspace().rowArrangement).toEqual({ groupByTag: true, sort: "issue" });
	});
});

describe("what the desktop tells about the sidebar", () => {
	const worktree = (path: string) => ({ id: path, path }) as never;
	const withWorktrees = (path: string, ...worktrees: string[]): Repository => ({ path, name: path, available: true, worktrees: worktrees.map(worktree) }) as unknown as Repository;
	const urgent: Tag = { id: "urgent", name: "Urgent", color: 1 };
	const stateOf = (over: Partial<SidebarState> = {}): SidebarState => ({ repositories: ["/a", "/b"], worktreeOrders: {}, groups: emptyGroups(), sidebarTags: emptySidebarTags(), tags: [...DEFAULT_TAGS], mergedName: "purple", rowArrangement: { groupByTag: true, sort: "my-order" }, ...over });
	const tagged: SidebarTags = { ...emptySidebarTags(), worktrees: { "/a": { "/a/one": "urgent" } } };
	const paths = (workspace: Workspace) => workspace.repositories?.map(each => each.path);

	test("applies the tags, groups, order, and each repository's worktree order at once, and drops a repository no longer listed", () => {
		const before: Workspace = { ...EMPTY, repositories: [withWorktrees("/a", "/a/one", "/a/two"), repository("/b"), repository("/c")] };
		const groups = { groups: [{ id: "g", name: "G" }], membership: { "/b": "g" } };
		const after = withSidebarState(before, stateOf({ repositories: ["/b", "/a"], worktreeOrders: { "/a": ["/a/two", "/a/one"] }, groups, sidebarTags: tagged, tags: [...DEFAULT_TAGS, urgent] }));
		expect(paths(after)).toEqual(["/b", "/a"]);
		expect(after.repositories?.[1]?.worktrees.map(each => each.path)).toEqual(["/a/two", "/a/one"]);
		expect(after).toMatchObject({ groups, sidebarTags: tagged, tags: [...DEFAULT_TAGS, urgent] });
		// A repository with no saved order keeps its worktrees as they are, and one that is already in order is the same object.
		expect(after.repositories?.[0]).toBe(before.repositories?.[1]!);
		expect(withSidebarState(before, stateOf({ repositories: ["/a"], worktreeOrders: { "/a": ["/a/one", "/a/two"] } })).repositories?.[0]).toBe(before.repositories?.[0]!);
	});

	test("sets the tags with no read, and keeps no list the page has not read", () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a"), repository("/b")] });
		page.reads.sidebarChanged(page.engine, stateOf({ sidebarTags: tagged, tags: [urgent] }));
		expect(page.workspace()).toMatchObject({ sidebarTags: tagged, tags: [urgent] });
		expect(page.asked.repositories).toHaveLength(0);
		expect(page.asked.loads).toHaveLength(0);
		const unread = reading();
		unread.reads.sidebarChanged(unread.engine, stateOf());
		expect(unread.workspace().repositories).toBeNull();
		expect(unread.asked.repositories).toHaveLength(0);
	});

	test("a repository the page does not show makes one whole read, and a state from an engine since replaced does nothing", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		page.reads.sidebarChanged(page.engine, stateOf({ repositories: ["/a", "/new"] }));
		await settle();
		expect(page.asked.repositories).toHaveLength(1);
		const old = page.engine;
		page.replace();
		page.reads.sidebarChanged(old, stateOf({ sidebarTags: tagged }));
		expect(page.workspace().sidebarTags).toEqual(emptySidebarTags());
	});

	test("a state heard while the whole list is read is applied over its answer, tags included, and reads again when the answer lacks its repository", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		page.asked.holdTags = true;
		const loaded = page.reads.load();
		page.reads.sidebarChanged(page.engine, stateOf({ repositories: ["/b", "/a"], sidebarTags: tagged, tags: [urgent] }));
		// The list is not read a second time while one is on its way.
		expect(page.asked.repositories).toHaveLength(1);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a"), repository("/b")]);
		page.asked.sidebarTagReads[0]!.answer(emptySidebarTags());
		page.asked.tagReads[0]!.answer([...DEFAULT_TAGS]);
		await loaded;
		expect(paths(page.workspace())).toEqual(["/b", "/a"]);
		expect(page.workspace()).toMatchObject({ sidebarTags: tagged, tags: [urgent], refreshing: false });
		expect(page.asked.repositories).toHaveLength(1);

		// The answer was made before the repository was added: read again.
		const second = page.reads.load();
		page.reads.sidebarChanged(page.engine, stateOf({ repositories: ["/b", "/a", "/c"] }));
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([repository("/a"), repository("/b")]);
		page.asked.sidebarTagReads[1]!.answer(emptySidebarTags());
		page.asked.tagReads[1]!.answer([...DEFAULT_TAGS]);
		await second;
		expect(page.asked.repositories).toHaveLength(3);
	});

	test("a repository read again takes no tags from its read, and a worktree order told while it was read is put over its answer", async () => {
		const page = reading({ ...EMPTY, repositories: [withWorktrees("/a", "/a/one", "/a/two")] });
		page.reads.sidebarChanged(page.engine, stateOf({ repositories: ["/a"], sidebarTags: tagged }));
		const reloaded = page.reads.reload(page.engine, "/a");
		await settle();
		page.reads.sidebarChanged(page.engine, stateOf({ repositories: ["/a"], worktreeOrders: { "/a": ["/a/two", "/a/one"] }, sidebarTags: tagged }));
		page.asked.loads[0]!.read.answer(withWorktrees("/a", "/a/one", "/a/two"));
		await reloaded;
		expect(page.workspace().repositories?.[0]?.worktrees.map(each => each.path)).toEqual(["/a/two", "/a/one"]);
		expect(page.workspace().sidebarTags).toEqual(tagged);
	});

	test("a pull requests change reads that repository's pull requests again, and only for the engine it came from", async () => {
		const page = reading({ ...EMPTY, repositories: [available("/a")] });
		page.reads.pullRequestsChanged(page.engine, "/a");
		await settle();
		expect(page.asked.pulls.map(each => each.path)).toEqual(["/a"]);
		page.asked.pulls[0]!.read.answer(found);
		await settle();
		expect(page.workspace().pullRequests["/a"]).toEqual(found);
		const old = page.engine;
		page.replace();
		page.reads.pullRequestsChanged(old, "/a");
		await settle();
		expect(page.asked.pulls).toHaveLength(1);
	});
});

describe("the arenas and the sleeping agents (issue 920)", () => {
	const listedArenas = (name: string): ArenaList => ({ state: "listed", arenas: [{ name, outcome: "failed", diagnostic: "x" }] });
	/** A page whose whole list answered with these repositories, its arena reads held when `hold` is set. */
	async function listed(paths: string[], hold = false) {
		const page = reading();
		page.asked.holdArenas = hold;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer(paths.map(available));
		await loaded;
		await settle();
		return page;
	}

	test("reads each available repository's arenas after the list has answered, through the same two-at-a-time turn as the pull requests", async () => {
		const page = await listed(["/a", "/b", "/c"], true);
		// Two reads at most run, whether pull requests or arenas: the pull requests took the turns first.
		expect(page.asked.mostArenas + page.asked.mostPulls).toBeLessThanOrEqual(2);
		for (let round = 0; round < 12; round += 1) {
			await settle();
			for (const each of page.asked.pulls) each.read.answer(found);
			for (const each of page.asked.arenas.splice(0)) each.read.answer(listedArenas(each.path));
		}
		expect(Object.keys(page.workspace().arenas).sort()).toEqual(["/a", "/b", "/c"]);
		expect(page.workspace().arenas["/a"]).toEqual(listedArenas("/a"));
	});

	test("reads no arenas of a repository that is not available, and forgets those of one no longer listed", async () => {
		const page = reading();
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([available("/a"), repository("/gone")]);
		await loaded;
		await settle();
		expect(page.asked.arenaAsks).toEqual(["/a"]);
		const again = page.reads.load();
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([repository("/b")]);
		await again;
		await settle();
		expect(Object.keys(page.workspace().arenas)).toEqual([]);
	});

	test("one read of a repository at a time, with one more after it when asked meanwhile", async () => {
		const page = await listed(["/a"], true);
		await settle();
		expect(page.asked.arenas.map(each => each.path)).toEqual(["/a"]);
		const first = page.reads.readArenas(page.engine, "/a");
		void page.reads.readArenas(page.engine, "/a");
		await settle();
		expect(page.asked.arenas).toHaveLength(1);
		page.asked.arenas[0]!.read.answer(listedArenas("one"));
		await settle();
		expect(page.asked.arenas).toHaveLength(2);
		page.asked.arenas[1]!.read.answer(listedArenas("two"));
		await first;
		expect(page.workspace().arenas["/a"]).toEqual(listedArenas("two"));
		expect(page.asked.arenas).toHaveLength(2);
	});

	test("a read that threw keeps the list that was there, and a repository's change reads it again", async () => {
		const page = await listed(["/a"]);
		await settle();
		expect(page.workspace().arenas["/a"]).toEqual({ state: "listed", arenas: [] });
		page.asked.arenaAnswer = null;
		await page.reads.readArenas(page.engine, "/a");
		expect(page.workspace().arenas["/a"]).toEqual({ state: "listed", arenas: [] });

		page.asked.arenaAnswer = listedArenas("changed");
		const asks = page.asked.arenaAsks.length;
		const reloading = page.reads.reload(page.engine, "/a");
		page.asked.loads[0]!.read.answer(available("/a"));
		await reloading;
		await settle();
		expect(page.asked.arenaAsks.length).toBe(asks + 1);
		expect(page.workspace().arenas["/a"]).toEqual(listedArenas("changed"));
	});

	test("a Timber with no arenas for apps is asked again only when the whole list is read", async () => {
		const page = await listed(["/a"]);
		page.asked.arenaAnswer = { state: "unsupported" };
		await page.reads.readArenas(page.engine, "/a");
		expect(page.workspace().arenas["/a"]).toEqual({ state: "unsupported" });
		const asks = page.asked.arenaAsks.length;
		const reloading = page.reads.reload(page.engine, "/a");
		page.asked.loads[0]!.read.answer(available("/a"));
		await reloading;
		await settle();
		expect(page.asked.arenaAsks.length).toBe(asks);
		const again = page.reads.load();
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([available("/a")]);
		await again;
		await settle();
		expect(page.asked.arenaAsks.length).toBe(asks + 1);
	});

	test("a reconnect, which makes a new engine, keeps the arenas and the sleeping agents shown until the new one answers", async () => {
		const page = await listed(["/a"]);
		page.reads.sleepingChanged(page.engine, ["w1"]);
		expect(page.workspace().arenas["/a"]).toEqual({ state: "listed", arenas: [] });
		const next = page.replace();
		next.asked.holdArenas = true;
		const reading = page.reads.load();
		await settle();
		expect(page.workspace().arenas["/a"]).toEqual({ state: "listed", arenas: [] });
		next.asked.terminals[0]!.answer([]);
		next.asked.repositories[0]!.answer([available("/a")]);
		await reading;
		await settle();
		expect(page.workspace().arenas["/a"]).toEqual({ state: "listed", arenas: [] });
		// The pull requests hold the turns until they answer.
		for (const each of [...page.asked.pulls, ...next.asked.pulls]) each.read.answer(found);
		await settle();
		next.asked.arenas[0]!.read.answer(listedArenas("new"));
		await settle();
		expect(page.workspace().arenas["/a"]).toEqual(listedArenas("new"));
	});

	test("an engine that replaced another keeps no arenas of a repository it does not list, and a read of the old one is not kept", async () => {
		const page = await listed(["/a"], true);
		await settle();
		const oldRead = page.asked.arenas[0]!;
		const next = page.replace();
		const reading = page.reads.load();
		next.asked.terminals[0]!.answer([]);
		next.asked.repositories[0]!.answer([available("/b")]);
		await reading;
		// The old engine's reads still hold their turns until they end; what they answer is not kept.
		oldRead.read.answer(listedArenas("old"));
		for (const each of page.asked.pulls) each.read.answer(found);
		await settle();
		expect(Object.keys(page.workspace().arenas)).toEqual(["/b"]);
		expect(page.workspace().arenas["/b"]).toEqual({ state: "listed", arenas: [] });
		expect(page.current()).toBe(next.engine);
	});

	test("the sleeping agents are read with the list, kept when their read fails, and an event heard meanwhile is newer than a read begun before it", async () => {
		const page = reading();
		page.asked.holdSleeping = true;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		page.reads.sleepingChanged(page.engine, ["/told"]);
		expect(page.workspace().sleeping).toEqual(["/told"]);
		page.asked.sleepingReads[0]!.answer(["/older"]);
		await settle();
		expect(page.workspace().sleeping).toEqual(["/told"]);

		// A later read counts, a failed one changes nothing, and an event from an engine since replaced does nothing.
		page.asked.holdSleeping = false;
		page.asked.sleepingFails = true;
		const again = page.reads.load();
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([]);
		await again;
		expect(page.workspace().sleeping).toEqual(["/told"]);
		const old = page.engine;
		page.replace();
		page.reads.sleepingChanged(old, ["/stale"]);
		expect(page.workspace().sleeping).toEqual(["/told"]);
	});

	test("whether Orchestration is on at the desktop is unknown until read, told at once, and kept over a new connection until it answers (issue 1093)", async () => {
		const page = reading();
		page.asked.holdOrchestration = true;
		expect(page.workspace().orchestration).toBeNull();
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		expect(page.workspace().orchestration).toBeNull();
		page.reads.orchestrationChanged(page.engine, true);
		page.asked.orchestrationReads[0]!.answer(false);
		await settle();
		expect(page.workspace().orchestration).toBe(true);

		const old = page.engine;
		const next = page.replace();
		next.asked.holdOrchestration = true;
		void page.reads.load();
		page.reads.orchestrationChanged(old, false);
		await settle();
		expect(page.workspace().orchestration).toBe(true);
		next.asked.orchestrationReads[0]!.answer(false);
		await settle();
		expect(page.workspace().orchestration).toBe(false);
	});

	test("the color of a merged name is read after whether Orchestration is on, so a phone never has more reads in flight than it may (issue 1190)", async () => {
		const page = reading();
		page.asked.holdOrchestration = true;
		page.asked.mergedName = "blue";
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		expect(page.asked.mergedNameAsks).toBe(0);
		expect(page.workspace().mergedName).toBe("purple");
		page.asked.orchestrationReads[0]!.answer(false);
		await settle();
		expect(page.asked.mergedNameAsks).toBe(1);
		expect(page.workspace().mergedName).toBe("blue");
	});

	test("the color of a merged name follows what the desktop says of its sidebar, over a read begun before, and is kept over a new connection (issue 1190)", async () => {
		const page = reading();
		page.asked.holdMergedName = true;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		await settle();
		page.reads.sidebarChanged(page.engine, { repositories: [], worktreeOrders: {}, groups: emptyGroups(), sidebarTags: emptySidebarTags(), tags: [...DEFAULT_TAGS], mergedName: "pink", rowArrangement: { groupByTag: true, sort: "my-order" } });
		expect(page.workspace().mergedName).toBe("pink");
		page.asked.mergedNameReads[0]!.answer("green");
		await settle();
		expect(page.workspace().mergedName).toBe("pink");

		const next = page.replace();
		next.asked.holdMergedName = true;
		void page.reads.load();
		await settle();
		expect(page.workspace().mergedName).toBe("pink");
		next.asked.mergedNameReads[0]!.answer("yellow");
		await settle();
		expect(page.workspace().mergedName).toBe("yellow");
	});

	const limits = (percent: number): PlanLimitsShown => ({ accounts: [{ name: "Claude", agent: "claude", readAt: 1, reading: { state: "read", windows: [{ label: "5-hour", percentUsed: percent, resetsAt: null, model: null }] } }], colors: {} });

	test("the plan limits are read with the list, and kept over a new connection to a desktop that has read none yet (issue 1193)", async () => {
		const page = reading();
		page.asked.planLimits = limits(79);
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		await settle();
		expect(page.workspace().planLimits).toEqual(limits(79));

		// The desktop restarted: it answers, but its window has read nothing yet.
		const next = page.replace();
		next.asked.planLimits = { accounts: null, colors: { low: "#112233" } };
		void page.reads.load();
		expect(page.workspace().planLimits).toEqual(limits(79));
		await settle();
		expect(page.workspace().planLimits).toEqual({ accounts: limits(79).accounts, colors: { low: "#112233" } });

		page.reads.planLimitsChanged(next.engine, { accounts: [], colors: {} });
		expect(page.workspace().planLimits).toEqual({ accounts: [], colors: {} });
	});

	test("plan limits told are newer than a read begun before, and an old engine's say nothing (issue 1193)", async () => {
		const page = reading();
		page.asked.holdPlanLimits = true;
		const loaded = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([]);
		await loaded;
		await settle();
		page.reads.planLimitsChanged(page.engine, limits(90));
		page.asked.planLimitsReads[0]!.answer(limits(10));
		await settle();
		expect(page.workspace().planLimits).toEqual(limits(90));

		const before = page.engine;
		page.replace();
		page.reads.planLimitsChanged(before, limits(20));
		expect(page.workspace().planLimits).toEqual(limits(90));
	});

	test("reads each available repository's dispatches, again when Orchestration is turned on, and keeps what is told (issue 1233)", async () => {
		const told = (limit: number): DispatchState => ({ repository: "/a", starting: [], failures: [], workers: [], queue: [], limit, taken: 0, notOffered: [] });
		const page = await listed(["/a"]);
		expect(page.asked.dispatchAsks).toEqual(["/a"]);
		expect(page.workspace().dispatches).toEqual({});
		page.asked.dispatchAnswer = told(2);
		page.reads.orchestrationChanged(page.engine, true);
		await settle();
		expect(page.workspace().dispatches["/a"]?.limit).toBe(2);
		page.reads.dispatchesTold(page.engine, told(5));
		expect(page.workspace().dispatches["/a"]?.limit).toBe(5);
	});
});
