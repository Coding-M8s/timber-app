import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { relative, sep } from "node:path";
import { messageOf } from "../shared/error-message";
import { LINE_BLAME_MILLISECONDS, type LineBlameRequest, type LineBlameResult, lineBlameArguments, lineBlameProblem, parseLineBlame } from "../shared/line-blame";
import { textToSaveProblem } from "../shared/worktree-files";
import type { FindRepository, LaunchFinders } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";
import { BOM, locate, startsWithBom } from "./worktree-files";

const NOT_ASKED = "Git was not asked about the line.";
/** One line's headers and its text. A longer line is cut, which the parser does not mind. */
const ANSWER_BYTES = 64 * 1024;

export interface LineBlameDependencies {
	/** The repository in the app's list. With `known` and `fresh`, the last listing is enough, as for search in files: this runs after every pause of the cursor. */
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
	/** Tests may pass a shorter limit. */
	timeoutMs?: number;
}

/** The text editor's blame in the main process. */
export interface LineBlame {
	/** Who last changed a line. Stops the request still running for the same file, which answers `stopped`. */
	read(request: LineBlameRequest): Promise<LineBlameResult>;
}

const unknown = (message: string): LineBlameResult => ({ outcome: "unknown", message });

/** Whether the file on disk starts with a byte order mark, which the window never sees. Opened without blocking, as a read is, in case the file turned into a pipe since it was looked at. */
async function hasBom(real: string): Promise<boolean> {
	const handle = await open(real, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
	try {
		if (!(await handle.stat()).isFile()) return false;
		const { buffer, bytesRead } = await handle.read(new Uint8Array(BOM.length), 0, BOM.length, 0);
		return startsWithBom(buffer.subarray(0, bytesRead));
	} finally {
		await handle.close();
	}
}

/** What a run of `git blame` that nothing stopped came to. */
function answerOf(run: ReadGitRun): LineBlameResult {
	if (!run.started) return unknown(`Could not run Git: ${messageOf(run.error)}`);
	if (run.timedOut) return unknown("Git took too long.");
	if (run.exitCode !== 0 && !run.truncated) return unknown(run.stderr.trim() || "Git failed.");
	return parseLineBlame(run.stdout) ?? unknown("Git's answer could not be read.");
}

/**
 * Who last changed one line of a file, from `git blame` on the text the
 * editor shows, given on standard input.
 *
 * - The file goes through every check of a read (`locate`): a plain file
 *   inside a listed worktree, links included. Git is asked about the file a
 *   link leads to, as that is the text the editor shows.
 * - The text gets back the byte order mark that reading dropped, or the
 *   first line would look changed.
 * - Read-only: Git runs as an executable with an argument array, without
 *   optional locks, and nothing is written.
 * - Every refusal and failure is `unknown`, which shows as nothing. The text
 *   is never logged.
 */
export function createLineBlame({ findRepository, git = "git", timeoutMs = LINE_BLAME_MILLISECONDS }: LineBlameDependencies): LineBlame {
	// By file, so two editors side by side never stop each other's.
	const running = new Map<string, AbortController>();

	async function ask(request: LineBlameRequest, signal: AbortSignal): Promise<LineBlameResult> {
		const { text, line } = request;
		const problem = lineBlameProblem(text, line) ?? textToSaveProblem(text);
		if (problem !== null) return unknown(`${problem} ${NOT_ASKED}`);
		const located = await locate(findRepository, request, NOT_ASKED);
		if (!located.ok) return unknown(located.refusal.message);
		const input = await hasBom(located.real) ? `﻿${text}` : text;
		if (signal.aborted) return { outcome: "stopped" };
		const run = await readGit(lineBlameArguments(relative(located.root, located.real).split(sep).join("/"), line), {
			git, cwd: located.root, timeoutMs, limitBytes: ANSWER_BYTES, stderrBytes: 2000, input, signal,
		});
		return signal.aborted ? { outcome: "stopped" } : answerOf(run);
	}

	return {
		async read(request) {
			const key = JSON.stringify([request.worktree, request.path]);
			running.get(key)?.abort();
			const mine = new AbortController();
			running.set(key, mine);
			try {
				return await ask(request, mine.signal);
			} catch (error) {
				return unknown(messageOf(error));
			} finally {
				if (running.get(key) === mine) running.delete(key);
			}
		},
	};
}
