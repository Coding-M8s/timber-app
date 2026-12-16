import { useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import { startSession } from "./action-plan";

/**
 * Opens a shell, or a saved agent (issue 813), in a worktree (issue 455): whether one is being opened, which a second
 * press of either waits for, and why none opened. A session that opened is handed to `onSession`. `open` takes no
 * argument, so it may be passed straight to a click.
 */
export function useShell(engine: PhoneEngine, repository: string, worktree: string, onSession: (session: TerminalSession) => void) {
	const [opening, setOpening] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const busy = useRef(false);
	const start = async (agent: string | null) => {
		if (busy.current) return;
		busy.current = true;
		setOpening(true);
		setProblem(null);
		const started = await startSession(engine, repository, worktree, agent);
		busy.current = false;
		setOpening(false);
		if ("session" in started) onSession(started.session);
		else setProblem(started.problem);
	};
	return { opening, problem, open: () => void start(null), openAgent: (name: string) => void start(name) };
}
