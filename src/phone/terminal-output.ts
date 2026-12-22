import { PROMPT_ENTER_MILLISECONDS } from "../shared/agent-prompt";
import { INTERRUPT } from "./terminal-keys";

/**
 * What the Terminal screen writes to the session (issue 865): everything the phone types goes through one of these,
 * so the carriage return that follows an agent's text can go out a moment later without ever being passed by something typed after it.
 */
export interface TypedOutput {
	/** Send bytes after the pause: a Return right after a letter, which an agent would read as one paste with it. Any pending ones go out first. */
	soon(bytes: string): void;
	/** Send bytes now. A pending late write goes out first so the order holds; Ctrl-C drops it instead, as Stop does. */
	send(bytes: string): void;
	/** Send a pending late write now, before something that must come after it. */
	flush(): void;
	/** Drop a pending late write: the screen went, the session changed, or the input turned off. Answers whether there was one. */
	cancel(): boolean;
	/** Whether a late write still waits. */
	waits(): boolean;
}

export function createTerminalOutput(write: (bytes: string) => void, pause: number = PROMPT_ENTER_MILLISECONDS): TypedOutput {
	let pending: string | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const cancel = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
		const had = pending !== null;
		pending = null;
		return had;
	};
	const flush = () => {
		const late = pending;
		cancel();
		if (late !== null) write(late);
	};
	return {
		soon(bytes) {
			flush();
			pending = bytes;
			timer = setTimeout(flush, pause);
		},
		send(bytes) {
			if (bytes === INTERRUPT) cancel();
			else flush();
			write(bytes);
		},
		flush,
		cancel,
		waits: () => pending !== null,
	};
}
