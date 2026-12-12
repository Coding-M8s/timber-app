import type { Text } from "@codemirror/state";
import { useEffect, useState } from "react";
import { shortCommit } from "../../shared/file-changes";
import type { LineBlameResult } from "../../shared/line-blame";
import { NOT_COMMITTED, describeLineCommit } from "../line-blame-format";
import { useStore } from "../store/react";

/** After this long without typing or moving to another line, Git is asked. */
const PAUSE_MILLISECONDS = 200;

interface LineBlameProps {
	/** The file tab's id, which names the file in the store. */
	fileId: string;
	/** The text the editor shows. */
	doc: Text;
	/** The cursor's line, from 1. */
	line: number;
	/** The commit the worktree is at, so a commit, a pull, or a rebase asks again. */
	head: string | null;
	/** Show a short message in the status line. */
	say: (message: string) => void;
}

/** What the status line asks about: an answer counts only for exactly this. */
export type LineAsked = Pick<LineBlameProps, "doc" | "line" | "head">;

/** An answer, with what it was asked for and when it came. */
export interface LineAnswer extends LineAsked {
	result: LineBlameResult;
	now: number;
}

/**
 * The answer to show: only while the text, the line, and the commit are still
 * those it was asked for, so moving on or typing takes it away at once.
 */
export function answerFor(answer: LineAnswer | null, { doc, line, head }: LineAsked): LineAnswer | null {
	return answer !== null && answer.doc === doc && answer.line === line && answer.head === head ? answer : null;
}

/** Ask after a pause, and give `answered` the result. The function given back stops the pause, and drops an answer that comes after it. */
export function askAfterPause(ask: () => Promise<LineBlameResult>, answered: (result: LineBlameResult) => void, milliseconds = PAUSE_MILLISECONDS): () => void {
	let left = false;
	const timer = setTimeout(() => {
		void ask().then(result => {
			if (!left) answered(result);
		});
	}, milliseconds);
	return () => {
		left = true;
		clearTimeout(timer);
	};
}

/** The status line's place for an answer, which is there while it is empty too, so an answer never moves the text. */
export function LineBlameView({ answer, onCopy }: { answer: Pick<LineAnswer, "result" | "now"> | null; onCopy: (hash: string) => void }) {
	const result = answer?.result;
	if (answer === null || result?.outcome !== "committed") {
		return <span className="text-editor-blame">{result?.outcome === "uncommitted" && NOT_COMMITTED}</span>;
	}
	const look = describeLineCommit(result.commit, answer.now);
	return (
		<span className="text-editor-blame">
			<button type="button" title={look.tooltip} onMouseDown={event => event.preventDefault()} onClick={() => onCopy(result.commit.hash)}>
				<span className="text-editor-blame-summary">{look.summary}</span>
				{" "}
				<span>{look.hash}</span>
			</button>
		</span>
	);
}

/**
 * The status line's last change to the cursor's line (issue 856): author,
 * age, subject, and short hash, with the rest in its tooltip; a click copies
 * the full hash and leaves the keyboard in the text.
 */
export function LineBlame({ fileId, doc, line, head, say }: LineBlameProps) {
	const store = useStore();
	const [answer, setAnswer] = useState<LineAnswer | null>(null);
	useEffect(() => askAfterPause(
		() => store.blameLine(fileId, doc.toString(), line),
		result => setAnswer({ doc, line, head, result, now: Date.now() }),
	), [store, fileId, doc, line, head]);
	const copy = (hash: string) => void store.copyText(hash).then(() => say(`Copied ${shortCommit(hash)}`));
	return <LineBlameView answer={answerFor(answer, { doc, line, head })} onCopy={copy} />;
}
