import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import type { Theme } from "../../shared/theme";
import { TERMINAL_MINIMUM_CONTRAST } from "../../mainview/terminal-colors";
import { phoneTerminalColors } from "../appearance";
import { watchFingers } from "../fingers";
import { fittingColumns } from "../sideways";
import { FIRST_PLACE, type Place, afterScroll, lastLinesBottom, lastLinesRow, settledTop } from "../terminal-place";

/**
 * The Terminal screen's xterm (issue 450): output only. It is drawn at the
 * pseudo terminal's own size, which the desktop answers (a phone turned
 * sideways may lend it columns, issue 862), so its pane scrolls both ways, and
 * it keeps the last lines in view while the person has not scrolled away from
 * them (see terminal-place.ts), through output, a turn, and the keyboard.
 * Nothing typed into xterm is sent: `onData` is never wired, so a snapshot
 * drawn again never answers a program's queries a second time, and every
 * byte goes through the screen's field and key row. xterm is loaded with the
 * screen, so a phone that never opens a terminal never loads it.
 */

/** What the screen draws through. */
export interface TerminalDrawing {
	clear(): void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
	/** Whether the program asked for application cursor keys, as xterm read it from the output. */
	applicationCursor(): boolean;
	/** The columns that fit the pane's width now, or null before xterm has drawn a cell (issue 862). */
	fittingColumns(): number | null;
	/** Hear when the pane's width changes. Answers how to stop hearing. */
	onPaneWidth(listener: () => void): () => void;
}

export interface TerminalViewProps {
	theme: Theme;
	/** Called once xterm is ready, and with null when it goes. */
	onReady(drawing: TerminalDrawing | null): void;
}

export function TerminalView({ theme, onReady }: TerminalViewProps) {
	const pane = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const terminal = useRef<Terminal | null>(null);
	const ready = useRef(onReady);
	ready.current = onReady;
	const colors = useRef(theme);
	colors.current = theme;

	useEffect(() => {
		let gone = false;
		let made: Terminal | null = null;
		let observer: ResizeObserver | null = null;
		void (async () => {
			const [{ Terminal: XTerm }] = await Promise.all([import("@xterm/xterm"), import("@xterm/xterm/css/xterm.css")]);
			if (gone || host.current === null) return;
			made = new XTerm({
				fontFamily: '"Geist Mono", ui-monospace, monospace',
				fontSize: 12,
				disableStdin: true,
				cursorBlink: false,
				scrollback: 10000,
				theme: phoneTerminalColors(colors.current),
				// As on the desktop: a program's color fainter than AA is drawn a shade lighter or darker.
				minimumContrastRatio: TERMINAL_MINIMUM_CONTRAST,
			});
			made.open(host.current);
			terminal.current = made;
			const shown = made;
			const scroller = pane.current;
			const hostElement = host.current;
			if (scroller === null) return;
			const widthListeners = new Set<() => void>();
			let place: Place = FIRST_PLACE;
			// Scroll events our own sets, and the browser's clamp after a size change, send arrive a frame later: not the person's.
			let quiet = 0;
			const hush = () => {
				quiet += 1;
				requestAnimationFrame(() => requestAnimationFrame(() => void (quiet -= 1)));
			};
			const rowHeight = () => hostElement.querySelector(".xterm-screen")!.getBoundingClientRect().height / shown.rows;
			const padding = (side: "Top" | "Bottom" | "Left" | "Right") => Number.parseFloat(getComputedStyle(hostElement)[`padding${side}`]) || 0;
			// Where the last lines end, in pixels from the top of the pane's content, and the padding the host keeps under them.
			const measure = () => {
				const active = shown.buffer.active;
				const texts = Array.from({ length: shown.rows }, (_, row) => active.getLine(active.baseY + row)?.translateToString(true) ?? "");
				const row = lastLinesRow(active.cursorY, texts);
				const screen = hostElement.querySelector(".xterm-screen")!.getBoundingClientRect();
				const top = screen.top - scroller.getBoundingClientRect().top + scroller.scrollTop;
				return { bottom: lastLinesBottom(top, rowHeight(), row), below: padding("Bottom") };
			};
			// Never while a finger is down: moving the pane under it would fight it.
			const settle = () => {
				if (fingers.down() || shown.rows === 0) return;
				const { bottom, below } = measure();
				const top = settledTop(place, bottom, scroller.clientHeight, below);
				if (Math.abs(top - scroller.scrollTop) < 1) return;
				hush();
				scroller.scrollTop = top;
			};
			scroller.addEventListener("scroll", () => {
				if (quiet > 0) return;
				const { bottom, below } = measure();
				place = afterScroll(scroller, bottom, below);
			});
			// New output moves only a pane that follows: one scrolled up may still be gliding, and a set would stop it.
			const follow = () => {
				if (place.following) settle();
			};
			const fingers = watchFingers(scroller, follow);
			let paneWidth = scroller.clientWidth;
			observer = new ResizeObserver(() => {
				// The clamp after a size change is not a scroll of the person's.
				hush();
				settle();
				if (scroller.clientWidth === paneWidth) return;
				paneWidth = scroller.clientWidth;
				for (const listener of widthListeners) listener();
			});
			observer.observe(scroller);
			observer.observe(hostElement);
			ready.current({
				// A full reset (RIS) written in the same stream, so a write still queued in xterm is drawn before it, not after.
				clear: () => shown.write("\x1bc"),
				write: data => shown.write(data, follow),
				resize(cols, rows) {
					shown.resize(cols, rows);
					settle();
				},
				applicationCursor: () => shown.modes.applicationCursorKeysMode,
				fittingColumns() {
					const screen = hostElement.querySelector(".xterm-screen");
					if (screen === null || shown.cols === 0) return null;
					return fittingColumns({ paneWidth: scroller.clientWidth, hostPadding: padding("Left") + padding("Right"), cellWidth: screen.getBoundingClientRect().width / shown.cols });
				},
				onPaneWidth(listener) {
					widthListeners.add(listener);
					return () => void widthListeners.delete(listener);
				},
			});
		})();
		return () => {
			gone = true;
			ready.current(null);
			observer?.disconnect();
			made?.dispose();
			terminal.current = null;
		};
	}, []);

	// xterm redraws in the new colors at once, keeping the screen and the scrollback.
	useEffect(() => {
		if (terminal.current !== null) terminal.current.options.theme = phoneTerminalColors(theme);
	}, [theme]);

	return (
		<div className="terminal-pane" ref={pane}>
			<div className="terminal-host" ref={host} />
		</div>
	);
}
