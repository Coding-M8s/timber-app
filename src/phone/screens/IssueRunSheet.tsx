import { useState } from "react";
import { ActionSheet } from "./ActionSheet";

export interface IssueRunSheetProps {
	name: string;
	title: string;
	command: string;
	/** Make the change. Answers why it was not made, or null. */
	onRun: () => Promise<string | null>;
	/** It runs, so the sheet must stay. */
	onRunning: (running: boolean) => void;
	onClose: () => void;
}

/** The second step of Move to and Assign to: the command of what was chosen, and Run. It closes once it worked, and says why when it did not. */
export function IssueRunSheet({ name, title, command, onRun, onRunning, onClose }: IssueRunSheetProps) {
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const run = async () => {
		setProblem(null);
		setRunning(true);
		onRunning(true);
		try {
			const failed = await onRun();
			if (failed === null) onClose();
			else setProblem(failed);
		} finally {
			onRunning(false);
			setRunning(false);
		}
	};
	return (
		<ActionSheet
			name={name} title={title} notes={[]} command={command} blocker={null} running={running}
			outcome={problem === null ? null : { tone: "failed", title: null, text: problem, files: [], link: null, shell: false }}
			onRun={() => void run()} onCancel={onClose}
		/>
	);
}
