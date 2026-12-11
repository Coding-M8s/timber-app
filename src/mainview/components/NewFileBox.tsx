import { useId, useState } from "react";
import { NEW_FILE_NAME_LABEL } from "../files-panel-format";
import { iconFor } from "../file-icons";
import type { currentAppearance } from "../theme-apply";
import { newFilePath, newFilePathProblem } from "../../shared/new-file";
import { FileIcon } from "./FileIcon";
import { treeIndent } from "./files-panel-parts";

interface NewFileBoxProps {
	/** The folder the file goes in, relative to the worktree, "" for its own. */
	folder: string;
	/** The level of the rows in that folder, 1 at the top. */
	level: number;
	appearance: ReturnType<typeof currentAppearance>;
	/** Make the file at this path; answers null once made, or why not. */
	onCreate: (path: string) => Promise<string | null>;
	onCancel: () => void;
}

/**
 * The New file box, a row of the file explorer's tree (issue 755). Enter
 * makes the file; a name with slashes makes the folders on the way too.
 * Escape, or leaving the box empty, cancels. A refused name stays typed,
 * with why under it. Its keys stay in it, so the tree's own keys do not
 * move the rows while a name is typed.
 */
export function NewFileBox({ folder, level, appearance, onCreate, onCancel }: NewFileBoxProps) {
	const [name, setName] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const problemId = useId();
	const last = name.trim().split("/").pop() ?? "";

	const submit = async (input: HTMLInputElement) => {
		const path = newFilePath(folder, name);
		// An empty name is said as one, not as an empty part after the folder.
		const refused = newFilePathProblem(name.trim() === "" ? "" : path);
		if (refused !== null) return setProblem(refused);
		setBusy(true);
		const answer = await onCreate(path);
		// Once made, the box is gone; a refusal keeps the name to fix.
		if (answer === null) return;
		setBusy(false);
		setProblem(answer);
		input.focus();
	};

	return (
		<li role="none" className="files-tree-row files-tree-new" style={{ paddingInlineStart: `${treeIndent(level)}px` }}>
			<div className="files-tree-new-line">
				<span className="files-tree-mark" aria-hidden="true" />
				<FileIcon className="files-tree-icon" icon={iconFor(last, "file", false, appearance)} />
				<input
					className="files-tree-new-name"
					type="text"
					aria-label={folder === "" ? NEW_FILE_NAME_LABEL : `${NEW_FILE_NAME_LABEL} in ${folder}`}
					aria-invalid={problem !== null}
					aria-describedby={problem !== null ? problemId : undefined}
					autoFocus
					spellCheck={false}
					autoComplete="off"
					value={name}
					readOnly={busy}
					onChange={event => {
						setName(event.target.value);
						setProblem(null);
					}}
					onKeyDown={event => {
						// The tree's keys move its rows; in the box they type.
						event.stopPropagation();
						if (event.key === "Escape") {
							event.preventDefault();
							onCancel();
						} else if (event.key === "Enter" && !busy) {
							event.preventDefault();
							void submit(event.currentTarget);
						}
					}}
					onBlur={() => {
						if (name.trim() === "" && !busy) onCancel();
					}}
				/>
			</div>
			{problem !== null && <p id={problemId} className="files-tree-new-problem" role="alert">{problem}</p>}
		</li>
	);
}
