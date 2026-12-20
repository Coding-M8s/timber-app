import { describeCommandLine } from "./command-line";
import { isCommitHash } from "./file-changes";
import type { FetchFailure } from "./git-fetch";
import type { SyncState } from "./model";
import { syncTargetOf } from "./sync-actions";

/**
 * The "Start from" base of a new worktree (issue 847): what a typed base names,
 * and Sync base, which brings a local base up to its upstream. Pure: the main
 * process runs Git and hands its answers here (see src/bun/base-refs.ts).
 *
 * Timber's `new --base` takes a branch or a full commit hash. It refuses a tag
 * and an abbreviated hash, and it does not fetch a remote base. So the app
 * reads what was typed first and gives Timber only an exact name: a branch's
 * full ref, or a commit's full hash. Timber then judges it as it always does.
 */

/** Ask what a typed base names in a repository in the app's list. Read-only. */
export interface BaseReadRequest {
	repository: string;
	base: string;
}

/** The worktree that has a local branch checked out, and whether it has changes Git tracks that are not committed. */
export interface BaseCheckout {
	path: string;
	changed: boolean;
}

/**
 * What a typed base names. `argument` is what goes to `timber new --base`.
 * - `local`: a local branch. `sync` is how it stands against its upstream as
 *   of the last fetch; `checkout` is the worktree that has it checked out.
 * - `remote`: a branch of a remote, fetched before the worktree is made.
 *   `commit` is null when it was never fetched.
 * - `tag`: a tag of this repository, as it has it; the base is its commit.
 * - `commit`: a commit, typed as a full or an abbreviated hash.
 * - `unknown`: nothing this repository has; `message` says so.
 * - `unread`: Git could not answer. The text goes to Timber as typed.
 */
export type BaseRead =
	| { kind: "local"; branch: string; argument: string; commit: string; sync: SyncState | null; checkout: BaseCheckout | null }
	| { kind: "remote"; remote: string; branch: string; argument: string; commit: string | null }
	| { kind: "tag"; tag: string; argument: string; commit: string }
	| { kind: "commit"; argument: string; commit: string }
	| { kind: "unknown"; message: string }
	| { kind: "unread"; message: string };

/** How Git is asked for every branch, remote branch and tag: the full name, the object's type and name, and, for an annotated tag, what it points to. NUL between. */
export const BASE_REF_FORMAT = "%(refname)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)";

/** The arguments that list the refs a base can name, as `parseBaseRefs` reads them. */
export const baseRefArguments = (): string[] => ["for-each-ref", `--format=${BASE_REF_FORMAT}`, "refs/heads", "refs/remotes", "refs/tags"];

/**
 * Parse `git for-each-ref --format=<BASE_REF_FORMAT>` into the commit each ref
 * names, by full ref name. A tag of something other than a commit, such as a
 * tree, maps to null. A remote's `HEAD` is left out: it is not a branch.
 */
export function parseBaseRefs(output: string): Map<string, string | null> {
	const refs = new Map<string, string | null>();
	for (const line of output.split("\n")) {
		const [ref, type, object, peeledType = "", peeled = "", ...rest] = line.split("\0");
		if (ref === undefined || type === undefined || object === undefined || rest.length > 0 || !ref.startsWith("refs/")) continue;
		if (ref.startsWith("refs/remotes/") && ref.endsWith("/HEAD")) continue;
		if (type === "commit") refs.set(ref, object);
		else if (type === "tag") refs.set(ref, peeledType === "commit" ? peeled : null);
		else refs.set(ref, null);
	}
	return refs;
}

/** Text that may be an abbreviated commit hash: 4 to 39 hexadecimal characters. */
export function isShortHash(text: string): boolean {
	return /^[0-9a-f]{4,39}$/i.test(text) && !isCommitHash(text.toLowerCase());
}

/** What the refs alone cannot settle: a hash, which Git must look up. */
export type BaseLookup = { kind: "lookup"; hash: string };

/** The remote a name starts with, the longest when remote names overlap, with the rest of the name. */
function splitRemote(name: string, remotes: readonly string[]): { remote: string; branch: string } | null {
	const remote = [...remotes].sort((a, b) => b.length - a.length).find(candidate => name.startsWith(`${candidate}/`) && name.length > candidate.length + 1);
	return remote === undefined ? null : { remote, branch: name.slice(remote.length + 1) };
}

const unknownBase = (text: string): BaseRead => ({ kind: "unknown", message: `This repository has no branch, tag, or commit named ${text}.` });

/** A branch of a remote, by its remote and name. */
function remoteBase(refs: ReadonlyMap<string, string | null>, remote: string, branch: string): BaseRead {
	const argument = `refs/remotes/${remote}/${branch}`;
	return { kind: "remote", remote, branch, argument, commit: refs.get(argument) ?? null };
}

function tagBase(refs: ReadonlyMap<string, string | null>, tag: string): BaseRead {
	const commit = refs.get(`refs/tags/${tag}`);
	if (commit === null || commit === undefined) return { kind: "unknown", message: `The tag ${tag} does not point to a commit.` };
	return { kind: "tag", tag, argument: commit, commit };
}

/** A full ref typed as it is: `refs/heads/...`, `refs/remotes/...`, or `refs/tags/...`. */
function fullRefBase(text: string, refs: ReadonlyMap<string, string | null>, remotes: readonly string[]): BaseRead | null {
	if (text.startsWith("refs/heads/") && refs.has(text)) return { kind: "local", branch: text.slice("refs/heads/".length), argument: text, commit: refs.get(text) ?? "", sync: null, checkout: null };
	if (text.startsWith("refs/tags/") && refs.has(text)) return tagBase(refs, text.slice("refs/tags/".length));
	if (text.startsWith("refs/remotes/")) {
		const split = splitRemote(text.slice("refs/remotes/".length), remotes);
		if (split !== null) return remoteBase(refs, split.remote, split.branch);
	}
	return text.startsWith("refs/") ? unknownBase(text) : null;
}

/**
 * What typed text names, from the refs alone, in this order: a full hash (to
 * look up), a full ref, `<remote>/<branch>` for a known remote (fetched before
 * it is used, so it need not be fetched yet), a local branch, a branch of
 * exactly one remote, a tag, and an abbreviated hash (to look up). The order
 * of branches is Timber's own (`resolveBase`), so a name means what it would
 * mean there. `text` is trimmed and not empty.
 */
export function readBaseText(text: string, refs: ReadonlyMap<string, string | null>, remotes: readonly string[]): BaseRead | BaseLookup {
	if (isCommitHash(text.toLowerCase())) return { kind: "lookup", hash: text.toLowerCase() };
	const full = fullRefBase(text, refs, remotes);
	if (full !== null) return full;
	const split = splitRemote(text, remotes);
	if (split !== null) return remoteBase(refs, split.remote, split.branch);
	const local = refs.get(`refs/heads/${text}`);
	if (local !== undefined) return { kind: "local", branch: text, argument: `refs/heads/${text}`, commit: local ?? "", sync: null, checkout: null };
	const onRemotes = remotes.filter(remote => refs.has(`refs/remotes/${remote}/${text}`));
	if (onRemotes.length === 1) return remoteBase(refs, onRemotes[0]!, text);
	if (onRemotes.length > 1) return { kind: "unknown", message: `More than one remote has a branch ${text}. Type it with its remote, such as ${onRemotes[0]}/${text}.` };
	if (refs.has(`refs/tags/${text}`)) return tagBase(refs, text);
	if (isShortHash(text)) return { kind: "lookup", hash: text.toLowerCase() };
	return unknownBase(text);
}

/**
 * What Git found for a hash: the commit it names, or that it names none, or
 * that an abbreviated hash names more than one object.
 */
export type HashFound = { kind: "commit"; commit: string } | { kind: "none" } | { kind: "ambiguous" };

/** The base a looked-up hash names. */
export function readHashBase(hash: string, found: HashFound): BaseRead {
	if (found.kind === "commit") return { kind: "commit", argument: found.commit, commit: found.commit };
	if (found.kind === "ambiguous") return { kind: "unknown", message: `${hash} is the start of more than one object's hash. Type more of it.` };
	return { kind: "unknown", message: `This repository has no commit ${hash}.` };
}

/** The arguments that look up a hash as a commit. `--end-of-options` keeps typed text from being read as an option. */
export const hashLookupArguments = (hash: string): string[] => ["rev-parse", "--verify", "--quiet", "--end-of-options", `${hash}^{commit}`];

/** The arguments that list every object an abbreviated hash may name, one per line, to tell an ambiguous one from a missing one. */
export const hashCandidatesArguments = (hash: string): string[] => ["rev-parse", `--disambiguate=${hash}`];

/** A Git command of Sync base or the fetch of a remote base, shown before it runs. `folder` is where it runs. */
export interface BaseStep {
	args: string[];
	folder: string;
	/** Reaches a remote, so it runs as a fetch of the repository's. */
	network: boolean;
}

/** One step as a command line, naming the folder when it is not the repository's primary checkout. */
export function describeBaseStep(step: BaseStep, repository: string): string {
	const line = describeCommandLine(["git", ...step.args]);
	return step.folder === repository ? line : `${line}  (in ${step.folder})`;
}

/** Fetch one branch of a remote into its remote-tracking ref, and nothing else. */
export function remoteFetchStep(repository: string, remote: string, branch: string): BaseStep {
	return { args: ["fetch", "--no-tags", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], folder: repository, network: true };
}

/** Ask to fetch the remote branch a base names, before `timber new` starts from it. */
export interface BaseFetchRequest {
	repository: string;
	remote: string;
	branch: string;
}

/**
 * How the fetch of a remote base ended. `missing` is true when the remote
 * said it has no such branch. Otherwise, as offline, a branch fetched before
 * is used as of that fetch, and one never fetched is not.
 */
export type BaseFetchResult = { outcome: "fetched"; commit: string } | { outcome: "failed"; message: string; missing?: boolean };

/**
 * Whether Sync base is offered for a base read: a local branch behind its
 * upstream on a remote, as of the last fetch. A branch with commits of its
 * own too is offered it, and its commits are saved on a backup branch first.
 */
export function canSyncBase(read: BaseRead | null): read is Extract<BaseRead, { kind: "local" }> & { sync: Extract<SyncState, { kind: "tracking" }> } {
	return read?.kind === "local" && read.sync?.kind === "tracking" && read.sync.behind > 0 && syncTargetOf(read.sync) !== null;
}

/** Why Sync base cannot run for a base it is offered for, or null when it can. */
export function whyNoSync(read: Extract<BaseRead, { kind: "local" }>): string | null {
	if (read.checkout?.changed) return `Sync base does not run while ${read.checkout.path}, which has ${read.branch} checked out, has uncommitted changes. Commit or stash them first.`;
	return null;
}

/**
 * The name of the backup branch of a base's own commits, made before Sync base
 * moves it: `backup/<branch>-<YYYYMMDD-HHMMSS>`, in local time.
 */
export function backupBranchName(branch: string, at: Date): string {
	const two = (value: number) => String(value).padStart(2, "0");
	const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
	const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
	return `backup/${branch}-${day}-${time}`;
}

/** Whether a name is one `backupBranchName` makes for this branch. Only such a branch is made, or deleted by Undo. */
export function isBackupBranchOf(name: string, branch: string): boolean {
	return name.startsWith(`backup/${branch}-`) && /^\d{8}-\d{6}$/.test(name.slice(`backup/${branch}-`.length));
}

/**
 * Ask to bring a local base up to its upstream. Everything here is what the
 * shown commands named: the main process reads the branch again and refuses
 * when it moved, or when its checkout or its upstream changed.
 */
export interface SyncBaseRequest {
	repository: string;
	branch: string;
	/** The branch's commit when the commands were shown. */
	commit: string;
	remote: string;
	upstreamRef: string;
	/** The worktree that had the branch checked out, or null. */
	checkout: string | null;
	/** The backup branch for the branch's own commits, or null when it had none. */
	backup: string | null;
}

/**
 * Sync base's commands, in order: fetch the remote, as Pull does; when the
 * branch has commits of its own, keep them on the backup branch; then move
 * the branch. A branch a worktree has checked out moves there: a fast-forward
 * merge, or `reset --keep`, which refuses to lose a change. One no worktree has
 * checked out moves with commands that refuse a branch in use: a fetch from
 * the repository itself, which only fast-forwards, or `branch -f`.
 */
export function syncBaseSteps(request: Omit<SyncBaseRequest, "commit">): BaseStep[] {
	const { repository, branch, remote, upstreamRef, checkout, backup } = request;
	const fetch: BaseStep = { args: ["fetch", remote], folder: repository, network: true };
	const keep: BaseStep[] = backup === null ? [] : [{ args: ["branch", "--no-track", backup, `refs/heads/${branch}`], folder: repository, network: false }];
	const move: BaseStep = checkout !== null
		? { args: backup === null ? ["merge", "--ff-only", "--no-autostash", upstreamRef] : ["reset", "--keep", upstreamRef], folder: checkout, network: false }
		: { args: backup === null ? ["fetch", ".", `${upstreamRef}:refs/heads/${branch}`] : ["branch", "--force", branch, upstreamRef], folder: repository, network: false };
	return [fetch, ...keep, move];
}

/** How Sync base or its Undo ended. */
export type SyncBaseResult =
	/** The branch moved from `previous` to `commit`. `backup` holds its own commits when it had some. */
	| { outcome: "synced"; branch: string; upstream: string; previous: string; commit: string; backup: { branch: string; commit: string } | null; fetchFailure: FetchFailure | null }
	/** Refused before anything changed: `message` says why. */
	| { outcome: "refused"; message: string }
	/** A command failed. `ran` is false when nothing had run. `command` is the one that failed. */
	| { outcome: "failed"; ran: boolean; command: string | null; message: string };

/** Ask to put a base back where it was before Sync base moved it, from its backup branch. */
export interface UndoSyncBaseRequest {
	repository: string;
	branch: string;
	/** Where Sync base left the branch. Undo refuses when it moved since. */
	commit: string;
	backup: string;
	/** The commit the backup branch was made at. */
	backupCommit: string;
	checkout: string | null;
}

/** Undo's commands: move the branch back to the backup's commit, then delete the backup branch, only while it is still at that commit. */
export function undoSyncBaseSteps(request: UndoSyncBaseRequest): BaseStep[] {
	const { repository, branch, backup, backupCommit, checkout } = request;
	const move: BaseStep = checkout !== null
		? { args: ["reset", "--keep", backupCommit], folder: checkout, network: false }
		: { args: ["branch", "--force", branch, backupCommit], folder: repository, network: false };
	return [move, { args: ["update-ref", "-d", `refs/heads/${backup}`, backupCommit], folder: repository, network: false }];
}

export type UndoSyncBaseResult = { outcome: "undone"; branch: string } | Exclude<SyncBaseResult, { outcome: "synced" }>;
