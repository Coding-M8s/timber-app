import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import type { Theme } from "../../shared/theme";
import { TERMINAL_MINIMUM_CONTRAST } from "../../mainview/terminal-colors";
import { phoneTerminalColors } from "../appearance";

/**
 * The Terminal screen's xterm (issue 450): output only. It is drawn at the
 * pseudo terminal's own size, which the phone never changes, so its pane
 * scrolls both ways, and it follows new output while the pane is at its end.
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
}

export interface TerminalViewProps {
	theme: Theme;
	/** Called once xterm is ready, and with null when it goes. */
	onReady(drawing: TerminalDrawing | null): void;
}

/** How near the end, in pixels, the pane counts as at its end, so output keeps it there. */
const AT_END = 24;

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
			const atEnd = () => {
				const scroller = pane.current;
				return scroller === null || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < AT_END;
			};
			const toEnd = () => {
				const scroller = pane.current;
				if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
			};
			ready.current({
				// A full reset (RIS) written in the same stream, so a write still queued in xterm is drawn before it, not after.
				clear: () => shown.write("\x1bc"),
				write(data) {
					const follow = atEnd();
					shown.write(data, () => {
						if (follow) toEnd();
					});
				},
				resize: (cols, rows) => shown.resize(cols, rows),
				applicationCursor: () => shown.modes.applicationCursorKeysMode,
			});
		})();
		return () => {
			gone = true;
			ready.current(null);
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
