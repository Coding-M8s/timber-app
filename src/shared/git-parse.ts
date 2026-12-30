import type { BranchSuggestion, SyncState } from "./model";

/**
 * How Git is asked for every local branch and its upstream, one line each:
 * the full ref name, the short upstream name, the tracking state, the
 * upstream's full ref, and the remote it comes from, with a NUL between them.
 * None of them can contain a NUL or a line break.
 */
export const BRANCH_SYNC_FORMAT = "%(refname)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(upstream)%00%(upstream:remotename)";

const branchPrefix = "refs/heads/";
const remotesPrefix = "refs/remotes/";

/**
 * The branch named in the `head-name` file of a rebase in progress: the full
 * ref of the branch being rebased, or "detached HEAD" when none is, which
 * answers null, as does anything else.
 */
export function parseRebaseHeadName(text: string): string | null {
	const ref = text.trim();
	return ref.startsWith(branchPrefix) && ref.length > branchPrefix.length ? ref.slice(branchPrefix.length) : null;
}

/**
 * Whether an upstream is a branch of a remote: its full ref is a
 * remote-tracking ref and it comes from a remote, not from the repository
 * itself (`.`). The fetcher fetches only the remotes of such upstreams.
 */
export function isRemoteTracking(upstreamRef: string, remote: string): boolean {
	return upstreamRef.startsWith(remotesPrefix) && upstreamRef.length > remotesPrefix.length && remote !== "" && remote !== ".";
}

/**
 * Parse `git for-each-ref --format=<BRANCH_SYNC_FORMAT> refs/heads` into the
 * sync state of each branch, by exact branch name.
 *
 * The tracking state is empty when the branch is level with its upstream,
 * "gone" when the upstream ref no longer exists, and otherwise "ahead N",
 * "behind N", or both separated by a comma. A branch with no upstream has an
 * empty upstream name. A line that does not fit is left out, so that branch
 * simply has no known sync state. The remote and the upstream's full ref are
 * kept only for an upstream that is a remote-tracking branch.
 */
export function parseBranchSync(output: string): Map<string, SyncState> {
	const branches = new Map<string, SyncState>();
	for (const line of output.split("\n")) {
		const [ref, upstream, track, upstreamRef = "", remote = "", ...rest] = line.split("\0");
		if (ref === undefined || upstream === undefined || track === undefined || rest.length > 0) continue;
		if (!ref.startsWith(branchPrefix)) continue;
		const state = syncStateOf(upstream, track, upstreamRef, remote);
		if (state !== null) branches.set(ref.slice(branchPrefix.length), state);
	}
	return branches;
}

/** The sync state of a branch with this upstream, or null when its tracking state does not fit. */
function syncStateOf(upstream: string, track: string, upstreamRef: string, remote: string): SyncState | null {
	if (upstream === "") return { kind: "unpublished" };
	if (track === "gone") return { kind: "gone", upstream };
	const tracking = trackingState(upstream, track);
	if (tracking === null) return null;
	return isRemoteTracking(upstreamRef, remote) ? { ...tracking, remote, upstreamRef } : tracking;
}

/** How far a branch is ahead of and behind its upstream, or null when the tracking state does not fit. */
function trackingState(upstream: string, track: string): Extract<SyncState, { kind: "tracking" }> | null {
	const match = /^(?:ahead (\d+))?(?:, )?(?:behind (\d+))?$/.exec(track);
	if (!match) return null;
	return { kind: "tracking", upstream, ahead: Number(match[1] ?? 0), behind: Number(match[2] ?? 0) };
}

/**
 * Whether any local branch in `git for-each-ref --format=<BRANCH_SYNC_FORMAT>
 * refs/heads` tracks a branch of a remote, gone or not, by the same rule the
 * fetcher picks remotes with. False means Fetch now has nothing to fetch.
 */
export function tracksARemote(output: string): boolean {
	return output.split("\n").some(line => {
		const [ref, , , upstreamRef, remote, ...rest] = line.split("\0");
		return ref !== undefined && ref.startsWith(branchPrefix) && rest.length === 0 && isRemoteTracking(upstreamRef ?? "", remote ?? "");
	});
}

/**
 * How Git is asked for the branches to offer for picking, one line each: the
 * full ref name and, for a symbolic ref, what it points to, with a NUL
 * between them. Neither can contain a NUL or a line break.
 */
export const BRANCH_LIST_FORMAT = "%(refname)%00%(symref)";

const remotePrefix = "refs/remotes/";

/**
 * Parse `git for-each-ref --format=<BRANCH_LIST_FORMAT> refs/heads refs/remotes`
 * into the branches to offer: every local branch by its name, then every
 * remote-tracking branch as `<remote>/<branch>`, each group in Git's order.
 *
 * A symbolic ref such as `origin/HEAD` is left out, because it is a pointer
 * to a branch and not a branch. Nothing else is left out or marked: whether a
 * name can be opened is Timber's answer. A line that does not fit is skipped.
 */
export function parseBranchList(output: string): BranchSuggestion[] {
	const local: BranchSuggestion[] = [];
	const remote: BranchSuggestion[] = [];
	for (const line of output.split("\n")) {
		const [ref, symref, ...rest] = line.split("\0");
		if (ref === undefined || symref === undefined || rest.length > 0 || symref !== "") continue;
		if (ref.startsWith(branchPrefix) && ref.length > branchPrefix.length) {
			local.push({ selector: ref.slice(branchPrefix.length), kind: "local" });
		} else if (ref.startsWith(remotePrefix) && ref.length > remotePrefix.length) {
			remote.push({ selector: ref.slice(remotePrefix.length), kind: "remote" });
		}
	}
	return [...local, ...remote];
}

/**
 * Parse what `git rev-list --left-right --count <base>...<head>` prints: the
 * commits only on the base's side, a tab, then those only on the head's side.
 * The first is how far the head is behind its base, the second how far ahead.
 * Anything else is null, never a guessed zero.
 */
export function parseLeftRightCount(output: string): { ahead: number; behind: number } | null {
	const match = /^(\d+)\t(\d+)\r?\n?$/.exec(output);
	if (!match) return null;
	return { behind: Number(match[1]), ahead: Number(match[2]) };
}

/**
 * How many files `git ls-files -u -z` lists in conflict. Git gives one entry
 * per stage of each unmerged file, `<mode> <object> <stage>`, a tab, then the
 * path, each ended by a NUL, so a file is counted once whatever its stages.
 */
export function countUnmergedFiles(output: string): number {
	const paths = new Set<string>();
	for (const entry of output.split("\0")) {
		const tab = entry.indexOf("\t");
		if (tab !== -1) paths.add(entry.slice(tab + 1));
	}
	return paths.size;
}
