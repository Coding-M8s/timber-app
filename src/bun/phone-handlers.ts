import type { IssueUpdateResult } from "../shared/bots";
import { messageOf } from "../shared/error-message";
import type { Engine } from "../shared/engine";
import type { DiffImageResult } from "../shared/diff-images";
import { dispatchesForPhone } from "../shared/dispatch";
import type { IssueDetailsRequest } from "../shared/issue-details";
import type { OpenWorktreeRequest, RemoveRepositoryResult, WorktreeCommandResult } from "../shared/model";
import { MAX_PHONE_IMAGE_BYTES, MAX_PHONE_LISTED_FILES } from "../shared/phone/files-params";
import { type AsksAgain, PHONE_METHODS, type PhoneEngineMethod, methodAsksAgain } from "../shared/phone/methods";
import { type SessionsToEnd, closeSessionsOf, removeWithSessions } from "../shared/phone/remove-with-sessions";
import type { SessionWakes } from "../shared/session-wakes";
import type { WorktreeFileRequest, WorktreeFileResult } from "../shared/worktree-files";
import type { WorktreeFilesResult } from "../shared/worktree-file-list";
import type { Chops } from "./chops";
import type { CommitHistory } from "./commit-history";
import type { Done } from "./done";
import { type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type PhoneAttempts, createPhoneAttempts } from "./phone-attempts";
import type { ShownLimits } from "./shown-limits";
import type { PhoneHandlers } from "./phone-bridge";
import type { CrewPlanRunner } from "../shared/crew-plan-runner";
import { crewHandlers, whyNotWhileRemoved } from "./phone-crew";
import { ORCHESTRATION_OFF, dispatchHandlers } from "./phone-dispatch";
import { createListedIssues } from "./phone-issues";
import { type PhoneRemovalSources, removalHandlers } from "./phone-removal";
import type { Removals } from "./removals";
import type { ReviewSeen } from "../shared/review-rounds";
import type { ReviewArtifacts } from "./review-artifacts";
import type { ReviewSend } from "../shared/review-send";
import type { WhyNot } from "./repository-list";
import type { TerminalSessions } from "./terminals";
import type { WindowPick } from "./window-pick";
import type { WorktreeFiles } from "./worktree-files";
import type { WorktreeTextSearch } from "./worktree-text-search";

/*
 * The phone's build of the one handler set (see ./engine-core.ts and
 * docs/phone.md): the window's own requests, narrowed to the methods a phone
 * may ask (`PhoneEngineMethod`), with the rules that are a phone's alone. The
 * check that a repository is in the app's list is the parts' own, as for the
 * window; what is here narrows a phone's reach further, or is the phone's side
 * of a call that differs on purpose.
 */

/** A phone's methods, each with `Engine`'s signature, and `whyGone` last for the ones that ask again right before they write. */
export type PhoneCore = {
	[Method in PhoneEngineMethod]: Method extends AsksAgain
		? (...args: [...Parameters<Engine[Method]>, whyGone: WhyNot]) => ReturnType<Engine[Method]>
		: Engine[Method];
};

/** Whether the phone's sheet shows an account of that name. */
const isShown = (parts: Pick<PhoneRuleParts, "planLimits">, name: string): boolean => parts.planLimits.accounts()?.some(account => account.name === name) === true;

/** What the phone's rules read besides the window's requests. */
export interface PhoneRuleParts {
	repositories: { includes(path: string): Promise<boolean> };
	terminals: Pick<TerminalSessions, "list" | "close">;
	files: Pick<WorktreeFiles, "readImage" | "stamp">;
	/** How a worktree is found for a stamp, which is asked for every few seconds: the last listing is enough (see ./listed-worktree.ts). */
	find: LaunchFinders;
	wakes: Pick<SessionWakes, "open" | "wake">;
	/** The app's chops, the window's and a phone's, which a phone's run tells of removals too (./chops.ts). */
	chops: Pick<Chops, "run">;
	/** The plan limits the window was last given, which a phone is shown (see ./shown-limits.ts). */
	planLimits: Pick<ShownLimits, "accounts">;
	/** Read the limits anew, every account or one, for the phones and the window (`readAnew`). */
	readLimitsAgain(name?: string): Promise<void>;
	crewPlans: Pick<CrewPlanRunner, "decide" | "decideAsk" | "changeMerge">;
	phone: { commitHistory: CommitHistory; textSearch: Pick<WorktreeTextSearch, "search"> };
	botSwitch: { byPhone(repository: string, name: string, on: boolean, whyGone: WhyNot): ReturnType<Engine["setBotEnabled"]> };
	windowPick: Pick<WindowPick, "pick">;
	/** The containers of a repository (./containers.ts), and what only this desktop knows about them (issue 1621). */
	readContainers(request: Parameters<Engine["readContainers"]>[0], by: "phone"): ReturnType<Engine["readContainers"]>;
	expectedContainers(): Promise<readonly string[]>;
	windows: boolean;
	createPullRequest(request: Parameters<Engine["createPullRequest"]>[0], by: "phone"): ReturnType<Engine["createPullRequest"]>;
	runSyncAction(request: Parameters<Engine["runSyncAction"]>[0], by: "phone"): ReturnType<Engine["runSyncAction"]>;
	addRepositoryFolder(request: { folder: string }, whyNot?: WhyNot): ReturnType<Engine["addRepositoryFolder"]>;
	removeRepository(path: string, whyNot?: WhyNot): ReturnType<Engine["removeRepository"]>;
	done: Pick<Done, "preview" | "apply">;
	fileChanges: { discard(request: Parameters<Engine["discardFiles"]>[0], whyNot?: WhyNot): ReturnType<Engine["discardFiles"]> };
	/** How many files and review texts in the desktop's window are not saved, in any repository, as the window last said. */
	unsavedOnDesktop(): number;
	/** The folders of the worktrees with text in the desktop's window that is not saved, as it last said. */
	unsavedWorktrees(): readonly string[];
	/** A repository changed: what was read of it before is not used again, and the window and the phones hear it. */
	changed(repository: string): void;
	/** The window's own decisions and syncs of a review, in its turns (./review-artifacts.ts). */
	reviews: Pick<ReviewArtifacts, "decide" | "sync">;
	/** A Review tab showed a round: the row's mark goes. */
	reviewSeen(seen: ReviewSeen): void;
	/** Which worktrees are being removed, whoever asked (./removals.ts). */
	removals: Pick<Removals, "run" | "holds">;
}

/** The window's sessions, as the shared removal rules end them (src/shared/phone/remove-with-sessions.ts). */
const sessionsOf = (terminals: PhoneRuleParts["terminals"]): SessionsToEnd => ({
	listTerminals: async () => terminals.list(),
	closeTerminal: id => terminals.close(id),
});

/** What a phone is told when it removes a repository while the desktop's window has text that is not saved, which would go with it. */
export const UNSAVED_ON_DESKTOP = "The desktop has edits that are not saved. Save or discard them there first.";

/**
 * Forgets a listed repository and ends its sessions. One that is not listed is removed already, and nothing is done. The
 * window closes the file tabs of a repository that leaves the list, so it stays while any text there is not saved.
 */
async function removeListed(parts: PhoneRuleParts, path: string, whyGone: WhyNot): Promise<RemoveRepositoryResult> {
	if (!await parts.repositories.includes(path)) return { outcome: "removed" };
	// Nothing runs in a repository that is no longer listed, whether or not the window is open.
	return removeWithSessions({
		...sessionsOf(parts.terminals),
		removeRepository: listed => parts.removeRepository(listed, () => whyGone() ?? (parts.unsavedOnDesktop() > 0 ? UNSAVED_ON_DESKTOP : null)),
	}, path);
}

const notListed = (path: string) => `${path} is not a repository in this app's list.`;

/** An open that did not run: nothing was changed. */
function openRefused(diagnostic: string): WorktreeCommandResult {
	return { outcome: "failed", failure: { command: null, diagnostic: `${diagnostic} Nothing was run.`, output: null }, worktree: null, created: false, setupSkipped: false };
}

/**
 * Opens a branch only when it is one the repository lists now, local or remote, so a phone never opens a path, a
 * ticket, or a name that is not a listed branch. The window's own open then runs, as for any other branch.
 */
async function openListedBranch(shared: Pick<Engine, "listBranches" | "openWorktree">, parts: PhoneRuleParts, request: OpenWorktreeRequest): Promise<WorktreeCommandResult> {
	if (!await parts.repositories.includes(request.repository)) return openRefused(notListed(request.repository));
	const branches = await shared.listBranches(request.repository);
	if (branches === null) return openRefused("Could not read the branches of the repository.");
	if (!branches.some(branch => branch.selector === request.selector)) return openRefused(`${request.selector} is not a branch of this repository.`);
	return shared.openWorktree(request);
}

/**
 * A picture over `MAX_PHONE_IMAGE_BYTES` answered without its bytes, as the
 * window's own answer is for one over its limit, so the message stays inside
 * what the bridge can send.
 */
export function withinImageCap(answer: WorktreeFileResult): WorktreeFileResult {
	if (answer.outcome !== "read" || answer.content.kind !== "image" || !overCap(answer.content)) return answer;
	return { ...answer, content: { ...answer.content, data: null } };
}

const overCap = (picture: { data: string | null; bytes: number }): boolean => picture.data !== null && picture.bytes > MAX_PHONE_IMAGE_BYTES;

/** As `withinImageCap`, for one side of a diff's picture. */
export function withinDiffImageCap(answer: DiffImageResult): DiffImageResult {
	return answer.outcome === "image" && overCap(answer) ? { ...answer, data: null } : answer;
}

/** The files of a listing up to `MAX_PHONE_LISTED_FILES`, the ones Git does not ignore first, marked as not complete when some are left out. */
export function withinListCap(answer: WorktreeFilesResult): WorktreeFilesResult {
	if (answer.outcome !== "listed" || answer.files.length <= MAX_PHONE_LISTED_FILES) return answer;
	return { ...answer, files: answer.files.slice(0, MAX_PHONE_LISTED_FILES), complete: false };
}

/**
 * An open file's stamp, for a listed worktree only: the window's own stamp does not ask, since the window names only
 * worktrees it was given. Where a link leads outside the worktree stays on the desktop.
 */
async function listedStamp(parts: Pick<PhoneRuleParts, "files" | "find">, request: WorktreeFileRequest): Promise<string> {
	const listed = await findListedWorktree(parts.find, request.repository, request.worktree, "The file was not looked at.");
	if (!listed.ok) return "not-listed";
	const stamp = await parts.files.stamp(request);
	return stamp.startsWith("outside:") ? "outside" : stamp;
}

/** Why a phone's call about an issue was refused: no list answered to a phone holds it. */
export const NOT_LISTED_ISSUE = "This issue is not in a list read on this device, or is of another repository. Refresh the issues and try again.";

/** The rules that are a phone's alone, over the window's requests. Each method left out is the window's own. */
function phoneRules(shared: Pick<Engine, PhoneEngineMethod>, parts: PhoneRuleParts, reviewSend: Pick<ReviewSend, "send">): Partial<PhoneCore> {
	const listedIssues = createListedIssues(repository => shared.readIssueTrackers(repository));
	const listedWorktrees = async (repository: string) => (await shared.loadRepository(repository))?.worktrees ?? [];
	const linkedIssue = async (request: IssueDetailsRequest) => (await listedWorktrees(request.repository)).some(({ issue }) => issue?.kind === "linked" && issue.tracker === request.tracker && issue.key === request.key);
	const listedIssue = async (issue: IssueDetailsRequest) => await parts.repositories.includes(issue.repository) && await listedIssues.allows(issue);
	return {
		// The window's own reads, narrowed: the desktop's tracker login reaches far more issues than a phone needs, so a phone
		// reads only an issue that a listed worktree links to or that a list answered to a phone holds, never one it names freely.
		readIssue: async request => (await listedWorktrees(request.repository)).some(worktree => worktree.path === request.worktree)
			? shared.readIssue(request)
			: { ok: false, message: `${request.worktree} is not a worktree of a repository in this app's list.` },
		readIssueDetails: async request => await listedIssue(request) || await linkedIssue(request)
			? shared.readIssueDetails(request)
			: { ok: false, unsupported: false, message: NOT_LISTED_ISSUE },
		listIssues: async request => {
			const result = await shared.listIssues(request);
			// A failure, such as a repository that is not listed, adds nothing.
			listedIssues.add(request.repository, result);
			return result;
		},
		readIssueStatuses: async request => await listedIssue(request) ? shared.readIssueStatuses(request) : { ok: false, unsupported: false, message: NOT_LISTED_ISSUE },
		// The bridge took only a change of status, a comment, or an assignee, with its tracker (readIssueUpdateParams).
		updateIssue: async (repository, key, update, whyGone) => {
			const refused = (message: string): IssueUpdateResult => ({ outcome: "failed", reason: "refused", message: `${message} Nothing was changed.`, detail: null });
			if (update.tracker == null || !await listedIssue({ repository, key, tracker: update.tracker })) return refused(NOT_LISTED_ISSUE);
			// That read can take a while: the phone may be removed by now, or the permission off.
			const gone = whyGone();
			return gone === null ? shared.updateIssue(repository, key, update) : refused(gone);
		},
		// Issue 1166. The window's own New issue; the bridge took only the parts a phone may send (readIssueCreateParams).
		createIssue: async (repository, request, whyGone) => {
			const refused = (message: string) => ({ outcome: "failed", reason: "refused", message: `${message} No issue was made.` }) as const;
			if (!await parts.repositories.includes(repository)) return refused(notListed(repository));
			const gone = whyGone();
			return gone === null ? shared.createIssue(repository, request) : refused(gone);
		},
		openWorktree: request => openListedBranch(shared, parts, request),
		// Issue 818. The phones' own history: a page read stops the one still running for the same worktree.
		readCommitHistory: request => parts.phone.commitHistory.read(request),
		readCommitFiles: request => parts.phone.commitHistory.files(request),
		readCommitFileDiff: request => parts.phone.commitHistory.fileDiff(request),
		// Issue 915. The phones' own search: a new search stops the one before.
		searchWorktreeText: request => parts.phone.textSearch.search(request),
		// Issue 822: a phone's answer is capped in size.
		listWorktreeFiles: async request => withinListCap(await shared.listWorktreeFiles(request)),
		readImageFile: async request => withinImageCap(await parts.files.readImage(request)),
		// Issue 1528: the pictures of a diff, under the same cap, a commit's from the phones' own history.
		readFileImage: async request => withinDiffImageCap(await shared.readFileImage(request)),
		readCommitImage: async request => withinDiffImageCap(await parts.phone.commitHistory.image(request)),
		// Issue 823: whether a file the phone shows changed.
		readFileStamp: request => listedStamp(parts, request as WorktreeFileRequest),
		// Runs a chop unless "Use chops" is off, which the window's own store refuses before it asks. The chops answer a repository that is not listed.
		runChop: async request => {
			const settings = await shared.readChopOptions(request.repository);
			if (settings !== null && !settings.use) return { outcome: "unsupported", message: "Use chops is off in Settings, Chops on the desktop. Nothing was started." };
			// Issue 1623. Nothing starts or is sent in a worktree that is being removed.
			return parts.chops.run(request, () => parts.removals.holds(request.repository, request.worktree));
		},
		// Issue 1357. Only an account the phone's sheet shows. What it came to may not be heard for long, so the new numbers follow on their own.
		useUsageReset: async request => {
			if (!isShown(parts, request.name)) return "failed";
			const outcome = await shared.useUsageReset(request);
			void parts.readLimitsAgain(request.name).catch(error => console.warn(`Could not read the plan limits after a reset: ${messageOf(error)}`));
			return outcome;
		},
		refreshPlanLimits: async request => request.name === undefined || isShown(parts, request.name) ? shared.refreshPlanLimits(request) : undefined,
		// Issue 1520. A decision and a sync wait their turn behind the window's, and ask again right before they write.
		decideReview: (request, whyGone) => parts.reviews.decide(request, whyGone),
		syncReview: (request, whyGone) => parts.reviews.sync(request, whyGone),
		// Issue 1521. Asks again after the review is read, right before anything is pasted or started.
		sendReviewDecisions: (request, whyGone) => reviewSend.send(request, whyGone),
		// Only for a repository in the list, so a phone saves nothing under a name of its own.
		reviewSeen: async seen => {
			if (await parts.repositories.includes(seen.repository)) parts.reviewSeen(seen);
		},
		// Issue 1621. Read with the window hidden too, and told what the window knows of itself: a phone must not take
		// the containers marked Expected there, nor all of the unlinked ones of a Windows desktop. A new object, as the
		// window may be answered with the same read.
		readContainers: async request => {
			const result = await parts.readContainers(request, "phone");
			return result.outcome === "read" ? { ...result, desktop: { expected: [...await parts.expectedContainers()], windows: parts.windows } } : result;
		},
		createPullRequest: request => parts.createPullRequest(request, "phone"),
		runSyncAction: request => parts.runSyncAction(request, "phone"),
		// Issue 1093. The board shows on a phone only while Orchestration is on at the desktop, and of what went wrong only which of the plan's workers did not start.
		readDispatches: async repository => {
			const state = await shared.readShowOrchestration() ? await shared.readDispatches(repository) : null;
			return state === null ? null : dispatchesForPhone(state);
		},
		// Issue 1237. The saved agents' commands are for the Dispatch screen alone, so only while Orchestration is on.
		// The one other command sent is the default agent's, which a send of a review's decisions shows before it starts it (issue 1521).
		readDispatchAgents: async () => await shared.readShowOrchestration() ? shared.readDispatchAgents() : [],
		// Issue 1236. The window's own questions and answer, while Orchestration is on at the desktop, as its board shows them.
		readCrewQuestions: async () => await shared.readShowOrchestration() ? shared.readCrewQuestions() : [],
		answerCrewQuestion: async request => await shared.readShowOrchestration() ? shared.answerCrewQuestion(request) : { outcome: "refused", message: ORCHESTRATION_OFF },
		// Issue 1529. The window's own waiting messages, while Orchestration is on at the desktop, as its board shows them.
		readFollowUps: async repository => await shared.readShowOrchestration() ? shared.readFollowUps(repository) : null,
		changeFollowUp: async request => await shared.readShowOrchestration() ? shared.changeFollowUp(request) : { outcome: "refused", message: ORCHESTRATION_OFF },
		// Issue 1094. The window's own Dispatch and queue; what a phone's call must pass first is in ./phone-dispatch.ts.
		...dispatchHandlers(shared, { repositories: parts.repositories, listed: listedIssues }),
		// Issue 1243. The window's own Plan box and plan card; what a phone's call must pass first is in ./phone-crew.ts.
		...crewHandlers(shared, { repositories: parts.repositories, listed: listedIssues, crewPlans: parts.crewPlans, wakes: parts.wakes, removals: parts.removals }),
		// Issue 920. A phone's pick is run by the window's own pick, so the winner's sessions sleep and wake as they do there.
		pickArena: (request, whyGone) => parts.windowPick.pick(request, whyGone),
		// Issue 1164. Started as the window starts it; the phone and the permission are asked again right before it runs.
		// Issue 1623: nor is one woken in a worktree that is being removed, which its gate asks about too.
		wakeSession: (request, whyGone) => parts.wakes.wake(request, () => whyGone() ?? whyNotWhileRemoved(parts.removals, request)),
		// Issue 917. The switch turns on only a bot approved on the desktop (./bot-overviews.ts).
		setBotEnabled: (repository, name, on, whyGone) => parts.botSwitch.byPhone(repository, name, on, whyGone),
		// Issue 914. The bridge checks the phone and the permission again right before the save.
		addRepositoryFolder: (request, whyGone) => parts.addRepositoryFolder(request, whyGone),
		removeRepository: (path, whyGone) => removeListed(parts, path, whyGone),
		// Issue 458. The window's own Done and Discard decide what may go; what a phone's call adds is in ./phone-removal.ts.
		...removalHandlers(phoneRemovalSources(parts)),
	};
}

/** What a phone's removal asks of the parts, for its own Done and for the queue of its Clean up merged. */
export function phoneRemovalSources(parts: PhoneRuleParts): PhoneRemovalSources {
	return {
		done: parts.done,
		discard: (request, whyNot) => parts.fileChanges.discard(request, whyNot),
		unsavedWorktrees: () => parts.unsavedWorktrees(),
		closeSessions: (repository, worktree) => closeSessionsOf(sessionsOf(parts.terminals), repository, worktree),
		changed: repository => parts.changed(repository),
		removals: parts.removals,
	};
}

/** The methods a phone may ask that the main process's handlers answer, as data. */
const PHONE_ENGINE_METHODS = Object.entries(PHONE_METHODS).flatMap(([method, entry]) => entry.kind === "engine" ? [method as PhoneEngineMethod] : []);

/** The window's requests narrowed to a phone's methods, with a phone's rules in place of the window's where they differ. */
export function phoneCore(shared: Pick<Engine, PhoneEngineMethod>, parts: PhoneRuleParts, reviewSend: Pick<ReviewSend, "send">): PhoneCore {
	const rules = phoneRules(shared, parts, reviewSend);
	return Object.fromEntries(PHONE_ENGINE_METHODS.map(method => [method, rules[method] ?? shared[method]])) as PhoneCore;
}

/** The arguments of a method's `Engine` call, from the one record a phone sends: the entry's `args` in order, or the record itself. */
function argumentsOf(method: PhoneEngineMethod, params: unknown): unknown[] {
	const entry = PHONE_METHODS[method];
	if ("args" in entry) return entry.args.map(name => (params as Record<string, unknown>)[name]);
	// Typing is a message of the window's, not a request, so its record has no `args`.
	if (method === "writeTerminal") {
		const { id, data } = params as { id: string; data: string };
		return [id, data];
	}
	return params === undefined ? [] : [params];
}

/** The id a create or a comment carries (issue 1166), which is no argument of its `Engine` call, or undefined. */
const attemptOf = (method: PhoneEngineMethod, params: unknown): string | undefined =>
	"attempts" in PHONE_METHODS[method] ? (params as { attempt?: string }).attempt : undefined;

/** The bridge's handler table (see ./phone-bridge.ts), each method calling the phone's build with its arguments. A request with an `attempt` runs once. */
export function phoneHandlers(core: PhoneCore, attempts: Pick<PhoneAttempts, "run"> = createPhoneAttempts()): PhoneHandlers {
	return Object.fromEntries(PHONE_ENGINE_METHODS.map(method => {
		const call = core[method] as (...args: unknown[]) => unknown;
		return [method, async (params: unknown, whyGone?: WhyNot) => {
			const run = async () => methodAsksAgain(method) ? call(...argumentsOf(method, params), whyGone) : call(...argumentsOf(method, params));
			const attempt = attemptOf(method, params);
			return attempt === undefined ? run() : attempts.run(attempt, run);
		}];
	})) as PhoneHandlers;
}
