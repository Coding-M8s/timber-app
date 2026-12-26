import { type RefObject, useEffect, useRef } from "react";
import type { Terminal } from "@xterm/xterm";
import type { PhoneEngine } from "../shared/phone/methods";
import { afterTimeout } from "../shared/speech-service";

/**
 * Whether the program hides what is typed, as for a password (issue 1165), so that nothing of it is kept. The desktop
 * is asked while it is connected, and the words before the cursor say it where the desktop cannot tell.
 */

/** While output comes, the desktop is asked again this often at most. */
export const ASK_AGAIN_MS = 500;
/** And once more this long after the last output, since a program may hide its input a moment after it wrote its prompt. */
export const ASK_LAST_MS = 1000;

const SECRET = /(pass(word|phrase|code|wd)|\bpin\b|\botp\b|token|secret|credential|api key|(verification|security|one-time) code).*[:?]\s*[*•●]*\s*$/i;

/** Whether the text before the cursor asks for something that is not shown as it is typed, such as "Password for bob:". */
export const asksForSecret = (before: string): boolean => SECRET.test(before);

/** The rows of one line that are read, far more than a prompt takes. */
const MOST_ROWS = 20;

/** The text from the start of the cursor's line up to the cursor. A row filled to its end goes on in the next, also where a program such as a multiplexer wrapped it itself. */
export function textBeforeCursor({ buffer: { active }, cols }: Pick<Terminal, "buffer" | "cols">): string {
	const last = active.baseY + active.cursorY;
	let text = active.getLine(last)?.translateToString(false, 0, active.cursorX) ?? "";
	for (let row = last; row > 0 && last - row < MOST_ROWS; row -= 1) {
		const above = active.getLine(row - 1);
		const goesOn = active.getLine(row)?.isWrapped === true || (above?.getCell(cols - 1)?.getChars() ?? "").trim() !== "";
		if (above === undefined || !goesOn) break;
		text = above.translateToString(false) + text;
	}
	return text;
}

type Later = (milliseconds: number, run: () => void) => () => void;

/** Says when to ask the desktop: at most every half second while output comes, and once more after the last of it. */
export function createAskTimes(ask: () => void, after: Later): { output(): void; stop(): void } {
	let next: (() => void) | null = null;
	let last: (() => void) | null = null;
	return {
		output() {
			next ??= after(ASK_AGAIN_MS, () => {
				next = null;
				ask();
			});
			last?.();
			last = after(ASK_LAST_MS, ask);
		},
		stop() {
			next?.();
			last?.();
		},
	};
}

/** The desktop's last answer for a session, or null when it has not answered since the page last followed the session. */
export function useHiddenInput(engine: PhoneEngine, id: string, on: boolean): RefObject<boolean | null> {
	const hidden = useRef<boolean | null>(null);
	useEffect(() => {
		if (!on) return;
		hidden.current = null;
		let asked = 0;
		const ask = () => {
			const mine = asked += 1;
			// One that got no answer says nothing new: the last answer stays.
			engine.readHiddenInput(id).then(answer => {
				if (mine === asked) hidden.current = answer;
			}, () => undefined);
		};
		ask();
		const times = createAskTimes(ask, afterTimeout);
		const stop = engine.onTerminalOutput(part => {
			if (part.id === id) times.output();
		});
		return () => {
			stop();
			times.stop();
		};
	}, [engine, id, on]);
	return hidden;
}
