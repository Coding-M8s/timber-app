import type { Engine } from "../../shared/engine";
import type { EngineRequestName } from "../../shared/rpc";
import { answerUnheard, isUnansweredRead } from "./unanswered-reads";

/**
 * A decision or a sync may take 5 minutes in the main process
 * (`WRITE_REVIEW_TIMEOUT_MS`), and takes its turn behind the others on its
 * worktree: the window's own two and a phone's two may all be ahead of it.
 * A wait longer than this says the decision may have been saved.
 */
const REVIEW_WRITE_LIMIT = 21 * 60_000;

/**
 * How long the window waits for each request that may take longer than the
 * bridge's default of 15 seconds, in milliseconds. A request not named here
 * gets the default. `Infinity` waits for as long as the main process takes.
 */
export const REQUEST_TIME_LIMITS = {
	// It reads every chosen branch, and a slow disk or many branches take as long as they take.
	planLanding: Infinity,
	// It checks the branches again, and a continue or again reads Git first.
	startLanding: Infinity,
	changeLanding: Infinity,
	// It asks the remote where main is, then Timber publishes the branch and opens the pull request.
	approveLanding: Infinity,
	// The system's prompt to unlock the keyring stays open for as long as the person likes.
	unlockKeys: Infinity,
	// It asks Timber for what the scorecard still misses, up to 30 seconds a pull request, and starts no more after 10.
	readScorecard: 60_000,
	// The folder picker stays open for as long as the person likes.
	addRepository: Infinity,
	// The file picker stays open for as long as the person likes.
	setSidebarIcon: Infinity,
	// Setup scripts take as long as they take.
	newWorktree: Infinity,
	openWorktree: Infinity,
	// A fetch and Git hooks take as long as they take.
	rebaseWorktree: Infinity,
	mergeInBase: Infinity,
	// The main process lists the repository again first, and stops a stuck read after 30 seconds.
	readAlign: 60_000,
	readForcePush: 60_000,
	// A fetch, a fast-forward, and Git hooks take as long as they take.
	runSyncAction: Infinity,
	setWorktreeBase: Infinity,
	// A fetch, then a fast-forward or a reset, and Git hooks take as long as they take.
	fetchBaseBranch: Infinity,
	syncBase: Infinity,
	undoSyncBase: Infinity,
	// A push and GitHub take as long as they take. Timber stops each GitHub request after ten seconds.
	createPullRequest: Infinity,
	// The main process stops a clip after 90 seconds, and answers then.
	transcribeClip: 120_000,
	// The main process reads the list first, and stops a stuck preview after 30 seconds.
	previewDone: 60_000,
	// Scripts that run before deletion take as long as they take.
	applyDone: Infinity,
	// Timber may refresh a remote base and ask the remote; the main process stops it after 60 seconds.
	previewBranchDelete: 90_000,
	// Timber asks the remote again before it deletes, and an unheard delete is one whose outcome is unknown.
	deleteBranch: Infinity,
	// A large fetch takes as long as it takes; the main process stops one after ten minutes.
	fetchNow: Infinity,
	// The main process gives each status command a few seconds; this leaves it time to end them.
	agentSignIns: 30_000,
	// Each client may take 20 seconds, after its status command.
	agentUsage: 60_000,
	useUsageReset: 60_000,
	// A phone's Refresh reads the limits as `agentUsage` does.
	refreshPlanLimits: 60_000,
	// Timber runs once per Claude Code Config folder, one after another, each allowed 30 seconds (issue 776).
	agentSkill: 120_000,
	changeAgentSkill: 240_000,
	// Both wait for the person to pick in a file dialog.
	exportTheme: Infinity,
	importTheme: Infinity,
	// The person may take their time in the file dialog.
	chooseSoundFile: Infinity,
	// The main process reads the list first, and waits a moment to hear whether the editor stopped right away.
	openInEditor: 60_000,
	showInFileManager: 60_000,
	// The main process stops a stuck read after 30 seconds.
	readTimberSettings: 60_000,
	// Timber may wait on its lock, so a save takes as long as it takes.
	saveTimberSettings: Infinity,
	// The main process stops a stuck check after 30 seconds.
	checkTimberConnection: 60_000,
	// The main process stops Timber after 30 seconds and Git after 10.
	readIssueTrackers: 60_000,
	// The main process stops a stuck read after 30 seconds.
	readPullRequests: 60_000,
	// The button for failing checks reads their logs first, 20 seconds each at most, side by side.
	changeFollowUp: 60_000,
	readPullRequestComments: 60_000,
	readIssue: 60_000,
	// The main process stops a stuck read after 30 seconds.
	readReviewers: 60_000,
	listReviews: 180_000,
	deleteReview: 180_000,
	// The main process stops a read after 30 seconds, and a decision or a sync after five minutes.
	readReview: 60_000,
	readReviewSend: 60_000,
	sendReviewDecisions: 60_000,
	decideReview: REVIEW_WRITE_LIMIT,
	syncReview: REVIEW_WRITE_LIMIT,
	readReviewRound: 60_000,
	readReviewShot: 60_000,
	searchIssues: 60_000,
	listIssues: 60_000,
	listBoardFilters: 60_000,
	listSavedFilters: 60_000,
	listIssuePeople: 60_000,
	listMilestones: 60_000,
	readIssueStatuses: 60_000,
	readMoveSupport: 30_000,
	readIssueDetails: 60_000,
	// The main process stops a stuck list after 30 seconds.
	readBackups: 60_000,
	// Copying every file back, and deleting, take as long as they take.
	restoreBackup: Infinity,
	backupPausedRebase: Infinity,
	deleteBackup: Infinity,
	// The main process stops a stuck read after 30 seconds.
	listArenas: 60_000,
	agentWorktreeParents: 60_000,
	listArenaPresets: 60_000,
	listArenaTools: 60_000,
	listArenaModels: 60_000,
	inspectArena: 60_000,
	// Creating every attempt's worktree and setup, and archiving and removing attempts, take as long as they take.
	newArena: Infinity,
	pickArena: Infinity,
	// Each is longer than the main process waits for Timber (BOT_TIMEOUTS_MS in src/bun/bots.ts).
	listBots: 60_000,
	runWatchJob: 60_000,
	checkBot: 90_000,
	// A take waits for the repository's turn, behind setup that takes as long as it takes.
	takeBot: Infinity,
	verifyBot: 360_000,
	updateIssue: 90_000,
	// The main process waits up to 120 seconds for Timber (src/bun/issue-create.ts).
	createIssue: 150_000,
	// Approving a plan creates its issues one after another, each as `createIssue` does.
	decideCrewPlan: Infinity,
	// Both read plan limits, which runs each agent's client, and a switch also waits for the old agent to end.
	readReviewLoops: 120_000,
	changeReviewLoop: Infinity,
	readWorkerLimits: 120_000,
	changeWorkerLimit: Infinity,
	readOrchestratorSwitch: 120_000,
	changeOrchestrator: Infinity,
	// A sleeping or new chat starts, and a running one is waited on for its Enter.
	pickOrchestrator: 120_000,
	// It waits its turn behind an approval that is under way.
	decideCrewTask: 150_000,
	changeCrewWorkers: 150_000,
	newBot: 60_000,
	// An agent starts as openTerminal's does, after the list is read with Timber.
	startBotAgent: 120_000,
	// `timber pr` waits for the repository's turn; a verify and an update after it each stay under their limits.
	openBotPullRequest: Infinity,
	finishBot: 420_000,
	// Each chains a few Slack calls (15 seconds each at most) and Timber's bot list (30 seconds), and finish waits for the repository's turn.
	slackConnectStart: 120_000,
	slackConnectFinish: Infinity,

	slackState: 30_000,
	// Ten pages of members, 15 seconds each at most; adding callers lists the bots twice and waits for the repository's turn.
	slackMembers: 180_000,
	slackAddCallers: Infinity,
	// A reply reads the thread first (up to 10 pages) and posts, 15 seconds each at most, one reply at a time per bot.
	slackReply: Infinity,
	// The main process reads the list first, then Git, which it stops after 20 seconds.
	readFileChanges: 60_000,
	readFileDiff: 60_000,
	readFileImage: 60_000,
	readChangedFile: 60_000,
	// The main process reads the list first, then Git in a few worktrees at a time, stopping each run after 20 seconds, so
	// it ends; the window must not ask again while it runs.
	readFileOverlaps: Infinity,
	// The main process reads the list first, then stops each Git run after 15 seconds (HISTORY_MILLISECONDS).
	readCommitHistory: 60_000,
	readCommitFiles: 60_000,
	readCommitFileDiff: 60_000,
	readCommitImage: 60_000,
	readLocalBranches: 60_000,
	readStashes: 60_000,
	readRepositoryCounts: 60_000,
	readRemoteBranches: 60_000,
	// The main process waits its turn in the repository, then stops Git after 20 seconds.
	stageFiles: 120_000,
	unstageFiles: 120_000,
	discardFiles: 120_000,
	stashFiles: 120_000,
	// Apply, its second try, and the drop each have 60 seconds.
	stashAction: 4 * 60_000,
	// The main process waits its turn, then lets the hooks run for up to ten minutes before it stops Git.
	commitStaged: 15 * 60_000,
	resolveConflict: 120_000,
	// Continue runs the hooks of each commit it makes, as a commit does.
	finishOperation: 15 * 60_000,
	// The main process reads Git first, then lets the agent run for up to five minutes before it stops it.
	generateText: 10 * 60_000,

	stopGenerating: 30_000,
	readWorktreeFile: 60_000,
	readFileOutside: 60_000,
	readFileStamp: 60_000,
	readImageFile: 60_000,
	writeWorktreeFile: 60_000,
	createWorktreeFile: 60_000,
	listWorktreeFolder: 60_000,
	listWorktreeFiles: 60_000,
	// Past the main process's own time limit for a search (TEXT_SEARCH_MILLISECONDS) and the reading of the list before it.
	searchWorktreeText: 60_000,
	// Up to every file of a search's matches, read and written in turn.
	replaceWorktreeText: 60_000,
	// Past the main process's own time limit (LINE_BLAME_MILLISECONDS) and the reading of the list before it.
	blameLine: 60_000,

	readPorts: 30_000,
	readContainers: 30_000,
	// The main process stops Docker after five minutes (DOCKER_ACTION_MILLISECONDS in src/bun/docker.ts); a stop alone gives each container ten seconds.
	actOnContainers: 6 * 60_000,
	listChops: 60_000,
	// The main process reads the chops and the list first.
	runChop: 60_000,
	// The main process reads the list first.
	openTerminal: 60_000,
	// Ending every session can take a moment, and the app quits right after.
	confirmQuit: 30_000,
	// Each session gets two seconds to end, all at once.
	stopKeptSessions: 30_000,
	// The main process stops a stuck uninstaller after a minute.
	uninstall: 120_000,
	// Ending every session can take a moment, like confirmQuit, and the app quits right after.
	restart: 30_000,
	// Ending every session can take a moment, like restart, and the app quits right after.
	installAppUpdate: 30_000,
	// The push service may take its 15 seconds to answer, longer than the default limit.
	testPhoneNotify: 30_000,
} satisfies Partial<Record<EngineRequestName, number>>;

/** Sends one request across the bridge: its name, its arguments in order, and its time limit when it has one. */
export type SendRequest = (name: EngineRequestName, args: unknown[], options?: { maxRequestTime: number }) => Promise<unknown>;

/** The rest of the engine: the `on*` subscriptions, the messages, and any request that does more than cross the bridge. */
export type OwnParts = Omit<Engine, EngineRequestName> & Partial<Pick<Engine, EngineRequestName>>;

/** The arguments without the `undefined` ones at the end, which JSON would send as `null`. */
export function withoutTrailingUndefined(args: readonly unknown[]): unknown[] {
	let end = args.length;
	while (end > 0 && args[end - 1] === undefined) end -= 1;
	return args.slice(0, end);
}

/** The engine's requests, each sent across the bridge as it is. */
export type EngineRequests = Pick<Engine, EngineRequestName>;

/**
 * Names that are never requests: `then`, so the engine can pass through
 * `await` and a promise without being taken for one, and `toJSON`, so
 * `JSON.stringify` sends nothing.
 */
const NOT_REQUESTS = new Set(["then", "toJSON"]);

/** Whether a property name can be a request. Symbols are not. */
function requestName(key: string | symbol): key is EngineRequestName {
	return typeof key === "string" && !NOT_REQUESTS.has(key);
}

/**
 * The engine whose every request is sent with `send`, so no request is
 * written out one by one. `ownParts` is given those plain requests and makes
 * the rest; a name it holds, or an object's own such as `toString`, is
 * answered by it, and any other string is a request. Only the parts made by
 * hand are there to spread or list: `{ ...engine }`, `Object.keys`, and `in`
 * see no request. A name that is no `Engine` method compiles only with a cast, and
 * the main process refuses it when called. Each request's function is made
 * once, so it stays the same between reads. A read of `UNANSWERED_READS`
 * that is not answered, by a failure or the time limit, answers its own
 * failure instead of throwing; every other request throws.
 */
export function engineRequests(ownParts: (requests: EngineRequests) => OwnParts, send: SendRequest, limits: Partial<Record<EngineRequestName, number>> = REQUEST_TIME_LIMITS): Engine {
	const made = new Map<EngineRequestName, (...args: unknown[]) => Promise<unknown>>();
	const request = (name: EngineRequestName) => {
		const known = made.get(name);
		if (known) return known;
		const limit = Object.hasOwn(limits, name) ? limits[name] : undefined;
		const options = limit === undefined ? undefined : { maxRequestTime: limit };
		const call = isUnansweredRead(name)
			? (...args: unknown[]) => answerUnheard(name, args, () => send(name, withoutTrailingUndefined(args), options))
			: (...args: unknown[]) => send(name, withoutTrailingUndefined(args), options);
		made.set(name, call);
		return call;
	};
	const requests = new Proxy({}, { get: (_target, key) => (requestName(key) ? request(key) : undefined) }) as EngineRequests;
	const own = ownParts(requests);
	return new Proxy(own, {
		get(target, key, receiver) {
			if (!requestName(key) || key in target) return Reflect.get(target, key, receiver);
			return request(key);
		},
	}) as Engine;
}
