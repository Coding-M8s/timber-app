import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Terminal } from "@xterm/xterm";
import { type Mirror, createMirror } from "../src/phone/mirror";

// The phone's two terminals (issue 1220), both real xterms with no page.

interface Made {
	mirror: Mirror;
	source: Terminal;
	display: Terminal;
	/** The wrapping, and the rows the pane holds. */
	wrap: { width: number | null; agent: boolean; rows: number };
	write(data: string): Promise<void>;
	refresh(): Promise<void>;
	resize(cols: number, rows: number): Promise<void>;
}

function made(cols = 80, rows = 10, width: number | null = 30): Made {
	const source = new Terminal({ cols, rows, scrollback: 200, allowProposedApi: true });
	const display = new Terminal({ cols, rows, scrollback: 2000, allowProposedApi: true });
	const wrap = { width, agent: false, rows: 0 };
	const mirror = createMirror({ source, display, width: () => wrap.width, agent: () => wrap.agent, rows: () => wrap.rows });
	return {
		mirror, source, display, wrap,
		write: data => new Promise(done => mirror.write(data, done)),
		refresh: () => new Promise(done => mirror.refresh(done)),
		resize: (c, r) => new Promise(done => mirror.resize(c, r, done)),
	};
}

/** Every line of a terminal's buffer, scrollback first, without the blank ones at the end. */
function linesOf({ buffer }: Terminal): string[] {
	const lines = Array.from({ length: buffer.active.length }, (_, row) => buffer.active.getLine(row)!.translateToString(true));
	while (lines.at(-1) === "") lines.pop();
	return lines;
}

const words = (count: number, from = 0) => Array.from({ length: count }, (_, at) => `word${from + at}`).join(" ");

/** What a mirror drawn all at once shows for the same output. */
async function drawnOnce(output: string, cols = 80, rows = 10, width = 30): Promise<string[]> {
	const fresh = made(cols, rows, width);
	await fresh.write(output);
	return linesOf(fresh.display);
}

describe("a mirror", () => {
	test("wraps a long line at the phone's width and leaves the desktop's rows as they are", async () => {
		const { write, source, display } = made();
		await write(words(20));
		expect(linesOf(source)).toHaveLength(2);
		expect(linesOf(display).length).toBeGreaterThan(4);
		expect(linesOf(display).every(line => line.length <= 30)).toBe(true);
		expect(linesOf(display).join(" ")).toBe(words(20));
		expect(source.cols).toBe(80);
		expect(display.cols).toBe(80);
	});

	test("draws each row once while it scrolls out, the same as all at once", async () => {
		const { write, display } = made();
		let output = "";
		for (let at = 0; at < 30; at += 1) {
			const part = `line ${at}: ${words(8, at * 10)}\r\n`;
			output += part;
			await write(part);
		}
		expect(linesOf(display)).toEqual(await drawnOnce(output));
		expect(linesOf(display).filter(line => line.startsWith("line 3:"))).toHaveLength(1);
	});

	test("keeps the history through repaints whose heights change", async () => {
		const { write, display } = made();
		let output = "";
		const say = async (part: string) => {
			output += part;
			await write(part);
		};
		for (let at = 0; at < 20; at += 1) await say(`row ${at}\r\n`);
		for (let at = 0; at < 40; at += 1) {
			// A status line at the bottom that grows and shrinks, drawn over itself.
			await say(`\r\x1b[2K${words(1 + (at * 7) % 13)}`);
			await say("\r\x1b[1A\x1b[0J");
			await say(`\r\nstep ${at}\r\n`);
		}
		expect(linesOf(display)).toEqual(await drawnOnce(output));
	});

	test("keeps the scrollback behind a full screen whose rows change height", async () => {
		const { write, display } = made();
		for (let at = 0; at < 30; at += 1) await write(`row ${at}\r\n`);
		const before = linesOf(display);
		await write("\x1b[?1049h\x1b[H");
		expect(display.buffer.active.type).toBe("alternate");
		await write(words(40));
		await write("\x1b[H\x1b[2Jshort");
		await write("\x1b[?1049l");
		expect(display.buffer.active.type).toBe("normal");
		expect(linesOf(display)).toEqual(before);
	});

	test("wraps a full screen only for an agent", async () => {
		const { write, refresh, display, wrap } = made();
		await write(`\x1b[?1049h\x1b[H${words(10)}`);
		expect(linesOf(display)).toEqual([words(10)]);
		wrap.agent = true;
		await refresh();
		expect(linesOf(display).length).toBeGreaterThan(1);
	});

	test("draws all again when the width, the desktop's size, or a reset changes it", async () => {
		const { write, refresh, resize, display, wrap, mirror } = made();
		await write(`${words(20)}\r\n`);
		wrap.width = 50;
		await refresh();
		expect(linesOf(display)).toEqual(await drawnOnce(`${words(20)}\r\n`, 80, 10, 50));
		wrap.width = null;
		await refresh();
		expect(linesOf(display)[0]).toBe(words(20).slice(0, 80).trimEnd());
		await resize(40, 10);
		expect(display.cols).toBe(40);
		mirror.clear();
		await write("fresh");
		expect(linesOf(display)).toEqual(["fresh"]);
	});

	test("draws a reset only with what is written after it", async () => {
		const { write, display, source, mirror } = made();
		await write("\x1b[?2004hbefore");
		mirror.clear();
		await new Promise<void>(done => source.write("", done));
		await new Promise<void>(done => display.write("", done));
		// No blank in between, which would also hold up the parsing of the modes that follow.
		expect(linesOf(display)).toEqual(["before"]);
		await write("\x1b[?2004hafter");
		expect([linesOf(display), source.modes.bracketedPasteMode]).toEqual([["after"], true]);
	});

	test("draws all again when the scrollback is cleared, or output passes what the source keeps", async () => {
		const { write, display, mirror } = made();
		for (let at = 0; at < 30; at += 1) await write(`old ${at}\r\n`);
		await write("\x1b[3J\x1b[H\x1b[2Jnew\r\n");
		expect(linesOf(display)).toEqual(["new"]);
		await write(Array.from({ length: 500 }, (_, at) => `row ${at}`).join("\r\n"));
		expect(linesOf(display).at(-1)).toBe("row 499");
		expect(linesOf(display)).not.toContain("new");
		expect(linesOf(display)).not.toContain("row 50");
		expect(new Set(linesOf(display)).size).toBe(linesOf(display).length);
		expect(mirror.text({ row: 0, col: 0 }, { row: 0, col: 79 })).toBe(linesOf(display)[0]!);
	});

	test("still copies lines the source has dropped", async () => {
		const { write, display, mirror } = made();
		for (let at = 0; at < 300; at += 1) await write(`row ${at}\r\n`);
		expect(linesOf(display)[20]).toBe("row 20");
		expect(mirror.text({ row: 20, col: 0 }, { row: 20, col: 79 })).toBe("row 20");
	});

	test("waits for the end of a synchronized frame", async () => {
		const { write, source, display, mirror } = made();
		await write("before");
		await new Promise<void>(done => source.write("\x1b[?2026h\r\x1b[2Khalf", done));
		let drawn = false;
		mirror.write("", () => void (drawn = true));
		await new Promise<void>(done => source.write("", done));
		expect(drawn).toBe(false);
		expect(linesOf(display)).toEqual(["before"]);
		await write(" whole\x1b[?2026l");
		expect(linesOf(display)).toEqual(["half whole"]);
	});

	test("maps cells both ways, and copies the desktop's text with no break of its own", async () => {
		const { write, source, display, mirror } = made();
		const text = words(12);
		await write(text);
		expect(display.buffer.active.getLine(1)!.translateToString(true).startsWith("word")).toBe(true);
		const under = mirror.toSource({ row: 1, col: 0 })!;
		expect(source.buffer.active.getLine(under.row)!.translateToString(false, under.col, under.col + 4)).toBe("word");
		expect(mirror.toDisplay(under)).toEqual({ row: 1, col: 0 });
		const last = linesOf(display).length - 1;
		expect(mirror.text({ row: 0, col: 0 }, { row: last, col: linesOf(display)[last]!.length - 1 })).toBe(text);
	});

	test("selects a word broken over two lines whole", async () => {
		const { write, mirror } = made();
		await write("x".repeat(70));
		const word = mirror.word({ row: 1, col: 2 })!;
		expect(word.start).toEqual({ row: 0, col: 0 });
		expect(mirror.text(word.start, word.end)).toBe("x".repeat(70));
	});

	test("carries a link a program marked onto every line it wraps over", async () => {
		const { write, display } = made();
		await write(`see \x1b]8;;https://example.com/a\x1b\\${words(9)}\x1b]8;;\x1b\\ end`);
		const cell = (row: number, col: number) => display.buffer.active.getLine(row)!.getCell(col)! as unknown as { extended: { urlId: number } };
		const links = (display as unknown as { _core: { _oscLinkService: { getLinkData(id: number): { uri: string } | undefined } } })._core._oscLinkService;
		expect(links.getLinkData(cell(0, 5).extended.urlId)?.uri).toBe("https://example.com/a");
		expect(links.getLinkData(cell(1, 0).extended.urlId)?.uri).toBe("https://example.com/a");
		expect(cell(1, 0).extended.urlId).toBe(cell(0, 5).extended.urlId);
	});

	test("says how many columns are in use: the width when all is prose, more for a table", async () => {
		const { write, mirror } = made();
		await write(words(20));
		expect(mirror.columns()).toBeLessThanOrEqual(30);
		await write(`\r\n│ ${"cell ".repeat(10)}│`);
		// The cursor, one past the table, counts too.
		expect(mirror.columns()).toBe(54);
	});

	test("keeps the history right below an address wider than the desktop", async () => {
		const address = `https://example.com/${"x".repeat(120)}`;
		const after = Array.from({ length: 30 }, (_, at) => `a${at}`);
		const { write, display, mirror } = made();
		await write(`${address}\r\n`);
		for (const line of after) await write(`${line}\r\n`);
		expect(linesOf(display)).toEqual(await drawnOnce(`${address}\r\n${after.join("\r\n")}\r\n`));
		expect(linesOf(display).filter(line => line.startsWith("https://"))).toHaveLength(1);
		const row = linesOf(display).indexOf("a7");
		const under = mirror.toSource({ row, col: 0 })!;
		expect(mirror.toDisplay(under)).toEqual({ row, col: 0 });
		expect(mirror.text({ row, col: 0 }, { row, col: 1 })).toBe("a7");
	});

	test("copies no more than is highlighted past the end of a broken line", async () => {
		const { write, mirror } = made();
		await write("alpha beta gamma delta epsilonlonglong zeta");
		expect(mirror.text({ row: 0, col: 0 }, { row: 0, col: 60 })).toBe("alpha beta gamma delta");
	});

	test("places the cursor on a blank row, not under the rows after it", async () => {
		const { write, display } = made();
		await write("one\r\ntwo\r\n");
		expect([display.buffer.active.cursorY, display.buffer.active.cursorX]).toEqual([2, 0]);
		await write("\x1b[6;5H");
		expect([display.buffer.active.cursorY, display.buffer.active.cursorX]).toEqual([5, 4]);
	});

	test("keeps the line a person reads back at while a full screen comes and goes", async () => {
		const { write, display } = made();
		await write(Array.from({ length: 60 }, (_, at) => `line-${at}`).join("\r\n"));
		display.scrollToLine(20);
		await write("\x1b[?1049h\x1b[2J\x1b[Hfull screen");
		await write("\x1b[?1049l");
		expect(display.buffer.active.getLine(display.buffer.active.viewportY)!.translateToString(true)).toBe("line-20");
	});

	test("places the cursor where its cell is drawn, and hides it with the program", async () => {
		const { write, display, mirror } = made();
		await write(words(12));
		const last = linesOf(display).length - 1;
		expect(display.buffer.active.cursorY).toBe(last);
		expect(display.buffer.active.cursorX).toBe(linesOf(display)[last]!.length);
		expect(mirror.cursorShown()).toBe(true);
		await write("\x1b[?25l");
		expect(mirror.cursorShown()).toBe(false);
	});
});

/** The rows on the display's screen, as the page shows them. */
const onPage = ({ buffer, rows }: Terminal) => Array.from({ length: rows }, (_, row) => buffer.active.getLine(buffer.active.viewportY + row)!.translateToString(true));
const rows = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => `row ${from + at}`);
/** Ten rows of the program's, after `count` lines. */
async function filling(count: number, holds: number) {
	const parts = made();
	parts.wrap.rows = holds;
	await parts.write(rows(1, count).join("\r\n"));
	return parts;
}

describe("a mirror in a pane that holds more rows than the program (issue 1191)", () => {
	test("shows the history above the program's screen, and maps those cells", async () => {
		const { display, mirror, source } = await filling(40, 25);
		expect(onPage(display)).toEqual(rows(16, 40));
		expect([display.buffer.active.cursorY, display.buffer.active.cursorX]).toEqual([24, 6]);
		expect(linesOf(display)).toEqual(rows(1, 40));
		const under = mirror.toSource({ row: 20, col: 0 })!;
		expect(under.row).toBeLessThan(source.buffer.active.baseY);
		expect(mirror.toDisplay(under)).toEqual({ row: 20, col: 0 });
		expect(mirror.text({ row: 20, col: 0 }, { row: 20, col: 5 })).toBe("row 21");
	});

	test("shows all there is where the history is short, and no blank row under the cursor", async () => {
		const { display } = await filling(12, 25);
		expect(onPage(display)).toEqual(rows(1, 12));
		const short = await filling(3, 25);
		expect(onPage(short.display)).toEqual(rows(1, 3));
	});

	test("keeps a blank row under the cursor that has a color, and the rows down to a cursor under the text", async () => {
		const { write, display } = made();
		await write("one\r\n\r\n\r\n\x1b[41m   \x1b[0m\x1b[1;4H");
		expect(display.rows).toBe(4);
		await write("\x1b[2J\x1b[Hone\x1b[6;1H");
		expect([display.rows, display.buffer.active.cursorY]).toEqual([6, 5]);
	});

	test("grows and shrinks with the pane, the history kept", async () => {
		const { display, wrap, refresh, write } = await filling(40, 25);
		for (const holds of [5, 30, 0, 18]) {
			wrap.rows = holds;
			await refresh();
			expect(onPage(display)).toEqual(rows(40 - Math.max(holds, 10) + 1, 40));
			expect(linesOf(display)).toEqual(rows(1, 40));
		}
		await write("\r\nrow 41");
		expect(onPage(display)).toEqual(rows(24, 41));
	});

	test("resizes nothing while output scrolls on", async () => {
		const { display, write } = await filling(40, 25);
		let resized = 0;
		display.onResize(() => void (resized += 1));
		for (let at = 41; at <= 60; at += 1) await write(`\r\nrow ${at}`);
		expect(onPage(display)).toEqual(rows(36, 60));
		expect(resized).toBe(0);
	});

	test("draws the changed screen at its own rows where the display's count stays", async () => {
		const { display, write } = await filling(40, 25);
		// The screen loses its last three rows, and three more of the history come down.
		await write("\x1b[8;1H\x1b[J\x1b[7;1Hrow 37");
		expect(onPage(display)).toEqual(rows(13, 37));
		await write("\x1b[7;1Hchanged");
		expect(onPage(display)).toEqual([...rows(13, 36), "changed"]);
	});

	test("gives a full screen no history, and has it again after", async () => {
		const { display, write } = await filling(40, 25);
		await write("\x1b[?1049h\x1b[Hfull screen");
		expect([display.buffer.active.type, display.rows, onPage(display)[0]]).toEqual(["alternate", 2, "full screen"]);
		await write("\x1b[?1049l");
		expect(onPage(display)).toEqual(rows(16, 40));
	});

	test("leaves a person reading back where they are, and follows again once the newest line shows", async () => {
		const { display, wrap, refresh, write } = await filling(40, 12);
		display.scrollLines(-10);
		const top = () => onPage(display)[0];
		expect(top()).toBe("row 19");
		wrap.rows = 14;
		await refresh();
		expect(top()).toBe("row 19");
		// So tall that the line read at has to move down, with the newest in view.
		wrap.rows = 25;
		await refresh();
		expect(onPage(display)).toEqual(rows(16, 40));
		await write("\r\nrow 41");
		expect(onPage(display)).toEqual(rows(17, 41));
	});

	test("keeps cells aligned once the display's scrollback is full", async () => {
		const source = new Terminal({ cols: 80, rows: 10, scrollback: 200, allowProposedApi: true });
		const display = new Terminal({ cols: 80, rows: 10, scrollback: 50, allowProposedApi: true });
		let holds = 25;
		const mirror = createMirror({ source, display, width: () => 30, agent: () => false, rows: () => holds });
		for (let at = 1; at <= 150; at += 1) await new Promise<void>(done => mirror.write(`row ${at}\r\n`, done));
		for (const next of [8, 30]) {
			holds = next;
			await new Promise<void>(done => mirror.refresh(done));
			const row = linesOf(display).indexOf("row 145");
			expect(mirror.text({ row, col: 0 }, { row, col: 6 })).toBe("row 145");
			expect(mirror.toDisplay(mirror.toSource({ row, col: 0 })!)).toEqual({ row, col: 0 });
		}
	});
});

/* Screens recorded from the agents (see tests/fixtures/agent-questions), drawn as an upright phone would. */
describe("recorded agent screens at 50 columns", () => {
	const recorded = async (name: string) => {
		const shot = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/agent-questions", name), "utf8")) as { cols: number; screen: string[] };
		const { write, display, wrap } = made(shot.cols, shot.screen.length, 50);
		wrap.agent = true;
		await write(shot.screen.map(line => line.trimEnd()).join("\r\n"));
		return linesOf(display);
	};

	test("Codex's question and Claude Code's permission fit the width, with a choice's later lines under its text", async () => {
		for (const name of ["codex-permission.json", "codex-question.json", "claude-permission.json"]) {
			const lines = await recorded(name);
			// Box characters and rules included: nothing is left off to the side.
			expect([name, lines.filter(line => line.length > 50)]).toEqual([name, []]);
		}
		const codex = await recorded("codex-permission.json");
		const choice = codex.findIndex(line => line.startsWith("  2. Yes, and don't ask again"));
		expect(codex.slice(choice, choice + 2)).toEqual(["  2. Yes, and don't ask again for commands that", "     start with `touch` (p)"]);
	});
});
