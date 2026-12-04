/**
 * The terminal modes a program turns on or off with `CSI ? <n> h` and
 * `CSI ? <n> l` that change how its screen is drawn or what the terminal
 * sends it. Modes in one group are one setting: the three alternate screen
 * modes, put back with 1047, which switches the screen without moving the
 * cursor or clearing; and the three mouse tracking modes, of which turning
 * any off turns tracking off, as in xterm. Only the cursor starts on.
 */
const GROUPS: { modes: readonly string[]; as?: string; startsOn?: boolean }[] = [
	{ modes: ["1"] },
	{ modes: ["25"], startsOn: true },
	{ modes: ["47", "1047", "1049"], as: "1047" },
	{ modes: ["1000", "1002", "1003"] },
	{ modes: ["1004"] },
	{ modes: ["1006"] },
	{ modes: ["2004"] },
];

/** `CSI ? <n;n...> h|l`, and a full reset (`ESC c`). */
const SEQUENCE = /\x1b\[\?([\d;]*)([hl])|\x1bc/g;
/** The start of such a sequence cut at the end of a text, kept for the next. */
const CUT = /\x1b(\[(\?[\d;]*)?)?$/;

/**
 * The terminal modes left on or off by text a session printed, read in
 * order, part by part (a sequence cut between two parts is read whole).
 * Pure, so it is tested without a window.
 */
export interface ModeTracker {
	read(text: string): void;
	/**
	 * The sequences that set each mode that differs from how a terminal
	 * starts, or "" when none does, followed by the start of a sequence cut at
	 * the end of what was read, so text that goes on from there completes it.
	 */
	restore(): string;
}

export function createModeTracker(): ModeTracker {
	// For each group: the mode turned on, or null for off. A group not here is as a terminal starts.
	const state = new Map<number, string | null>();
	let carry = "";
	const set = (mode: string, on: boolean) => {
		const group = GROUPS.findIndex(entry => entry.modes.includes(mode));
		if (group >= 0) state.set(group, on ? mode : null);
	};
	return {
		read(text) {
			const all = carry + text;
			const cut = CUT.exec(all);
			carry = cut ? cut[0] : "";
			const whole = cut ? all.slice(0, cut.index) : all;
			for (const match of whole.matchAll(SEQUENCE)) {
				if (match[0] === "\x1bc") state.clear();
				else for (const mode of match[1]!.split(";")) set(mode, match[2] === "h");
			}
		},
		restore() {
			const sequences = GROUPS.map((entry, group) => {
				const first = entry.modes[0]!;
				const mode = state.has(group) ? state.get(group)! : (entry.startsOn ? first : null);
				if (entry.startsOn) return mode === null ? `\x1b[?${first}l` : "";
				return mode === null ? "" : `\x1b[?${entry.as ?? mode}h`;
			});
			return sequences.join("") + carry;
		},
	};
}
