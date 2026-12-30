/**
 * The commit history of a worktree, a page at a time, for the Changes view's
 * graph (issue 836), the files of one commit, and one file's diff in it.
 * Pure: the main process asks Git (see src/bun/commit-history.ts), and the
 * mock engine and the tests use these too.
 */

import { type ChangeKind, type FileDiffResult, MAX_LISTED_FILES, isCommitHash, parseNameStatus, parseNumstat } from "./file-changes";

/**
 * Which commits the graph shows: those HEAD holds ("branch"), those of every
 * branch, remote branch, tag, and worktree as well ("all"), those of one
 * local branch ("ref", from the Branches section), or those of one remote
 * branch ("remote", from the Remotes section).
 */
export type HistoryScope = "branch" | "all" | "ref" | "remote";

const SCOPES: readonly HistoryScope[] = ["branch", "all", "ref", "remote"];

/** How many commits one page holds. */
export const HISTORY_PAGE = 50;

/** The graph stops reading at this many commits, so endless scrolling cannot grow the window without end. */
export const HISTORY_LIMIT = 1000;

/** Ask for one page of a worktree's history. */
export interface CommitHistoryRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	scope: HistoryScope;
	/** The local branch's name, for "ref", or the remote branch's with its remote, such as `origin/foo`, for "remote". Null otherwise. */
	ref: string | null;
	/**
	 * The commits the first page started from, as its answer gave them, so a
	 * later page goes on from the same history even when a commit or a fetch
	 * moved a branch since. Null for the first page.
	 */
	tips: string[] | null;
	/** How many commits the pages before this one held: 0 for the first page. */
	skip: number;
}

/** A name that points at a commit, as Git decorates it. */
export type CommitRef =
	/** HEAD, when it is detached. On a branch, the branch says `current` instead. */
	| { kind: "head" }
	/** A local branch. `current` when HEAD is on it, in the worktree asked about. */
	| { kind: "branch"; name: string; current: boolean }
	/** A remote branch, such as `origin/main`. A remote's own HEAD is left out. */
	| { kind: "remote"; name: string }
	| { kind: "tag"; name: string };

/** One commit of a page. */
export interface CommitSummary {
	/** The full hash. */
	hash: string;
	/** The full hashes of its parents, the first parent first. None for a root commit. */
	parents: string[];
	author: string;
	/** When the author made it, in milliseconds since 1970. */
	at: number;
	/** The first line of its message. */
	subject: string;
	refs: CommitRef[];
}

export type CommitHistoryResult =
	/** `more` is true when there are commits after this page. `tips` goes in the request for the next page. */
	| { outcome: "read"; commits: CommitSummary[]; more: boolean; tips: string[] }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	/** The worktree has no commit yet, or the branch asked for is not there: nothing to show. */
	| { outcome: "empty" }
	/** A newer read of the same worktree stopped this one. */
	| { outcome: "stopped" }
	| { outcome: "failed"; message: string };

/** Ask for the files and message of one commit. */
export interface CommitFilesRequest {
	repository: string;
	worktree: string;
	/** A full hash, as `CommitSummary.hash` gives it. */
	commit: string;
}

/** One file a commit changed, compared with its first parent. */
export interface CommitFile {
	kind: Exclude<ChangeKind, "untracked" | "conflicted">;
	/** Relative to the repository, with `/` between folders. */
	path: string;
	/** Where a renamed or copied file came from. */
	previousPath: string | null;
	/** Lines added and removed. Null for a binary file. */
	added: number | null;
	removed: number | null;
}

export type CommitFilesResult =
	/** `message` is the whole message, its subject first. `more` is true when only the first `MAX_LISTED_FILES` files are listed. */
	| { outcome: "read"; message: string; files: CommitFile[]; more: boolean }
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/** Ask for one file's diff in a commit, against its first parent. */
export interface CommitFileDiffRequest extends CommitFilesRequest {
	file: Pick<CommitFile, "kind" | "path" | "previousPath">;
}

export type CommitFileDiffResult = FileDiffResult;

/** Git is stopped after this long. */
export const HISTORY_MILLISECONDS = 15_000;

/** The longest message kept of a commit; a longer one ends in an ellipsis. */
export const MAX_MESSAGE_LENGTH = 20_000;

/** Fields are split by NUL, and commits by an information separator at the start of a line: a subject is one line, so one it holds never splits a commit. */
const RECORD = "\x1e";
const FIELD = "\0";
const LOG_FORMAT = "%x1e%H%x00%P%x00%aN%x00%at%x00%D%x00%s";

/**
 * Options every read here gives Git: no file system monitor, so none starts;
 * no signatures checked; paths taken as they are, never as patterns.
 */
const QUIET = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "--literal-pathspecs"];

/** Options for every diff: no colors, no external diff program, no text conversion, as in the Changes view. */
const PLAIN = ["--no-color", "--no-ext-diff", "--no-textconv"];

/**
 * The arguments for `git log` that print one page of history, run in the
 * worktree, from the commits given on standard input (`--stdin`, see
 * `historyInput`), so any number of tips fits. One commit more than a page
 * is asked for, to tell whether there are more. Git's own order (newest
 * first, following the graph), which it prints as it walks, so a large
 * repository shows its first page at once; `--topo-order` would walk the
 * whole history first. Every ref is given in full (`--decorate=full`), so a
 * branch named like a remote is told apart.
 */
export function historyArguments(skip: number): string[] {
	return [
		...QUIET,
		"log", "--no-color", "--encoding=UTF-8", "--decorate=full", `--format=${LOG_FORMAT}`,
		`--max-count=${HISTORY_PAGE + 1}`, `--skip=${skip}`, "--stdin", "--",
	];
}

/** What `historyArguments` reads on standard input: one tip a line. */
export const historyInput = (tips: readonly string[]): string => tips.map(tip => `${tip}\n`).join("");

/**
 * The arguments that list every commit a branch, remote branch, or tag
 * points at, for the first page of "all": each ref's type and hash, and what
 * an annotated tag points at. A tag of a tree or a blob is left out by
 * `parseRefTips`.
 */
export function refTipsArguments(): string[] {
	return [...QUIET, "for-each-ref", "--format=%(objecttype) %(objectname) %(*objecttype) %(*objectname)", "refs/heads", "refs/remotes", "refs/tags"];
}

/** The commits of `refTipsArguments`' output, each once, in Git's order. */
export function parseRefTips(output: string): string[] {
	const tips = new Set<string>();
	for (const line of output.split("\n")) {
		const [type, hash, peeledType, peeled] = line.split(" ");
		if (type === "commit" && hash !== undefined && isCommitHash(hash)) tips.add(hash);
		if (peeledType === "commit" && peeled !== undefined && isCommitHash(peeled)) tips.add(peeled);
	}
	return [...tips];
}

/** The commits every worktree's HEAD is on, from `git worktree list --porcelain`, so a detached worktree shows in "all" too. */
export function parseWorktreeHeads(output: string): string[] {
	return output.split("\n").flatMap(line => {
		const hash = line.startsWith("HEAD ") ? line.slice(5) : "";
		return isCommitHash(hash) ? [hash] : [];
	});
}

/**
 * The arguments that give the commit a revision names, or nothing when it
 * names none: HEAD for "branch", the branch itself for "ref" and "remote".
 * The branch is a full ref under `refs/heads/` or `refs/remotes/` after
 * `--end-of-options`, so it is never read as an option or a range.
 */
export function tipArguments(scope: HistoryScope, ref: string | null): string[] {
	const revision = scope === "ref" ? `refs/heads/${ref}^{commit}` : scope === "remote" ? `refs/remotes/${ref}^{commit}` : "HEAD^{commit}";
	return [...QUIET, "rev-parse", "--verify", "--quiet", "--end-of-options", revision];
}

/** Why a page cannot be asked for, or null when it can. */
export function historyRequestProblem(request: Pick<CommitHistoryRequest, "scope" | "ref" | "tips" | "skip">): string | null {
	const { scope, ref, tips, skip } = request;
	if (!SCOPES.includes(scope)) return "That is not a history to show.";
	if ((scope === "ref" || scope === "remote") && (typeof ref !== "string" || ref === "" || ref.startsWith("-") || /[\s~^:?*[\\]|\.\.|@\{/.test(ref))) return "That is not a branch name.";
	if (typeof skip !== "number" || !Number.isSafeInteger(skip) || skip < 0 || skip >= HISTORY_LIMIT) return "That is not a page of history.";
	if (tips !== null && (!Array.isArray(tips) || tips.length === 0 || !tips.every(tip => typeof tip === "string" && isCommitHash(tip)))) return "Those are not the commits a page started from.";
	if (tips === null && skip !== 0) return "A later page needs the commits the first one started from.";
	return null;
}

const REMOTE_HEAD = /\/HEAD$/;

/** One name of Git's `%D` with `--decorate=full`: none for one the graph does not show, such as a remote's HEAD or `refs/stash`. */
function parseRef(text: string): CommitRef[] {
	if (text === "HEAD") return [{ kind: "head" }];
	const current = text.startsWith("HEAD -> ");
	const name = current ? text.slice("HEAD -> ".length) : text;
	if (name.startsWith("tag: refs/tags/")) return [{ kind: "tag", name: name.slice("tag: refs/tags/".length) }];
	if (name.startsWith("refs/heads/")) return [{ kind: "branch", name: name.slice("refs/heads/".length), current }];
	if (name.startsWith("refs/remotes/") && !REMOTE_HEAD.test(name)) return [{ kind: "remote", name: name.slice("refs/remotes/".length) }];
	return [];
}

/** Git's `%D`, split. A ref name never holds a space, so ", " only ever separates two. */
export function parseRefs(decoration: string): CommitRef[] {
	return decoration === "" ? [] : decoration.split(", ").flatMap(parseRef);
}

const HASHES = /^[0-9a-f]{40}([0-9a-f]{24})?( [0-9a-f]{40}([0-9a-f]{24})?)*$/;

/** One commit of `historyArguments`' output, or null when it was cut short or cannot be read. */
function parseCommit(record: string): CommitSummary | null {
	const fields = record.replace(/\n$/, "").split(FIELD);
	if (fields.length < 6) return null;
	const [hash, parents, author, seconds, decoration] = fields as [string, string, string, string, string];
	const subject = fields.slice(5).join(" ");
	if (!isCommitHash(hash) || (parents !== "" && !HASHES.test(parents)) || !/^-?\d+$/.test(seconds)) return null;
	return { hash, parents: parents === "" ? [] : parents.split(" "), author, at: Number(seconds) * 1000, subject, refs: parseRefs(decoration) };
}

/**
 * Parse `historyArguments`' output into a page: at most `HISTORY_PAGE`
 * commits, and whether Git printed one more. A record that cannot be read
 * is left out.
 */
export function parseHistory(output: string): { commits: CommitSummary[]; more: boolean } {
	const commits = output.split(new RegExp(`(?:^|\n)${RECORD}`)).slice(1).map(parseCommit).filter(commit => commit !== null);
	return { commits: commits.slice(0, HISTORY_PAGE), more: commits.length > HISTORY_PAGE };
}

/** The arguments that print a commit's whole message. */
export function commitMessageArguments(commit: string): string[] {
	if (!isCommitHash(commit)) throw new Error("A commit is named by its full hash.");
	// `^{commit}`, so a hash of a blob or a tree is refused and never prints that object.
	return [...QUIET, "show", "--no-color", "--encoding=UTF-8", "--no-patch", "--format=%B", `${commit}^{commit}`, "--"];
}

/** A commit's message as `commitMessageArguments` printed it: without its last line breaks, and cut at `MAX_MESSAGE_LENGTH`. */
export function readCommitMessage(output: string): string {
	const message = output.replace(/\n+$/, "");
	return message.length > MAX_MESSAGE_LENGTH ? `${message.slice(0, MAX_MESSAGE_LENGTH)}…` : message;
}

/**
 * The arguments for `git diff-tree` that list what a commit changed against
 * its first parent, as `--name-status` or `--numstat`, NUL-separated. A root
 * commit is compared with nothing (`--root`), and a merge with its first
 * parent (`--diff-merges=first-parent`, Git 2.31 or later). Renames are
 * found, as in the Changes view.
 */
export function commitFilesArguments(commit: string, form: "--name-status" | "--numstat"): string[] {
	if (!isCommitHash(commit)) throw new Error("A commit is named by its full hash.");
	return [...QUIET, "diff-tree", ...PLAIN, "--root", "--diff-merges=first-parent", "-r", "-z", "-M", "--no-commit-id", form, `${commit}^{commit}`, "--"];
}

/** The files of a commit from its `--name-status` and `--numstat` output, at most `MAX_LISTED_FILES`. */
export function parseCommitFiles(names: string, numstat: string): { files: CommitFile[]; more: boolean } {
	const counts = parseNumstat(numstat);
	const listed = parseNameStatus(names);
	const files = listed.slice(0, MAX_LISTED_FILES).map(({ kind, path, previousPath }): CommitFile => {
		const lines = counts.get(path) ?? { added: null, removed: null };
		return { kind: kind as CommitFile["kind"], path, previousPath, added: lines.added, removed: lines.removed };
	});
	return { files, more: listed.length > MAX_LISTED_FILES };
}

/** The arguments for `git diff-tree` that print one file's patch in a commit, against its first parent, as `parseDiff` reads it. */
export function commitFileDiffArguments(commit: string, file: CommitFileDiffRequest["file"]): string[] {
	if (!isCommitHash(commit)) throw new Error("A commit is named by its full hash.");
	const paths = file.previousPath === null ? [file.path] : [file.previousPath, file.path];
	const detect = file.kind === "renamed" ? ["-M"] : file.kind === "copied" ? ["-C", "--find-copies-harder"] : [];
	return [...QUIET, "diff-tree", ...PLAIN, "-p", "--root", "--diff-merges=first-parent", "--no-commit-id", ...detect, `${commit}^{commit}`, "--", ...paths];
}

/** Whether a file named in a request is one a commit diff can be asked about. */
export function commitFileProblem(file: unknown): string | null {
	if (typeof file !== "object" || file === null) return "That is not a file of the commit.";
	const { path, previousPath, kind } = file as Record<string, unknown>;
	if (typeof path !== "string" || path === "" || path.startsWith("/") || path.split("/").includes("..")) return "That is not a file of the commit.";
	if (previousPath !== null && (typeof previousPath !== "string" || previousPath === "" || previousPath.startsWith("/") || previousPath.split("/").includes(".."))) return "That is not a file of the commit.";
	if (!["modified", "added", "deleted", "renamed", "copied", "type-changed"].includes(kind as string)) return "That is not a file of the commit.";
	return null;
}
