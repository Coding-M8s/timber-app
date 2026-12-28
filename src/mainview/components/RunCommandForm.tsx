import { type FormEvent, type KeyboardEvent, useId, useState } from "react";
import { typedCommandProblem } from "../../shared/terminal";
import { runCommandKey } from "./terminal-panel-parts";

interface RunCommandFormProps {
	/** The field's id, so the menu below it can give it the keyboard. */
	fieldId: string;
	/** The Run button's id, which Shift+Tab from the menu goes back to. */
	runId: string;
	/** Run the command typed, one `typedCommandProblem` takes. */
	onRun: (command: string) => void;
	/** Put the menu away and give "+" the keyboard. */
	onClose: () => void;
	/** Give the menu's first entry the keyboard. */
	onToEntries: () => void;
}

/**
 * "Run a command" at the top of the "+" menu (issue 1472): the field and Run.
 * Enter or Run starts what is typed in a new session, as the phone's start
 * sheet does. A command that cannot be typed into a shell stays in the field
 * with why under it. Its keys stay in it, so typing moves no menu entry and
 * reaches nothing behind the menu.
 */
export function RunCommandForm({ fieldId, runId, onRun, onClose, onToEntries }: RunCommandFormProps) {
	const [command, setCommand] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	const problemId = useId();

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const why = typedCommandProblem(command);
		if (why !== null) return setProblem(why);
		onRun(command);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
		event.stopPropagation();
		const action = runCommandKey(event.key, event.shiftKey, event.target instanceof HTMLInputElement);
		if (action === null) return;
		// Shift+Tab out of the field moves on from "+", so it is not prevented.
		if (action !== "leave") event.preventDefault();
		if (action === "entries") onToEntries();
		else onClose();
	};

	return (
		<form className="session-menu-command field" onSubmit={submit} onKeyDown={onKeyDown}>
			<label className="field-label" htmlFor={fieldId}>Run a command</label>
			<div className="session-menu-command-row">
				{/* No maxLength: a long paste is refused with why, never cut short and run. */}
				<input
					id={fieldId}
					className="field-input mono"
					type="text"
					aria-invalid={problem !== null}
					aria-describedby={problem === null ? undefined : problemId}
					autoCapitalize="off"
					autoCorrect="off"
					autoComplete="off"
					spellCheck={false}
					value={command}
					onChange={event => {
						setCommand(event.target.value);
						setProblem(null);
					}}
				/>
				<button type="submit" id={runId} className="button">Run</button>
			</div>
			{problem !== null && <p id={problemId} className="field-error" role="alert">{problem}</p>}
		</form>
	);
}
