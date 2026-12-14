import { useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import { openShell } from "./action-plan";

/**
 * Opens a shell in a worktree (issue 455): whether one is being opened, which a second press waits for, and why none
 * opened. A shell that opened is handed to `onSession`.
 */
export function useShell(engine: PhoneEngine, repository: string, worktree: string, onSession: (session: TerminalSession) => void) {
	const [opening, setOpening] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const busy = useRef(false);
	const open = async () => {
		if (busy.current) return;
		busy.current = true;
		setOpening(true);
		setProblem(null);
		const opened = await openShell(engine, repository, worktree);
		busy.current = false;
		setOpening(false);
		if (opened.outcome === "opened") onSession(opened.session);
		else setProblem(`No shell opened: ${opened.message}`);
	};
	return { opening, problem, open: () => void open() };
}
