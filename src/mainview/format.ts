import type { GitOperation } from "../shared/commit-staged";
import { describeCommandLine } from "../shared/command-line";
import { finishArguments } from "../shared/conflicts";
import type { CapturedOutput, ReportedWorktree, Repository, SyncState, TimberStatus, Worktree, WorktreeConflicts } from "../shared/model";
import type { PullRequest, PullRequestEntry, PullRequestHost } from "../shared/pull-requests";
import { MAX_GROUP_DEPTH } from "../shared/repository-groups";
import { TIMBER_LS_COMMAND } from "../shared/timber-ls";
import { worktreeLabel } from "../shared/worktree-label";
import { notFromTimber } from "../shared/worktree-origin";
import { TIMBER_OVERRIDE_VARIABLE } from "../shared/timber-version";
import { SAVED_BASE_UNKNOWN, describeBaseCounts, describeInvalidBase } from "./base-format";
import { NOT_FROM_TIMBER_FLAG, NOT_FROM_TIMBER_SENTENCE } from "./adopt-format";
import { conflictingPullRequest, describePullRequestConflict, describePullRequestMarkers } from "./pull-request-format";
import type { GroupNameProblem, ListNotice, RemovalStatus } from "./store/state";
import { describeNewReview } from "../shared/review-rounds";

export { worktreeLabel };

/** The command Timber's own quick start gives for installing and for updating. */
export const TIMBER_INSTALL_COMMAND = "curl -fsSL https://github.com/Coding-M8s/timber/releases/latest/download/install.sh | sh";
export const TIMBER_INSTALL_GUIDE = "https://github.com/Coding-M8s/timber#quick-start";

export interface TimberProblem {
	title: string;
	text: string;
	/** The line above the install command, or null when installing Timber is not the way out. */
	action: string | null;
}

/** Where the person picks which Timber the app runs. */
export const TIMBER_CHOICE_PLACE = "Settings, Timber, Executable";

/** What to tell the person when Timber is not usable, or null when it is ready. */
export function describeTimberProblem(status: TimberStatus): TimberProblem | null {
	if (status.state === "ready") return null;
	if (status.source === "bundled") {
		return {
			title: "The Timber that comes with the app is not working",
			text: status.state === "too-old"
				? `The bundled Timber at ${status.path} is ${status.found}, but Timber app needs ${status.required} or newer. Reinstall the app, or choose another Timber in ${TIMBER_CHOICE_PLACE}.`
				: `No Timber answered at ${status.path}. Reinstall the app, or choose another Timber in ${TIMBER_CHOICE_PLACE}.`,
			action: null,
		};
	}
	if (status.state === "too-old") {
		const where = status.source === "setting" ? `, the one chosen in ${TIMBER_CHOICE_PLACE}` : "";
		return status.latestRelease
			? {
				title: "Update Timber",
				text: `Found Timber ${status.found} at ${status.path}${where}. Timber app needs the newest release, ${status.required}.`,
				action: "Update it with:",
			}
			: {
				title: "Timber is too old",
				text: `Found Timber ${status.found} at ${status.path}${where}. Timber app needs ${status.required} or newer.`,
				action: "Update it with:",
			};
	}
	switch (status.source) {
		case "override":
			return {
				title: "Timber did not answer at the override",
				text: `${TIMBER_OVERRIDE_VARIABLE} points to ${status.path}, but no Timber answered there. Correct it, or unset it to use the Timber chosen in ${TIMBER_CHOICE_PLACE}.`,
				action: null,
			};
		case "setting":
			return {
				title: "The chosen Timber did not answer",
				text: `${TIMBER_CHOICE_PLACE} points to ${status.path}, but no Timber answered there. Choose another file, or the Timber that comes with the app.`,
				action: null,
			};
		case "path":
			return status.path === null
				? {
					title: "Timber is not installed",
					text: "Timber app needs the timber command, the newest release, on your PATH.",
					action: "Install it with:",
				}
				: {
					title: "Timber did not answer",
					text: `Found timber at ${status.path} on your PATH, but it did not print its version. Timber app needs the newest release.`,
					action: "Install it again with:",
				};
	}
}

/**
 * The banner while a newer Timber release is out than the one in use, or
 * null when there is none. Timber keeps working until the app starts again.
 */
export function describeTimberUpdate(status: TimberStatus | null): string | null {
	if (status?.state !== "ready" || status.newerRelease === undefined) return null;
	return `Timber ${status.newerRelease} is out, and you have ${status.version}. Timber keeps working for now; from the next start, Timber app needs ${status.newerRelease}.`;
}

/**
 * What to tell the person when a reload failed. `repository` is the path of
 * the one that was being reloaded, or null when it was everything.
 */
export function describeReloadError(
	error: { repository: string | null; message: string },
	repositories: readonly Repository[],
): { title: string; text: string } {
	const name = repositories.find(repository => repository.path === error.repository)?.name;
	return { title: name ? `Could not refresh ${name}` : "Could not refresh", text: error.message };
}

/** The last part of a path, whichever separator it uses. */
export function folderName(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** The toast after a repository was added to the list. */
export const describeAdded = (name: string) => `Added ${name}`;

/** The toast after a repository was taken off the list. It says "from the list" because nothing on disk changed. */
export const describeRemoved = (name: string) => `Removed ${name} from the list`;

/** What Remove does, said wherever it is offered. */
export const REMOVE_REPOSITORY_HINT = "Removes it from this list only. Nothing on disk is changed.";

const FAILED_LIST_TITLES = {
	add: "Could not add the repository",
	remove: "Could not remove the repository",
	reorder: "Could not save the order of the repositories",
	group: "Could not save the groups",
} as const;

/** What deleting a group does, as the menu item's description says. */
export const DELETE_GROUP_HINT = "Its repositories and subgroups move up a level, and stay in the list.";

/** Why a group cannot go somewhere, as a menu entry's note and the sidebar's notice say. */
export const GROUP_INSIDE_ITSELF = "A group can't go inside itself or one of its own subgroups.";
export const GROUP_TOO_DEEP = `Groups nest at most ${MAX_GROUP_DEPTH} levels deep.`;
export const describeGroupNameThere = (name: string) => `There is already a group named ${name} there.`;

/** The sentences a group header's tooltip ends with, when there is more than one group. */
export const MOVE_GROUP_HINT = "Drag to reorder, or onto another group to put it inside. Alt+Up and Alt+Down move it among its neighbors.";

/** Why a group name was not saved, shown under the name field. */
export function describeGroupNameProblem(problem: GroupNameProblem): string {
	return problem.kind === "empty" ? "Type a name for the group." : `There is already a group named ${problem.name}.`;
}

/**
 * What to tell the person when adding, removing, reordering, or grouping left the list
 * as it was. `problem` is false when nothing went wrong.
 */
export function describeListNotice(
	notice: ListNotice,
	repositories: readonly Repository[],
): { title: string; text: string; problem: boolean } {
	switch (notice.kind) {
		case "already-listed": {
			const name = repositories.find(repository => repository.path === notice.repository)?.name ?? folderName(notice.repository);
			return { title: `${name} is already in the list`, text: "That folder belongs to it, so nothing was added.", problem: false };
		}
		case "not-a-repository":
			return {
				title: "Not a Git repository",
				text: `${notice.folder} is not inside a Git repository. Pick a repository folder or one of its worktrees.`,
				problem: true,
			};
		case "overridden":
			return {
				title: "The list comes from TIMBER_APP_REPOS",
				text: "That variable is set, so the app shows its repositories and leaves the saved list alone. Unset it to add, remove, reorder, or group repositories here.",
				problem: true,
			};
		case "group-refused":
			return {
				title: "The group can't go there",
				text: notice.reason === "name-taken" ? describeGroupNameThere(notice.name) : notice.reason === "too-deep" ? GROUP_TOO_DEEP : GROUP_INSIDE_ITSELF,
				problem: false,
			};
		case "failed":
			return {
				title: FAILED_LIST_TITLES[notice.action],
				text: notice.message,
				problem: true,
			};
	}
}

/** One plain sentence for how a branch stands against its upstream. */
export function describeSync(sync: SyncState): string {
	if (sync.kind === "unpublished") return sync.unpushed ? `Not published yet: ${sync.unpushed} to push` : "Not published yet";
	if (sync.kind === "gone") return `Upstream ${sync.upstream} was deleted`;
	if (sync.forcePushed) return `${sync.upstream} was rewritten: ${sync.ahead} ahead, ${sync.behind} behind`;
	if (sync.ahead > 0 && sync.behind > 0) return `${sync.ahead} ahead, ${sync.behind} behind ${sync.upstream}`;
	if (sync.ahead > 0) return `${sync.ahead} to push to ${sync.upstream}`;
	if (sync.behind > 0) return `${sync.behind} to pull from ${sync.upstream}`;
	return `In sync with ${sync.upstream}`;
}

/**
 * One plain sentence for how a worktree's branch stands against its upstream,
 * or null on a detached HEAD, which has none. A branch Git could not answer
 * about says so, so that it is never taken for up to date.
 */
export function describeWorktreeSync(worktree: Worktree): string | null {
	if (worktree.branch === null) return null;
	return worktree.sync ? describeSync(worktree.sync) : "Sync unknown";
}

/** One plain sentence for the working tree. When Timber could not read it, the sentence says why. */
export function describeChanges(worktree: Worktree): string {
	const { changes } = worktree;
	if (changes.kind === "unknown") return `Status unknown: ${changes.reason}`;
	const modified = changes.modified.length;
	const untracked = changes.untracked.length;
	if (modified === 0 && untracked === 0) return "Clean";
	return `${modified} modified, ${untracked} untracked`;
}

/** The short line under a worktree's name: which kind of checkout it is. */
export function describeWorktreeKind(worktree: Worktree): string {
	return worktree.primary ? "Primary checkout" : "Worktree";
}

/** Everything a worktree row can be marked with. */
export type RowMarkerKind =
	| "behind"
	| "ahead"
	| "local-only"
	| "upstream-gone"
	| "force-pushed"
	| "sync-unknown"
	| "not-from-timber"
	| "removing"
	| "removal-waiting"
	| "removal-failed"
	| "merge-conflicts"
	| "detached"
	| "rebasing"
	| "folder-missing"
	| "status-unknown"
	| "locked"
	| "prunable"
	| "base-unknown"
	| "base-counts"
	| "pull-request"
	| "checks-passing"
	| "checks-failing"
	| "checks-pending"
	| "review-approved"
	| "review-changes"
	| "review-required"
	| "modified"
	| "untracked"
	| "new-review";

/** One thing worth knowing about a worktree at a glance. */
export interface RowMarker {
	kind: RowMarkerKind;
	/**
	 * Where in the row it sits: beside the branch name, on the line below it,
	 * with the pull request after that, or with the change counts. A new
	 * review round sits right after what the worktree is for, before the flags.
	 */
	place: "branch" | "review" | "state" | "pull-request" | "changes";
	/** What the row shows. For "behind" and "ahead" this is the count alone, and the row draws the arrow. */
	text: string;
	/** A whole sentence in plain words, for the tooltip and for assistive technology. */
	tooltip: string;
}

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** End a text that came from elsewhere with a full stop, unless it already ends a sentence. */
const asSentence = (text: string) => /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

/** How the branch stands against its upstream. A detached HEAD has no branch, so it has none of these. */
function syncMarkers(worktree: Worktree): RowMarker[] {
	if (worktree.branch === null) return [];
	const { sync } = worktree;
	const marker = (kind: RowMarkerKind, text: string, tooltip: string): RowMarker => ({ kind, place: "branch", text, tooltip });
	// Not knowing is said, so that it is never read as "nothing to push or pull".
	if (sync === null) return [marker("sync-unknown", "sync unknown", "Git could not say how this branch stands against its upstream. It may have commits to push or to pull.")];
	if (sync.kind === "unpublished") {
		// A branch with commits no remote has is something to push, drawn as the arrow Push replaces.
		if (sync.unpushed) return [marker("ahead", String(sync.unpushed), `${counted(sync.unpushed, "commit")} that no remote branch has, as of the last fetch. This branch has not been published yet.`)];
		return [marker("local-only", "local only", "This branch has no upstream. It has not been published.")];
	}
	if (sync.kind === "gone") return [marker("upstream-gone", "upstream gone", `The upstream branch ${sync.upstream} no longer exists, as of the last fetch.`)];
	const markers: RowMarker[] = [];
	// First: a rewritten upstream changes what pulling or pushing would do.
	if (sync.forcePushed) {
		markers.push(marker("force-pushed", "force-pushed", `The upstream branch ${sync.upstream} was rewritten, for example by a force-push: commits that were on it are no longer there. Look before you pull or push. This goes once you have selected this worktree and moved on.`));
	}
	if (sync.behind > 0) markers.push(marker("behind", String(sync.behind), `${counted(sync.behind, "commit")} to pull from ${sync.upstream}, as of the last fetch.`));
	if (sync.ahead > 0) markers.push(marker("ahead", String(sync.ahead), `${counted(sync.ahead, "commit")} to push to ${sync.upstream}, as of the last fetch.`));
	return markers;
}

/**
 * Everything a worktree row is marked with, in the order the row shows it. A
 * clean worktree on a branch that is level with its upstream has no markers.
 *
 * A status or an upstream state that could not be read always gets a marker
 * of its own, so a row without markers never means "not known". The pull
 * request is the one Timber found for the worktree (`pullRequestOf`), and a
 * branch with none gets no marker for it. `removal` is where a removal of
 * the worktree that Done started stands, said before anything else.
 * `pullRequestHost` is where the pull requests were read from, and `remotes`
 * the repository's remote names, for naming the base.
 */
export function describeRowMarkers(worktree: Worktree, pullRequest: PullRequestEntry | null = null, removal: RemovalStatus | null = null, pullRequestHost?: PullRequestHost, remotes?: readonly string[]): RowMarker[] {
	const markers = syncMarkers(worktree);
	// A review round the person has not seen (issue 731), said before the flags as it is drawn before them.
	if (worktree.newReview !== undefined) markers.push({ kind: "new-review", place: "review", text: `review ${worktree.newReview.round}`, tooltip: asSentence(describeNewReview(worktree.newReview)) });
	// First among the flags: a worktree not created with Timber (issue 324), quiet because nothing is broken.
	if (notFromTimber(worktree)) markers.push(stateMarker("not-from-timber", NOT_FROM_TIMBER_FLAG, NOT_FROM_TIMBER_SENTENCE));
	markers.push(...removalMarkers(removal));
	// Files in conflict (issue 839), after the removal and before every other flag, as nothing goes on until they are resolved.
	markers.push(...conflictMarkers(worktree.conflicts, conflictingPullRequest(pullRequest), pullRequestHost));
	// How far the worktree is from its saved base, in words, after anything about its removal.
	const fromBase = describeBaseCounts(worktree.base, worktree.baseCounts, remotes);
	if (fromBase !== null) markers.push(stateMarker("base-counts", fromBase.flag, fromBase.sentence));
	markers.push(...worktreeStateMarkers(worktree));
	markers.push(...describePullRequestMarkers(pullRequest, pullRequestHost));
	markers.push(...changeMarkers(worktree.changes));
	return markers;
}

const stateMarker = (kind: RowMarkerKind, text: string, tooltip: string): RowMarker => ({ kind, place: "state", text, tooltip });

/** Where a removal of the worktree that Done started stands, or nothing while none is under way. */
export function removalMarkers(removal: RemovalStatus | null): RowMarker[] {
	switch (removal?.kind) {
		case "running":
			return [stateMarker("removing", "removing", "Timber is removing this worktree. Its actions are off until Timber finishes.")];
		case "waiting":
			return [stateMarker("removal-waiting", "waiting to be removed", "Clean up merged removes this worktree once the ones before it are done. Its actions are off until then.")];
		case "failed":
			return [stateMarker("removal-failed", "removal failed", "Timber did not finish removing this worktree. Details shows what it said.")];
		default:
			return [];
	}
}

/** A Git command to finish an operation, as the person would type it. */
const finishCommand = (operation: GitOperation, action: "continue" | "abort") => describeCommandLine(["git", ...finishArguments(operation, action)]);

/**
 * What to say about files in conflict, and what to do next. The words hold on
 * the desktop and on the phone, whose Changes lists have buttons for the same
 * commands, and name the commands for a terminal too.
 */
function describeConflicts({ files, operation }: WorktreeConflicts): string {
	const resolve = `Resolve ${files === 1 ? "it" : "them"} in Changes`;
	if (operation === null) return `${files === 1 ? "1 file is" : `${files} files are`} in conflict. ${resolve}.`;
	return `A ${operation} stopped on conflicts in ${counted(files, "file")}. ${resolve}, then go on with ${finishCommand(operation, "continue")}, or undo the ${operation} with ${finishCommand(operation, "abort")}.`;
}

/**
 * The red "merge conflicts" flag while a file is in conflict, or while the
 * host says the pull request conflicts with its base (issue 1027), or
 * nothing. It shows once when both do, saying the worktree's first, as that
 * is what to do next.
 */
function conflictMarkers(conflicts: WorktreeConflicts | undefined, pull: PullRequest | null, host: PullRequestHost | undefined): RowMarker[] {
	const local = conflicts === undefined || conflicts.files === 0 ? null : describeConflicts(conflicts);
	const sentences = [local, pull === null ? null : describePullRequestConflict(pull, host, local !== null)].filter(sentence => sentence !== null);
	return sentences.length === 0 ? [] : [stateMarker("merge-conflicts", "merge conflicts", sentences.join(" "))];
}

/** The markers for the worktree's own state: a rebase or else a detached HEAD, its folder, a lock, a stale record, and a saved base it cannot use. */
export function worktreeStateMarkers(worktree: Worktree): RowMarker[] {
	const { changes } = worktree;
	const markers: RowMarker[] = [];
	if (worktree.branch === null) {
		const where = worktree.head ? ` The folder is at commit ${worktree.head.slice(0, 7)}.` : "";
		markers.push(worktree.rebasing === undefined
			? stateMarker("detached", "detached HEAD", `No branch is checked out here.${where}`)
			: stateMarker("rebasing", "rebasing", `A rebase of ${worktree.rebasing} is in progress here.${where}`));
	}
	markers.push(...folderMarkers(worktree));
	if (worktree.locked) markers.push(stateMarker("locked", "locked", "Locked: Git will not prune, move, or remove this worktree until it is unlocked."));
	// A missing folder is why Git calls a worktree prunable, so that marker alone says it.
	if (worktree.prunable && worktree.pathExists) {
		markers.push(stateMarker("prunable", "prunable", "Prunable: Git considers the record of this worktree stale, and git worktree prune would remove the record."));
	}
	// Unusable metadata is marked: it is a warning. A saved base, or none, is in the row's tooltip, and how far the worktree is from it is the flag above.
	// Timber calls the base stale whenever it could not verify the worktree, and the marker for that already says so.
	const { base } = worktree;
	if (base?.kind === "invalid" && !(base.reason === "stale" && changes.kind === "unknown")) markers.push(stateMarker("base-unknown", SAVED_BASE_UNKNOWN, describeInvalidBase(base.reason)));
	return markers;
}

/** A missing folder, or a status Timber could not read. */
function folderMarkers(worktree: Pick<Worktree, "pathExists" | "path" | "changes">): RowMarker[] {
	const { changes } = worktree;
	if (!worktree.pathExists) {
		const unknown = changes.kind === "unknown" ? " Its status is unknown." : "";
		return [stateMarker("folder-missing", "folder missing", `The folder is missing: ${worktree.path}.${unknown}`)];
	}
	if (changes.kind === "unknown") {
		return [stateMarker("status-unknown", "status unknown", `Timber could not read this worktree, so it may hold changes. Timber says: ${asSentence(changes.reason)}`)];
	}
	return [];
}

/** How many files are modified and untracked, when the status was read. */
export function changeMarkers(changes: Worktree["changes"]): RowMarker[] {
	if (changes.kind !== "known") return [];
	const markers: RowMarker[] = [];
	const modified = changes.modified.length;
	const untracked = changes.untracked.length;
	if (modified > 0) {
		markers.push({ kind: "modified", place: "changes", text: `${modified}M`, tooltip: `${counted(modified, "file")} with uncommitted changes: modified, added, deleted, or renamed.` });
	}
	if (untracked > 0) {
		markers.push({ kind: "untracked", place: "changes", text: `${untracked}U`, tooltip: `${counted(untracked, "untracked file")}: new, and not added to Git.` });
	}
	return markers;
}

/** Every marker's sentence in one text: what a row tells assistive technology beyond its name. */
export function describeRow(markers: readonly RowMarker[]): string {
	return markers.map(marker => marker.tooltip).join(" ");
}

/** What to say on a repository whose worktrees Timber could not list. */
export const TIMBER_LIST_FAILURE_TITLE = `${TIMBER_LS_COMMAND} failed`;

/** Said beside captured output wherever it is shown. */
export const OUTPUT_PRIVACY_NOTE = "This can hold private content from setup scripts. It is shown here only and is not written to any log.";

/** The line above captured output: what it is, and whether the start is missing. */
export function describeOutput(output: CapturedOutput): string {
	if (output.text.trim() === "") return "The command printed nothing.";
	return output.truncated ? "The command printed more than is kept. This is the end of it." : "What the command printed.";
}

/** What to call a reported worktree: its branch, or its folder on a detached HEAD. */
export function reportedLabel(worktree: ReportedWorktree): string {
	return worktree.branch ?? folderName(worktree.path);
}
