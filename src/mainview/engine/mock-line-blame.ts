import { type LineBlameRequest, type LineBlameResult, type LineCommit, lineBlameProblem } from "../../shared/line-blame";
import { type WorktreeFileResult, textLines } from "../../shared/worktree-files";

/**
 * Who last changed a line, acted out over the pretend disk (issue 856). A
 * file's text when it is first asked about, or first saved over, stands for
 * the last commit. Its lines take turns at three commits.
 */

const DAY = 24 * 60 * 60 * 1000;

/** The pretend commits: line 1 is the first one's, line 2 the second one's, and so on, around. */
export const MOCK_LINE_COMMITS: readonly (Omit<LineCommit, "at"> & { daysAgo: number })[] = [
	{ hash: "1cfe712a9b3c4d5e6f708192a3b4c5d6e7f80912", author: "Rafal", daysAgo: 22, subject: "List worktrees from timber ls --json" },
	{ hash: "8d20b4e7c6a5948372615f4e3d2c1b0a99887766", author: "Ada Example", daysAgo: 3, subject: "Read the config once" },
	{ hash: "f3a91c05d7e2b4687a9c0e1f2d3b4a5968778695", author: "Grace Example", daysAgo: 400, subject: "Start the project, with a subject long enough that a narrow status line has to cut it short before the hash" },
];

/** The line of `before` that line `line` of `after` still is, or null when it is new or changed: one run of lines may differ, as after an edit. */
export function lineBefore(before: readonly string[], after: readonly string[], line: number): number | null {
	const most = Math.min(before.length, after.length);
	let start = 0;
	while (start < most && before[start] === after[start]) start++;
	if (line <= start) return line;
	let end = 0;
	while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	return line > after.length - end ? line - after.length + before.length : null;
}

export interface MockLineBlameControls {
	/** Hold back the answer to each later request for this line until `releaseLineBlame`. It comes all the same, as one already on its way would. */
	holdLineBlame(line: number): void;
	/** Let the answers held for this line come, and stop holding them. */
	releaseLineBlame(line: number): void;
	/** The requests so far, oldest first. */
	lineBlames(): LineBlameRequest[];
}

export function createMockLineBlame() {
	const committed = new Map<string, string>();
	const held = new Map<number, PromiseWithResolvers<void>>();
	const asked: LineBlameRequest[] = [];

	/** The file's text as committed: `now` when this is the first time it is heard of. */
	const committedText = (worktree: string, path: string, now: string): string => {
		const key = `${worktree}\0${path}`;
		const text = committed.get(key) ?? now;
		committed.set(key, text);
		return text;
	};

	const controls: MockLineBlameControls = {
		holdLineBlame(line) {
			if (!held.has(line)) held.set(line, Promise.withResolvers<void>());
		},
		releaseLineBlame(line) {
			held.get(line)?.resolve();
			held.delete(line);
		},
		lineBlames: () => structuredClone(asked),
	};

	return {
		controls,
		/** A file is about to be saved over: what it held before its first save stays what the last commit holds. */
		saving(worktree: string, path: string, before: WorktreeFileResult) {
			if (before.outcome === "read" && before.content.kind === "text") committedText(worktree, path, before.content.text);
		},
		/** Answer a request. `onDisk` is the file's text, or null when it is not one Git tracks or the app may read. */
		async blame(request: LineBlameRequest, onDisk: string | null): Promise<LineBlameResult> {
			asked.push(structuredClone(request));
			const { worktree, path, text, line } = request;
			const problem = lineBlameProblem(text, line);
			await held.get(line)?.promise;
			if (problem !== null || onDisk === null) return { outcome: "unknown", message: problem ?? `fatal: no such path '${path}' in HEAD` };
			const after = textLines(text);
			if (line > after.length) return { outcome: "unknown", message: `fatal: file ${path} has only ${after.length} lines` };
			const origin = lineBefore(textLines(committedText(worktree, path, onDisk)), after, line);
			if (origin === null) return { outcome: "uncommitted" };
			const { daysAgo, ...commit } = MOCK_LINE_COMMITS[(origin - 1) % MOCK_LINE_COMMITS.length]!;
			return { outcome: "committed", commit: { ...commit, at: Date.now() - daysAgo * DAY } };
		},
	};
}
