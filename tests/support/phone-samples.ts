import type { PhoneEventName, PhoneMethod } from "../../src/shared/phone/methods";
import { textDigest } from "../../src/shared/phone/file-saves";
import { b64url } from "../../src/shared/phone/secure-channel";

/*
 * One valid request of every method a phone may ask, as the page sends it over the socket (issue 1083): the one
 * argument of the call, a record of the entry's `args`, or undefined for a call that takes none. Each passes its
 * entry's `params` reader (tests/phone-samples.test.ts). The table tests of the bridge and of the page's Engine run
 * every rule over these, so a method added to PHONE_METHODS does not compile until it has a sample here.
 *
 * The values are wire shapes, not what the reader gives: a part's `data` is base64 here and bytes once read.
 */

const place = { repository: "/work/sample", worktree: "/work/sample-worktrees/a" };
const file = { area: "unstaged", path: "a.txt", previousPath: null };
const commit = "0123456789abcdef0123456789abcdef01234567";
/** A push key is checked for its length and its first byte only: an uncompressed P-256 point is 65 bytes, starting with 4. */
const pushKey = b64url(Uint8Array.of(4, ...new Uint8Array(64).fill(1)));

const planView = { repository: "/work/sample", paused: false, deciding: false, proposed: null, approved: null, asks: [] };

const reviewed = { repository: "/work/sample", worktree: "/work/sample-feat" };
const reviewRound = { ...reviewed, commit: "a".repeat(40), round: 1 };

export const PHONE_SAMPLES: Record<Exclude<PhoneMethod, "hello">, unknown> = {
	readReview: reviewed,
	syncReview: reviewed,
	readReviewSend: reviewed,
	sendReviewDecisions: { ...reviewed, session: null, digest: "0123456789abcdef", agent: { name: "Claude Code", command: "claude" } },
	decideReview: { ...reviewed, decision: { kind: "finding", slug: "backoff", pick: "other", note: "Cap it." } },
	readReviewRound: reviewRound,
	readReviewShot: { ...reviewRound, name: "before.png" },
	reviewSeen: { repository: "/work/sample", branch: "feat", round: 1 },
	listRepositories: undefined,
	listTerminals: undefined,
	listSidebarTags: undefined,
	listTags: undefined,
	loadRepository: "/work/sample",
	readFileChanges: { ...place, compare: "uncommitted" },
	readFileDiff: { ...place, compare: "uncommitted", file },
	readFileImage: { ...place, compare: "uncommitted", file, side: "after" },
	readChangedFile: { ...place, compare: "base", file: { ...file, area: "base" } },
	readCommitHistory: { ...place, scope: "branch", ref: null, tips: [commit], skip: 50 },
	readCommitFiles: { ...place, commit },
	readCommitFileDiff: { ...place, commit, file: { kind: "renamed", path: "a.txt", previousPath: "b.txt" } },
	readCommitImage: { ...place, commit, file: { kind: "modified", path: "a.png", previousPath: null }, side: "before" },
	readTerminal: "s1",
	answerTerminal: { id: "s1", seq: 4, question: "q", key: "1" },
	writeTerminal: { id: "s1", data: "ls\r" },
	subscribeTerminal: "s1",
	unsubscribeTerminal: "s1",
	readHiddenInput: "s1",
	answerShown: { ask: 3, shown: true },
	seeTerminal: "s1",
	readPullSetting: undefined,
	stageFiles: { ...place, files: [file], shown: ["add", "--", "a.txt"] },
	unstageFiles: { ...place, files: [{ ...file, area: "staged" }], shown: ["restore", "--staged", "--", "a.txt"] },
	commitStaged: { ...place, message: "Fix", shown: ["commit", "-F", "-"] },
	runSyncAction: { ...place, action: "pull", target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } },
	readPermissions: undefined,
	resolveConflict: { ...place, path: "a.txt", side: "ours", version: "v", shown: [["checkout", "--ours", "--", "a.txt"], ["add", "--", "a.txt"]] },
	finishOperation: { ...place, operation: "rebase", action: "abort", shown: ["rebase", "--abort"] },
	listStartableAgents: undefined,
	readDispatchAgents: undefined,
	listArenaModels: { repository: "/work/sample", tool: "codex" },
	listArenaTools: "/work/sample",
	listSessionStarts: undefined,
	readSetupWait: "/work/sample",
	readHeadSubject: place,
	newWorktree: { repository: "/work/sample", name: "idea", base: "refs/heads/feat" },
	setWorktreeTag: { ...place, tag: "work" },
	setHeaderColor: { target: { kind: "repository", path: "/work/sample" }, color: "#0a1b2c" },
	openTerminal: { ...place, cols: 80, rows: 24, agent: "Claude" },
	closeTerminal: "s1",
	renameTerminal: { id: "s1", name: "Name" },
	rebaseWorktree: { ...place, onto: "refs/heads/main" },
	createPullRequest: { ...place, title: "Fix", body: "Why", base: null, draft: false, reviewers: [] },
	previewDone: { repository: "/work/sample", path: place.worktree, options: { keepBranch: false, keepIgnored: true, base: null, review: "keep" } },
	applyDone: { repository: "/work/sample", path: place.worktree, preview: "p1" },
	discardFiles: { ...place, files: [file], shown: ["restore", "--", "a.txt"] },
	readIssueTrackers: "/work/sample",
	listIssues: { repository: "/work/sample", tracker: "github", list: "open" },
	searchIssues: { repository: "/work/sample", tracker: "github", text: "login" },
	readMoveSupport: { repository: "/work/sample", tracker: "jira" },
	readIssueStatuses: { repository: "/work/sample", tracker: "jira", key: "ENG-1" },
	createIssue: { repository: "/work/sample", request: { tracker: "github", title: "A bug", body: "", assignee: "me" }, attempt: "attempt-0123456789" },
	listIssuePeople: { repository: "/work/sample", tracker: "jira" },
	readIssueAttempt: "attempt-0123456789",
	updateIssue: { repository: "/work/sample", key: "ENG-1", update: { tracker: "jira", status: "Done", anyDirection: true } },
	listBranches: "/work/sample",
	openWorktree: { repository: "/work/sample", selector: "origin/foo" },
	readPullRequests: "/work/sample",
	fetchStatuses: undefined,
	listRepositoryGroups: undefined,
	fetchNow: "/work/sample",
	reorderRepositories: { order: ["/b", "/a"] },
	reorderWorktrees: { repository: "/a", order: ["/a/2", "/a/1"] },
	placeRepository: { path: "/a", group: "g1", order: ["/b", "/a"] },
	moveRepositoryGroup: { id: "g1", parent: null, before: "g2" },
	readPullRequestComments: place,
	readIssue: place,
	readIssueDetails: { repository: "/work/sample", tracker: "linear", key: "ENG-7" },
	listHostFolders: { path: null },
	addRepositoryFolder: { folder: "/home/a/app" },
	removeRepository: "/home/a/app",
	listWorktreeFolder: { ...place, folder: "src", ignored: false },
	listWorktreeFiles: { ...place, ignored: true },
	readWorktreeFile: { ...place, path: "a.txt" },
	readImageFile: { ...place, path: "a.png" },
	readFileStamp: { ...place, path: "a.txt" },
	startFileSave: { ...place, path: "a.ts", size: 1, base: textDigest("") },
	fileSavePart: { id: "f1", offset: 0, data: "AA==" },
	finishFileSave: "f1",
	readShowIgnoredFiles: undefined,
	readShowOrchestration: undefined,
	readLandingLook: undefined,
	readLanding: "/work/sample",
	readLandingMerge: { repository: "/work/sample", id: "l1", branch: "feat", path: "a.txt" },
	planLanding: { repository: "/work/sample", branches: ["feat"] },
	suggestLandingCheck: "/work/sample",
	startLanding: { repository: "/work/sample", branches: [{ name: "feat", head: commit }], main: { ref: "refs/heads/main", commit }, branch: "landing/2026-01-01", check: "", command: "timber new" },
	changeLanding: { repository: "/work/sample", id: "l1", action: "stop" },
	approveLanding: { repository: "/work/sample", id: "l1", commit, title: "Land feat", body: "", command: "timber pr" },
	readMergedName: undefined,
	readPlanLimits: undefined,
	refreshPlanLimits: { name: "Codex" },
	useUsageReset: { name: "Codex", attempt: "0f8fad5b-d9cb-469f-a165-70867728950e" },
	readCrewQuestions: undefined,
	answerCrewQuestion: { session: "s1", id: "0".repeat(32), text: "yes" },
	readDispatches: "/work/sample",
	readOrchestrator: "/work/sample",
	planWithOrchestrator: { repository: "/work/sample", session: "s1", issues: [{ tracker: "github", key: "51" }], goal: "Fix the build" },
	readCrewPlan: "/work/sample",
	decideCrewPlan: { repository: "/work/sample", planId: "0".repeat(32), decision: "approve", revision: 0, rows: [{ id: 1, title: "Fix", brief: "Fix it.", issue: { kind: "none", branch: "fix-it" }, agent: "Claude" }] },
	decideCrewTask: { repository: "/work/sample", id: "0".repeat(32), approve: true },
	pauseCrew: { repository: "/work/sample", paused: true },
	changeCrewMerge: { repository: "/work/sample", planId: "plan", change: { kind: "plan", on: true } },
	readFollowUps: "/work/sample",
	changeFollowUp: { repository: "/work/sample", change: { kind: "send", id: "f1", paste: false } },
	dispatchIssues: { repository: "/work/sample", issues: [{ tracker: "github", key: "51", workflow: "implement", agent: null, shown: "0123456789abcdef" }], limit: 2 },
	changeDispatchQueue: { repository: "/work/sample", change: { kind: "start", issue: { tracker: "github", key: "51" } } },
	searchWorktreeText: { ...place, query: "needle", wholeWord: true },
	listWorkflows: "/work/sample",
	listArenas: "/work/sample",
	inspectArena: { repository: "/work/sample", arena: "demo" },
	listSleepingAgents: undefined,
	listSleepingSessions: place,
	listSleepingWorktrees: undefined,
	wakeSession: { ...place, index: 0, key: "0".repeat(64) },
	pickArena: { repository: "/work/sample", arena: "demo", winner: "codex-1", takeName: true },
	readBotOverview: "/work/sample",
	setBotEnabled: { repository: "/work/sample", name: "bug-fixer", on: true },
	readPush: undefined,
	setPush: { endpoint: "https://push.example/a", p256dh: pushKey, auth: b64url(new Uint8Array(16).fill(3)) },
	startUpload: { name: "a.png", size: 5 },
	uploadPart: { id: "u1", offset: 0, data: "AAAAAAA=" },
	dropUpload: "u1",
	startRemovals: { repository: "/work/sample", worktrees: [{ path: "/work/sample-worktrees/feat", preview: "p1" }] },
	readRemovals: undefined,
	dismissRemovals: "run-1",
	sendUploads: { session: "s1", text: "look", ids: ["u1"] },
	speechStatus: undefined,
	startClip: { size: 2 },
	clipPart: { id: "c1", offset: 0, data: "AAA=" },
	finishClip: "c1",
	dropClip: "c1",
	watchWorktree: place,
	listChops: { repository: "/work/sample" },
	readChopOptions: "/work/sample",
	runChop: { ...place, chop: "Test", cols: 80, rows: 24, shown: { kind: "command", text: "bun test", agent: null } },
	sendProblemReport: { id: "r".repeat(22), note: "The screen did not turn", text: "Screen: workspace" },
	newAppCode: undefined,
};

/** Removals as the desktop tells them to a phone (issue 1346). */
const removalsTold = {
	active: [{ repository: "/r", path: "/w", status: "waiting" as const }],
	ended: [{ id: "1", repository: "/r", name: "r", removed: 1, failures: [{ label: "feat", problem: "no" }] }],
};

/** A Workspace list state as the desktop sends it with sidebarChanged. */
const sidebarState = { repositories: ["/r"], worktreeOrders: {}, groups: { groups: [], membership: {} }, sidebarTags: { worktrees: {}, repositories: {}, groups: {}, arenas: {} }, tags: [{ id: "work", name: "Work", color: 1 }], mergedName: "blue" };
const dispatched = { repository: "/work/sample", starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [] };
const fetchFailure = { kind: "offline", message: "no route", at: 9 };
const fetched = { repository: "/work/sample", fetching: false, lastFetched: null, failure: null };

const landed = { repository: "/r", landing: { id: "l1", repository: "/r", phase: "ready", steps: [] } };

/** One event the desktop may pass on to a phone: what it reads each wire shape as, what the Engine's listener is called with for the first, and shapes it drops. */
export interface PhoneEventSample {
	/** Each a payload as the desktop sends it, and what the page's reader gives for it. */
	reads: [wire: unknown, read: unknown][];
	/** The arguments the page Engine's `on*` listener is called with for the first of `reads`. */
	heard: unknown[];
	/** Payloads the reader takes as malformed, so the event is dropped. */
	bad: unknown[];
}

const crewQuestion = { session: "s1", id: "0".repeat(32), repository: "/r", worktree: "/w", path: "/w", name: "Claude Code", text: "Go on?", askedAt: 1, waiting: null };

const followUpList = { repository: "/work/sample", followUps: [{ id: "f1", worktree: "/w", from: "orchestrator", text: "Fix it.", reason: "You are holding it.", send: "send", held: true, sending: false }], checks: [] };

const planLimits = { accounts: [{ name: "Claude", agent: "claude", readAt: 1, reading: { state: "read", windows: [{ label: "5-hour", percentUsed: 79, resetsAt: null, model: null }] } }], colors: { low: "#112233" } };

/**
 * Every event the page hears (issue 1083), keyed by its name so a new event does not compile without its samples.
 * `EVENT_READERS` in src/phone/socket-engine.ts reads each; tests/phone-samples.test.ts checks them as a pure table and
 * tests/phone-socket-engine.test.ts hears each through its listener.
 */
export const PHONE_EVENT_SAMPLES: Record<PhoneEventName, PhoneEventSample> = {
	terminalChanged: { reads: [[{ id: "s1", session: null }, { id: "s1", session: null }]], heard: [{ id: "s1", session: null }], bad: [{ id: 1, session: null }, { id: "s1", session: "running" }, null] },
	repositoryChanged: { reads: [[{ path: "/work/sample" }, { path: "/work/sample" }]], heard: ["/work/sample"], bad: [{ path: 7 }, null] },
	terminalOutput: {
		reads: [[{ id: "s1", seq: 5, data: "x" }, { id: "s1", seq: 5, data: "x" }], [{ id: "s1", seq: 6, data: "all", reset: true }, { id: "s1", seq: 6, data: "all", reset: true }]],
		heard: [{ id: "s1", seq: 5, data: "x" }],
		bad: [{ id: "s1", seq: -1, data: "x" }, { id: "s1", seq: 1.5, data: "x" }, { id: 1, seq: 7, data: "x" }, { id: "s1", seq: 7, data: 3 }],
	},
	terminalSize: { reads: [[{ id: "s1", cols: 100, rows: 30 }, { id: "s1", cols: 100, rows: 30 }]], heard: [{ id: "s1", cols: 100, rows: 30 }], bad: [{ id: "s1", cols: 0, rows: 30 }, { id: "s1", cols: "100", rows: 30 }] },
	fetchChanged: {
		reads: [[fetched, fetched], [{ ...fetched, lastFetched: 4, failure: fetchFailure }, { ...fetched, lastFetched: 4, failure: fetchFailure }]],
		heard: [fetched],
		bad: [
			{ ...fetched, repository: 7 }, { ...fetched, fetching: "yes" }, { ...fetched, lastFetched: "now" },
			{ ...fetched, failure: { kind: "boom", message: "m", at: 1 } }, { repository: "/x", fetching: false, lastFetched: null },
		],
	},
	shownAsked: { reads: [[{ ask: 3, id: "s1" }, { ask: 3, id: "s1" }]], heard: [{ ask: 3, id: "s1" }], bad: [{ ask: -1, id: "s1" }, { ask: 1.5, id: "s1" }, { ask: 2, id: 7 }] },
	noticeCleared: { reads: [[{ session: "s1" }, { session: "s1" }]], heard: ["s1"], bad: [{ session: 7 }, { session: "" }, null] },
	sidebarChanged: { reads: [[sidebarState, sidebarState]], heard: [sidebarState], bad: [{ ...sidebarState, repositories: [1] }, null] },
	pullRequestsChanged: { reads: [[{ repository: "/r" }, { repository: "/r" }]], heard: ["/r"], bad: [{ repository: "" }, { repository: 3 }] },
	chopsChanged: { reads: [[{ repository: "/r" }, { repository: "/r" }]], heard: ["/r"], bad: [{ repository: "" }, { repository: 3 }, null] },
	botsChanged: { reads: [[{ repository: "/r" }, { repository: "/r" }]], heard: ["/r"], bad: [{ repository: "" }, null] },
	reviewChanged: {
		reads: [[{ repository: "/r", worktree: "/w", login: "octo" }, { repository: "/r", worktree: "/w", login: "octo" }], [{ repository: "/r", worktree: "/w", login: null }, { repository: "/r", worktree: "/w", login: null }]],
		heard: [{ repository: "/r", worktree: "/w", login: "octo" }],
		bad: [{ repository: 7, worktree: "/w", login: null }, { repository: "/r", worktree: "/w" }, null],
	},
	agentsChanged: { reads: [[{}, {}], [{ any: 1 }, {}]], heard: [], bad: ["x", null, []] },
	chopOptionsChanged: { reads: [[{}, {}]], heard: [], bad: ["x", null, []] },
	sleepingChanged: { reads: [[{ worktrees: ["/w"] }, { worktrees: ["/w"] }]], heard: [["/w"]], bad: [{ worktrees: [1] }, { worktrees: "/w" }, null] },
	sleepingSessionsChanged: { reads: [[{}, {}]], heard: [], bad: ["x", null, []] },
	orchestrationChanged: { reads: [[{ shown: true }, { shown: true }], [{ shown: false }, { shown: false }]], heard: [true], bad: [{ shown: "yes" }, {}, null] },
	landingLookChanged: { reads: [[{ shown: true, colors: {} }, { shown: true, colors: {} }], [{ shown: false, colors: { good: "#73c991" } }, { shown: false, colors: { good: "#73c991" } }]], heard: [{ shown: true, colors: {} }], bad: [{ shown: "yes", colors: {} }, { shown: true }, {}, null] },
	landingChanged: {
		reads: [[landed, landed], [{ repository: "/r", landing: null }, { repository: "/r", landing: null }]],
		heard: [landed],
		bad: [{ ...landed, repository: 7 }, { repository: "/r" }, { repository: "/r", landing: { ...landed.landing, id: 1 } }, { repository: "/r", landing: { ...landed.landing, steps: null } }, null],
	},
	dispatchesTold: {
		reads: [[dispatched, dispatched], [{ ...dispatched, notStarted: ["GH-12"] }, { ...dispatched, notStarted: ["GH-12"] }]],
		heard: [dispatched],
		bad: [{ ...dispatched, notStarted: "GH-12" }, { ...dispatched, repository: "" }, { ...dispatched, queue: null }, { ...dispatched, limit: "3" }, { ...dispatched, taken: -1 }, { ...dispatched, notOffered: undefined }, null],
	},
	crewPlanChanged: {
		reads: [[planView, planView], [{ ...planView, paused: true }, { ...planView, paused: true }]],
		heard: [planView],
		bad: [{ ...planView, repository: 7 }, { ...planView, asks: null }, { ...planView, proposed: {} }, null],
	},
	followUpsChanged: {
		reads: [[followUpList, followUpList], [{ ...followUpList, followUps: [] }, { ...followUpList, followUps: [] }]],
		heard: [followUpList],
		bad: [{ ...followUpList, repository: 7 }, { ...followUpList, followUps: null }, { ...followUpList, checks: undefined }, null],
	},
	crewQuestionsChanged: {
		reads: [[[crewQuestion], [crewQuestion]], [[], []]],
		heard: [[crewQuestion]],
		bad: [[{ ...crewQuestion, id: 7 }], [{ ...crewQuestion, waiting: "yes" }], [null], { questions: [] }, null],
	},
	planLimitsChanged: {
		reads: [
			[{ ...planLimits, other: 1 }, planLimits],
			[{ accounts: null, colors: {} }, { accounts: null, colors: {} }],
		],
		heard: [planLimits],
		bad: [{ ...planLimits, accounts: {} }, { ...planLimits, accounts: [{ ...planLimits.accounts[0], agent: "nobody" }] }, { ...planLimits, accounts: [{ ...planLimits.accounts[0], reading: { state: "read", windows: [{}] } }] }, { ...planLimits, colors: { low: "red" } }, { accounts: [] }, null],
	},
	pushChanged: { reads: [[{ enabled: false }, { enabled: false }]], heard: [false], bad: [{ enabled: "yes" }, null] },
	permissionsChanged: {
		reads: [
			[{ conflicts: true, edit: false, repositories: true, issues: true, removal: false, landings: false, other: true }, { conflicts: true, edit: false, repositories: true, issues: true, removal: false, landings: false }],
			[{ conflicts: false, edit: true, repositories: false, issues: false, removal: true, landings: true }, { conflicts: false, edit: true, repositories: false, issues: false, removal: true, landings: true }],
		],
		heard: [{ conflicts: true, edit: false, repositories: true, issues: true, removal: false, landings: false }],
		bad: [{ conflicts: "yes", edit: true, repositories: true, issues: false, removal: true, landings: true }, { conflicts: true, edit: true, repositories: true }, { conflicts: true, edit: true, repositories: true, issues: false, removal: 1, landings: true }, {}, null],
	},
	removalsChanged: {
		reads: [[removalsTold, removalsTold]],
		heard: [removalsTold],
		bad: [{ ...removalsTold, active: [{ repository: "/r", path: "/w", status: "done" }] }, { ...removalsTold, ended: [{ id: "1" }] }, { active: [] }, null],
	},
	worktreeEdited: {
		reads: [[{ repository: "/r", worktree: "/w", extra: 1 }, { repository: "/r", worktree: "/w" }]],
		heard: [{ repository: "/r", worktree: "/w" }],
		bad: [{ repository: "/r" }, { repository: "", worktree: "/w" }],
	},
};
