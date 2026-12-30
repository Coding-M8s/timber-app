import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EngineCoreParts, createEngineCore } from "../src/bun/engine-core";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Engine } from "../src/shared/engine";
import type { Repository } from "../src/shared/model";
import { PHONE_METHODS, type PhoneEngineMethod, methodAsksAgain } from "../src/shared/phone/methods";
import { defaultPreferences } from "../src/shared/preferences";
import { fakeEngineParts } from "./support/engine-parts";

/*
 * The drift check of issue 1036: on a repository in the app's list, each
 * method a phone may ask answers as the window's does and asks the same parts,
 * so a step added to one side reaches the other. What differs on purpose is
 * written below, in `ON_PURPOSE`, and nothing else may.
 */

const REPOSITORY = "/work/sample";
/** A folder that is there, as a file's stamp is read only in a worktree whose folder is. Removed after the tests. */
const WORKTREE = mkdtempSync(join(tmpdir(), "timber-drift-"));
afterAll(() => rmSync(WORKTREE, { recursive: true, force: true }));
const ISSUE = { tracker: "jira", key: "PROJ-1" } as const;
const listed: Repository = {
	path: REPOSITORY, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{ ...sampleRepositories[0]!.worktrees[1]!, path: WORKTREE, canonicalPath: WORKTREE, issue: { kind: "linked", ...ISSUE, url: "https://example.atlassian.net/browse/PROJ-1" } }],
};

type Call = [part: string, args: unknown[]];

/** What a call's arguments are, for comparing: a function, such as `whyNot`, only as that. */
const plain = (args: unknown[]) => args.map(arg => typeof arg === "function" ? "function" : arg);

/**
 * Parts that record every call and answer it. A few answer what the core reads to decide: the repository is listed,
 * with a worktree that links the issue, a branch to open, and saved preferences with chops in use. Every other call
 * answers which part it was, so the answers of two builds compare.
 */
function recordingParts(): { parts: EngineCoreParts; calls: Call[] } {
	const calls: Call[] = [];
	const decided: Record<string, (...args: unknown[]) => unknown> = {
		"repositories.includes": async () => true,
		"repositories.agentOf": async () => null,
		"shown.reload": async () => listed,
		"readBranches": async () => [{ selector: "feat", kind: "local" }],
		"preferences.load": async () => ({ ...defaultPreferences(), useChops: true, showOrchestration: true, showLanding: true }),
		// With no failures, which only the window is told (tests/phone-handlers.test.ts).
		"dispatches.read": async () => ({ repository: REPOSITORY, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [] }),
		"terminals.locateAgents": async () => [],
		"terminals.list": async () => [],
		// Read, so a phone's dispatch has workflows to compare with (issue 1237).
		"reads.listWorkflows": async () => ({ ok: true, workflows: [] }),
		"find.known": async () => listed,
		"files.stamp": async () => "stamp",
		"reads.listIssues": async () => ({ ok: true, outcome: "found", issues: [{ ...ISSUE, url: "https://example.atlassian.net/browse/PROJ-1" }], truncated: false, sprint: null }),
		"sessionLayout.sleepingOrchestratorWorktrees": () => [],
		"sessionLayout.asleep": () => [],
		"unsavedOnDesktop": () => 0,
		"unsavedWorktrees": () => [],
		// A phone's pick is the window's own pick: the window answers it by running `pickArena`, as its store does.
		"windowPick.pick": (request, whyGone) => {
			calls.push(["windowPick.pick", plain([request, whyGone])]);
			return answer("arenas.pick", [request, "function"]);
		},
		"windowPick.whyNot": () => () => null,
		"planLimits.accounts": () => [{ name: "Claude" }],
		"wakes.duringPick": (_repository, pick) => (pick as () => unknown)(),
		// Answers nothing, as the real one does, so a phone's rule need not hand anything on.
		"reviewSeen": () => undefined,
	};
	/** The answer says which part answered, as the window's build would name it, so two builds' answers compare. */
	function answer(name: string, args: unknown[]) {
		calls.push([name, plain(args)]);
		const [part, asked] = asWindowWould([name, plain(args)]);
		return Promise.resolve({ answeredBy: part, args: asked });
	}
	const call = (name: string) => (...args: unknown[]) => {
		const decide = decided[name];
		if (decide === undefined) return answer(name, args);
		if (name !== "windowPick.pick") calls.push([name, plain(args)]);
		return decide(...args);
	};
	const part = (name: string) => new Proxy({}, { get: (_target, member) => member === "then" ? undefined : call(`${name}.${String(member)}`) });
	const names = ["repositories", "shown", "preferences", "fileChanges", "terminals", "commitHistory", "textSearch", "repositoryFacts", "botOverviews", "botSwitch", "sidebarTags", "worktrees", "files", "find", "folders", "fileList", "arenas", "dispatches", "windowPick", "wakes", "done", "reads", "sessionLayout", "events", "alerts", "phoneAlerts", "phoneBells", "watching", "worktreeEdits", "speech", "crew", "crewPlans", "followUps", "planLimits", "usage", "reviews", "landings"] as const;
	const calls1 = ["readBranches", "createPullRequest", "runSyncAction", "listArenas", "addRepositoryFolder", "removeRepository", "unsavedOnDesktop", "unsavedWorktrees", "seeSession", "afterPreferencesSaved", "changed", "readLimitsAgain", "reviewSeen"] as const;
	const parts = fakeEngineParts({
		...Object.fromEntries(names.map(name => [name, part(name)])),
		...Object.fromEntries(calls1.map(name => [name, call(name)])),
		phone: { commitHistory: part("phone.commitHistory") as EngineCoreParts["commitHistory"], textSearch: part("phone.textSearch") as EngineCoreParts["textSearch"] },
	});
	return { parts, calls };
}

/** A request object of the shape a method takes, for the listed repository. Its fields are not read by the core but these. */
const request = (more: object = {}) => ({ repository: REPOSITORY, worktree: WORKTREE, ...more }) as never;

/** Each method's arguments, on the listed repository. A method a phone gains fails to compile here until it has its case. */
const CASES: { [Method in PhoneEngineMethod]: Parameters<Engine[Method]> } = {
	listRepositories: [], listTerminals: [], listSidebarTags: [], listTags: [], loadRepository: [REPOSITORY],
	readFileChanges: [request()], readFileDiff: [request()], readFileImage: [request({ side: "after" })], readCommitImage: [request({ side: "after" })], readChangedFile: [request()],
	readCommitHistory: [request()], readCommitFiles: [request()], readCommitFileDiff: [request()],
	readTerminal: ["s1"], writeTerminal: ["s1", "ls\r"], answerTerminal: [request({ id: "s1", seq: 1, question: "q", key: "1" })], readPullSetting: [],
	stageFiles: [request()], unstageFiles: [request()], commitStaged: [request()], runSyncAction: [request()],
	resolveConflict: [request()], finishOperation: [request()], listStartableAgents: [], readDispatchAgents: [], listArenaModels: [request({ tool: "codex" })], listArenaTools: [REPOSITORY], listSessionStarts: [],
	readSetupWait: [REPOSITORY], readHeadSubject: [request()], newWorktree: [request()], setWorktreeTag: [request({ tag: "work" })],
	setHeaderColor: [{ kind: "repository", path: REPOSITORY }, 2], openTerminal: [request({ cols: 80, rows: 24 })], closeTerminal: ["s1"], renameTerminal: ["s1", "Name"],
	rebaseWorktree: [request()], createPullRequest: [request()], previewDone: [request()], applyDone: [request()], discardFiles: [request()],
	readIssueTrackers: [REPOSITORY], listIssues: [request({ tracker: "jira", list: "open" })], searchIssues: [request({ tracker: "jira", text: "x" })],
	readMoveSupport: [REPOSITORY, "jira"], readIssueStatuses: [request(ISSUE)], updateIssue: [REPOSITORY, ISSUE.key, { tracker: "jira", status: "Done" }],
	createIssue: [REPOSITORY, { tracker: "jira", title: "A bug", body: "" }], listIssuePeople: [request({ tracker: "jira" })],
	listBranches: [REPOSITORY], openWorktree: [request({ selector: "feat" })], readPullRequests: [REPOSITORY], fetchStatuses: [],
	listRepositoryGroups: [], fetchNow: [REPOSITORY], reorderRepositories: [[REPOSITORY]], reorderWorktrees: [REPOSITORY, [WORKTREE]],
	placeRepository: [REPOSITORY, null, [REPOSITORY]], moveRepositoryGroup: ["g-1", null, null], readPullRequestComments: [request()],
	readIssue: [request()], readIssueDetails: [request(ISSUE)], listHostFolders: [{ path: null }], addRepositoryFolder: [{ folder: "/work/new" }],
	removeRepository: [REPOSITORY], listWorktreeFolder: [request({ folder: "" })], listWorktreeFiles: [request()], readWorktreeFile: [request({ path: "a.txt" })],
	readImageFile: [request({ path: "a.png" })], readFileStamp: [request({ path: "a.txt" })], readShowIgnoredFiles: [], readShowOrchestration: [], readMergedName: [], readPlanLimits: [], readDispatches: [REPOSITORY],
	readOrchestrator: [REPOSITORY], planWithOrchestrator: [request({ session: "s1", issues: [], goal: "Fix the build" })],
	readCrewPlan: [REPOSITORY], decideCrewPlan: [request({ planId: "p", decision: "send-back", revision: 0, comment: "" })], decideCrewTask: [request({ id: "a", approve: false })], pauseCrew: [request({ paused: true })], changeCrewMerge: [request({ planId: "p", change: { kind: "plan", on: true } })],
	readFollowUps: [REPOSITORY], changeFollowUp: [request({ change: { kind: "remove", id: "f1" } })],
	readCrewQuestions: [], answerCrewQuestion: [request({ session: "s1", id: "0".repeat(32), text: "yes" })],
	dispatchIssues: [request({ issues: [{ ...ISSUE, workflow: "implement", agent: null }] })], changeDispatchQueue: [request({ change: { kind: "start", issue: ISSUE } })],
	searchWorktreeText: [request({ query: "x" })],
	listWorkflows: [REPOSITORY], listArenas: [REPOSITORY], inspectArena: [request({ arena: "demo" })], listSleepingAgents: [],
	listSleepingSessions: [request()], listSleepingWorktrees: [], wakeSession: [request({ index: 0, key: "k" })],
	pickArena: [request({ arena: "demo", winner: "codex-1", takeName: false })], readBotOverview: [REPOSITORY], setBotEnabled: [REPOSITORY, "bug-fixer", true],
	listChops: [request()], readChopOptions: [REPOSITORY], runChop: [request({ chop: "Test" })], speechStatus: [],
	useUsageReset: [request({ name: "Claude", attempt: "a" })],
	refreshPlanLimits: [request({ name: "Claude" })],
	readReview: [request()], syncReview: [request()], decideReview: [request({ decision: { kind: "question", slug: "cache", answer: "Yes." } })],
	readReviewRound: [request({ commit: "a".repeat(40), round: 1 })], readReviewShot: [request({ commit: "a".repeat(40), round: 1, name: "a.png" })],
	readReviewSend: [request()], sendReviewDecisions: [request({ session: null, digest: "0".repeat(16) })],
	reviewSeen: [{ repository: REPOSITORY, branch: "feat", round: 1 }],
	readLandingLook: [], readLanding: [REPOSITORY], readLandingMerge: [request({ id: "l1", branch: "feat", path: "a.txt" })],
	planLanding: [request({ branches: ["feat"] })], suggestLandingCheck: [REPOSITORY], startLanding: [request({ branches: [] })],
	changeLanding: [request({ id: "l1", action: "stop" })], approveLanding: [request({ id: "l1" })],
};

/** The parts a phone's write passes its own `whyNot` to. */
const ASKS_WHY_NOT = new Set(["reviews.decide", "reviews.sync", "done.apply", "fileChanges.discard", "addRepositoryFolder", "removeRepository", "crewPlans.decide", "crewPlans.decideAsk", "crewPlans.changeMerge"]);

/**
 * What differs on purpose between a phone's call and the window's (see src/bun/phone-handlers.ts), as a rewrite of
 * the phone's recorded calls into the window's: the phones' own history and search instances, who a pull request or
 * a Pull tells did it, the bot switch, and the window's pick a phone's runs through.
 */
function asWindowWould([part, args]: Call): Call {
	if (part.startsWith("phone.")) return [part.slice("phone.".length), args];
	if (part === "createPullRequest" || part === "runSyncAction") return [part, args.map((arg): unknown => arg === "phone" ? "window" : arg)];
	if (part === "botSwitch.byPhone") return ["botSwitch.byWindow", args.slice(0, -1)];
	if (part === "windowPick.pick") return ["windowPick.whyNot", args.slice(0, 1)];
	// A phone's write asks `whyNot` right before it runs; the window's asks nothing.
	if (ASKS_WHY_NOT.has(part) && args.at(-1) === "function") return [part, args.slice(0, -1)];
	return [part, args];
}

/**
 * The calls only a phone's rules make to decide, which read and change nothing: whether the repository is listed, its
 * worktrees, the chops setting, whether Orchestration or Landing is on and a repository's saved landing check, a stamp's worktree, the window's unsaved text, and the sessions to close.
 */
const PHONE_CHECKS = new Set(["repositories.includes", "shown.reload", "readBranches", "preferences.load", "terminals.locateAgents", "repositories.agentOf", "find.known", "unsavedOnDesktop", "unsavedWorktrees"]);
/** The calls the window's build makes that only answer its own question: what stops a pick, that no saved session wakes during one, and the default agent of chops. */
const WINDOW_CHECKS = new Set(["wakes.duringPick", "windowPick.whyNot", "preferences.load", "terminals.locateAgents", "repositories.agentOf", "repositories.includes", "shown.reload", "readBranches", "find.known"]);

async function ask(by: "window" | "phone", method: PhoneEngineMethod) {
	const { parts, calls } = recordingParts();
	const core = (by === "window" ? createEngineCore(parts, { by: "window" }) : createEngineCore(parts, { by: "phone" })) as unknown as Record<string, (...args: unknown[]) => unknown>;
	// A list read first, as a phone reads one before it reads or moves an issue of it.
	await core.listIssues!(request({ tracker: "jira", list: "open" }));
	calls.length = 0;
	const args: unknown[] = [...CASES[method]];
	const answer = await core[method]!(...args, ...by === "phone" && methodAsksAgain(method) ? [() => null] : []);
	return { answer, calls };
}

describe("a phone's methods answer as the window's on a listed repository (issue 1036)", () => {
	const methods = Object.entries(PHONE_METHODS).flatMap(([method, entry]) => entry.kind === "engine" ? [method as PhoneEngineMethod] : []);

	test("every method a phone may ask has a case", () => {
		expect(Object.keys(CASES).sort()).toEqual([...methods].sort());
	});

	for (const method of methods) {
		test(method, async () => {
			const window = await ask("window", method);
			const phone = await ask("phone", method);
			expect(phone.answer).toEqual(window.answer);
			const asked = (calls: Call[], checks: Set<string>) => calls.filter(([part]) => !checks.has(part));
			// A phone's dispatch also reads the workflows, to compare what it showed with what would start (issue 1237).
			// A phone's reset checks that its sheet shows the account, and has the limits read again after it; its Refresh of one checks the same (issue 1357).
			const compared = method === "dispatchIssues" ? ["reads.listWorkflows"] : method === "useUsageReset" ? ["planLimits.accounts", "readLimitsAgain"] : method === "refreshPlanLimits" ? ["planLimits.accounts"] : [];
			expect(asked(phone.calls.map(asWindowWould), new Set([...PHONE_CHECKS, ...WINDOW_CHECKS, ...compared]))).toEqual(asked(window.calls, WINDOW_CHECKS));
		});
	}
});
