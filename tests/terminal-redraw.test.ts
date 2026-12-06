import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { PaletteEntry } from "../src/mainview/palette";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { createAppStore } from "../src/mainview/store/store";
import { redrawsAfter } from "../src/mainview/terminal-format";
import { REDRAW_WAIT_MILLISECONDS, createRedrawNudge, onRedrawRequest, redrawTerminal } from "../src/mainview/terminal-redraw";
import type { TerminalSession } from "../src/shared/terminal";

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

describe("the size change", () => {
	function setUp(size = { cols: 80, rows: 24 }) {
		const sent: string[] = [];
		const waits: { milliseconds: number; run: () => void; cancelled: boolean }[] = [];
		const nudge = createRedrawNudge({
			size: () => size,
			resize: (cols, rows) => sent.push(`${cols}x${rows}`),
			later: (milliseconds, run) => {
				const wait = { milliseconds, run, cancelled: false };
				waits.push(wait);
				return () => void (wait.cancelled = true);
			},
		});
		const pass = () => {
			const wait = waits.shift()!;
			if (!wait.cancelled) wait.run();
		};
		return { sent, waits, nudge, pass, size };
	}

	test("the program sees one row fewer, and its size back only after a wait", () => {
		const { sent, waits, nudge, pass } = setUp();
		nudge.nudge();
		expect(sent).toEqual(["80x23"]);
		expect(waits.map(wait => wait.milliseconds)).toEqual([REDRAW_WAIT_MILLISECONDS]);
		expect(REDRAW_WAIT_MILLISECONDS).toBeGreaterThan(0);
		pass();
		expect(sent).toEqual(["80x23", "80x24"]);
	});

	test("the size that comes back is the terminal's then, after a fit meanwhile", () => {
		const { sent, nudge, pass, size } = setUp();
		nudge.nudge();
		size.cols = 100;
		size.rows = 30;
		pass();
		expect(sent).toEqual(["80x23", "100x30"]);
	});

	test("a second nudge while one is under way does nothing, and one after it does", () => {
		const { sent, nudge, pass } = setUp();
		nudge.nudge();
		nudge.nudge();
		expect(sent).toEqual(["80x23"]);
		pass();
		nudge.nudge();
		expect(sent).toEqual(["80x23", "80x24", "80x23"]);
	});

	test("a terminal one row high grows by one instead", () => {
		const { sent, nudge, pass } = setUp({ cols: 80, rows: 1 });
		nudge.nudge();
		pass();
		expect(sent).toEqual(["80x2", "80x1"]);
	});

	test("a session that is gone gets no size back", () => {
		const { sent, nudge, pass } = setUp();
		nudge.nudge();
		nudge.dispose();
		pass();
		expect(sent).toEqual(["80x23"]);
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
