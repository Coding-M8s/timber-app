import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { type QuestionScreen, screenRows } from "../shared/agent-question";
import { SCROLLBACK_LIMIT } from "../shared/terminal";
import { terminalFontStack } from "../shared/terminal-appearance";
import type { AppStore } from "./store/store";
import { TERMINAL_MINIMUM_CONTRAST, terminalColors, watchTerminalColors } from "./terminal-colors";
import { createShownDraws } from "./terminal-feed";
import { terminalAppearance, watchTerminalAppearance } from "./terminal-look";
import { createDrawWriter } from "./terminal-replies";
import { terminalFontReady } from "./terminal-view";
import { followTerminalWidths } from "./terminal-widths";

/**
 * A read-only copy of one session's screen, for the tile of an arena's
 * dashboard (issue 782) or of the Orchestration board (issue 1090), which
 * also reads the agent's question from it (issue 1228). It has its own xterm,
 * apart from the session's terminal, and:
 *
 * - takes no input and answers no question a program asks its terminal:
 *   nothing it writes reaches the session, since it has no `onData`, and
 *   every part is drawn muted besides;
 * - is drawn at the size of the session's pseudo terminal, as the engine
 *   reads it, and never fitted to its place, since fitting would resize the
 *   session; `scale` shrinks it to the tile's width instead;
 * - draws with elements, not WebGL, so it takes none of the window's few
 *   WebGL contexts;
 * - draws only while `show` says it is on screen, as the session's own
 *   terminal does (`createShownDraws`), and always acknowledges what it is
 *   given, so the engine never waits on it.
 */
export interface TerminalPreview extends QuestionScreen {
	/** Whether the tile is on screen. */
	show(shown: boolean): void;
	/** The rows it draws, and the row its cursor is on, counted from 0 at the top of the screen. */
	rows(): { rows: number; cursor: number };
	/** The number of the last part drawn on it, or null before the first. A part kept while off screen is not drawn yet. */
	seq(): number | null;
	dispose(): void;
}

export function createTerminalPreview(store: AppStore, id: string, host: HTMLElement, onLayout: () => void): TerminalPreview {
	const appearance = terminalAppearance();
	const terminal = new Terminal({
		cols: 80,
		rows: 24,
		scrollback: 0,
		disableStdin: true,
		cursorBlink: false,
		cursorInactiveStyle: "none",
		allowProposedApi: true,
		fontFamily: terminalFontStack(appearance.fontFamily),
		fontSize: appearance.fontSize,
		theme: { ...terminalColors() },
		minimumContrastRatio: TERMINAL_MINIMUM_CONTRAST,
	});
	const stopWidths = followTerminalWidths(store, terminal);
	let disposed = false;
	let opened = false;
	let wanted = false;
	const stopColors = watchTerminalColors(colors => {
		terminal.options.theme = { ...colors };
	});
	const stopAppearance = watchTerminalAppearance(next => {
		Object.assign(terminal.options, { fontFamily: terminalFontStack(next.fontFamily), fontSize: next.fontSize });
		onLayout();
	});
	const writer = createDrawWriter(terminal);
	let drawn: number | null = null;
	/** Parts given to xterm and not parsed yet. */
	let writing = 0;
	const listeners = new Set<() => void>();
	const tell = () => {
		for (const listener of listeners) listener();
	};
	// What was drawn can move the cursor, which the tile keeps in sight.
	terminal.onWriteParsed(() => onLayout());
	const draws = createShownDraws({
		watch: draw => store.watchTerminal(id, draw, next => {
			terminal.resize(next.cols, next.rows);
			onLayout();
			tell();
		}),
		// Every part is drawn muted: a preview never answers on the session's input.
		write(draw, _replay, done) {
			// Before the write, which may clear the screen at once.
			writing += 1;
			writer.write(draw, true, () => {
				writing -= 1;
				drawn = draw.seq;
				done();
				tell();
			});
		},
		limit: SCROLLBACK_LIMIT,
	});
	// xterm measures its font when it opens, so it opens once the font is there.
	void terminalFontReady(appearance).then(() => {
		if (disposed) return;
		terminal.open(host);
		opened = true;
		// Its screen now has a size on the page to shrink to the tile.
		onLayout();
		if (wanted) draws.show(tell);
	});
	return {
		show(shown) {
			wanted = shown;
			if (!opened) return;
			// Told once it is on screen again, also when nothing was printed meanwhile.
			if (shown) draws.show(tell);
			else draws.hide();
		},
		screen: () => !opened || !wanted || writing > 0 ? null : screenRows(terminal),
		seq: () => drawn,
		onDrawn(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		rows: () => ({ rows: terminal.rows, cursor: terminal.buffer.active.cursorY }),
		dispose() {
			disposed = true;
			listeners.clear();
			draws.stop();
			writer.dispose();
			stopColors();
			stopAppearance();
			stopWidths();
			terminal.dispose();
		},
	};
}
