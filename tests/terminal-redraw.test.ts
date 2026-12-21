import { describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { PaletteEntry } from "../src/mainview/palette";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { createAppStore } from "../src/mainview/store/store";
import { onRedrawRequest, redrawTerminal } from "../src/mainview/terminal-redraw";
import type { TerminalSession } from "../src/shared/terminal";
import { REDRAW_LIMIT_MILLISECONDS, REDRAW_WAIT_MILLISECONDS, UNSEEN_MILLISECONDS, createPaneSizes, drawsWholeScreen, redrawsAfter } from "../src/shared/terminal-redraw";

/**
 * Making a full-screen program draw its whole screen again when its
 * terminal shows (issue 709): which parts lead to it, and the size change the
 * program sees.
 */

type Program = Pick<TerminalSession, "kind" | "state" | "endedAgent" | "typed">;
const running = { kind: "running" } as const;
const shell: Program = { kind: "terminal", state: running };
const agent: Program = { kind: "agent", state: running };
const typedClaude: Program = { kind: "terminal", state: running, typed: { program: "claude", executable: "claude" } };
const agentNowShell: Program = { kind: "agent", state: running, endedAgent: { name: "Claude Code", agent: "Claude Code", program: null, resumable: null, conversation: null, command: "claude", exitCode: 0, signal: null } };
const exitedAgent: Program = { kind: "agent", state: { kind: "exited", exitCode: 0, signal: null } };

describe("which parts make the program draw its whole screen again", () => {
	const afresh = (data: string) => ({ data, reset: true });

	test("text read afresh of an agent, or of an agent typed into a Terminal chip, does", () => {
		expect(redrawsAfter(afresh("\x1b[2K> working"), agent)).toBe(true);
		expect(redrawsAfter(afresh("\x1b[2K> working"), typedClaude)).toBe(true);
	});

	test("text read afresh on the alternate screen does, whatever runs", () => {
		expect(redrawsAfter(afresh("$ vim\x1b[?1049hvim screen"), shell)).toBe(true);
		expect(redrawsAfter(afresh("\x1b[?1049hhtop"), undefined)).toBe(true);
	});

	test("a shell at its prompt does not, nor an agent that went on as a shell", () => {
		expect(redrawsAfter(afresh("$ ls\r\nREADME.md\r\n$ "), shell)).toBe(false);
		expect(redrawsAfter(afresh("$ vim\x1b[?1049hvim\x1b[?1049l$ "), shell)).toBe(false);
		expect(redrawsAfter(afresh("Claude Code exited with code 0.\r\n$ "), agentNowShell)).toBe(false);
	});

	test("an ended session does not, nor one not known unless on the alternate screen", () => {
		expect(redrawsAfter(afresh("> done"), exitedAgent)).toBe(false);
		expect(redrawsAfter(afresh("\x1b[?1049hvim"), exitedAgent)).toBe(false);
		expect(redrawsAfter(afresh("> done"), undefined)).toBe(false);
	});

	test("text drawn as printed does not, nor an empty first read", () => {
		expect(redrawsAfter({ data: "\x1b[2K> working", reset: false }, agent)).toBe(false);
		expect(redrawsAfter({ data: "\x1b[?1049hvim", reset: false }, shell)).toBe(false);
		expect(redrawsAfter(afresh(""), agent)).toBe(false);
	});
});

/** Claude Code in full screen draws its screen again, as it does once it saw its size change. */
const REPAINT = "\x1b[2J\x1b[H> whole";

/** Pane sizes over a clock of the test's own: `pass` moves it and runs what falls due. */
function panes({ rows = 24, wholeScreen = true } = {}) {
	const sent: string[] = [];
	let own = { cols: 80, rows };
	let time = 0;
	let waits: { due: number; run: () => void }[] = [];
	const sizes = createPaneSizes({
		size: () => own,
		resize: (cols, rows) => sent.push(`${cols}x${rows}`),
		wholeScreen: () => wholeScreen,
		later: (milliseconds, run) => {
			const wait = { due: time + milliseconds, run };
			waits.push(wait);
			return () => void (waits = waits.filter(other => other !== wait));
		},
		now: () => time,
	});
	const pass = (milliseconds: number) => {
		const end = time + milliseconds;
		for (let next = waits.find(wait => wait.due <= end); next; next = waits.find(wait => wait.due <= end)) {
			time = next.due;
			waits = waits.filter(other => other !== next);
			next.run();
		}
		time = end;
	};
	const resizeTo = (rows: number, cols = 80) => {
		own = { cols, rows };
		sizes.fitted();
	};
	/** The first fit, long ago, and the program drew for it. */
	const settled = () => {
		sizes.fitted();
		sizes.heard(REPAINT);
		pass(10_000);
		sent.length = 0;
	};
	return { sent, sizes, pass, resizeTo, settled };
}

describe("the size change", () => {
	test("the program sees one row fewer, and its size back only after a wait", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		sizes.heard(REPAINT);
		pass(REDRAW_WAIT_MILLISECONDS - 1);
		expect(sent).toEqual(["80x23"]);
		expect(sizes.holding()).toBe(true);
		pass(1);
		expect(sizes.holding()).toBe(false);
		expect(sent).toEqual(["80x23", "80x24"]);
	});

	test("the size that comes back is the terminal's then, after a fit meanwhile", () => {
		const { sent, sizes, pass, resizeTo, settled } = panes();
		settled();
		sizes.nudge();
		sizes.heard(REPAINT);
		resizeTo(30, 100);
		pass(REDRAW_WAIT_MILLISECONDS);
		expect(sent).toEqual(["80x23", "100x30"]);
	});

	test("a fit meanwhile to the very size the program was told leads to another change, since xterm may have lost rows", () => {
		const { sent, sizes, pass, resizeTo, settled } = panes();
		settled();
		sizes.nudge();
		sizes.heard(REPAINT);
		resizeTo(23);
		pass(REDRAW_WAIT_MILLISECONDS);
		sizes.heard(REPAINT);
		pass(REDRAW_WAIT_MILLISECONDS);
		expect(sent).toEqual(["80x23", "80x22", "80x23"]);
	});

	test("a second nudge while one is under way does nothing, and one after it does", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		sizes.nudge();
		sizes.heard(REPAINT);
		expect(sent).toEqual(["80x23"]);
		pass(REDRAW_WAIT_MILLISECONDS);
		sizes.nudge();
		expect(sent).toEqual(["80x23", "80x24", "80x23"]);
	});

	test("a terminal one row high grows by one instead", () => {
		const { sent, sizes, pass, settled } = panes({ rows: 1 });
		settled();
		sizes.nudge();
		sizes.heard(REPAINT);
		pass(REDRAW_WAIT_MILLISECONDS);
		expect(sent).toEqual(["80x2", "80x1"]);
	});

	test("a session that is gone gets no size back", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		sizes.dispose();
		pass(10_000);
		expect(sent).toEqual(["80x23"]);
	});

	test("a busy program gets its size back only once it drew its screen again (issue 900)", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		pass(REDRAW_WAIT_MILLISECONDS);
		// Claude Code's small changes start at the top left, and erase nothing.
		sizes.heard("\x1b[H\r\x1b[30C\x1b[32B8");
		expect(sent).toEqual(["80x23"]);
		// The erase comes cut between two parts.
		sizes.heard("\x1b[2");
		sizes.heard("J\x1b[H> whole");
		expect(sent).toEqual(["80x23", "80x24"]);
		pass(10_000);
		sizes.heard(REPAINT);
		expect(sent).toHaveLength(2);
	});

	test("outside full screen, Claude Code draws again row by row from the top, which counts too", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		pass(REDRAW_WAIT_MILLISECONDS);
		// One of its small changes, which may erase a row of its own.
		sizes.heard("\x1b[14D\x1b[6B\r\x1b[2K");
		expect(sent).toHaveLength(1);
		sizes.heard("\x1b[14D\x1b[6B\x1b[H\x1b[2");
		sizes.heard("K\x1b[1B\x1b[2K");
		expect(sent).toEqual(["80x23", "80x24"]);
	});

	test("a program that never draws gets its size back after the limit", () => {
		const { sent, sizes, pass, settled } = panes();
		settled();
		sizes.nudge();
		pass(REDRAW_LIMIT_MILLISECONDS - 1);
		expect(sent).toEqual(["80x23"]);
		pass(1);
		expect(sent).toEqual(["80x23", "80x24"]);
	});
});

describe("a pane that shrinks and grows back (issue 900)", () => {
	const text = (terminal: Terminal) => Array.from({ length: terminal.rows }, (_, row) => terminal.buffer.active.getLine(terminal.buffer.active.baseY + row)?.translateToString(true) ?? "");
	const write = (terminal: Terminal, data: string) => new Promise<void>(resolve => terminal.write(data, resolve));
	test("xterm loses the rows below the cursor, and a program that draws only its changes leaves them blank", async () => {
		const terminal = new Terminal({ cols: 40, rows: 8, allowProposedApi: true });
		// The conversation, the prompt with the cursor in it, and a status line below, as Claude Code draws them.
		await write(terminal, "\x1b[?1049h\x1b[2J\x1b[Hconversation\x1b[5;1H> so zsh works\x1b[7;1Hcontext 12 percent\x1b[8;1HPR 325\x1b[5;15H");
		terminal.resize(40, 5);
		terminal.resize(40, 8);
		await write(terminal, "\x1b[7;10H3\x1b[5;15H");
		expect(text(terminal)).toEqual(["conversation", "", "", "", "> so zsh works", "", "         3", ""]);
		terminal.dispose();
	});

	test("a program that drew for the smaller size is told the old one at once", () => {
		const { sent, sizes, pass, resizeTo, settled } = panes();
		settled();
		resizeTo(23);
		sizes.heard(REPAINT);
		pass(50);
		resizeTo(24);
		expect(sent).toEqual(["80x23", "80x24"]);
	});

	test("one that did not is told the old size only once it drew, or after the limit", () => {
		const { sent, sizes, pass, resizeTo, settled } = panes();
		settled();
		resizeTo(20);
		pass(50);
		resizeTo(24);
		pass(REDRAW_LIMIT_MILLISECONDS - 1);
		expect(sent).toEqual(["80x20"]);
		sizes.heard(REPAINT);
		expect(sent).toEqual(["80x20", "80x24"]);
		pass(10_000);
		resizeTo(20);
		pass(50);
		resizeTo(24);
		pass(REDRAW_LIMIT_MILLISECONDS);
		expect(sent.slice(2)).toEqual(["80x20", "80x24"]);
	});

	test("so is one whose pane took several sizes on its way back", () => {
		const { sent, sizes, resizeTo, settled } = panes();
		settled();
		resizeTo(20);
		resizeTo(22);
		resizeTo(24);
		expect(sent).toEqual(["80x20", "80x22"]);
		sizes.heard(REPAINT);
		expect(sent).toEqual(["80x20", "80x22", "80x24"]);
	});

	test("one that shows no sign is told at once when the smaller size was sent long before", () => {
		const { sent, pass, resizeTo, settled } = panes();
		settled();
		resizeTo(20);
		pass(UNSEEN_MILLISECONDS);
		resizeTo(24);
		expect(sent).toEqual(["80x20", "80x24"]);
	});

	test("a shell is told each size at once, and the same size only once", () => {
		const { sent, resizeTo, settled } = panes({ wholeScreen: false });
		settled();
		resizeTo(20);
		resizeTo(20);
		resizeTo(24);
		expect(sent).toEqual(["80x20", "80x24"]);
	});

	test("only a full-screen program draws again: an agent, or whatever is on the alternate screen, never a shell or an ended session", () => {
		expect(drawsWholeScreen(false, agent)).toBe(true);
		expect(drawsWholeScreen(false, typedClaude)).toBe(true);
		expect(drawsWholeScreen(true, shell)).toBe(true);
		expect(drawsWholeScreen(false, shell)).toBe(false);
		expect(drawsWholeScreen(false, agentNowShell)).toBe(false);
		expect(drawsWholeScreen(true, exitedAgent)).toBe(false);
	});
});

describe("Redraw terminal", () => {
	test("reaches the session's drawn terminal while it has one", () => {
		const asked: string[] = [];
		const stop = onRedrawRequest("s1", () => asked.push("s1"));
		redrawTerminal("s1");
		redrawTerminal("s2");
		stop();
		redrawTerminal("s1");
		expect(asked).toEqual(["s1"]);
	});

	test("the palette's entry redraws the session, closes the palette, and writes nothing to it", async () => {
		const engine = createMockEngine();
		const written: string[] = [];
		const store = createAppStore({ ...engine, writeTerminal: (_id, data) => void written.push(data) });
		store.start();
		await Bun.sleep(0);
		store.openDialog({ kind: "palette" });
		const asked: string[] = [];
		const stop = onRedrawRequest("s1", () => asked.push("s1"));
		const entry = { disabledReason: null, action: { kind: "redraw-terminal", session: "s1", worktree: "w" } } as unknown as PaletteEntry;
		runPaletteEntry(store, entry, () => ({ cols: 80, rows: 24 }));
		stop();
		expect(asked).toEqual(["s1"]);
		expect(store.getState().dialog).toBeNull();
		expect(written).toEqual([]);
	});
});
