import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import type { Theme } from "../../shared/theme";
import { TERMINAL_MINIMUM_CONTRAST } from "../../mainview/terminal-colors";
import { phoneTerminalColors } from "../appearance";
import { watchFingers } from "../fingers";
import { fittingColumns } from "../sideways";
import { createHold } from "../terminal-hold";
import { GLIDE_MS, type TappedLink } from "../terminal-select";
import { type TerminalSelection, watchSelecting } from "../terminal-selecting";
import { FIRST_PLACE, type Place, afterScroll, lastLinesBottom, lastLinesRow, mayMovePane, settledTop } from "../terminal-place";
import { createTextSizing, type TextSizing } from "../terminal-sizing";
import { DEFAULT_SIZE, type TextSizeChoice } from "../text-size";

/**
 * The Terminal screen's xterm (issue 450): output only. It is drawn at the
 * pseudo terminal's own size, which the desktop answers (a phone turned
 * sideways may lend it columns, issue 862), so its pane scrolls both ways, and
 * it keeps the last lines in view while the person has not scrolled away from
 * them (see terminal-place.ts), through output, a turn, the keyboard, and a new
 * text size (issue 811, see terminal-sizing.ts).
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
	/** Whether the program asked for bracketed paste (mode 2004), as xterm read it from the output. */
	bracketedPaste(): boolean;
	/**
	 * The columns that fit the pane's width now, or null before xterm has drawn a cell (issue 862). Worked out from
	 * a cell at 12px whatever size is shown, so the text size never changes the columns the desktop is asked for.
	 */
	fittingColumns(): number | null;
	/** Hear when the pane's width changes. Answers how to stop hearing. */
	onPaneWidth(listener: () => void): () => void;
}

export interface TerminalViewProps {
	theme: Theme;
	/** The text size to draw at (issue 811). Fit picks the biggest size at which every column shows. */
	textSize: TextSizeChoice;
	/** Told the size xterm draws at, in pixels, whenever it is set: a fit size has decimals and may be under 8. */
	onTextSize(px: number): void;
	/** Called once xterm is ready, and with null when it goes. */
	onReady(drawing: TerminalDrawing | null): void;
	/** Text was selected, or null once selecting is over (issue 810). */
	onSelect(selection: TerminalSelection | null): void;
	/** A web link was tapped, told inside the tap (issue 812). */
	onLink(link: TappedLink): void;
	/** Output that waited during a selection was too much to keep: follow the session again for a fresh snapshot. */
	onMissed(): void;
}

export function TerminalView({ theme, textSize, onTextSize, onReady, onSelect, onLink, onMissed }: TerminalViewProps) {
	const pane = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const terminal = useRef<Terminal | null>(null);
	const ready = useRef(onReady);
	ready.current = onReady;
	const selected = useRef({ onSelect, onLink, onMissed });
	selected.current = { onSelect, onLink, onMissed };
	const colors = useRef(theme);
	colors.current = theme;
	const choice = useRef(textSize);
	choice.current = textSize;
	const reportSize = useRef(onTextSize);
	reportSize.current = onTextSize;
	const sizing = useRef<TextSizing | null>(null);

	useEffect(() => {
		let gone = false;
		let made: Terminal | null = null;
		let observer: ResizeObserver | null = null;
		let selector: { dispose(): void } | null = null;
		let stopFonts = () => {};
		void (async () => {
			const [{ Terminal: XTerm }, { createLinkFinder }] = await Promise.all([import("@xterm/xterm"), import("../terminal-tap"), import("@xterm/xterm/css/xterm.css")]);
			if (gone || host.current === null) return;
			made = new XTerm({
				fontFamily: '"Geist Mono", ui-monospace, monospace',
				// Always 12 first: the cell width the columns lent are worked out from is measured here, then the remembered choice is applied, all before a paint.
				fontSize: DEFAULT_SIZE,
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
			// While selecting, the pane stays where it is, and the place the person left is kept for the end.
			let selecting = false;
			let kept: Place = FIRST_PLACE;
			// Never while a finger is down (unless `now`): moving the pane under it would fight it.
			const settle = (now = false) => {
				if (!mayMovePane({ selecting, now, fingerDown: fingers.down(), rows: shown.rows })) return;
				const { bottom, below } = measure();
				const top = settledTop(place, bottom, scroller.clientHeight, below);
				if (Math.abs(top - scroller.scrollTop) < 1) return;
				hush();
				scroller.scrollTop = top;
			};
			// When the person last scrolled the pane, or it glided on from that.
			let scrolledAt = Number.NEGATIVE_INFINITY;
			scroller.addEventListener("scroll", () => {
				if (quiet > 0 || selecting) return;
				scrolledAt = performance.now();
				const { bottom, below } = measure();
				place = afterScroll(scroller, bottom, below);
			});
			// New output moves only a pane that follows: one scrolled up may still be gliding, and a set would stop it.
			const follow = () => {
				if (place.following) settle();
			};
			const fingers = watchFingers(scroller, follow);
			const text = createTextSizing({
				terminal: shown,
				scroller,
				host: hostElement,
				rowHeight,
				place: {
					get: () => place,
					// The place kept for the end of a selection is scaled too, or the pane would end on other rows.
					set(next) {
						place = next;
						kept = next;
					},
				},
				hush,
				settle,
				report: px => reportSize.current(px),
			});
			sizing.current = text;
			const fitting = () => choice.current.kind === "fit";
			// A cell's width at 12px, measured at 12px whatever size is shown: xterm rounds what it draws, so a measure at another size differs by a tenth of a percent, enough to move a column and resize the desktop.
			let standardCell = text.standardCell();
			let paneWidth = scroller.clientWidth;
			// A fit goes again when the pane's width changes, and when a font that loaded late made the columns wider than it said.
			const refitAfter = (turned: boolean) => {
				if (fitting() && (turned || text.overflows())) text.refit();
			};
			observer = new ResizeObserver(() => {
				// The clamp after a size change is not a scroll of the person's.
				hush();
				settle();
				const turned = scroller.clientWidth !== paneWidth;
				paneWidth = scroller.clientWidth;
				refitAfter(turned);
				if (!turned) return;
				for (const listener of widthListeners) listener();
			});
			observer.observe(scroller);
			observer.observe(hostElement);
			text.apply(choice.current);
			// The page's Geist Mono may load after xterm measured a cell: measure again once it has.
			const fontsLoaded = () => {
				standardCell = text.standardCell();
				text.apply(choice.current);
			};
			document.fonts?.addEventListener("loadingdone", fontsLoaded);
			stopFonts = () => document.fonts?.removeEventListener("loadingdone", fontsLoaded);
			const hold = createHold({
				// A full reset (RIS) written in the same stream, so a write still queued in xterm is drawn before it, not after.
				clear: () => shown.write("\x1bc"),
				write: data => shown.write(data, follow),
				resize(cols, rows) {
					shown.resize(cols, rows);
					if (fitting()) text.refit();
					else settle();
				},
			});
			const links = createLinkFinder(shown, scroller, hostElement);
			selector = watchSelecting({
				terminal: shown,
				pane: scroller,
				host: hostElement,
				begin() {
					selecting = true;
					hostElement.dataset.selecting = "true";
					kept = place;
					hold.hold();
				},
				started: selection => selected.current.onSelect(selection),
				linkAt: point => (performance.now() - scrolledAt < GLIDE_MS ? null : links.at(point)),
				openLink: link => selected.current.onLink(link),
				ended() {
					selecting = false;
					delete hostElement.dataset.selecting;
					place = kept;
					shown.scrollToBottom();
					const dropped = hold.release();
					settle(true);
					selected.current.onSelect(null);
					if (dropped) selected.current.onMissed();
				},
			});
			ready.current({
				clear: hold.clear,
				write: hold.write,
				resize: hold.resize,
				applicationCursor: () => shown.modes.applicationCursorKeysMode,
				bracketedPaste: () => shown.modes.bracketedPasteMode,
				fittingColumns() {
					// Null while the 12px cell was not measurable.
					return fittingColumns({ paneWidth: scroller.clientWidth, hostPadding: padding("Left") + padding("Right"), cellWidth: standardCell ?? 0 });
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
			selector?.dispose();
			stopFonts();
			made?.dispose();
			terminal.current = null;
			sizing.current = null;
		};
	}, []);

	// xterm redraws in the new colors at once, keeping the screen and the scrollback.
	useEffect(() => {
		if (terminal.current !== null) terminal.current.options.theme = phoneTerminalColors(theme);
	}, [theme]);

	// A new choice, once xterm is there: the first one is applied as xterm opens.
	useEffect(() => {
		sizing.current?.apply(textSize);
	}, [textSize]);

	return (
		<div className="terminal-pane" ref={pane}>
			<div className="terminal-host" ref={host} />
		</div>
	);
}
