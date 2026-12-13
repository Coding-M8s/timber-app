import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { DiffSection, FileChangeTarget, FileDiff, FileDiffRequest } from "../shared/file-changes";
import type { PhoneEngine } from "../shared/phone/methods";
import { type FoldGap, checkText, foldGaps, opensNow, roomLeft } from "./diff-fold";

/** What a diff keeps for its unchanged lines: the file's lines once read, how many of each gap are open, and what is happening. */
interface Kept {
	/** The diff these belong to. When the diff is another, they are dropped. */
	of: object | null;
	lines: string[] | null;
	opened: Readonly<Record<number, number>>;
	/** The gap whose row was tapped while the file is being read. */
	reading: number | null;
}

const fresh = (of: object | null): Kept => ({ of, lines: null, opened: {}, reading: null });

export interface UnchangedLines extends Pick<Kept, "lines" | "opened" | "reading"> {
	/** Why the last tap opened nothing, kept until the next tap, also across the read of the diff that follows a mismatch. */
	problem: string | null;
	open: (gap: FoldGap) => void;
}

/**
 * The unchanged lines of one diff (issue 816): the file's text is read only when a gap's row is first tapped, and is
 * then kept for that diff, with how much of each gap is open. `result` is the diff's answer as the screen keeps it
 * (`steadyResult`): a diff read again with other content is another object, and what was kept is dropped. When the
 * text is not the diff's new side, or the read says no or fails, the diff stays and `problem` says why; for a text
 * that does not match, the diff is read again with `reread`.
 */
export function useUnchangedLines(options: {
	engine: PhoneEngine;
	request: Omit<FileDiffRequest, "file">;
	target: FileChangeTarget;
	/** The diff's answer, or null while there is none. */
	result: object | null;
	diff: FileDiff | null;
	reread: () => void;
}): UnchangedLines {
	const { engine, request, target, result, diff, reread } = options;
	const [state, setState] = useState<Kept>(() => fresh(result));
	const kept = state.of === result ? state : fresh(result);
	const [problem, setProblem] = useState<string | null>(null);
	const alive = useRef(true);
	const current = useRef(result);
	current.current = result;
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const section: DiffSection | null = diff !== null && diff.kind === "text" && diff.sections.length === 1 ? diff.sections[0]! : null;

	const open = useCallback((gap: FoldGap) => {
		if (kept.reading !== null || section === null || diff === null) return;
		const asked = result;
		const place = (change: (before: Kept) => Kept) => {
			if (alive.current && current.current === asked) setState(before => change(before.of === asked ? before : fresh(asked)));
		};
		const opening = (lines: string[]) => (before: Kept): Kept => {
			const target = foldGaps(section, lines.length)[gap.id];
			const count = target === null || target === undefined ? 0 : opensNow(target, before.opened[gap.id] ?? 0, roomLeft(section, before.opened));
			return { ...before, lines, reading: null, opened: { ...before.opened, [gap.id]: (before.opened[gap.id] ?? 0) + count } };
		};
		setProblem(null);
		if (kept.lines !== null) {
			place(opening(kept.lines));
			return;
		}
		place(before => ({ ...before, reading: gap.id }));
		engine.readChangedFile({ ...request, file: target }).then(answer => checkText(diff, answer), (error: unknown) => ({ problem: messageOf(error), again: false })).then(check => {
			if ("lines" in check) {
				place(opening(check.lines));
				return;
			}
			place(before => ({ ...before, reading: null }));
			if (alive.current) setProblem(check.problem);
			if (check.again && alive.current && current.current === asked) reread();
		});
	}, [engine, request, target, result, diff, section, kept, reread]);

	return { lines: kept.lines, opened: kept.opened, reading: kept.reading, problem, open };
}
