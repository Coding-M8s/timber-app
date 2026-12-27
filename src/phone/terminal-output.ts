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

/** The screen's output, which the Terminal screen can also hold back. */
export interface HeldOutput extends TypedOutput {
	/**
	 * Keep what is sent from now on until the answer is run: it then goes in order, or not at all. For the keyboard
	 * that opens before a question's field does (issue 1209), where a typed digit would answer.
	 */
	hold(): (send: boolean) => void;
}

export function createTerminalOutput(write: (bytes: string) => void, pause: number = PROMPT_ENTER_MILLISECONDS): HeldOutput {
	let pending: string | null = null;
	/** What waits for a field to open, or null while nothing is held. */
	let held: (() => void)[] | null = null;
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
	const output: HeldOutput = {
		soon(bytes) {
			if (held !== null) return void held.push(() => output.soon(bytes));
			flush();
			pending = bytes;
			timer = setTimeout(flush, pause);
		},
		send(bytes) {
			// Stop goes at once, and drops what waited.
			if (bytes === INTERRUPT) {
				held = null;
				cancel();
			} else if (held !== null) return void held.push(() => output.send(bytes));
			else flush();
			write(bytes);
		},
		flush,
		cancel() {
			held = null;
			return cancel();
		},
		waits: () => pending !== null,
		hold() {
			const mine = held ??= [];
			return send => {
				if (held !== mine) return;
				held = null;
				if (send) for (const one of mine) one();
			};
		},
	};
	return output;
}
