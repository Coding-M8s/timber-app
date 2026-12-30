import type { Terminal } from "@xterm/xterm";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { AgentId } from "../../shared/agent-registry";
import type { Theme } from "../../shared/theme";
import { TERMINAL_MINIMUM_CONTRAST } from "../../mainview/terminal-colors";
import { phoneTerminalColors } from "../appearance";
import { watchFingers } from "../fingers";
import { fittingColumns } from "../sideways";
import { createMirror, type Mirror } from "../mirror";
import { type Reading, createWrappedPane, heldWhile } from "../terminal-wrapped";
import { createHold } from "../terminal-hold";
import { type TerminalScreenRows, screenLooks, screenRows } from "../../shared/agent-question";
import type { TappedLink } from "../terminal-select";
import { type TerminalSelection, watchSelecting } from "../terminal-selecting";
import { type SpotKeeper, spotOf, unkeptSpot } from "../places";
import { FIRST_PLACE, type Place, afterScroll, atLastLines, cellInView, lastLinesBottom, lastLinesRow, mayMovePane, mayPutBack, placeDrawn, settledTop, sideRest, topShowing } from "../terminal-place";
import { createCursorWatch, CURSOR_LOOK, linkAfter, tapAfter, wakeCursor } from "../terminal-cursor";
import { type Arrows, tapTo, typedText } from "../cursor-move";
import { programCellAt, readDrawn, watchCaret } from "../terminal-tap-move";
import { countEmojiIn } from "../terminal-emoji";
import { isZoomed } from "../keyboard";
import { NO_PINCH, watchPinch } from "../terminal-pinch";
import { createScroller, goToLine, goToNewest } from "../terminal-scroll";
import { textBeforeCursor } from "../hidden-input";
import { type Swipe, watchSwipe } from "../terminal-swipe";
import { type ProgramCell, clickAt, watchWheelForm } from "../terminal-wheel";
import { createTextSizing, type TextSizing } from "../terminal-sizing";
import { DEFAULT_SIZE, type TextSizeChoice } from "../text-size";
import { createTypedLine } from "../typed-line";

/**
 * The Terminal screen's xterm (issue 450): output only. The pseudo terminal has the desktop's size, which the phone
 * never changes (issue 1220): the output goes to an xterm of that size that is on no page, and the one on the page
 * shows it with the prose wrapped again at the phone's width (see ../mirror.ts). Tables, boxes, and diffs keep their
 * rows, so its pane scrolls both ways, and it keeps the last lines in view while the person has not scrolled away from
 * them (see terminal-place.ts), through output, a turn, the keyboard, and a new
 * text size (issue 811, see terminal-sizing.ts). Typing does not move a pane scrolled away (issue 1491). A finger scrolls the pane and xterm's history as one (issue 1160, see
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
	/** The text before the cursor, from the start of its line (issue 1165). */
	beforeCursor(): string;
	/** Something was sent to the program, so what shows may be older than that (issue 1161). */
	sent(): void;
	/** The rows the program has on its screen now, from the top, and its cursor, or null while output is still being drawn or waits for a selection to end (issue 1163). */
	screen(): TerminalScreenRows | null;
	/** Hear each time output was drawn. Answers how to stop hearing. */
	onDrawn(listener: () => void): () => void;
	/**
	 * Something was typed at the cursor (issue 949). At the last lines, keep the cursor in view as it moves until the person
	 * scrolls. Away from them the view stays where it is (issue 1491), and `taps.onTypedLine` shows what is typed; a
	 * Return that was `sent` goes to the newest line.
	 */
	typed(sent?: boolean): void;
	/** Go to the newest line, and follow the output from there (issue 1160). */
	toNewest(): void;
}

/** What a quick, still tap on the terminal does, and a pinch. */
export interface TerminalTaps {
	/** A web link was tapped, told inside the tap (issue 812). */
	onLink(link: TappedLink): void;
	/** A quick, still tap elsewhere, told inside it (issue 949), with the arrow keys that take the cursor there, or null (issue 1161). */
	onTap(arrows: Arrows | null): void;
	/**
	 * A finger went down on a cell of the program's screen (issue 1209): where that is a choice of a question, what its
	 * lift does there instead of a tap, and else null.
	 */
	aim(cell: ProgramCell): ((lifted: () => ProgramCell) => void) | null;
	/** Writes the click of a tap that moved no cursor, to a program that asked for the mouse. Absent while it takes none. */
	onClick?: ((bytes: string) => void) | undefined;
	/** A pinch chose this size, in whole pixels (issue 954). */
	onPinched(px: number): void;
	/** A swipe turns the mouse wheel of a program that takes it (issue 1160): what to write to the session. Absent while it takes no input. */
	onWheel?: ((bytes: string) => void) | undefined;
	/** The newest line went out of view as the person scrolled, or came back (issue 1160). */
	onAway(away: boolean): void;
	/** What is being typed while its row is out of view, or null once there is nothing to show (issue 1491). */
	onTypedLine(line: string | null): void;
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

/** What the session and the phone's own switches ask of the terminal (issue 1161). */
export interface SwitchedOn {
	/** An agent runs in the session: the paragraphs it breaks are joined, and its full screen is wrapped too. */
	agent: boolean;
	/** Which agent of the registry that is, or undefined for none or one it does not know (issue 1492). */
	agentId: AgentId | undefined;
	/** A tap moves the cursor, which is drawn with a ring. */
	tapMoves: boolean;
}

/** The lines the program's terminal keeps. */
const SCROLLBACK = 10000;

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

/**
 * A theme or a text size chosen while the terminal shows, or an agent that starts or leaves. Answers what draws the
 * terminal again, as for another width, which the terminal fills in once it is made.
 */
function useNewLooks(terminal: RefObject<Terminal | null>, sizing: RefObject<TextSizing | null>, theme: TerminalViewProps["theme"], textSize: TextSizeChoice, agent: boolean) {
	const redraw = useRef(() => {});
	// A session an agent starts or leaves is laid out anew.
	useEffect(() => redraw.current(), [agent]);
	// xterm redraws in the new colors at once, keeping the screen and the scrollback.
	useEffect(() => {
		if (terminal.current !== null) terminal.current.options.theme = phoneTerminalColors(theme);
	}, [theme]);

	// A new choice, once xterm is there: the first one is applied as xterm opens.
	useEffect(() => {
		sizing.current?.apply(textSize);
	}, [textSize]);
	return redraw;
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
	const redraw = useNewLooks(terminal, sizing, theme, textSize, switches.agent);
	const { keeper, keepSpot } = useKeptSpot(spot);

	useEffect(() => {
		let gone = false;
		let made: Terminal | null = null;
		let source: Terminal | null = null;
		let mirrored: Mirror | null = null;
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
			// The program's own terminal (issue 1220): on no page, at the desktop's size.
			source = new XTerm({ allowProposedApi: true, scrollback: SCROLLBACK });
			const program = source;
			made = new XTerm({
				fontFamily: '"Geist Mono", ui-monospace, monospace',
				fontSize: DEFAULT_SIZE,
				disableStdin: true,
				// The width table for emoji is a proposed part of xterm's API.
				allowProposedApi: true,
				cursorBlink: false,
				...CURSOR_LOOK,
				// A line wrapped again takes more than one.
				scrollback: SCROLLBACK * 4,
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
			const drawnListeners = new Set<() => void>();
			// What was written and does not show yet: xterm reads it a moment later.
			let undrawn = 0;
			let place: Place = FIRST_PLACE;
			// Scroll events our own sets, and the browser's clamp after a size change, send arrive a frame later: not the person's.
			let quiet = 0;
			const hush = () => {
				quiet += 1;
				requestAnimationFrame(() => requestAnimationFrame(() => void (quiet -= 1)));
			};
			const screenOf = () => hostElement.querySelector(".xterm-screen")!;
			const rowHeight = () => screenOf().getBoundingClientRect().height / shown.rows;
			// While selecting, the pane stays where it is, and the place the person left is kept for the end.
			let selecting = false;
			const padding = (side: "Top" | "Bottom" | "Left" | "Right") => Number.parseFloat(getComputedStyle(hostElement)[`padding${side}`]) || 0;
			/** The columns to wrap at, or null for the desktop's rows as they are: with "Fit to width" all of them show. */
			const wrapAt = heldWhile(() => pinch.active(), () => choice.current.kind === "fit" ? null : fittingColumns({ paneWidth: scroller.clientWidth, hostPadding: padding("Left") + padding("Right"), cellWidth: screenOf().getBoundingClientRect().width / shown.cols }));
			/** The whole rows the pane holds (issue 1191), as they were while a pinch or a selection goes on. */
			const rowsInPane = heldWhile(() => pinch.active() || selecting, () => {
				// One row element, not the screen's height over its rows: xterm sizes the screen later while it is out of sight.
				const row = hostElement.querySelector(".xterm-rows > div")?.getBoundingClientRect().height ?? 0;
				const rows = Math.floor((scroller.clientHeight - padding("Top") - padding("Bottom")) / row);
				return Number.isFinite(rows) && rows > 0 ? rows : 0;
			});
			const mirror = createMirror({ source: program, display: shown, width: wrapAt, agent: () => selected.current.switches.agent, rows: rowsInPane });
			mirrored = mirror;
			const wrapped = createWrappedPane({ mirror, program, shown, scroller, host: hostElement, screen: screenOf, padding: () => padding("Left") + padding("Right"), rowHeight, wrapAt, hush });
			// Where the last lines end, in pixels from the top of the pane's content, and the padding the host keeps under them.
			const measure = () => {
				const active = shown.buffer.active;
				const texts = Array.from({ length: shown.rows }, (_, row) => active.getLine(active.baseY + row)?.translateToString(true) ?? "");
				const row = lastLinesRow(active.cursorY, texts);
				const screen = hostElement.querySelector(".xterm-screen")!.getBoundingClientRect();
				const top = screen.top - scroller.getBoundingClientRect().top + scroller.scrollTop;
				return { bottom: lastLinesBottom(top, rowHeight(), row), below: padding("Bottom") };
			};
			let kept: Place = FIRST_PLACE;
			let swipe: Swipe | null = null;
			// A pinch holds the pane itself, and a swipe moves it, also as it glides.
			const fingerHolds = () => swipe?.active() === true || (fingers.down() && !pinch.active());
			// Never while a finger is down (unless `now`): moving the pane under it would fight it.
			// With taps that move it, the cursor may be high in a long prompt: it is kept in view before the last lines are.
			const moving = watchCaret({ source: program, display: shown, cells: mirror, host: hostElement, screen: screenOf, now: () => selected.current.switches.tapMoves ? selected.current.switches : undefined });
			parts.push(moving);
			const rowTop = (row: number) => screenOf().getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + row * rowHeight();
			const caretInView = (top: number) => place.following && caret.watched() ? topShowing(top, moving.moves.caret(), rowTop) : top;
			const resting = sideRest(() => wrapped.wraps(), () => ({ paneWidth: scroller.clientWidth, cell: screenOf().getBoundingClientRect().width / shown.cols, padding: padding("Left") }));
			/** With lines wrapped to the phone the pane never rests a little to the side (issue 1161). */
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
			const cursorInView = () => {
				const { baseY, viewportY, cursorX: col, cursorY } = shown.buffer.active;
				return cellInView({ row: baseY + cursorY - viewportY, col }, screenOf().getBoundingClientRect(), shown, scroller.getBoundingClientRect());
			};
			// Typed while away from the last lines (issue 1491).
			const typedLine = createTypedLine({ following: () => place.following, inView: cursorInView, text: () => typedText(readDrawn(program)), tell: line => selected.current.taps.onTypedLine(line) });
			// The line at the top of a pane that does not follow. Output that scrolls the program's screen would take it up
			// a row each time, so it is put back after each part that is drawn (issue 1491).
			let anchor: Reading | null = null;
			const holdAt = () => {
				anchor = shown.buffer.active.type === "normal" ? wrapped.reading(scroller.scrollTop, place.following) : null;
			};
			const putBack = () => {
				if (anchor === null || !mayPutBack({ following: place.following, normal: shown.buffer.active.type === "normal", atNewest: atNewest(), fingerHolds: fingerHolds(), pinching: pinch.active() })) return;
				const next = wrapped.readOn(anchor, place);
				if (next === place) return;
				place = next;
				settle();
			};
			let away = false;
			/** Tells the screen when the newest line goes out of view or comes back, and what of the typing to show. */
			const tellAway = () => {
				typedLine.show();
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
				holdAt();
				keepSpot.current();
				tellAway();
			};
			scroller.addEventListener("scroll", () => {
				if (quiet === 0 && !selecting) scrolled();
			});
			const wheel = wheelForm = watchWheelForm(program.parser);
			moves = createScroller({
				terminal: shown,
				program: { modes: () => program.modes, rows: () => program.rows, cell: wrapped.programCell },
				agent: () => selected.current.switches.agentId,
				pane: scroller,
				screen: () => hostElement.querySelector(".xterm-screen")!.getBoundingClientRect(),
				form: wheel.form,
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
			/** The place now, its line as the program's own (see ../terminal-wrapped.ts). */
			const spotNow = () => wrapped.programSpot(spotOf(place.following, shown.buffer.active, scroller.scrollTop));
			/** A place to put back once the next output is drawn: the remembered one, or the one a redraw is about to lose. */
			let owed = keeper.current.get();
			keepSpot.current = () => {
				if (owed === null && !selecting) keeper.current.set(spotNow());
			};
			/** More rows, or a shorter screen, may have brought the newest line into view: it is followed again (issue 1191). */
			const followNewest = () => {
				const { bottom, below } = measure();
				if (!place.following && atNewest() && atLastLines(scroller, bottom, below)) place = FIRST_PLACE;
			};
			const drawn = () => {
				moving.moves.heard();
				const to = owed;
				owed = null;
				if (to === null) putBack();
				else {
					wrapped.goBack(to.line);
					place = { following: false, top: to.top };
					settle();
				}
				place = placeDrawn(place, atNewest(), scroller.scrollTop);
				// Not over a place just put back, which the pane has yet to reach.
				if (to === null) followNewest();
				follow();
				caret.show();
				holdAt();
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
					wrapped.clip();
					// A pinch draws many sizes, and its last one is applied again as the choice.
					if (!pinch.active()) redraw.current();
				},
			});
			sizing.current = text;
			// Not while a pinch draws its own size: a fit would undo it.
			const fitting = () => choice.current.kind === "fit" && !pinch.active();
			pinch = watchPinch({ pane: scroller, viewport: window.visualViewport, sizing: text, choice: () => choice.current, selecting: () => selecting, chosen: px => selected.current.taps.onPinched(px) });
			let paneWidth = scroller.clientWidth;
			let paneRows = rowsInPane();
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
				// Another height, as with the keyboard, holds another number of rows.
				const rows = rowsInPane();
				if (turned || rows !== paneRows) redraw.current();
				paneRows = rows;
				typedLine.show();
			});
			observer.observe(scroller);
			observer.observe(hostElement);
			text.apply(choice.current);
			// The page's Geist Mono may load after xterm measured a cell: measure again once it has.
			const fontsLoaded = () => {
				text.remeasure();
				text.apply(choice.current);
			};
			document.fonts?.addEventListener("loadingdone", fontsLoaded);
			stopFonts = () => document.fonts?.removeEventListener("loadingdone", fontsLoaded);
			/** Runs after what was asked of the mirror shows. */
			const afterDrawn = () => {
				wrapped.clip();
				drawn();
				for (const listener of [...drawnListeners]) listener();
			};
			const hold = createHold({
				// A full reset (RIS) written in the same stream, so a write still queued in xterm is drawn before it, not after.
				clear() {
					anchor = null;
					// After a reconnect the same output is drawn again: a place up in the scrollback is put back after it.
					if (spotNow()?.line !== undefined) owed ??= spotNow();
					mirror.clear();
				},
				write(data) {
					undrawn += 1;
					mirror.write(data, () => {
						undrawn -= 1;
						afterDrawn();
					});
				},
				resize(cols, rows) {
					// Other columns renumber the program's rows, so the line held is read again once they show.
					anchor = null;
					mirror.resize(cols, rows, () => {
						wrapped.clip();
						if (fitting()) text.refit();
						else settle();
						holdAt();
					});
				},
			});
			// Not under a selection, which the new lines would move: it is drawn again as that ends.
			redraw.current = () => {
				if (selecting) return;
				const at = wrapped.reading(scroller.scrollTop, place.following);
				mirror.refresh(() => {
					wrapped.clip();
					place = wrapped.readOn(at, place);
					followNewest();
					settle();
					rest();
					holdAt();
					tellAway();
				});
			};
			// A screen that grew or shrank moves the pane by itself: that scroll is not the person's.
			shown.onResize(hush);
			const links = createLinkFinder(shown, scroller, hostElement);
			// The line of the history the person was at as the selection began, to go back to. Output waits meanwhile, so it stays the same line.
			let keptLine: number | null = null;
			const selection = watchSelecting({
				terminal: shown,
				pane: scroller,
				host: hostElement,
				flush: mirror.flush,
				wordAt: mirror.word,
				textBetween: mirror.text,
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
				tapAt(point) {
					const cell = () => programCellAt(point, { source: program, display: shown, cells: mirror, screen: screenOf });
					const down = cell();
					const choice = selected.current.taps.aim(down);
					// A click only where the arrows move nothing, and only while the finger lifts over the cell it went down on.
					const move = tapTo(arrows => {
						selected.current.taps.onTap(arrows);
						if (arrows === null) clickAt(down, cell(), { modes: () => program.modes, form: wheel.form, write: selected.current.taps.onClick });
					}, () => moving.moves.aim(point));
					return tapAfter(choice === null ? move : () => choice(cell), performance.now() - scrolledAt);
				},
				ended() {
					selecting = false;
					// The room a handle had goes, and the pane's clamp is not a scroll of the person's: a tap right after still counts.
					hush();
					delete hostElement.dataset.selecting;
					place = kept;
					swipe?.stop();
					scrolling.forget();
					if (keptLine === null) goToNewest(shown);
					else goToLine(shown, keptLine);
					const dropped = hold.release();
					settle(true);
					redraw.current();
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
				countGraphemes: on => countEmojiIn([program, shown], on),
				applicationCursor: () => program.modes.applicationCursorKeysMode,
				bracketedPaste: () => program.modes.bracketedPasteMode,
				beforeCursor: () => textBeforeCursor(program),
				sent: () => moving.moves.sent(),
				// The looks are walked cell by cell, so only a reader that asks for them pays for it.
				screen: () => undrawn > 0 || hold.holding() ? null : { ...screenRows(program), get looks() { return screenLooks(program); } },
				onDrawn(listener) {
					drawnListeners.add(listener);
					return () => void drawnListeners.delete(listener);
				},
				typed(sent = false) {
					moving.moves.sent();
					if (sent || place.following) {
						toNewest();
						caret.on();
						settle();
						caret.show();
						return;
					}
					caret.off();
					typedLine.typed();
				},
				toNewest() {
					toNewest();
					settle();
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
			mirrored?.dispose();
			source?.dispose();
			made?.dispose();
			redraw.current = () => {};
			terminal.current = null;
			sizing.current = null;
		};
	}, []);

	return (
		<div className="terminal-pane" ref={pane}>
			<div className="terminal-host" ref={host} />
		</div>
	);
}
