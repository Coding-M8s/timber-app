import { afterEach, describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { defaultPreferences } from "../src/shared/preferences";
import { pathsOnRow } from "../src/mainview/terminal-paths";
import { bufferRow } from "../src/mainview/terminal-view";
import { followTerminalWidths } from "../src/mainview/terminal-widths";
import type { AppStore } from "../src/mainview/store/store";

/**
 * The cells emoji take in a terminal (issue 1124), with "Count emoji as
 * agents do" on and off. `program` is what Bun's `stringWidth` answers, which
 * agents built on Bun count by.
 */

const TABLE: readonly { text: string; off: number; program: number }[] = [
	{ text: "\u26a0\ufe0f", off: 1, program: 2 },
	{ text: "\u2764\ufe0f", off: 1, program: 2 },
	{ text: "\u{1f44d}\u{1f3fd}", off: 4, program: 2 },
	{ text: "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}", off: 6, program: 2 },
	{ text: "\u{1f3f3}\ufe0f\u200d\u{1f308}", off: 3, program: 2 },
	{ text: "\u{1fae9}", off: 1, program: 2 },
	// These agree either way.
	{ text: "\u2705", off: 2, program: 2 },
	{ text: "\u{1f1fa}\u{1f1f8}", off: 2, program: 2 },
	{ text: "\u4e2d", off: 2, program: 2 },
	{ text: "\u26a0", off: 1, program: 1 },
	// Thai with the vowel AM twice, and Lao with its own, which the addon alone counts short.
	{ text: "\u0e19\u0e49\u0e33\u0e04\u0e33", off: 4, program: 4 },
	{ text: "\u0e81\u0eb3", off: 2, program: 2 },
	{ text: "e\u0301", off: 1, program: 1 },
	{ text: "\u2502", off: 1, program: 1 },
];

const open: Terminal[] = [];
afterEach(() => {
	for (const terminal of open.splice(0)) terminal.dispose();
});

/** A terminal that follows the setting, which `turn` changes as a save does. */
function followed(on: boolean) {
	let preferences = { ...defaultPreferences(), terminalGraphemes: on };
	const listeners = new Set<() => void>();
	const store = {
		getState: () => ({ preferences }),
		subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)),
	} as unknown as Pick<AppStore, "getState" | "subscribe">;
	const terminal = new Terminal({ cols: 80, rows: 5, allowProposedApi: true });
	open.push(terminal);
	let changes = 0;
	const stop = followTerminalWidths(store, terminal, () => void (changes += 1));
	const save = (change: Partial<typeof preferences>) => {
		preferences = { ...preferences, ...change };
		for (const listener of listeners) listener();
	};
	const write = (text: string) => new Promise<void>(done => terminal.write(text, done));
	/** The cells `text` takes, written in these parts at the start of a cleared line. */
	const width = async (...parts: string[]) => {
		await write("\r\x1b[2K");
		for (const part of parts) await write(part);
		return terminal.buffer.active.cursorX;
	};
	return { terminal, write, width, save, stop, changes: () => changes };
}

describe("the cells emoji take in a terminal", () => {
	test("on, each takes what the program counts, also when its parts come one by one", async () => {
		const { width } = followed(true);
		for (const { text, program } of TABLE) {
			expect({ text, bun: Bun.stringWidth(text) }).toEqual({ text, bun: program });
			expect({ text, cells: await width(text) }).toEqual({ text, cells: program });
			expect({ text, cells: await width(...text) }).toEqual({ text, cells: program });
		}
	});

	test("off, each takes what it did before", async () => {
		const { width } = followed(false);
		for (const { text, off } of TABLE) expect({ text, cells: await width(text) }).toEqual({ text, cells: off });
	});

	test("on, an emoji newer than the addon's table takes a skin tone and joins as an older one does", async () => {
		const { width } = followed(true);
		// Two hands of different skin tones joined, Unicode 14, and one from each version since.
		expect(await width("\u{1faf1}\u{1f3fb}\u200d\u{1faf2}\u{1f3ff}")).toBe(2);
		for (const text of ["\u{1fae0}", "\u{1fae8}", "\u{1fadf}", "\u{1faea}", "\u{1f6d8}"]) expect({ text, cells: await width(text) }).toEqual({ text, cells: 2 });
	});

	test("a change counts for what is printed from then on, is told once, and is not followed after the end", async () => {
		const { terminal, width, write, save, stop, changes } = followed(false);
		await write("\u26a0\ufe0f|\r\n");
		save({ terminalGraphemes: true });
		expect(await width("\u26a0\ufe0f")).toBe(2);
		expect(terminal.buffer.active.getLine(0)!.getCell(1)!.getChars()).toBe("|");
		save({ copyOnSelect: false });
		expect(changes()).toBe(1);
		save({ terminalGraphemes: false });
		expect(await width("\u26a0\ufe0f")).toBe(1);
		expect(changes()).toBe(2);
		stop();
		save({ terminalGraphemes: true });
		expect(await width("\u26a0\ufe0f")).toBe(1);
	});

	test("on, a file path after a joined emoji is linked where it is drawn", async () => {
		const { terminal, write } = followed(true);
		await write("\u{1f468}\u200d\u{1f469}\u200d\u{1f467} docs/plan.md");
		const [path] = pathsOnRow(index => bufferRow(terminal.buffer.active, index), 0);
		expect(path).toMatchObject({ found: { path: "docs/plan.md" }, start: { x: 4, y: 1 }, end: { x: 15, y: 1 } });
	});
});
