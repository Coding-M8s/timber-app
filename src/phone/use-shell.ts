import { useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import { type SessionStart, startSession } from "./action-plan";

/**
 * Opens a shell, a saved agent (issue 813), a saved multiplexer, or a typed command (issue 950) in a worktree (issue
 * 455): whether one is being opened, which a second press waits for, and why none opened. A session that opened is
 * handed to `onSession`. `start` starts any of them; `open`, a shell, takes no argument, so it may be passed straight
 * to a click, as the Rebase conflict's "Open a shell" does.
 */
export function useShell(engine: PhoneEngine, repository: string, worktree: string, onSession: (session: TerminalSession) => void) {
	const [opening, setOpening] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const busy = useRef(false);
	const start = async (what: SessionStart) => {
		if (busy.current) return;
		busy.current = true;
		setOpening(true);
		setProblem(null);
		const started = await startSession(engine, repository, worktree, what);
		busy.current = false;
		setOpening(false);
		if ("session" in started) onSession(started.session);
		else setProblem(started.problem);
	};
	return { opening, problem, open: () => void start({ kind: "shell" }), start: (what: SessionStart) => void start(what) };
}
