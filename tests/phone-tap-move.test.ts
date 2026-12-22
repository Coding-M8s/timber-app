import { describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { createTapMoves, showsWhatWasSent } from "../src/phone/terminal-tap-move";

/* Issue 1161: what a tap reads from a real xterm, one that is on no page. */

const RULE = "─".repeat(40);

function made(agent = false) {
	const terminal = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
	const state = { now: 10_000 };
	let later: (() => void) | null = null;
	const moves = createTapMoves({
		terminal, agent: () => agent, now: () => state.now,
		// Ten pixels a column and twenty a row.
		screen: () => ({ left: 100, top: 50, width: 400, height: 200 }),
		later(_milliseconds, run) {
			later = run;
			return () => void (later = null);
		},
	});
	return {
		terminal, moves, state,
		/** The program draws this, and is quiet after. */
		async draw(data: string) {
			await new Promise<void>(done => terminal.write(data, done));
			state.now += 1000;
			moves.heard();
			later?.();
			state.now += 1000;
		},
		tap: (col: number, row: number) => moves.aim({ x: 100 + col * 10, y: 50 + row * 20 + 10 }),
	};
}

test("what was sent shows once the program drew after it, or had long enough to", () => {
	expect(showsWhatWasSent({ sent: 1000, heard: 1050, now: 1100 })).toBe(false);
	expect(showsWhatWasSent({ sent: 1000, heard: 1050, now: 1300 })).toBe(true);
	expect(showsWhatWasSent({ sent: 1000, heard: 900, now: 2400 })).toBe(false);
	expect(showsWhatWasSent({ sent: 1000, heard: 900, now: 2500 })).toBe(true);
	expect(showsWhatWasSent({ sent: Number.NEGATIVE_INFINITY, heard: Number.NEGATIVE_INFINITY, now: 5 })).toBe(true);
});

describe("in a shell", () => {
	test("a tap in the line goes there, over a wrapped row, and not into a dimmed suggestion", async () => {
		const { draw, tap } = made();
		await draw("\x1b[?2004h$ echo hello");
		expect(tap(4, 0)).toEqual([["left", 8]]);
		await draw("\x1b[8D");
		expect(tap(9, 0)).toEqual([["right", 5]]);
		await draw("\x1b[8C\x1b[90m world\x1b[39m\x1b[6D");
		expect(tap(17, 0)).toBeNull();
		await draw(`${"a".repeat(40)}`);
		expect(tap(12, 0)).toEqual([["left", 40]]);
	});

	test("nothing goes while a command runs, on the alternate screen, or with the cursor hidden", async () => {
		const { draw, tap } = made();
		await draw("$ cat\r\nabc");
		expect(tap(1, 1)).toBeNull();
		await draw("\x1b[?2004h");
		expect(tap(1, 1)).toEqual([["left", 2]]);
		await draw("\x1b[?25l");
		expect(tap(1, 1)).toBeNull();
		await draw("\x1b[?25h");
		expect(tap(1, 1)).toEqual([["left", 2]]);
		await draw("\x1b[?1049habc");
		expect(tap(1, 1)).toBeNull();
	});

	test("nothing goes before what was typed last shows, nor up in the history", async () => {
		const { terminal, moves, state, draw, tap } = made();
		await draw(`${"old\r\n".repeat(30)}\x1b[?2004h$ echo`);
		moves.sent();
		state.now += 200;
		expect(tap(3, 9)).toBeNull();
		await draw("");
		expect(tap(3, 9)).toEqual([["left", 3]]);
		terminal.scrollLines(-5);
		expect(tap(3, 9)).toBeNull();
		expect(moves.caret()).toBeNull();
	});
});

describe("in an agent's prompt", () => {
	const PROMPT = `\x1b[?2004h\x1b[?25l${RULE}\r\n❯ first line\r\n  second\r\n${RULE}\x1b[3;9H`;

	test("a tap goes by rows and characters, and the hidden cursor still has a place for its ring", async () => {
		const { draw, tap, moves } = made(true);
		await draw(PROMPT);
		expect(tap(7, 1)).toEqual([["left", 6], ["up", 1], ["right", 5]]);
		expect(moves.caret()).toEqual({ row: 2, col: 8 });
	});

	test("on a menu nothing goes, and a cursor that is hidden has no ring", async () => {
		const { draw, tap, moves } = made(true);
		await draw(`\x1b[?2004h\x1b[?25l${RULE}\r\n  Yes\r\n❯ No\x1b[3;3H`);
		expect(tap(1, 2)).toBeNull();
		expect(moves.caret()).toBeNull();
		await draw("\x1bc");
		expect(moves.caret()).toEqual({ row: 0, col: 0 });
		moves.dispose();
	});
});
