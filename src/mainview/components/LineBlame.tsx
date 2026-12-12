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

/**
 * Who last changed the cursor's line, or null while that is not known. An
 * answer counts only for the text, line, and commit it was asked for, so
 * moving on or typing takes it away at once, and one that comes late is
 * dropped.
 */
function useLineBlame({ fileId, doc, line, head }: Omit<LineBlameProps, "say">) {
	const store = useStore();
	const [answer, setAnswer] = useState<{ doc: Text; line: number; head: string | null; result: LineBlameResult; now: number } | null>(null);
	useEffect(() => {
		let left = false;
		const timer = setTimeout(() => {
			void store.blameLine(fileId, doc.toString(), line).then(result => {
				if (!left) setAnswer({ doc, line, head, result, now: Date.now() });
			});
		}, PAUSE_MILLISECONDS);
		return () => {
			left = true;
			clearTimeout(timer);
		};
	}, [store, fileId, doc, line, head]);
	return answer !== null && answer.doc === doc && answer.line === line && answer.head === head ? answer : null;
}

/**
 * The status line's last change to the cursor's line (issue 856): author,
 * age, subject, and short hash, with the rest in its tooltip; a click copies
 * the full hash and leaves the keyboard in the text. Its place in the status
 * line is there while it is empty too, so an answer never moves the text.
 */
export function LineBlame({ say, ...asked }: LineBlameProps) {
	const store = useStore();
	const answer = useLineBlame(asked);
	const result = answer?.result;
	if (answer === null || result?.outcome !== "committed") {
		return <span className="text-editor-blame">{result?.outcome === "uncommitted" && NOT_COMMITTED}</span>;
	}
	const { hash } = result.commit;
	const look = describeLineCommit(result.commit, answer.now);
	return (
		<span className="text-editor-blame">
			<button
				type="button"
				title={look.tooltip}
				onMouseDown={event => event.preventDefault()}
				onClick={() => void store.copyText(hash).then(() => say(`Copied ${shortCommit(hash)}`))}
			>
				<span className="text-editor-blame-summary">{look.summary}</span>
				{" "}
				<span>{look.hash}</span>
			</button>
		</span>
	);
}
