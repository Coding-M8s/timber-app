import { SearchAddon } from "@xterm/addon-search";
import type { IDisposable, Terminal } from "@xterm/xterm";
import { formatColor, over, parseColor, withAlpha } from "../shared/color";
import { type TerminalColors, terminalColors, watchTerminalColors } from "./terminal-colors";
import { MAX_MATCHES } from "./text-editor-format";

/**
 * The search of one drawn terminal, from when its find bar opens until it
 * closes (issue 1126), on xterm's search addon. It searches the screen
 * shown: the scrollback and the screen, or, on the alternate screen, only
 * the rows shown. Closed, nothing of it is left on the terminal.
 */

/** What the bar shows of a search. */
export interface TerminalFound {
	/** How many matches, at most `MAX_MATCHES`. */
	count: number;
	/** The index of the match stepped to, from the top, or -1 when it is none of those counted. */
	current: number;
	/** The program draws on the alternate screen, so only the rows shown are searched. */
	alternate: boolean;
}

export interface TerminalFindOptions {
	onFound(found: TerminalFound): void;
	/** The bar, which lies over the terminal's first rows. */
	bar(): Element | null;
}

export interface TerminalFind {
	/** Mark every match, and go to the one nearest the current one, or the last printed. */
	search(query: string, caseSensitive: boolean): void;
	step(backwards: boolean): void;
	/** Give the terminal the keyboard. */
	focusTerminal(): void;
	close(): void;
}

const NONE = { count: 0, current: -1 };

/** The least time between two searches of output still coming. */
const REFRESH_MILLISECONDS = 250;
/** Output is searched again only after this many times as long as the last search took, so a long scrollback stays quick to draw. */
const REFRESH_SHARE = 10;

/** The color of a match, and of the one stepped to: the theme's yellow, laid over the terminal's background, since xterm wants them opaque. */
export function findColors(colors: Pick<TerminalColors, "yellow" | "background">): { match: string; current: string } {
	const mix = (alpha: number) => {
		const [top, below] = [parseColor(withAlpha(colors.yellow, alpha)), parseColor(colors.background)];
		return top === undefined || below === undefined ? colors.yellow : formatColor(over(top, { ...below, a: 1 }));
	};
	return { match: mix(0.3), current: mix(0.75) };
}

/** How many rows to scroll back so that a match on `row` of the screen is not under a bar over the first `covered` rows. */
export function rowsUnderBar(row: number, covered: number): number {
	return row >= 0 && row < covered ? covered - row : 0;
}

/** How many of the terminal's first rows the bar lies over. */
function coveredRows(terminal: Terminal, bar: Element | null): number {
	const screen = terminal.element?.querySelector(".xterm-screen")?.getBoundingClientRect();
	if (bar === null || screen === undefined || screen.height === 0) return 0;
	return Math.max(0, Math.ceil((bar.getBoundingClientRect().bottom - screen.top) / (screen.height / terminal.rows)));
}

export function createTerminalFind(terminal: Terminal, { onFound, bar }: TerminalFindOptions): TerminalFind {
	const addon = new SearchAddon({ highlightLimit: MAX_MATCHES });
	terminal.loadAddon(addon);
	let query = "";
	let caseSensitive = false;
	let found = NONE;
	let took = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const isAlternate = () => terminal.buffer.active.type === "alternate";
	const tell = () => onFound({ ...found, alternate: isAlternate() });
	const searchOptions = () => {
		const { match, current } = findColors(terminalColors());
		return { caseSensitive, decorations: { matchBackground: match, activeMatchBackground: current, matchOverviewRuler: match, activeMatchColorOverviewRuler: current } };
	};
	// The match stepped to is xterm's selection, which it draws over every mark, in this color while the keyboard is in the bar.
	const paint = () => {
		terminal.options.theme = { ...terminalColors(), selectionInactiveBackground: findColors(terminalColors()).current };
	};
	const reveal = () => {
		const at = terminal.getSelectionPosition();
		if (at === undefined) return;
		const back = rowsUnderBar(at.start.y - terminal.buffer.active.viewportY, coveredRows(terminal, bar()));
		if (back > 0) terminal.scrollLines(-back);
	};
	/** The match stepped to is not left selected, or Ctrl+C could copy it instead of stopping the program. What the person selected stays. */
	const unselect = () => {
		if (query !== "" && terminal.getSelection().toLowerCase() === query.toLowerCase()) terminal.clearSelection();
	};
	/** Search afresh. The addon does not notice that only the case or the colors changed, so its last search is forgotten first. */
	const mark = () => {
		const started = performance.now();
		addon.clearDecorations();
		if (query === "") {
			found = NONE;
			return tell();
		}
		// Backwards, so that with nothing selected the match printed last is the first one shown.
		addon.findPrevious(query, searchOptions());
		took = performance.now() - started;
	};
	/** Search again without moving what is on screen. */
	const refresh = () => {
		clearTimeout(timer);
		timer = undefined;
		if (query === "") return;
		const top = terminal.buffer.active.viewportY;
		mark();
		if (terminal.buffer.active.viewportY !== top) terminal.scrollToLine(top);
	};

	const heard: IDisposable[] = [
		addon.onDidChangeResults(({ resultIndex, resultCount }) => {
			found = { count: resultCount, current: resultIndex };
			tell();
		}),
		// The addon waits for output to pause, which a program that keeps drawing, as a spinner does, never lets it.
		terminal.onWriteParsed(() => {
			timer ??= setTimeout(refresh, Math.max(REFRESH_MILLISECONDS, took * REFRESH_SHARE));
		}),
		// The marks are at rows of the screen left. The other one is drawn after this, and searched then.
		terminal.buffer.onBufferChange(() => {
			addon.clearDecorations();
			found = NONE;
			tell();
		}),
	];
	const stopColors = watchTerminalColors(() => {
		paint();
		refresh();
	});
	paint();
	tell();

	return {
		search(next, matchCase) {
			if (next === "") unselect();
			query = next;
			caseSensitive = matchCase;
			mark();
			reveal();
		},
		step(backwards) {
			if (query === "") return;
			if (backwards) addon.findPrevious(query, searchOptions());
			else addon.findNext(query, searchOptions());
			reveal();
		},
		focusTerminal: () => terminal.focus(),
		close() {
			clearTimeout(timer);
			stopColors();
			for (const listener of heard) listener.dispose();
			addon.dispose();
			unselect();
			terminal.options.theme = { ...terminalColors() };
		},
	};
}
