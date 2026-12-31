import { backupListFailed } from "../../shared/backups";
import { boardFiltersFailed } from "../../shared/board-filters";
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import { issueListFailed } from "../../shared/issue-lists";
import { milestonesFailed } from "../../shared/issue-milestones";
import { issuePeopleFailed } from "../../shared/issue-people";
import { issueSearchFailed } from "../../shared/issue-search";
import { issueDetailsFailed } from "../../shared/issue-statuses";
import { issueLookupFailed } from "../../shared/issues";
import { pullRequestListFailed } from "../../shared/pull-requests";
import { savedFiltersFailed } from "../../shared/saved-filters";
import type { TimberFailure } from "../../shared/model";
import { workflowListFailed } from "../../shared/workflows";

/** A Timber failure for an engine that did not answer, so there is no command and no output to show. */
const notHeardFailure = (message: string): TimberFailure => ({ command: null, diagnostic: notHeard("back", message), output: null });

/** Each method's answer, without its promise. */
type Answer<Name extends keyof Engine> = Awaited<ReturnType<Engine[Name]>>;

/** An `Engine` method that returns a promise. */
type RequestName = { [Name in keyof Engine]: Engine[Name] extends (...args: never[]) => Promise<unknown> ? Name : never }[keyof Engine];

/** A method's failure for a request the engine did not answer, from the error's message and the method's own arguments. */
type Unanswered<Name extends RequestName> = (message: string, ...args: Parameters<Engine[Name]>) => Answer<Name>;

/**
 * The reads and lists whose failure the engine gives when the request is not
 * answered: the bridge or the main process failed, or the time limit ran out.
 * Each answers its own failure, in the words the store used to (issue 802),
 * so no caller wraps them. Actions are not here: what an unanswered action did
 * is unknown, so the store says so, rolls back, or shows a toast. Neither are
 * `readIssueStatuses` and `readWorktreeFile`, whose callers word or handle an
 * unanswered read each in their own way, nor `readReviewers`,
 * `readPorts`, and `readContainers`.
 */
export const UNANSWERED_READS = {
	readIssue: message => issueLookupFailed(notHeard("the answer", message)),
	planLanding: message => ({ outcome: "failed", message: notHeard("back about the mass-merge plan", message) }),
	readLandingMerge: message => ({ outcome: "failed", message: notHeard("back about the merge", message) }),
	// A suggestion only: without one the field stays as the person left it.
	suggestLandingCheck: () => null,
	readIssueTrackers: message => ({ ok: false, message: notHeard("back about the issue trackers", message) }),
	readPullRequests: message => pullRequestListFailed(notHeard("the answer", message)),
	readAlign: message => ({ outcome: "failed", message: notHeard("back about the branch", message) }),
	readForcePush: message => ({ outcome: "failed", message: notHeard("back about the branch", message) }),
	previewBranchDelete: message => ({ outcome: "failed", failure: notHeardFailure(message) }),
	readBackups: message => backupListFailed(notHeard("the answer", message)),
	listArenas: message => ({ state: "failed", message: notHeard("the answer", message) }),
	listWorktreeFolder: (message, request) => ({ outcome: "failed", message: notHeard(`back about the files in ${request.folder === "" ? request.worktree : request.folder}`, message) }),
	readFileChanges: message => ({ outcome: "failed", message: notHeard("back about the changed files", message) }),
	readFileOverlaps: message => ({ ok: false, message: notHeard("back about the shared files", message) }),
	readFileImage: (message, request) => ({ outcome: "failed", message: notHeard(`back about the picture of ${request.file.path}`, message) }),
	readFileDiff: (message, request) => ({ outcome: "failed", message: notHeard(`back about the changes of ${request.file.path}`, message) }),
	listWorktreeFiles: message => ({ outcome: "failed", message: notHeard("back about the files", message, ". The files were not listed.") }),
	searchWorktreeText: message => ({ outcome: "failed", message: notHeard("back about the search", message, ". The files were not searched.") }),
	readCommitHistory: message => ({ outcome: "failed", message: notHeard("back about the history", message) }),
	readCommitFiles: message => ({ outcome: "failed", message: notHeard("back about the commit's files", message) }),
	readCommitImage: (message, request) => ({ outcome: "failed", message: notHeard(`back about the picture of ${request.file.path}`, message) }),
	readCommitFileDiff: (message, request) => ({ outcome: "failed", message: notHeard(`back about the changes of ${request.file.path}`, message) }),
	readLocalBranches: message => ({ outcome: "failed", message: notHeard("back about the branches", message) }),
	readStashes: message => ({ outcome: "failed", message: notHeard("back about the stashes", message) }),
	readRepositoryCounts: message => ({ outcome: "failed", message: notHeard("back about the repository", message) }),
	readRemoteBranches: message => ({ outcome: "failed", message: notHeard("back about the remote branches", message) }),
	blameLine: message => ({ outcome: "unknown", message: notHeard("back about the line", message, ".") }),
	listChops: message => ({ outcome: "failed", message: notHeard("back about the chops", message) }),
	listWorkflows: message => workflowListFailed(notHeard("back about the workflows", message)),
	listBots: message => ({ state: "failed", message: notHeard("back about the bots", message) }),
	listBoardFilters: message => boardFiltersFailed(notHeard("back about the custom filters", message)),
	listSavedFilters: message => savedFiltersFailed(notHeard("back about the saved filters", message)),
	listMilestones: message => milestonesFailed(notHeard("back about the milestones", message)),
	listIssuePeople: message => issuePeopleFailed(notHeard("back about the people who can be assigned", message)),
	readIssueDetails: message => issueDetailsFailed(notHeard("back about the issue's details", message)),
	readMoveSupport: message => ({ ok: false, message: notHeard("back about which moves Timber makes", message) }),
	listIssues: message => issueListFailed(notHeard("back about the issue list", message)),
	searchIssues: message => issueSearchFailed(notHeard("back about the issue search", message)),
	listReviews: message => ({ ok: false, message: notHeard("the reviews", message) }),
	listArenaPresets: message => ({ ok: false, message: notHeard("the arena presets", message) }),
	listArenaTools: message => ({ state: "failed", message: notHeard("the arena tools", message) }),
	listArenaModels: (message, request) => ({ state: "failed", message: notHeard(`the ${request.tool} models`, message) }),
	inspectArena: message => ({ state: "failed", message: notHeard("the comparison", message) }),
	slackMembers: (message, _repository, bot) => ({ outcome: "failed", message: notHeard(`the people of ${bot}'s Slack workspace`, message, ". Try again.") }),
	readTimberSettings: message => ({ outcome: "failed", failure: notHeardFailure(message) }),
	checkTimberConnection: message => ({ outcome: "failed", failure: notHeardFailure(message) }),
} satisfies { [Name in RequestName]?: Unanswered<Name> };

/** A read whose unanswered request the engine answers with its failure. */
export type UnansweredRead = keyof typeof UNANSWERED_READS;

/** Whether a request's name is one of those reads. */
export function isUnansweredRead(name: string): name is UnansweredRead {
	return Object.hasOwn(UNANSWERED_READS, name);
}

/** The read's answer, or its failure when `ask` threw, at once or in its promise, instead of answering. */
export async function answerUnheard(name: UnansweredRead, args: readonly unknown[], ask: () => Promise<unknown>): Promise<unknown> {
	const failure = UNANSWERED_READS[name] as (message: string, ...args: readonly unknown[]) => unknown;
	try {
		return await ask();
	} catch (error) {
		return failure(messageOf(error), ...args);
	}
}

/**
 * The engine with each read of `UNANSWERED_READS` answering its failure when
 * it throws, for an engine that is not sent across the bridge, such as the
 * mock. A method set on the engine later is answered the same way. Each
 * method's wrapper is made once, so it stays the same between reads.
 */
export function withUnansweredReads<Wrapped extends Engine>(engine: Wrapped): Wrapped {
	// By name: the same function set on two reads answers each read's own failure.
	const made = new Map<UnansweredRead, { method: unknown; wrapped: (...args: unknown[]) => Promise<unknown> }>();
	return new Proxy(engine, {
		get(target, key, receiver) {
			const value: unknown = Reflect.get(target, key, receiver);
			if (typeof key !== "string" || !isUnansweredRead(key) || typeof value !== "function") return value;
			const known = made.get(key);
			if (known?.method === value) return known.wrapped;
			const method = value as (...args: unknown[]) => Promise<unknown>;
			const wrapped = (...args: unknown[]) => answerUnheard(key, args, () => method.apply(target, args));
			made.set(key, { method: value, wrapped });
			return wrapped;
		},
	});
}
