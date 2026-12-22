import type { Terminal } from "@xterm/xterm";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { Theme } from "../../shared/theme";
import { TERMINAL_MINIMUM_CONTRAST } from "../../mainview/terminal-colors";
import { phoneTerminalColors } from "../appearance";
import { watchFingers } from "../fingers";
import { fittingColumns } from "../sideways";
import { createHold } from "../terminal-hold";
import { type TerminalScreenRows, screenRows } from "../agent-question";
import type { TappedLink } from "../terminal-select";
import { type TerminalSelection, watchSelecting } from "../terminal-selecting";
import { type SpotKeeper, spotOf, unkeptSpot } from "../places";
import { FIRST_PLACE, type Place, afterScroll, lastLinesBottom, lastLinesRow, mayMovePane, placeDrawn, settledTop, sideRest, topShowing } from "../terminal-place";
import { createCursorWatch, CURSOR_LOOK, linkAfter, tapAfter, wakeCursor } from "../terminal-cursor";
import { type Arrows, tapTo } from "../cursor-move";
import { steadyColumns } from "../lend-columns";
import { watchCaret } from "../terminal-tap-move";
import { countEmoji } from "../terminal-emoji";
import { isZoomed } from "../keyboard";
import { NO_PINCH, watchPinch } from "../terminal-pinch";
import { createScroller, goToLine, goToNewest } from "../terminal-scroll";
import { textBeforeCursor } from "../hidden-input";
import { type Swipe, watchSwipe } from "../terminal-swipe";
import { watchWheelForm } from "../terminal-wheel";
import { createTextSizing, type TextSizing } from "../terminal-sizing";
import { DEFAULT_SIZE, type TextSizeChoice } from "../text-size";

/**
 * The Terminal screen's xterm (issue 450): output only. It is drawn at the
 * pseudo terminal's own size, which the desktop answers (a phone turned
 * sideways may lend it columns, issue 862), so its pane scrolls both ways, and
 * it keeps the last lines in view while the person has not scrolled away from
 * them (see terminal-place.ts), through output, a turn, the keyboard, and a new
 * text size (issue 811, see terminal-sizing.ts). A finger scrolls the pane and xterm's history as one (issue 1160, see
 * terminal-swipe.ts).
 * Nothing typed into xterm is sent: `onData` is never wired, so a snapshot
 * drawn again never answers a program's queries a second time, and every
 * byte typed goes through the screen's hidden field and key row (issue 949); only a swipe's turns of a program's wheel go beside them (issue 1160). xterm is loaded with the
 * screen, so a phone that never opens a terminal never loads it.
 */

/** What the screen draws through. */
export interface TerminalDrawing {
	clear(): void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
	/** Count the cells of emoji as today's agents do, or as before (issue 1124). A promise only while the table loads. */
	countGraphemes(on: boolean): Promise<void> | undefined;
	/** Whether the program asked for application cursor keys, as xterm read it from the output. */
	applicationCursor(): boolean;
	/** Whether the program asked for bracketed paste (mode 2004), as xterm read it from the output. */
	bracketedPaste(): boolean;
	/** The text before the cursor on its row (issue 1165). */
	beforeCursor(): string;
	/**
	 * The columns that fit the pane's width now, or null before xterm has drawn a cell (issue 862). Worked out from
	 * a cell at 12px whatever size is shown, so the text size never changes the columns the desktop is asked for.
	 */
	fittingColumns(): number | null;
	/** The columns to have the session at this phone's own width (issue 1161): by the size shown, or at 12px while that is one that fits. `asked` is what was asked for last. Null before a cell is drawn. */
	ownColumns(asked: number | null): number | null;
	/** Something was sent to the program, so what shows may be older than that (issue 1161). */
	sent(): void;
	/** The rows the program has on its screen now, from the top, and its cursor, or null while output is still being drawn or waits for a selection to end (issue 1163). */
	screen(): TerminalScreenRows | null;
	/** Hear each time output was drawn. Answers how to stop hearing. */
	onDrawn(listener: () => void): () => void;
	/** Something was typed at the cursor (issue 949): go to the last lines, and keep the cursor in view as it moves until the person scrolls. */
	typed(): void;
	/** Go to the newest line, and follow the output from there (issue 1160). */
	toNewest(): void;
	/** Hear when the pane's width changes, and at this phone's own width also the text's size. Answers how to stop hearing. */
	onPaneWidth(listener: () => void): () => void;
}

/** What a quick, still tap on the terminal does, and a pinch. */
export interface TerminalTaps {
	/** A web link was tapped, told inside the tap (issue 812). */
	onLink(link: TappedLink): void;
	/** A quick, still tap elsewhere, told inside it (issue 949), with the arrow keys that take the cursor there, or null (issue 1161). */
	onTap(arrows: Arrows | null): void;
	/** A pinch chose this size, in whole pixels (issue 954). */
	onPinched(px: number): void;
	/** A swipe turns the mouse wheel of a program that takes it (issue 1160): what to write to the session. Absent while it takes no input. */
	onWheel?: ((bytes: string) => void) | undefined;
	/** The newest line went out of view as the person scrolled, or came back (issue 1160). */
	onAway(away: boolean): void;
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
	taps: TerminalTaps;
	/** Output that waited during a selection was too much to keep: follow the session again for a fresh snapshot. */
	onMissed(): void;
	/** Where the person left the pane when not at the last lines (issue 911): put back once the first output is drawn. */
	spot?: SpotKeeper | undefined;
	switches: SwitchedOn;
}

/** What the phone's own switches ask of the terminal (issue 1161). */
export interface SwitchedOn {
	/** The session has this phone's width. */
	fits: boolean;
	/** A tap moves the cursor, which is drawn with a ring. Absent means neither. */
	tapMoves?: { agent: boolean } | undefined;
}

/** Where the terminal's place is kept, and how it is written now, which the terminal fills in once it is made. */
function useKeptSpot(spot: SpotKeeper | undefined) {
	const keeper = useRef(spot ?? unkeptSpot);
	const keepSpot = useRef(() => {});
	// As the screen goes, while the pane is still on the page: once it is off, its scrollTop is 0. An effect's own cleanup is too late.
	useLayoutEffect(() => () => keepSpot.current(), []);
	// xterm's own scrollback says nothing when it is scrolled, so its line is noted as the page goes out of sight too.
	useEffect(() => {
		const hidden = () => void (document.visibilityState === "hidden" && keepSpot.current());
		document.addEventListener("visibilitychange", hidden);
		return () => document.removeEventListener("visibilitychange", hidden);
	}, []);
	return { keeper, keepSpot };
}

/** A theme or a text size chosen while the terminal shows. */
function useNewLooks(terminal: RefObject<Terminal | null>, sizing: RefObject<TextSizing | null>, theme: TerminalViewProps["theme"], textSize: TextSizeChoice) {
	// xterm redraws in the new colors at once, keeping the screen and the scrollback.
	useEffect(() => {
		if (terminal.current !== null) terminal.current.options.theme = phoneTerminalColors(theme);
	}, [theme]);

	// A new choice, once xterm is there: the first one is applied as xterm opens.
	useEffect(() => {
		sizing.current?.apply(textSize);
	}, [textSize]);
}

export function TerminalView({ theme, textSize, onTextSize, onReady, onSelect, taps, onMissed, spot, switches }: TerminalViewProps) {
	const pane = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const terminal = useRef<Terminal | null>(null);
	const selected = useRef({ onReady, onSelect, taps, onMissed, onTextSize, switches });
	selected.current = { onReady, onSelect, taps, onMissed, onTextSize, switches };
	const colors = useRef(theme);
	colors.current = theme;
	const choice = useRef(textSize);
	choice.current = textSize;
	const sizing = useRef<TextSizing | null>(null);
	const { keeper, keepSpot } = useKeptSpot(spot);

	useEffect(() => {
		const { fits } = selected.current.switches;
		let gone = false;
		let made: Terminal | null = null;
		let observer: ResizeObserver | null = null;
		let pinch = NO_PINCH;
		/** What hears fingers and xterm for the pane, each let go as the terminal goes. */
		const parts: { dispose(): void }[] = [];
		let moves: ReturnType<typeof createScroller> | null = null;
		let wheelForm: ReturnType<typeof watchWheelForm> | null = null;
		let stopFonts = () => {};
		void (async () => {
			const [{ Terminal: XTerm }, { createLinkFinder }] = await Promise.all([import("@xterm/xterm"), import("../terminal-tap"), import("@xterm/xterm/css/xterm.css")]);
			if (gone || host.current === null) return;
			made = new XTerm({
				fontFamily: '"Geist Mono", ui-monospace, monospace',
				// Always 12 first: the cell width the columns lent are worked out from is measured here, then the remembered choice is applied, all before a paint.
				fontSize: DEFAULT_SIZE,
				disableStdin: true,
				// The width table for emoji is a proposed part of xterm's API.
				allowProposedApi: true,
				cursorBlink: false,
				...CURSOR_LOOK,
				scrollback: 10000,
				theme: phoneTerminalColors(colors.current),
				// As on the desktop: a program's color fainter than AA is drawn a shade lighter or darker.
				minimumContrastRatio: TERMINAL_MINIMUM_CONTRAST,
			});
			made.open(host.current);
			terminal.current = made;
			const shown = made;
			wakeCursor(made);
			const scroller = pane.current;
			const hostElement = host.current;
			if (scroller === null) return;
			const widthListeners = new Set<() => void>();
			const drawnListeners = new Set<() => void>();
			// What xterm was given and has not drawn yet: it reads what is written a moment later.
			let undrawn = 0;
			let place: Place = FIRST_PLACE;
			// Scroll events our own sets, and the browser's clamp after a size change, send arrive a frame later: not the person's.
			let quiet = 0;
			const hush = () => {
				quiet += 1;
				requestAnimationFrame(() => requestAnimationFrame(() => void (quiet -= 1)));
			};
			const rowHeight = () => hostElement.querySelector(".xterm-screen")!.getBoundingClientRect().height / shown.rows;
			const screenOf = () => hostElement.querySelector(".xterm-screen")!;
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
			let swipe: Swipe | null = null;
			// A pinch holds the pane itself, and a swipe moves it, also as it glides.
			const fingerHolds = () => swipe?.active() === true || (fingers.down() && !pinch.active());
			// Never while a finger is down (unless `now`): moving the pane under it would fight it.
			// With taps that move it, the cursor may be high in a long prompt: it is kept in view before the last lines are.
			const moving = watchCaret({ terminal: shown, host: hostElement, screen: screenOf, now: () => selected.current.switches.tapMoves });
			parts.push(moving);
			const rowTop = (row: number) => screenOf().getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + row * rowHeight();
			const caretInView = (top: number) => place.following && caret.watched() ? topShowing(top, moving.moves.caret(), rowTop) : top;
			const resting = sideRest(fits, () => ({ paneWidth: scroller.clientWidth, cell: screenOf().getBoundingClientRect().width / shown.cols, padding: padding("Left") }));
			/** At the phone's own width the pane never rests a little to the side (issue 1161). */
			const rest = () => {
				const left = resting(scroller.scrollLeft);
				if (Math.abs(left - scroller.scrollLeft) < 1) return;
				hush();
				scroller.scrollLeft = left;
			};
			const settle = (now = false) => {
				if (!mayMovePane({ selecting, now, fingerDown: fingerHolds(), rows: shown.rows })) return;
				const { bottom, below } = measure();
				const top = caretInView(settledTop(place, bottom, scroller.clientHeight, below));
				if (Math.abs(top - scroller.scrollTop) < 1) return;
				hush();
				scroller.scrollTop = top;
			};
			const caret = createCursorWatch({ terminal: shown, scroller, screen: () => hostElement.querySelector(".xterm-screen")!, mayMove: () => mayMovePane({ selecting, now: false, fingerDown: fingers.down() || swipe?.active() === true, rows: shown.rows }), hush, rest: left => resting(left, true) });
			const atNewest = () => shown.buffer.active.viewportY >= shown.buffer.active.baseY;
			let away = false;
			/** Tells the screen when the newest line goes out of view or comes back. */
			const tellAway = () => {
				// On the alternate screen there is no history, and only the program knows where its newest line is.
				const now = !place.following && shown.buffer.active.type === "normal";
				if (away === now) return;
				away = now;
				selected.current.taps.onAway(away);
			};
			// When the person last scrolled, or it glided on from that.
			let scrolledAt = Number.NEGATIVE_INFINITY;
			const scrolled = () => {
				scrolledAt = performance.now();
				if (selecting) return;
				caret.off();
				const { bottom, below } = measure();
				place = afterScroll(scroller, bottom, below, atNewest());
				keepSpot.current();
				tellAway();
			};
			scroller.addEventListener("scroll", () => {
				if (quiet === 0 && !selecting) scrolled();
			});
			wheelForm = watchWheelForm(shown.parser);
			moves = createScroller({
				terminal: shown,
				pane: scroller,
				screen: () => hostElement.querySelector(".xterm-screen")!.getBoundingClientRect(),
				form: wheelForm.form,
				// Output waits while text is selected, so a program would scroll unseen.
				tell: () => selecting ? undefined : selected.current.taps.onWheel,
				hush,
				moved(what) {
					if (what === "view") scrolled();
					else scrolledAt = performance.now();
				},
			});
			const scrolling = moves;
			/** The newest line, from here on. */
			const toNewest = () => {
				swipe?.stop();
				scrolling.forget();
				goToNewest(shown);
				place = FIRST_PLACE;
				tellAway();
			};
			const spotNow = () => spotOf(place.following, shown.buffer.active, scroller.scrollTop);
			/** A place to put back once the next output is drawn: the remembered one, or the one a redraw is about to lose. */
			let owed = keeper.current.get();
			keepSpot.current = () => {
				if (owed === null && !selecting) keeper.current.set(spotNow());
			};
			const drawn = () => {
				moving.moves.heard();
				const to = owed;
				owed = null;
				if (to !== null) {
					if (to.line !== undefined) goToLine(shown, Math.min(to.line, shown.buffer.active.baseY));
					place = { following: false, top: to.top };
					settle();
				}
				place = placeDrawn(place, atNewest(), scroller.scrollTop);
				follow();
				caret.show();
				tellAway();
			};
			// New output moves only a pane that follows: one scrolled up may still be gliding, and a set would stop it.
			const follow = () => {
				if (place.following && atNewest()) settle();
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
				report(px) {
					selected.current.onTextSize(px);
					// A pinch draws many sizes, and its last one is applied again as the choice.
					if (!fits || pinch.active()) return;
					rest();
					for (const listener of widthListeners) listener();
				},
			});
			sizing.current = text;
			// Not while a pinch draws its own size: a fit would undo it.
			const fitting = () => choice.current.kind === "fit" && !pinch.active();
			pinch = watchPinch({ pane: scroller, viewport: window.visualViewport, sizing: text, choice: () => choice.current, selecting: () => selecting, chosen: px => selected.current.taps.onPinched(px) });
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
				clear() {
					// After a reconnect the same output is drawn again: a place up in the scrollback is put back after it.
					if (spotNow()?.line !== undefined) owed ??= spotNow();
					shown.write("\x1bc");
				},
				write(data) {
					undrawn += 1;
					shown.write(data, () => {
						undrawn -= 1;
						drawn();
						for (const listener of [...drawnListeners]) listener();
					});
				},
				resize(cols, rows) {
					shown.resize(cols, rows);
					if (fitting()) text.refit();
					else settle();
				},
			});
			const links = createLinkFinder(shown, scroller, hostElement);
			// The line of the history the person was at as the selection began, to go back to. Output waits meanwhile, so it stays the same line.
			let keptLine: number | null = null;
			const selection = watchSelecting({
				terminal: shown,
				pane: scroller,
				host: hostElement,
				begin() {
					selecting = true;
					hostElement.dataset.selecting = "true";
					kept = place;
					keptLine = atNewest() ? null : shown.buffer.active.viewportY;
					hold.hold();
				},
				started: selection => selected.current.onSelect(selection),
				linkAt: point => linkAfter(() => links.at(point), performance.now() - scrolledAt),
				openLink: link => selected.current.taps.onLink(link),
				tapAt: point => tapAfter(tapTo(selected.current.taps.onTap, () => moving.moves.aim(point)), performance.now() - scrolledAt),
				ended() {
					selecting = false;
					delete hostElement.dataset.selecting;
					place = kept;
					swipe?.stop();
					scrolling.forget();
					if (keptLine === null) goToNewest(shown);
					else goToLine(shown, keptLine);
					const dropped = hold.release();
					settle(true);
					selected.current.onSelect(null);
					if (dropped) selected.current.onMissed();
				},
			});
			swipe = watchSwipe({ pane: scroller, scroller: scrolling, zoomed: () => isZoomed(window.visualViewport?.scale ?? 1), dragging: selection.dragging, ended: () => { rest(); follow(); } });
			parts.push(selection, swipe);
			selected.current.onReady({
				clear: hold.clear,
				write: hold.write,
				resize: hold.resize,
				countGraphemes(on) {
					if (on) return countEmoji(shown);
					// xterm's own table, as before.
					shown.unicode.activeVersion = "6";
					return undefined;
				},
				applicationCursor: () => shown.modes.applicationCursorKeysMode,
				bracketedPaste: () => shown.modes.bracketedPasteMode,
				beforeCursor: () => textBeforeCursor(shown),
				ownColumns(asked) {
					const cell = choice.current.kind === "fit" ? standardCell : text.screenWidth() / shown.cols;
					const measured = fittingColumns({ paneWidth: scroller.clientWidth, hostPadding: padding("Left") + padding("Right"), cellWidth: cell ?? 0 });
					return measured === null ? null : steadyColumns({ measured, asked, shown: shown.cols, overflows: text.overflows() });
				},
				sent: () => moving.moves.sent(),
				screen: () => undrawn > 0 || hold.holding() ? null : screenRows(shown),
				onDrawn(listener) {
					drawnListeners.add(listener);
					return () => void drawnListeners.delete(listener);
				},
				typed() {
					moving.moves.sent();
					toNewest();
					caret.on();
					settle();
					caret.show();
				},
				toNewest() {
					toNewest();
					settle();
				},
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
			selected.current.onReady(null);
			observer?.disconnect();
			pinch.dispose();
			for (const part of parts) part.dispose();
			moves?.dispose();
			wheelForm?.dispose();
			stopFonts();
			made?.dispose();
			terminal.current = null;
			sizing.current = null;
		};
	}, []);

	useNewLooks(terminal, sizing, theme, textSize);

	return (
		<div className="terminal-pane" ref={pane}>
			<div className="terminal-host" ref={host} />
		</div>
	);
}
