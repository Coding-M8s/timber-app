import { PROMPT_ENTER_MILLISECONDS } from "../shared/agent-prompt";
import { INTERRUPT } from "./terminal-keys";

/**
 * What the Terminal screen writes to the session (issue 865): everything the phone types goes through one of these,
 * so the carriage return that follows an agent's pasted text can go out a moment later (see `enterWrites`) without
 * ever being passed by something typed after it.
 */
export interface TypedOutput {
	/** Send what Enter sends: the first write at once, a second after the pause. Any pending one goes out first. */
	submit(writes: readonly string[]): void;
	/** Send bytes after the pause, as `submit` sends its second write: a Return right after a letter, which an agent would read as one paste with it. */
	soon(bytes: string): void;
	/** Send bytes now. A pending late write goes out first so the order holds; Ctrl-C drops it instead, as Stop does. */
	send(bytes: string): void;
	/** Drop a pending late write: the screen went, the session changed, or the input turned off. Answers whether there was one. */
	cancel(): boolean;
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
	const soon = (bytes: string) => {
		flush();
		pending = bytes;
		timer = setTimeout(flush, pause);
	};
	return {
		submit([first, late]) {
			flush();
			if (first === undefined) return;
			write(first);
			if (late !== undefined) soon(late);
		},
		soon,
		send(bytes) {
			if (bytes === INTERRUPT) cancel();
			else flush();
			write(bytes);
		},
		cancel,
	};
}
