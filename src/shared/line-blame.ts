/**
 * Who last changed one line of a file, and in which commit, for the text
 * editor's status line. Pure: the main process asks Git (see
 * src/bun/line-blame.ts), and the mock engine and the tests use these too.
 */

import type { WorktreeFileRequest } from "./worktree-files";

/** Ask who last changed one line of a file of a worktree, as the editor shows it now. */
export interface LineBlameRequest extends WorktreeFileRequest {
	/**
	 * The whole text the editor shows, unsaved edits included, with the line
	 * endings it would be saved with, so `line` is a line of this text and not
	 * of the file on disk.
	 */
	text: string;
	/** Counted from 1. */
	line: number;
}

/** The commit that last changed a line. */
export interface LineCommit {
	/** The full hash. */
	hash: string;
	author: string;
	/** When the author made the change, in milliseconds since 1970. */
	at: number;
	/** The first line of the commit's message. */
	subject: string;
}

export type LineBlameResult =
	| { outcome: "committed"; commit: LineCommit }
	/** The line is new, or differs from the last commit. */
	| { outcome: "uncommitted" }
	/** A newer request for the same file stopped this one before it answered. */
	| { outcome: "stopped" }
	/**
	 * Nothing to show: the file is untracked or not one this app may read, the
	 * line is not there, or Git failed or took too long. `message` says why,
	 * for tests; the editor shows nothing.
	 */
	| { outcome: "unknown"; message: string };

/** Git is stopped after this long, and nothing shows. */
export const LINE_BLAME_MILLISECONDS = 10_000;

/**
 * The arguments for `git blame` that find one line's last change in a text
 * given on standard input (`--contents -`). `path` goes after `--`, so it is
 * never an option. `core.fsmonitor` off, so no monitor starts, no text
 * converter run, and the answer in UTF-8 whatever the person's settings say.
 */
export function lineBlameArguments(path: string, line: number): string[] {
	return [
		"-c", "core.fsmonitor=false",
		"blame", "--porcelain", "--encoding=UTF-8", "--no-textconv", "-L", `${line},${line}`, "--contents", "-",
		"--", path,
	];
}

/**
 * Why a line cannot be asked about, or null when it can. `-L` also takes
 * patterns and function names, so only a whole number from 1 passes. A lone
 * carriage return ends a line in the editor and not in Git, so past one the
 * two count lines differently and the answer could name the wrong commit.
 */
export function lineBlameProblem(text: unknown, line: unknown): string | null {
	if (typeof line !== "number" || !Number.isSafeInteger(line) || line < 1) return "That is not a line number.";
	if (typeof text !== "string") return "That is not a text.";
	if (/\r(?!\n)/.test(text)) return "The text has a carriage return that does not end a line.";
	return null;
}

/** The line in `git blame --porcelain` output for one line, or null when it cannot be read. */
export function parseLineBlame(output: string): Extract<LineBlameResult, { outcome: "committed" | "uncommitted" }> | null {
	const lines = output.split("\n");
	const hash = /^([0-9a-f]{64}|[0-9a-f]{40}) \d+ \d+/.exec(lines[0] ?? "")?.[1];
	if (hash === undefined) return null;
	// All zeros is Git's name for what no commit holds.
	if (/^0+$/.test(hash)) return { outcome: "uncommitted" };
	const headers = new Map<string, string>();
	for (const line of lines.slice(1)) {
		// The line's own text comes last, after a tab.
		if (line.startsWith("\t")) break;
		const space = line.indexOf(" ");
		if (space > 0) headers.set(line.slice(0, space), line.slice(space + 1));
	}
	const author = headers.get("author");
	const seconds = headers.get("author-time");
	if (author === undefined || seconds === undefined || !/^-?\d+$/.test(seconds)) return null;
	return { outcome: "committed", commit: { hash, author, at: Number(seconds) * 1000, subject: headers.get("summary") ?? "" } };
}
