/**
 * What changed in a worktree, file by file, and the diff of one file, for the
 * Changes view. Pure: the main process runs Git (see src/bun/file-changes.ts)
 * and parses what it printed with these functions, and the mock engine and
 * the tests use them too.
 */

import type { ConflictSides } from "./conflicts";
import type { SavedBase } from "./model";
import type { GitOperation } from "./commit-staged";

/**
 * What the Changes view compares the worktree with:
 *
 * - "base": everything the branch changed since it left its saved base,
 *   committed or not. The diff from `git merge-base <base> HEAD` to the files
 *   on disk, so commits on the base after the branch point do not show.
 * - "uncommitted": what `git status` lists, against the last commit.
 */
export type Comparison = "base" | "uncommitted";

/** Which comparison a change belongs to. */
export type ChangeArea =
	/** Between the last commit and the index: `git diff --cached`. */
	| "staged"
	/** Between the index and the files on disk: `git diff`. */
	| "unstaged"
	/** A file with merge conflicts. Its diff is Git's combined diff. */
	| "conflicted"
	/** Comparing with the base: between the branch point and the files on disk, `git diff <commit>`. */
	| "base"
	/** A file Git does not track, listed on its own in either comparison. */
	| "untracked";

export type ChangeKind = "modified" | "added" | "deleted" | "renamed" | "copied" | "type-changed" | "untracked" | "conflicted";

/** One changed file in one area. A file staged and then edited again is listed once in each. */
export interface FileChange {
	area: ChangeArea;
	kind: ChangeKind;
	/** Relative to the worktree, with `/` between folders, as Git reports it. */
	path: string;
	/** Where a renamed or copied file came from. Null for every other kind. */
	previousPath: string | null;
	/**
	 * Lines added and removed, as `git diff --numstat` counts them for the
	 * file's diff, or as many lines as an untracked file has. Null for a
	 * binary file, a conflicted one, and when Git's count could not be read.
	 */
	added: number | null;
	removed: number | null;
	/**
	 * A short text that changes whenever the file's diff may have changed: the
	 * objects Git compares, the branch point, and the size and modification
	 * time of the file on disk. Never shown. Empty when nothing is known.
	 */
	version: string;
	/** Which sides of a merge conflict have the file. Only on a conflicted file. */
	conflict?: ConflictSides;
}

/** Names one file of the list, to ask for its diff. */
export interface FileChangeTarget {
	area: ChangeArea;
	path: string;
	/** As in the list. The main process reads the status again and only uses it to find the entry. */
	previousPath: string | null;
}

/** Ask for the changed files of a worktree in a repository from the app's list. */
export interface FileChangesRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** What to compare with. "base" falls back to "uncommitted" when the base cannot be used. */
	compare: Comparison;
}

export interface FileDiffRequest extends FileChangesRequest {
	file: FileChangeTarget;
	/**
	 * For a staged file that also has unstaged edits (`unstagedOver`): the
	 * diff from the last commit to the file on disk, staged and unstaged
	 * edits together, in place of what is staged alone. Ignored for any other
	 * file. The window's only: a phone's request never carries it.
	 */
	withUnstaged?: boolean;
}

/** At most this many files are listed, so a worktree with a huge untracked folder cannot freeze the window. */
export const MAX_LISTED_FILES = 5000;
/** Git's answer is read up to this many bytes. Beyond it, Git is stopped and the diff is too large to show. */
export const MAX_DIFF_BYTES = 512 * 1024;
/** A diff with more lines than this is not drawn. */
export const MAX_DIFF_LINES = 5000;
/** The status is read up to this many bytes, which holds far more than `MAX_LISTED_FILES` files. */
export const MAX_STATUS_BYTES = 8 * 1024 * 1024;

/**
 * Whether the worktree can be compared with its base. The main process works
 * it out from the base Timber saved, never from anything the window sent.
 */
export type BaseComparison =
	/**
	 * `ref` as Timber saved it, the full hash for a commit base, `name` as the
	 * tab shows it (`baseName` in ./base-name.ts), and `commit` the full hash of the branch
	 * point. For a commit base that HEAD descends from, `commit` is `ref`.
	 */
	| { usable: true; ref: string; name: string; commit: string }
	/** No saved base, one Timber cannot use, a ref that is not there, or no shared history. `reason` says which. */
	| { usable: false; reason: string };

export type FileChangesResult =
	/**
	 * `more` is true when there were more files than `MAX_LISTED_FILES`, and
	 * only the first are listed. `compared` is the comparison the files come
	 * from: "uncommitted" when "base" was asked for and cannot be used.
	 * `hasCommit` is false before the worktree's first commit, when unstaging
	 * is `git rm --cached` (see ./index-writes.ts). `operation` is the merge,
	 * rebase, cherry-pick, or revert in progress, and `detached` whether HEAD
	 * is detached: either keeps Commit from running (see ./commit-staged.ts).
	 */
	| { outcome: "read"; files: FileChange[]; more: boolean; compared: Comparison; base: BaseComparison; hasCommit: boolean; operation: GitOperation | null; detached: boolean }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

export type DiffLineKind = "context" | "added" | "removed" | "note";

export interface DiffLine {
	kind: DiffLineKind;
	/** The line without Git's marker column. A note is Git's own words, such as "No newline at end of file". */
	text: string;
	/** Line numbers in the old and the new file. Null where the line is not in that file, and in a combined diff. */
	oldLine: number | null;
	newLine: number | null;
}

export interface DiffHunk {
	/** Git's hunk line, such as `@@ -1,3 +1,4 @@ function name`. */
	header: string;
	lines: DiffLine[];
}

/**
 * One file section of Git's output. Usually there is one. A file that turned
 * from a link into a plain file, for example, comes as a deletion and an
 * addition.
 */
export interface DiffSection {
	/** Git's extended header lines worth showing, such as `new file mode 100644` or `rename from a.txt`. */
	header: string[];
	hunks: DiffHunk[];
}

export type FileDiff =
	| { kind: "text"; sections: DiffSection[] }
	/** Git found the file binary, so there is no text to show. */
	| { kind: "binary" }
	/** More than `MAX_DIFF_BYTES` or `MAX_DIFF_LINES`. `lines` is null when Git was stopped before the end. */
	| { kind: "too-large"; lines: number | null }
	/** The file is no longer changed in that area, for example because it was committed since the list was read. */
	| { kind: "unchanged" };

export type FileDiffResult =
	/**
	 * `notStaged` is there only when the diff is of a staged file with its
	 * unstaged edits (`FileDiffRequest.withUnstaged`): the new line numbers
	 * that are not staged, in order.
	 */
	| { outcome: "read"; file: FileChange | null; diff: FileDiff; notStaged?: number[] }
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/**
 * The whole text of one changed file, the new side of its diff, to fill in
 * the unchanged lines between its hunks (see src/mainview/diff-unchanged.ts).
 */
export type ChangedFileTextResult =
	| { outcome: "read"; text: string }
	/** The file is not changed now in that area, its diff's new side is not the file on disk, or it is a link, binary, or too large. */
	| { outcome: "unavailable"; message: string }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/**
 * Global options for every query: paths are taken as they are, never as
 * patterns, so a file named `*` means that one file.
 */
const LITERAL = ["--literal-pathspecs"];

/**
 * For every diff of tracked files: `git diff` refreshes the index and writes
 * it back when file times are stale, even with `GIT_OPTIONAL_LOCKS=0`, which
 * only covers `git status`. A write would wake the repository watcher, so
 * reading the Changes view would reload the sidebar.
 */
const NO_INDEX_REFRESH = ["-c", "diff.autoRefreshIndex=false"];

/**
 * How the status is asked for: machine-readable, NUL-separated, so any file
 * name comes through, and every untracked file on its own instead of its
 * folder. `paths` limits it to those files.
 */
export function statusArguments(paths: readonly string[] = []): string[] {
	return [...LITERAL, "status", "--porcelain=v2", "-z", "--untracked-files=all", ...(paths.length > 0 ? ["--", ...paths] : [])];
}

/**
 * Options for every diff: no colors, no external diff program and no text
 * conversion from the person's configuration, so the output is Git's own
 * patch text.
 */
const PLAIN_DIFF = ["--no-color", "--no-ext-diff", "--no-textconv"];

/** A full commit hash, as Git prints it: SHA-1 or SHA-256. */
const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** Whether a text is a full commit hash, safe to give Git as a revision. */
export const isCommitHash = (text: string) => COMMIT.test(text);

/** A commit as the app shows it: the first seven characters of its hash, such as `a1b2c3d`. */
export const shortCommit = (commit: string) => commit.slice(0, 7);

/**
 * The Git arguments that print the diff of one listed file, run in the
 * worktree. Exit code 1 means "there are differences" for `--no-index`. A
 * file of the "base" area needs the branch point, `commit`.
 */
export function diffArguments(file: FileChange, commit: string | null = null): { args: string[]; differencesExit: boolean } {
	if (file.kind === "untracked") {
		// Not in the index, so Git compares it with nothing: every line is an addition.
		return { args: ["diff", ...PLAIN_DIFF, "--no-index", "--", "/dev/null", file.path], differencesExit: true };
	}
	let area: string[] = [];
	if (file.area === "staged") area = ["--cached"];
	if (file.area === "base") {
		if (commit === null || !isCommitHash(commit)) throw new Error("A diff with the base needs the full hash of the branch point.");
		area = [commit];
	}
	const paths = file.previousPath === null ? [file.path] : [file.previousPath, file.path];
	const detect = file.kind === "renamed" ? ["-M"] : file.kind === "copied" ? ["-C", "--find-copies-harder"] : [];
	const options = file.area === "base" ? [...detect, ...area] : [...area, ...detect];
	return { args: [...NO_INDEX_REFRESH, ...LITERAL, "diff", ...PLAIN_DIFF, ...options, "--", ...paths], differencesExit: false };
}

/**
 * The Git arguments that print a staged file with its unstaged edits: from
 * the last commit to the file on disk. A file the commit does not have,
 * which is every staged file before the first commit, is compared with
 * nothing, as an untracked one is. A staged rename or copy is found however
 * much of it changed since, as Git was told which two files to compare.
 */
export function withUnstagedArguments(file: FileChange): { args: string[]; differencesExit: boolean } {
	if (file.kind === "added") return diffArguments({ ...file, kind: "untracked" });
	const paths = file.previousPath === null ? [file.path] : [file.previousPath, file.path];
	const detect = file.kind === "renamed" ? ["-M1%"] : file.kind === "copied" ? ["-C1%", "--find-copies-harder"] : [];
	return { args: [...NO_INDEX_REFRESH, ...LITERAL, "diff", ...PLAIN_DIFF, ...detect, "HEAD", "--", ...paths], differencesExit: false };
}

/** The new line numbers a diff adds, in order. None for a diff without text. */
export function addedLineNumbers(diff: FileDiff): number[] {
	if (diff.kind !== "text") return [];
	return diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.flatMap(line => (line.kind === "added" && line.newLine !== null ? [line.newLine] : []))));
}

/**
 * The revision to compare with, from the base Timber saved, or why there is
 * none. Only a canonical ref under `refs/` or a full commit hash is taken, so
 * it can never be read as an option. A commit base gives its hash.
 */
export function savedBaseRef(base: SavedBase | null): { ok: true; ref: string } | { ok: false; reason: string } {
	if (base === null) return { ok: false, reason: "Timber did not report a base for this worktree." };
	switch (base.kind) {
		case "unassigned":
			return { ok: false, reason: "Timber has no base saved for this worktree." };
		case "invalid":
			return { ok: false, reason: "Timber found a saved base for this worktree but cannot use it, so the base is not known." };
		case "assigned":
			if (!base.ref.startsWith("refs/") || base.ref.includes("\0") || /\s/.test(base.ref)) return { ok: false, reason: `The saved base ${base.ref} is not a ref Git can compare with.` };
			return { ok: true, ref: base.ref };
		case "commit":
			if (!isCommitHash(base.commit)) return { ok: false, reason: `The saved base ${base.commit} is not a full commit hash Git can compare with.` };
			return { ok: true, ref: base.commit };
	}
}

/** Resolve a revision to a commit: prints its full hash, or nothing and exits 1 when there is no such commit. */
export function commitArguments(revision: string): string[] {
	return ["rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`];
}

/**
 * The files changed since the branch point `commit`, committed or not, as
 * names and kinds. `paths` limits it to those files. Without the index
 * refresh, a file whose times changed but whose content did not is listed
 * too, so the list is checked against `baseContentArguments`.
 */
export function baseNamesArguments(commit: string, paths: readonly string[] = []): string[] {
	return [...NO_INDEX_REFRESH, ...LITERAL, "diff", "--no-color", "--no-ext-diff", "--name-status", "-z", "-M", commit, "--", ...paths];
}

/**
 * The same comparison as `baseNamesArguments`, as line counts. Git compares
 * the content of a text file for these, so one that only has new times is
 * left out. A binary file is not compared: it gets a line, without counts,
 * whether its content changed or not (see `withoutUnchangedBinaries`).
 */
export function baseContentArguments(commit: string, paths: readonly string[] = []): string[] {
	return [...NO_INDEX_REFRESH, ...LITERAL, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--numstat", "-z", "-M", commit, "--", ...paths];
}

/**
 * The files whose content differs from the branch point `commit`, committed
 * or not, each at its own path: `baseContentArguments` without rename
 * detection.
 */
export function contentSinceArguments(commit: string): string[] {
	return [...NO_INDEX_REFRESH, ...LITERAL, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--numstat", "-z", "--no-renames", commit, "--"];
}

/**
 * The files the commits since the branch point `commit` changed, from tree to
 * tree, so neither the index nor the files on disk are read. Renames are not
 * looked for, so each file is named at its own path.
 */
export function committedNamesArguments(commit: string, paths: readonly string[] = []): string[] {
	return [...LITERAL, "diff", "--no-color", "--no-ext-diff", "--name-status", "-z", "--no-renames", commit, "HEAD", "--", ...paths];
}

/**
 * The binary files of a base comparison that `git diff` named only for new
 * times. Git counts no lines for a binary file, and without the index refresh
 * it names one whose times changed whatever its content. A modified binary
 * file is left out when `git status` (`status`, which compares content) has
 * no change for it and no commit since the branch point changed it
 * (`committed`, from `committedNamesArguments`): then it is as it was at the
 * branch point. Null `committed`, a failed or cut read, keeps every file.
 */
export function withoutUnchangedBinaries(changed: readonly FileChange[], counts: ReadonlyMap<string, LineCounts>, status: readonly FileChange[], committed: readonly FileChange[] | null): FileChange[] {
	if (committed === null) return [...changed];
	const touched = new Set([...status, ...committed].flatMap(file => (file.previousPath === null ? [file.path] : [file.path, file.previousPath])));
	return changed.filter(file => !unchangedBinaryCandidate(file, counts) || touched.has(file.path));
}

/** Whether a base change may be a binary file with only new times: modified in place, with no line counts. */
export function unchangedBinaryCandidate(file: FileChange, counts: ReadonlyMap<string, LineCounts>): boolean {
	return file.area === "base" && file.kind === "modified" && counts.get(file.path)?.added === null;
}

/**
 * The line counts of the uncommitted changes, with the options of
 * `diffArguments`: `staged` for the index against the last commit, otherwise
 * the files on disk against the index. `paths` limits it to those files.
 */
export function uncommittedContentArguments(staged: boolean, paths: readonly string[] = []): string[] {
	return [...NO_INDEX_REFRESH, ...LITERAL, "diff", ...PLAIN_DIFF, "--numstat", "-z", "-M", ...(staged ? ["--cached"] : []), "--", ...paths];
}

/** Lines added and removed in one file. Null for both when Git counted none, as for a binary file. */
export interface LineCounts {
	added: number | null;
	removed: number | null;
}

const COUNT = /^\d+$/;

/**
 * Parse `git diff --numstat -z` (see `baseContentArguments` and
 * `uncommittedContentArguments`) into the counts of each path: for a rename
 * or copy, where it went. A binary file has `-` for both, which is null. A
 * record that was cut short is left out.
 */
export function parseNumstat(output: string): Map<string, LineCounts> {
	const records = output.split("\0");
	records.pop();
	const counts = new Map<string, LineCounts>();
	for (let index = 0; index < records.length; index++) {
		const record = records[index]!;
		// The path may hold tabs, so only the first two separate fields.
		const first = record.indexOf("\t");
		const second = first < 0 ? -1 : record.indexOf("\t", first + 1);
		if (second < 0) continue;
		const [added, removed] = [record.slice(0, first), record.slice(first + 1, second)];
		const lines = COUNT.test(added) && COUNT.test(removed) ? { added: Number(added), removed: Number(removed) } : { added: null, removed: null };
		const path = record.slice(second + 1);
		if (path !== "") {
			counts.set(path, lines);
			continue;
		}
		// A rename or copy: the original and the new path follow, each ended by a NUL.
		index += 2;
		const moved = records[index];
		if (moved !== undefined && moved !== "") counts.set(moved, lines);
	}
	return counts;
}

/** The paths in `git diff --numstat -z`, as `parseNumstat` reads them. */
export const parseNumstatPaths = (output: string): Set<string> => new Set(parseNumstat(output).keys());

/**
 * The changes with their line counts from `counts`, by path. A file Git did
 * not count keeps null. An untracked or conflicted file is never taken from
 * a numstat: give `untracked` its counts, from reading it.
 */
export function withLineCounts(files: readonly FileChange[], counts: (file: FileChange) => LineCounts | undefined): FileChange[] {
	return files.map(file => {
		const lines = counts(file);
		return lines === undefined ? file : { ...file, added: lines.added, removed: lines.removed };
	});
}

/**
 * The lines of an untracked file as `git diff --no-index` counts them: each
 * line break ends a line, and a last line without one counts too. Null for
 * binary bytes: a NUL in the first 8000 bytes, as Git checks.
 */
export function countAddedLines(bytes: Uint8Array): LineCounts {
	const checked = Math.min(bytes.length, 8000);
	for (let index = 0; index < checked; index++) if (bytes[index] === 0) return { added: null, removed: null };
	let lines = 0;
	for (const byte of bytes) if (byte === 10) lines++;
	if (bytes.length > 0 && bytes[bytes.length - 1] !== 10) lines++;
	return { added: lines, removed: 0 };
}

/**
 * The changes of `names` whose content really differs, by `content` from
 * `parseNumstatPaths`. Null when the line counts were cut short: then every
 * name is kept, since leaving out a real change is worse than listing a file
 * that only has new times.
 */
export function withChangedContent(names: readonly FileChange[], content: ReadonlySet<string> | null): FileChange[] {
	return content === null ? [...names] : names.filter(file => content.has(file.path));
}

const NAME_KINDS: Record<string, ChangeKind> = { M: "modified", A: "added", D: "deleted", T: "type-changed", R: "renamed", C: "copied" };

/**
 * Parse `git diff --name-status -z` (see `baseNamesArguments`) into changes of
 * the "base" area, in Git's order. A rename or copy carries a score and two
 * paths, the original first. An unmerged entry ("U") is left out, since the
 * status lists conflicts, and so is a letter not known here and a record
 * that was cut short.
 */
export function parseNameStatus(output: string): FileChange[] {
	const records = output.split("\0");
	// Complete output ends with a NUL, which leaves an empty last record. Cut output leaves a partial one.
	records.pop();
	const files: FileChange[] = [];
	for (let index = 0; index < records.length; index++) {
		const letter = records[index]!.charAt(0);
		const kind = NAME_KINDS[letter];
		const moved = kind === "renamed" || kind === "copied";
		const previous = moved ? records[++index] : null;
		const path = records[++index];
		if (!kind || path === undefined || path === "" || previous === "" || previous === undefined) continue;
		files.push({ area: "base", kind, path, previousPath: moved ? previous : null, added: null, removed: null, version: "" });
	}
	return files;
}

/**
 * The list when comparing with the base: conflicts as the status reports
 * them, every other change since the branch point from the base diff, and
 * untracked files from the status in an area of their own, so a file that
 * was deleted from Git and is still on disk is listed once as each.
 */
export function sinceBase(status: readonly FileChange[], since: readonly FileChange[]): FileChange[] {
	const conflicted = status.filter(file => file.area === "conflicted");
	const conflictedPaths = new Set(conflicted.map(file => file.path));
	return [
		...conflicted,
		...since.filter(file => !conflictedPaths.has(file.path)),
		...status.filter(file => file.area === "untracked"),
	];
}

const KINDS: Record<string, ChangeKind> = {
	M: "modified",
	A: "added",
	D: "deleted",
	R: "renamed",
	C: "copied",
	T: "type-changed",
};

/** A field-separated entry, with the path being everything after the given number of fields. */
function splitEntry(record: string, fields: number): { fields: string[]; path: string } | null {
	const parts: string[] = [];
	let rest = record;
	for (let index = 0; index < fields; index++) {
		const space = rest.indexOf(" ");
		if (space < 0) return null;
		parts.push(rest.slice(0, space));
		rest = rest.slice(space + 1);
	}
	return rest === "" ? null : { fields: parts, path: rest };
}

/**
 * Parse `git status --porcelain=v2 -z` (see `statusArguments`) into changed
 * files, in Git's order. A file with both staged and unstaged changes comes
 * once for each. Untracked files are in the area and of the kind
 * "untracked". Ignored files and header lines are left out, and so is a
 * record that does not fit. Output that was cut short loses its last,
 * partial record, and a rename whose original path was cut off.
 */
export function parseStatus(output: string): FileChange[] {
	const records = output.split("\0");
	// Complete output ends with a NUL, which leaves an empty last record. Cut output leaves a partial one.
	records.pop();
	const files: FileChange[] = [];
	for (let index = 0; index < records.length; index++) {
		const record = records[index]!;
		if (record.charAt(0) === "2") {
			// The original path is the next record.
			pushRenamed(files, record, records[index + 1]);
			index++;
		} else {
			pushStatusRecord(files, record);
		}
	}
	return files;
}

/** One status record other than a rename: untracked, changed, or conflicted. Any other is left out. */
function pushStatusRecord(files: FileChange[], record: string): void {
	const type = record.charAt(0);
	if (type === "?") {
		pushUntracked(files, record);
	} else if (type === "1") {
		const entry = splitEntry(record, 8);
		if (entry) pushTracked(files, entry.fields, entry.path, null);
	} else if (type === "u") {
		pushConflicted(files, record);
	}
}

/** One `?` record: an untracked file. */
function pushUntracked(files: FileChange[], record: string): void {
	const path = record.slice(2);
	if (record.charAt(1) === " " && path !== "") files.push({ area: "untracked", kind: "untracked", path, previousPath: null, added: null, removed: null, version: "" });
}

/** One `2` record, a rename or copy, with the record after it, its original path. */
function pushRenamed(files: FileChange[], record: string, previous: string | undefined): void {
	const entry = splitEntry(record, 9);
	// Without the original path the entry cannot be read.
	if (entry && previous !== undefined && previous !== "") pushTracked(files, entry.fields, entry.path, previous);
}

/** The sides of a `u` record, from the file modes of its stages: 2 is ours and 3 is theirs, all zeros where that side has no file. */
function conflictSides(fields: readonly string[]): ConflictSides {
	const modes = fields.slice(3, 6);
	const has = (mode: string | undefined) => mode !== undefined && !/^0+$/.test(mode);
	return { ours: has(modes[1]), theirs: has(modes[2]), submodule: modes.includes("160000") };
}

/** One `u` record: a conflicted file. */
function pushConflicted(files: FileChange[], record: string): void {
	const entry = splitEntry(record, 10);
	// The stage objects, then the file on disk, which the main process adds.
	if (entry) files.push({ area: "conflicted", kind: "conflicted", path: entry.path, previousPath: null, added: null, removed: null, version: entry.fields.slice(3).join(" "), conflict: conflictSides(entry.fields) });
}

/**
 * One `1` or `2` entry: XY is the index status, then the worktree status, `.`
 * for unchanged, and the modes and objects of the last commit and the index
 * follow. They start each change's version: the staged diff compares the
 * two, and the unstaged diff the index with the file on disk.
 */
function pushTracked(files: FileChange[], fields: readonly string[], path: string, previousPath: string | null): void {
	const xy = fields[1]!;
	if (xy.length !== 2) return;
	const [modeHead, modeIndex, objectHead, objectIndex] = [fields[3], fields[4], fields[6], fields[7]];
	const [staged, unstaged] = [xy.charAt(0), xy.charAt(1)];
	const stagedKind = KINDS[staged];
	const counts = { added: null, removed: null };
	if (stagedKind) {
		const moved = stagedKind === "renamed" || stagedKind === "copied";
		files.push({ area: "staged", kind: stagedKind, path, previousPath: moved ? previousPath : null, ...counts, version: `${modeHead} ${objectHead} ${modeIndex} ${objectIndex}` });
	}
	const unstagedKind = KINDS[unstaged];
	if (unstagedKind) {
		// A rename in the work tree only shows for a file added with intent to add. Otherwise the original path belongs to the staged rename.
		const moved = unstagedKind === "renamed" || unstagedKind === "copied";
		files.push({ area: "unstaged", kind: unstagedKind, path, previousPath: moved ? previousPath : null, ...counts, version: `${modeIndex} ${objectIndex}` });
	}
}

/** The extended header lines that only repeat what the list already shows, or Git's bookkeeping. */
const SKIPPED_HEADER = /^(diff --git |diff --cc |diff --combined |index |--- |\+\+\+ )/;
const HUNK = /^(@{2,}) /;
const PLAIN_HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * The lines of Git's output, without the line break at the very end. A
 * carriage return is part of a line, as Git prints it.
 */
function linesOf(output: string): string[] {
	const lines = output.split("\n");
	if (lines.at(-1) === "") lines.pop();
	return lines;
}

/**
 * What one diff of Git amounts to (see `diffArguments`). `truncated` says that
 * Git was stopped at `MAX_DIFF_BYTES`. Empty output means the file is no
 * longer changed there.
 */
export function readDiffOutput(output: string, truncated: boolean): FileDiff {
	if (truncated) return { kind: "too-large", lines: null };
	const lines = linesOf(output);
	if (lines.length === 0) return { kind: "unchanged" };
	if (lines.length > MAX_DIFF_LINES) return { kind: "too-large", lines: lines.length };
	return parseDiff(lines);
}

/**
 * Parse Git's patch text into sections, hunks, and lines. Both plain diffs
 * (`@@`) and combined diffs of conflicted files (`@@@`, one marker column per
 * parent) are read. A line is removed when any column says `-`, added when any
 * says `+`, and context otherwise. An empty line in a hunk is context, as
 * `diff.suppressBlankEmpty` prints it.
 */
export function parseDiff(input: string | readonly string[]): FileDiff {
	const lines = typeof input === "string" ? linesOf(input) : input;
	const state: DiffParse = { sections: [], section: null, hunk: null, columns: 1, oldLine: 0, newLine: 0, numbered: false };
	for (const line of lines) {
		if (!readDiffLine(state, line)) return { kind: "binary" };
	}
	return { kind: "text", sections: state.sections };
}

/** Where `parseDiff` is in the patch text: the section and hunk being read, and the next line numbers. */
interface DiffParse {
	sections: DiffSection[];
	section: DiffSection | null;
	hunk: DiffHunk | null;
	columns: number;
	oldLine: number;
	newLine: number;
	numbered: boolean;
}

/** Read one line of the patch text. False when it says the file is binary. */
function readDiffLine(state: DiffParse, line: string): boolean {
	if (line.startsWith("diff ")) {
		openSection(state);
		return true;
	}
	const section = state.section ?? openSection(state);
	const opening = HUNK.exec(line);
	if (opening) {
		openHunk(state, section, line, opening[1]!.length - 1);
		return true;
	}
	if (state.hunk === null) return readHeaderLine(section, line);
	state.hunk.lines.push(hunkLine(state, line));
	return true;
}

/** Start a new section, with no hunk yet. */
function openSection(state: DiffParse): DiffSection {
	const section: DiffSection = { header: [], hunks: [] };
	state.sections.push(section);
	state.section = section;
	state.hunk = null;
	return section;
}

/** Start the hunk a `@@` line opens. Only a plain hunk's lines are numbered. */
function openHunk(state: DiffParse, section: DiffSection, line: string, columns: number): void {
	state.columns = columns;
	const plain = columns === 1 ? PLAIN_HUNK.exec(line) : null;
	state.numbered = plain !== null;
	state.oldLine = plain ? Number(plain[1]) : 0;
	state.newLine = plain ? Number(plain[2]) : 0;
	state.hunk = { header: line, lines: [] };
	section.hunks.push(state.hunk);
}

/** A line before a section's first hunk. False when it says the file is binary. */
function readHeaderLine(section: DiffSection, line: string): boolean {
	if (line.startsWith("Binary files ") || line === "GIT binary patch") return false;
	if (!SKIPPED_HEADER.test(line)) section.header.push(line);
	return true;
}

/** One line of a hunk: a note, or a removed, added, or context line. */
function hunkLine(state: DiffParse, line: string): DiffLine {
	if (line.startsWith("\\")) return { kind: "note", text: line.slice(1).trim(), oldLine: null, newLine: null };
	const markers = line.slice(0, state.columns);
	const text = line.slice(state.columns);
	if (markers.includes("-")) return { kind: "removed", text, oldLine: nextOldLine(state), newLine: null };
	if (markers.includes("+")) return { kind: "added", text, oldLine: null, newLine: nextNewLine(state) };
	return { kind: "context", text, oldLine: nextOldLine(state), newLine: nextNewLine(state) };
}

/** The old side's number for the next line, counting it, or null in an unnumbered hunk. */
function nextOldLine(state: DiffParse): number | null {
	return state.numbered ? state.oldLine++ : null;
}

/** The new side's number for the next line, counting it, or null in an unnumbered hunk. */
function nextNewLine(state: DiffParse): number | null {
	return state.numbered ? state.newLine++ : null;
}

/** Whether two entries name the same file in the same area. */
export function sameFileChange(one: FileChangeTarget, other: FileChangeTarget): boolean {
	return one.area === other.area && one.path === other.path && one.previousPath === other.previousPath;
}

/**
 * Why a path from outside cannot name a file in a worktree, or null when it
 * can: it must be relative, with `/` between its parts, and never step out
 * with `..`. Git reports every path that way.
 */
export function relativePathProblem(path: string): string | null {
	if (path === "") return "The file path is empty.";
	if (path.includes("\0")) return "The file path holds a NUL character.";
	if (path.startsWith("/") || path.includes("\\") || /^[A-Za-z]:/.test(path)) return `${path} is not a path inside the worktree.`;
	if (path.split("/").some(part => part === ".." || part === "." || part === "")) return `${path} is not a path inside the worktree.`;
	return null;
}

/**
 * The full path of a file in a worktree, from Git's relative path. On a
 * worktree path written with backslashes, as on Windows, the parts are
 * joined with backslashes too.
 */
export function filePathIn(worktree: string, relative: string): string {
	const backslashes = worktree.includes("\\") && !worktree.includes("/");
	const separator = backslashes ? "\\" : "/";
	const base = worktree.endsWith(separator) ? worktree.slice(0, -1) : worktree;
	return `${base}${separator}${backslashes ? relative.split("/").join("\\") : relative}`;
}

/**
 * Whether the file on disk is the new side of this change's diff, so its
 * unchanged lines can be read from it: everything compared with the files
 * on disk, and a staged change while the same file has no unstaged edits.
 * A deleted file has nothing to expand, and a conflict's combined diff
 * numbers no lines.
 */
export function unchangedReadable(file: FileChange, listed: readonly FileChange[]): boolean {
	if (file.kind === "deleted" || file.kind === "conflicted" || file.kind === "untracked" || file.kind === "type-changed") return false;
	if (file.area === "unstaged" || file.area === "base") return true;
	if (file.area !== "staged") return false;
	return !listed.some(other => other.area === "unstaged" && other.path === file.path);
}

/**
 * The unstaged entry of a staged file whose two diffs can show as one, from
 * the last commit to the file on disk (`FileDiffRequest.withUnstaged`), or
 * null: the file has no unstaged edits, or it was deleted, there or in the
 * index, or turned into another type, so there is no text to put together.
 *
 * Also null for a binary file, told by its missing counts, on either side:
 * it has no lines to put together, and its staged diff shows the index's
 * version (issue 1528). Counts Git could not read are missing too, and such a
 * file shows its two diffs apart.
 */
export function unstagedOver(file: FileChange, listed: readonly FileChange[]): FileChange | null {
	if (file.area !== "staged" || file.kind === "deleted" || file.kind === "type-changed" || file.added === null) return null;
	return listed.find(other => other.area === "unstaged" && other.kind === "modified" && other.path === file.path && other.added !== null) ?? null;
}
