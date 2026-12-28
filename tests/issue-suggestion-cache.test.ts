import { describe, expect, test } from "bun:test";
import type { IssueListRequest, IssueListResult } from "../src/shared/issue-lists";
import type { IssueTrackers } from "../src/shared/issue-trackers";
import { SUGGESTIONS_STALE_MS, createIssueSuggestionCache } from "../src/mainview/store/issue-suggestion-cache";

const TIMBER = "/work/timber";
const GITHUB: IssueTrackers = { ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null };
const found = (title: string): IssueListResult => ({
	ok: true, outcome: "found", truncated: false, sprint: null,
	issues: [{ tracker: "github", key: "41", url: "https://github.com/example/timber/issues/41", title, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null }],
});
const offline: IssueListResult = { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" };

/** Reads answered from what the test sets, counted, on a clock the test moves. */
function setUp() {
	let time = 0;
	let trackers: IssueTrackers = GITHUB;
	let list: IssueListResult = found("First");
	const listReads: IssueListRequest[] = [];
	let trackerReads = 0;
	let hold: Promise<void> | null = null;
	const cache = createIssueSuggestionCache({
		async readIssueTrackers() {
			trackerReads++;
			return trackers;
		},
		async listIssues(request) {
			listReads.push(request);
			if (hold) await hold;
			return list;
		},
	}, () => time);
	return {
		cache, listReads,
		trackerReads: () => trackerReads,
		later: (milliseconds: number) => void (time += milliseconds),
		answerTrackers: (value: IssueTrackers) => void (trackers = value),
		answerLists: (value: IssueListResult) => void (list = value),
		holdLists: (until: Promise<void>) => void (hold = until),
	};
}

describe("the issue suggestions read ahead", () => {
	test("a prefetch reads the trackers, then open, assigned, and my-sprint of the default tracker, and keeps them", async () => {
		const { cache, listReads, trackerReads } = setUp();
		expect(cache.keptTrackers(TIMBER)).toBeUndefined();
		await cache.prefetch(TIMBER);
		expect(trackerReads()).toBe(1);
		expect(listReads).toEqual([
			{ repository: TIMBER, tracker: "github", list: "open" },
			{ repository: TIMBER, tracker: "github", list: "assigned" },
			{ repository: TIMBER, tracker: "github", list: "my-sprint" },
		]);
		expect(cache.keptTrackers(TIMBER)).toEqual(GITHUB);
		expect(cache.keptList({ repository: TIMBER, tracker: "github", list: "open" })).toEqual(found("First"));
	});

	test("what is younger than five minutes is not read again; older is", async () => {
		const { cache, listReads, trackerReads, later } = setUp();
		await cache.prefetch(TIMBER);
		later(SUGGESTIONS_STALE_MS - 1);
		await cache.prefetch(TIMBER);
		expect(trackerReads()).toBe(1);
		expect(listReads).toHaveLength(3);
		later(1);
		await cache.prefetch(TIMBER);
		expect(trackerReads()).toBe(2);
		expect(listReads).toHaveLength(6);
	});

	test("no default tracker, or trackers that cannot be read: no list is read", async () => {
		const { cache, listReads, answerTrackers } = setUp();
		answerTrackers({ ok: true, defaultTracker: null, available: ["github", "jira"], githubRepository: null, githubProject: null });
		await cache.prefetch(TIMBER);
		answerTrackers({ ok: false, message: "Timber is not ready." });
		await cache.prefetch("/work/other");
		expect(listReads).toEqual([]);
		expect(cache.keptTrackers("/work/other")).toBeUndefined();
	});

	test("an offline read answers with the list kept before, and keeps it; a list that is not set up is kept", async () => {
		const { cache, answerLists } = setUp();
		const open = { repository: TIMBER, tracker: "github", list: "open" } as const;
		await cache.readList(open);
		answerLists(offline);
		expect(await cache.readList(open)).toEqual(found("First"));
		expect(cache.keptList(open)).toEqual(found("First"));
		const sprint = { ...open, list: "my-sprint" } as const;
		expect(await cache.readList(sprint)).toEqual(offline);
		expect(cache.keptList(sprint)).toBeUndefined();
		const notSetUp: IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No GitHub sprint is configured." };
		answerLists(notSetUp);
		await cache.readList(sprint);
		expect(cache.keptList(sprint)).toEqual(notSetUp);
	});

	test("a newer answer replaces the kept one", async () => {
		const { cache, answerLists } = setUp();
		const open = { repository: TIMBER, tracker: "github", list: "open" } as const;
		await cache.readList(open);
		answerLists(found("Second"));
		expect(await cache.readList(open)).toEqual(found("Second"));
		expect(cache.keptList(open)).toEqual(found("Second"));
	});

	test("a read of a list asked for while the same one runs shares it", async () => {
		const { cache, listReads, holdLists } = setUp();
		let release = () => {};
		holdLists(new Promise(resolve => (release = resolve)));
		const open = { repository: TIMBER, tracker: "github", list: "open" } as const;
		const first = cache.readList(open);
		const second = cache.readList(open);
		release();
		expect(await second).toEqual(await first);
		expect(listReads).toHaveLength(1);
	});

	test("a failed trackers read answers with the trackers kept before", async () => {
		const { cache, answerTrackers } = setUp();
		await cache.readTrackers(TIMBER);
		answerTrackers({ ok: false, message: "Timber did not answer." });
		expect(await cache.readTrackers(TIMBER)).toEqual(GITHUB);
	});

	test("a prefetch tries a failed read again only after five minutes", async () => {
		const { cache, listReads, later, answerLists } = setUp();
		answerLists(offline);
		await cache.prefetch(TIMBER);
		await cache.prefetch(TIMBER);
		expect(listReads).toHaveLength(3);
		later(SUGGESTIONS_STALE_MS);
		await cache.prefetch(TIMBER);
		expect(listReads).toHaveLength(6);
	});

	test("an older trackers read that answers last never replaces a newer one", async () => {
		const answers: ((value: IssueTrackers) => void)[] = [];
		const cache = createIssueSuggestionCache({ readIssueTrackers: () => new Promise(resolve => answers.push(resolve)), listIssues: async () => found("x") });
		const older = cache.readTrackers(TIMBER);
		const newer = cache.readTrackers(TIMBER);
		answers[1]!(GITHUB);
		answers[0]!({ ...GITHUB, defaultTracker: "jira" });
		await Promise.all([older, newer]);
		expect(cache.keptTrackers(TIMBER)).toEqual(GITHUB);
	});

	test("forgetting drops what was kept, and a read begun before keeps nothing and is not shared", async () => {
		const { cache, listReads, holdLists, trackerReads } = setUp();
		await cache.prefetch(TIMBER);
		cache.forget(TIMBER);
		expect(cache.keptTrackers(TIMBER)).toBeUndefined();
		expect(cache.keptList({ repository: TIMBER, tracker: "github", list: "open" })).toBeUndefined();
		let release = () => {};
		holdLists(new Promise(resolve => (release = resolve)));
		const open = { repository: TIMBER, tracker: "github", list: "open" } as const;
		const before = cache.readList(open);
		cache.forget(null);
		const after = cache.readList(open);
		release();
		await Promise.all([before, after]);
		expect(listReads).toHaveLength(5);
		expect(cache.keptList(open)).toEqual(found("First"));
		// The prefetch reads anew once forgotten.
		cache.forget(TIMBER);
		await cache.prefetch(TIMBER);
		expect(trackerReads()).toBe(2);
	});
});
