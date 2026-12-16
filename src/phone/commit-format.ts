import { type CommitFile, type CommitFileDiffRequest, type CommitFilesResult, type CommitSummary, HISTORY_LIMIT } from "../shared/commit-history";
import { type FileChange, type FileChangeTarget, shortCommit } from "../shared/file-changes";
import { cleanText } from "../mainview/backup-format";
import { describeAge } from "../mainview/line-blame-format";
import type { CommitList } from "./commit-list";
import type { Places } from "./use-hold-place";

/** What the commit screens say, kept pure so it is tested without a page. */

/** Said where a commit has no subject. */
export const NO_MESSAGE = "(no message)";

/** Said where a commit has no author name. */
export const UNKNOWN_AUTHOR = "Unknown author";

/** Said where the list holds no commits. */
export const NO_COMMITS = "No commits yet";

/** Said where a commit changed no files, as an empty commit. */
export const NO_FILES_CHANGED = "No files changed";

/** Said where the list stops, at the desktop's limit. */
export const LIST_LIMIT_NOTE = `The list shows the newest ${HISTORY_LIMIT} commits. Older history is in a terminal: git log.`;

/** An author's name or a subject is cut to this many characters, so one odd commit cannot fill the screen. */
export const MAX_COMMIT_TEXT = 500;

/** How the list holds its place: by the commit's hash. */
export const COMMIT_PLACES: Places = { selector: "button[data-commit]", keyOf: element => element.getAttribute("data-commit") };

/** One line of someone else's text made safe to show, and cut to `MAX_COMMIT_TEXT`. */
function commitText(text: string): string {
	const clean = cleanText(text);
	return clean.length > MAX_COMMIT_TEXT ? `${clean.slice(0, MAX_COMMIT_TEXT)}…` : clean;
}

/** The full date of a commit, or a word when it is past what a Date can hold. */
export function describeCommitDate(at: number): string {
	const date = new Date(at);
	return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
}

/** One commit as a row of the list and the head of its screen. */
export interface CommitLook {
	subject: string;
	author: string;
	age: string;
	hash: string;
	date: string;
}

export function commitLook(commit: Pick<CommitSummary, "hash" | "author" | "at" | "subject">, now: number): CommitLook {
	return {
		subject: commitText(commit.subject) || NO_MESSAGE,
		author: commitText(commit.author) || UNKNOWN_AUTHOR,
		age: describeAge(commit.at, now),
		hash: shortCommit(commit.hash),
		date: describeCommitDate(commit.at),
	};
}

/** What the commit list shows from its reads. */
export interface HistoryView {
	refreshing: boolean;
	problem: string | null;
	loading: boolean;
	empty: boolean;
}

/** The list's state: the commits loaded, why the latest read failed, whether one runs, and what the desktop said when it had no commits to send. */
export function historyView(read: { list: CommitList | null; problem: string | null; reading: boolean; message: string | null }): HistoryView {
	const { list } = read;
	return {
		refreshing: read.reading && list !== null,
		problem: read.problem ?? read.message,
		loading: list === null && read.reading,
		empty: list !== null && list.commits.length === 0,
	};
}

/** What the commit's files screen shows from its read. */
export interface CommitFilesView {
	problem: string | null;
	loading: boolean;
	files: FileChange[] | null;
	more: boolean;
}

/** A commit's file as the Changes list and the Diff screen take one, in the area of a comparison between two commits. */
const asChange = (file: CommitFile): FileChange => ({ ...file, area: "base", version: "" });

export function commitFilesView(read: { result: CommitFilesResult | null; problem: string | null; reading: boolean }): CommitFilesView {
	const { result } = read;
	const listed = result !== null && result.outcome === "read" ? result : null;
	return {
		problem: read.problem ?? (result !== null && result.outcome !== "read" ? result.message : null),
		loading: result === null && read.problem === null && read.reading,
		files: listed === null ? null : listed.files.map(asChange),
		more: listed !== null && listed.more,
	};
}

/** The file of a commit's diff request: what the Diff screen has open, with the kind the commit's list gives it, or null when it is not on that list. */
export function commitFileAsked(files: readonly FileChange[] | null, target: FileChangeTarget): CommitFileDiffRequest["file"] | null {
	const file = files?.find(each => each.path === target.path && each.previousPath === target.previousPath);
	return file === undefined ? null : { kind: file.kind as CommitFile["kind"], path: file.path, previousPath: file.previousPath };
}
