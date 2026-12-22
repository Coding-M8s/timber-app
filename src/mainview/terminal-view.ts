import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { shortcutChord } from "../shared/shortcuts";
import { terminalLeavesToApp } from "./terminal-app-keys";
import type { AppStore } from "./store/store";
import { TERMINAL_LINE_HEIGHT, type TerminalAppearance, terminalFontStack } from "../shared/terminal-appearance";
import { TERMINAL_MINIMUM_CONTRAST, terminalColors, watchTerminalColors } from "./terminal-colors";
import { terminalAppearance, watchTerminalAppearance } from "./terminal-look";
import { NEW_LINE_INPUT, clipboardKey, ctrlClipboardKey, newLineKey, sessionChipId, sessionKey } from "./terminal-format";
import { terminalLinks } from "./terminal-links";
import { watchWebLinks } from "./terminal-web-links";
import { type Cell, type TerminalRow, pathsOnRow, placeOf } from "./terminal-paths";
import { shellFolderOfOsc7 } from "./terminal-path-target";
import { UNFOCUSED_DRAW_MILLISECONDS, createShownDraws } from "./terminal-feed";
import { watchProgramCopies } from "./terminal-program-copy";
import { createDrawWriter } from "./terminal-replies";
import { onRedrawRequest } from "./terminal-redraw";
import { followTerminalWidths } from "./terminal-widths";
import { SCROLLBACK_LIMIT } from "../shared/terminal";
import { createPaneSizes, drawsWholeScreen, redrawsAfter } from "../shared/terminal-redraw";
import { isMac } from "./platform";
import { type TerminalFind, type TerminalFindOptions, createTerminalFind } from "./terminal-find";
import { requestTerminalFind, takesTerminalFindKey } from "./terminal-find-format";
import { type TerminalPress, forcesSelection, pressMadeSelection, terminalCopies, textToCopy } from "./copy-on-select";
import { WEBGL_CONTEXT_BUDGET, createWebglLender } from "./webgl-lender";

/**
 * The drawn terminal of one session.
 *
 * It lives outside React, for as long as its session does, so selecting
 * another worktree and coming back finds it with its scrollback and its
 * screen. A pane lends it a place on screen with `attach` and takes it back
 * with `detach`. While it is off screen, what the session prints is kept,
 * not drawn, and drawn in one go when it shows again; after a long time off
 * screen, its screen is drawn afresh from what the engine kept
 * (`createShownDraws` in ./terminal-feed.ts), and a full-screen program is
 * made to draw its whole screen again (`redrawsAfter` in ../shared/terminal-redraw.ts).
 */
export interface TerminalView {
	/** Show it in `container`; `focused` when it is its worktree's focused pane, which draws with WebGL first. */
	attach(container: HTMLElement, focused?: boolean): void;
	detach(): void;
	/** Fit the terminal to its place, which tells the session its new size. */
	fit(): void;
	focus(): void;
	/** It became its worktree's focused pane without the keyboard, such as by a click on its tab strip: first in line for a WebGL context. */
	prefer(): void;
	/** Paste text at the prompt, marked as pasted for programs that ask, so a line is not run by itself. */
	paste(text: string): void;
	/**
	 * Whether its pane is the focused one, so it draws every part as it comes.
	 * Otherwise it draws at most every `UNFOCUSED_DRAW_MILLISECONDS` (issue
	 * 842), unless the keyboard is in it. A view starts focused.
	 */
	setFocused(focused: boolean): void;
	/** Search what it printed, until the search is closed (issue 1126). */
	find(options: TerminalFindOptions): TerminalFind;
	/** Whether typing reaches the session. Off once its process ended. */
	setInput(enabled: boolean): void;
	dispose(): void;
}

const views = new Map<string, TerminalView>();
/** The xterm Terminal of each session, once its view exists (read by the pane menu and expand). */
const terminals = new Map<string, Terminal>();
/** The tiling keys; true means the key is the app's and the program must not get it. */
export const tilingKeyHook: { current: ((event: KeyboardEvent) => boolean) | null } = { current: null };
/** The xterm Terminal of a session, once its view exists. */
export const sessionTerminal = (id: string): Terminal | undefined => terminals.get(id);

/** The xterm Terminal of the session whose terminal holds `element`, such as the focused one, or undefined. */
export function terminalHolding(element: Element): Terminal | undefined {
	for (const terminal of terminals.values()) if (terminal.element?.contains(element)) return terminal;
	return undefined;
}

/** How long a terminal waits for its font before it draws with whatever is there. */
const FONT_WAIT_MILLISECONDS = 1500;

/**
 * Resolves once the terminal's font is loaded, or after a short wait. xterm
 * measures a cell when it opens: measured with a stand-in font, every cell is
 * the wrong width and the text looks cut. Never rejects.
 */
export function terminalFontReady(appearance: TerminalAppearance = terminalAppearance()): Promise<void> {
	const fonts = typeof document === "undefined" ? undefined : document.fonts;
	if (!fonts) return Promise.resolve();
	const family = terminalFontStack(appearance.fontFamily);
	const size = appearance.fontSize;
	const loaded = Promise.all([fonts.load(`${size}px ${family}`), fonts.load(`600 ${size}px ${family}`)]).then(() => {}, () => {});
	return Promise.race([loaded, new Promise<void>(resolve => setTimeout(resolve, FONT_WAIT_MILLISECONDS))]);
}

/**
 * The xterm options for an appearance. A bar stays a bar while the terminal
 * does not have focus, and a block becomes its outline.
 */
function appearanceOptions(appearance: TerminalAppearance) {
	return {
		fontFamily: terminalFontStack(appearance.fontFamily),
		fontSize: appearance.fontSize,
		cursorStyle: appearance.cursor,
		cursorInactiveStyle: appearance.cursor === "bar" ? "bar" as const : "outline" as const,
	};
}

/** Who of the terminals on screen draws with WebGL: the most recently focused first (./webgl-lender.ts, issue 841). */
export const webglLender = createWebglLender(WEBGL_CONTEXT_BUDGET);

/** A terminal whose context the web view took back takes another by itself only when it had the keyboard and held the last one this long. */
const WEBGL_RETRY_MILLISECONDS = 10_000;

/** Switching sessions and going to the chips are the app's keys, never the program's: whether this was one. */
export function handleSessionKey(store: AppStore, id: string, event: KeyboardEvent, mac: boolean): boolean {
	const keys = store.getState().preferences.shortcuts;
	const move = sessionKey(event, mac, shortcutChord(keys, "session-chips"));
	if (move === null) return false;
	event.preventDefault();
	if (move === "chips") document.getElementById(sessionChipId(id))?.focus();
	else store.stepSession(id, move === "next" ? 1 : -1);
	return true;
}

/** The key that finds text in this terminal, while that is turned on in Settings, Terminal: whether this was it. Off, the program gets it. */
export function handleFindKey(store: AppStore, id: string, terminal: Pick<Terminal, "getSelection">, event: KeyboardEvent, mac: boolean): boolean {
	if (!takesTerminalFindKey(event, store.getState().preferences, mac)) return false;
	event.preventDefault();
	requestTerminalFind(id, terminal.getSelection());
	return true;
}

/** Shift+Enter sends what Alt+Enter does, so agent CLIs add a new line instead of submitting: whether this was it. Stopping the key press keeps the browser from also sending a plain Enter. */
export function handleNewLineKey(terminal: Terminal, event: KeyboardEvent): boolean {
	if (!newLineKey(event)) return false;
	event.preventDefault();
	terminal.input(NEW_LINE_INPUT);
	return true;
}

/** Copy and paste keys act on the terminal's selection and the clipboard: whether this was one. */
/** A row of the buffer as cells, for finding paths that may wrap onto the next rows. Undefined past either end. */
export function bufferRow(buffer: { getLine(index: number): { length: number; isWrapped: boolean; getCell(column: number): { getChars(): string; getWidth(): number } | undefined } | undefined }, index: number): TerminalRow | undefined {
	const line = index < 0 ? undefined : buffer.getLine(index);
	if (!line) return undefined;
	const cells: Cell[] = [];
	for (let column = 0; column < line.length; column++) {
		const cell = line.getCell(column);
		cells.push({ chars: cell?.getChars() ?? "", width: cell?.getWidth() ?? 1 });
	}
	return { cells, wrapped: line.isWrapped };
}

/** What a released press copies (issue 415): the selection it made, as copied text, or null when it made none. */
export function releasedSelection(terminal: Pick<Terminal, "getSelectionPosition" | "hasSelection" | "getSelection">, made: TerminalPress): string | null {
	const after = terminal.getSelectionPosition() ?? null;
	if (!terminal.hasSelection() || !pressMadeSelection(made, after)) return null;
	return textToCopy(terminal.getSelection());
}

export function handleClipboardKey(store: AppStore, terminal: Terminal, event: KeyboardEvent, mac: boolean): boolean {
	const action = clipboardKey(event, mac);
	if (action === null) return handleCtrlClipboardKey(store, terminal, event, mac);
	event.preventDefault();
	if (action === "copy" && terminal.hasSelection()) void store.copyText(terminal.getSelection());
	// `paste` marks it as pasted for programs that ask to know, so a pasted line is not run by itself.
	if (action === "paste") void store.pasteText().then(text => text && terminal.paste(text));
	return true;
}

/** What a terminal sends the program for Ctrl+V. */
const CTRL_V_INPUT = "\x16";

/** Ctrl+C and Ctrl+V while they copy and paste (issue 901), read from the preference at each press: whether this was one that the program must not get. */
function handleCtrlClipboardKey(store: AppStore, terminal: Terminal, event: KeyboardEvent, mac: boolean): boolean {
	const action = ctrlClipboardKey(event, mac, store.getState().preferences.terminalCtrlCopyPaste);
	if (action === "copy") return copyWithCtrlC(store, terminal, event);
	if (action === null) return false;
	event.preventDefault();
	// With no text to paste, such as an image, the program gets the key: agents read the image from the clipboard themselves.
	void store.pasteText().then(text => text ? terminal.paste(text) : terminal.input(CTRL_V_INPUT));
	return true;
}

/** Ctrl+C copies what is selected. With nothing selected it is the program's, which it stops. */
function copyWithCtrlC(store: AppStore, terminal: Terminal, event: KeyboardEvent): boolean {
	const text = terminal.getSelection();
	if (text === "") return false;
	event.preventDefault();
	void store.copyText(text);
	// Unselected, so the next Ctrl+C stops the program, but only as a key is let go: held down, the key repeats, and must not stop it.
	const element = terminal.element;
	const letGo = () => {
		element?.removeEventListener("keyup", letGo, true);
		element?.removeEventListener("focusout", letGo, true);
		terminal.clearSelection();
	};
	element?.addEventListener("keyup", letGo, true);
	// The release goes elsewhere when the keyboard does, and must not wait here for a later selection.
	element?.addEventListener("focusout", letGo, true);
	return true;
}

/** The size xterm's fit proposes, or null when it could not measure the pane or its cells. */
export function wholeSize(proposed: { cols: number; rows: number } | undefined): { cols: number; rows: number } | null {
	if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return null;
	return { cols: proposed.cols, rows: proposed.rows };
}

/** The size that fits a pane, or null for one that is not drawn: it has no size, and fitting it would shrink the session to nothing. */
export function drawnSize(host: Pick<HTMLElement, "isConnected" | "clientWidth" | "clientHeight">, propose: () => { cols: number; rows: number } | undefined): { cols: number; rows: number } | null {
	if (!host.isConnected || host.clientWidth === 0 || host.clientHeight === 0) return null;
	return wholeSize(propose());
}

/** Over a terminal that a phone has at its own width, so an empty half of a pane is no riddle. */
export const PHONE_WIDTH_NOTE = "Sized for a phone. Click or type to use this width.";

/** Whether a key pressed in a terminal is use of its session (issue 1161): the program gets it, or it pastes or breaks a line. Not a key held for another, a shortcut of the app, or a copy. */
export function usesTerminal(event: KeyboardEvent, took: boolean, mac: boolean, ctrlCopyPaste: boolean): boolean {
	if (event.type !== "keydown" || ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"].includes(event.key)) return false;
	return !took || newLineKey(event) || clipboardKey(event, mac) === "paste" || ctrlClipboardKey(event, mac, ctrlCopyPaste) === "paste";
}

/** Draws a terminal at its pane's own size, or wider while a phone lends it more columns (issue 862), or at a phone's own width, also a narrower one (issue 1161). */
export function showTerminalSize(terminal: Pick<Terminal, "cols" | "rows" | "resize">, host: { classList: Pick<DOMTokenList, "toggle">; parentElement: { scrollLeft: number } | null }, own: { cols: number; rows: number }, lent: number, fits = false): void {
	const cols = fits ? lent : Math.max(own.cols, lent);
	host.classList.toggle("lent", cols > own.cols);
	host.classList.toggle("phone-fits", fits);
	// Back to the pane's own width, nothing is left to scroll to.
	if (cols <= own.cols && host.parentElement) host.parentElement.scrollLeft = 0;
	if (terminal.cols !== cols || terminal.rows !== own.rows) terminal.resize(cols, own.rows);
}

function createView(store: AppStore, id: string): TerminalView {
	const host = document.createElement("div");
	host.className = "terminal-host";
	const mac = isMac();
	const links = terminalLinks(url => void store.openLink(url), mac);
	const terminal = new Terminal({
		...appearanceOptions(terminalAppearance()),
		fontWeight: "400",
		fontWeightBold: "600",
		lineHeight: TERMINAL_LINE_HEIGHT,
		cursorBlink: true,
		scrollback: 10000,
		// A glyph from a stand-in font, such as a prompt's icon, is scaled into its cell instead of being cut at the edge.
		rescaleOverlappingGlyphs: true,
		// The width table (./terminal-widths.ts) is a proposed part of xterm's API.
		allowProposedApi: true,
		// The theme's, and they follow it: xterm redraws at once, keeping the screen and the scrollback.
		theme: { ...terminalColors() },
		minimumContrastRatio: TERMINAL_MINIMUM_CONTRAST,
	});
	terminals.set(id, terminal);
	const fitAddon = new FitAddon();
	terminal.loadAddon(fitAddon);
	// Links that programs mark (OSC 8) open as plain ones do, never inside the app's own window.
	watchWebLinks(terminal, {
		activate: (event, uri) => links.activate(event, uri),
		hover: () => links.hover(),
		leave: () => links.leave(),
	});
	// File paths, such as `docs/plan.md` or `src/a.ts:45` an agent wrote, open in the file viewer of the session's worktree with a plain click: they stay in the app.
	// A path that wraps onto the next rows is one link over all of them (`pathsOnRow`), whichever row the pointer is on.
	const rowAt = (index: number): TerminalRow | undefined => bufferRow(terminal.buffer.active, index);
	// The shell's current folder, when it reports it through OSC 7 (only shells and prompts set up to send it do), so a path it prints relative to it opens (issue 535).
	let shellFolder: string | null = null;
	terminal.parser.registerOscHandler(7, data => {
		shellFolder = shellFolderOfOsc7(data);
		return true;
	});
	terminal.registerLinkProvider({
		provideLinks(row, callback) {
			const found = pathsOnRow(rowAt, row - 1);
			callback(found.length === 0 ? undefined : found.map(({ found: path, start, end }) => ({
				range: { start, end },
				text: path.path,
				activate: (event: MouseEvent) => links.activateFile(event, () => {
					event.preventDefault();
					const worktree = store.getState().terminals.find(session => session.id === id)?.worktree;
					// A line written after the path, as in `src/a.ts:45:4`, puts the caret there. A bare name, as `RegisterTest.php:25`, is looked for.
					if (worktree) void store.openTerminalPath(worktree, path.path, placeOf(path), shellFolder);
				}),
				hover: () => links.hover("file"),
				leave: () => links.leave(),
			})));
		},
	});
	terminal.onData(data => store.writeTerminal(id, data));
	// The pane's own size, as the window asks it of the session (`fit`). Never the lent width: xterm may be wider than the pane while a phone lends columns (issue 862).
	let own = { cols: terminal.cols, rows: terminal.rows };
	const lentColumns = () => store.getState().terminals.find(session => session.id === id)?.phoneColumns ?? 0;
	// xterm is as wide as the pane or the columns a phone lends, whichever is more, and the pane scrolls sideways within itself (the `lent` class).
	const thisSession = () => store.getState().terminals.find(session => session.id === id);
	const phoneFits = () => thisSession()?.phoneFits === true;
	const showSize = () => showTerminalSize(terminal, host, own, lentColumns(), phoneFits());
	// Shown by the stylesheet while a phone has the session at its own width.
	const phoneNote = document.createElement("p");
	phoneNote.className = "terminal-phone-note";
	phoneNote.textContent = PHONE_WIDTH_NOTE;
	host.append(phoneNote);
	let shownLent = lentColumns();
	let shownFits = phoneFits();
	showSize();
	// At once, also while the view is off screen: the session's pseudo terminal has this width now, and what it prints is for it.
	const stopLent = store.subscribe(() => {
		const lent = lentColumns();
		const fits = phoneFits();
		if (lent === shownLent && fits === shownFits) return;
		shownLent = lent;
		shownFits = fits;
		showSize();
	});
	terminal.attachCustomKeyEventHandler(event => {
		const appKeys = [
			() => tilingKeyHook.current?.(event),
			// The app's shortcuts, by the keys set in Settings, Shortcuts, are never sent to the program.
			() => terminalLeavesToApp(event, store.getState(), mac),
			() => handleSessionKey(store, id, event, mac),
			() => handleFindKey(store, id, terminal, event, mac),
			() => handleNewLineKey(terminal, event),
		];
		const took = appKeys.some(takes => takes()) || handleClipboardKey(store, terminal, event, mac);
		if (usesTerminal(event, took, mac, store.getState().preferences.terminalCtrlCopyPaste)) store.useTerminal(id);
		return !took;
	});
	// Copy on select (issue 415): what a press selected is copied once, as the button is released.
	// A press that started while a program takes the mouse, without Shift, copies nothing: the program copies by itself.
	// Only a selection the press made counts: xterm cleared the old one as the press started, or the press moved it, as Shift extends it.
	// A press xterm never saw, such as one under the last row, leaves an old selection alone, so it is not copied again over something copied since.
	let press: TerminalPress | null = null;
	host.addEventListener("mousedown", event => {
		press = null;
		if (event.button !== 0 || !store.getState().preferences.copyOnSelect) return;
		if (!terminalCopies(terminal.modes.mouseTrackingMode, forcesSelection(event, mac))) return;
		press = { before: terminal.getSelectionPosition() ?? null, cleared: false };
	}, { capture: true });
	// Heard after xterm's own listener on its element, unless a press on a link was kept from the program.
	host.addEventListener("mousedown", () => {
		if (press !== null) press.cleared = !terminal.hasSelection();
	});
	// As the button is released, so the text does not move under a press, and not after one that selected text to copy.
	host.addEventListener("mouseup", () => {
		if (!terminal.hasSelection()) store.useTerminal(id);
	});
	host.addEventListener("paste", () => store.useTerminal(id), { capture: true });
	// The window hears the release after xterm's own listener on the document has ended the selection.
	const onRelease = (event: MouseEvent) => {
		const made = press;
		if (event.button !== 0 || made === null) return;
		press = null;
		const text = releasedSelection(terminal, made);
		if (text !== null) void store.copyText(text);
	};
	window.addEventListener("mouseup", onRelease);
	let opened = false;
	/**
	 * The WebGL drawing, held only while the terminal is on screen and the
	 * lender gives it a context, because a window gets a limited number of
	 * them (./webgl-lender.ts). It draws faster than the elements xterm falls
	 * back to, lands every cell on whole device pixels at any display scale,
	 * and draws lines and blocks itself so boxes join with no gaps between rows.
	 */
	let webgl: { addon: WebglAddon; canvas: HTMLCanvasElement | null; at: number } | null = null;
	/** Off once WebGL could not start for this terminal; other terminals still try. */
	let webglWorks = true;
	/** On once the web view took its context back, until it has the keyboard again. */
	let waitsForFocus = false;
	/** The pane typed in asks again for a context the web view took, once it held that one long enough. */
	let retry: ReturnType<typeof setTimeout> | undefined;
	const drawWithElements = () => {
		const held = webgl;
		if (held === null) return;
		webgl = null;
		// xterm draws with elements again; they are drawn in the next animation frame, before the window paints.
		held.addon.dispose();
		// xterm leaves the context to the garbage collector, and until then the web view counts it among its 16.
		held.canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
	};
	const lost = (held: NonNullable<typeof webgl>) => {
		if (webgl !== held) return;
		webgl = null;
		held.addon.dispose();
		waitsForFocus = true;
		// Asked for again by itself only by the pane typed in, and not sooner than its last one was held, so a context the web view keeps taking is not asked for again and again.
		if (!host.contains(document.activeElement)) return;
		clearTimeout(retry);
		retry = setTimeout(() => {
			waitsForFocus = false;
			webglLender.arrange();
		}, Math.max(0, held.at + WEBGL_RETRY_MILLISECONDS - performance.now()));
	};
	const drawWithWebgl = () => {
		if (webgl !== null || !webglWorks) return;
		let addon: WebglAddon | undefined;
		try {
			addon = new WebglAddon();
			terminal.loadAddon(addon);
		} catch {
			// Disposed, or xterm keeps it among its addons.
			addon?.dispose();
			webglWorks = false;
			return;
		}
		const held = { addon, canvas: host.querySelector<HTMLCanvasElement>(".xterm-screen > canvas:not(.xterm-link-layer)"), at: performance.now() };
		webgl = held;
		// The web view took the context: elements draw at once, not after the 3 seconds the addon waits for it to come back, with nothing on screen.
		held.canvas?.addEventListener("webglcontextlost", () => lost(held), { once: true });
		addon.onContextLoss(() => lost(held));
	};
	const contexts = {
		holds: () => webgl !== null,
		wants: () => webglWorks && !waitsForFocus,
		take: drawWithWebgl,
		release: drawWithElements,
	};
	// The keyboard moved into this terminal: it is first in line for a context, and takes one back if it lost it.
	host.addEventListener("focusin", () => {
		clearTimeout(retry);
		waitsForFocus = false;
		webglLender.focus(id);
	});
	const stopColors = watchTerminalColors(colors => {
		terminal.options.theme = { ...colors };
	});
	// A new font or size changes the cells, so the terminal fits again once the font is there, and the session hears its new size.
	let disposed = false;
	const stopAppearance = watchTerminalAppearance(appearance => {
		void terminalFontReady(appearance).then(() => {
			// A later change that came in meanwhile is the one to draw.
			if (disposed || appearance !== terminalAppearance()) return;
			Object.assign(terminal.options, appearanceOptions(appearance));
			view.fit();
		});
	});
	// While text printed a while ago is drawn, the questions in it go unanswered: the answer would reach whatever runs now.
	const writer = createDrawWriter(terminal);
	// A program's own copy (OSC 52, issue 1125), only while the setting is on, and never from old text, which would put back what was copied long ago.
	watchProgramCopies(terminal.parser, () => store.getState().preferences.terminalProgramCopy && !writer.drawingOld(), text => void store.copyText(text));
	// Changing the size for a moment makes a full-screen program draw its whole screen again (../shared/terminal-redraw.ts).
	const later = (milliseconds: number, run: () => void) => {
		const timer = setTimeout(run, milliseconds);
		return () => clearTimeout(timer);
	};
	const sizes = createPaneSizes({
		size: () => ({ ...own }),
		resize: (cols, rows) => store.resizeTerminal(id, cols, rows),
		wholeScreen: () => drawsWholeScreen(terminal.buffer.active.type === "alternate", thisSession()),
		later,
		now: () => performance.now(),
	});
	const stopRedrawRequests = onRedrawRequest(id, () => sizes.nudge());
	// Emoji and other wide characters take the two cells that programs count for them, so a full-screen program's columns line up.
	// What is printed keeps its cells when the setting changes, so a full-screen program is made to draw its screen again.
	const stopWidths = followTerminalWidths(store, terminal, () => {
		terminal.clearTextureAtlas();
		if (opened && drawsWholeScreen(terminal.buffer.active.type === "alternate", thisSession())) sizes.nudge();
	});
	const draws = createShownDraws({
		watch: draw => store.watchTerminal(id, (part, done) => {
			// Before it is drawn: a pane that is not focused draws it later.
			// Text read afresh was printed before the change.
			if (!part.reset) sizes.heard(part.data);
			draw(part, done);
		}),
		write: (draw, replay, done) => writer.write(draw, replay, () => {
			// The terminal is fitted to its place before this (by `done` when what was kept is drawn, at once on a fresh read), so the nudge starts from its size there.
			done();
			// Text read afresh starts somewhere in the middle, so a full-screen program is drawn from half a picture.
			if (redrawsAfter(draw, thisSession())) sizes.nudge();
		}),
		limit: SCROLLBACK_LIMIT,
		pace: { every: UNFOCUSED_DRAW_MILLISECONDS, later },
	});
	// A pane that is not the focused one draws less often (issue 842), but never while the keyboard is in its terminal: what is typed there shows at once.
	let paneFocused = true;
	let keyboardIn = false;
	const pace = () => draws.focus(paneFocused || keyboardIn);
	host.addEventListener("focusin", () => {
		keyboardIn = true;
		pace();
	});
	host.addEventListener("focusout", event => {
		keyboardIn = event.relatedTarget instanceof Node && host.contains(event.relatedTarget);
		pace();
	});

	const view: TerminalView = {
		attach(container, focused = false) {
			container.appendChild(host);
			// xterm measures its font when it opens, so it opens the first time it is on screen.
			if (!opened) {
				terminal.open(host);
				opened = true;
				// xterm opens links from presses on its screen, and tells a program that tracks the mouse of them on the element around it.
				// Stopped on the way out, a press that opens a link here never reaches that program, so it cannot open the link a second time.
				host.querySelector(".xterm-screen")?.addEventListener("mousedown", event => {
					const press = event as MouseEvent;
					if (links.keepsFromProgram(press, terminal.modes.mouseTrackingMode !== "none")) press.stopPropagation();
				});
			}
			webglLender.show(id, contexts, focused);
			// What was printed off screen was printed at the old size, so it is drawn before the terminal fits its place.
			draws.show(() => view.fit());
		},
		detach() {
			// Taken off the page, it may lose the keyboard without hearing it.
			keyboardIn = false;
			draws.hide();
			webglLender.hide(id);
			host.remove();
		},
		fit() {
			const proposed = drawnSize(host, () => fitAddon.proposeDimensions());
			if (proposed === null) return;
			own = proposed;
			// Fitting as before keeps xterm's own redraw of the screen; with columns lent it is wider than the pane, so `showSize` sizes it.
			if (lentColumns() <= own.cols && !phoneFits()) fitAddon.fit();
			showSize();
			sizes.fitted();
		},
		focus() {
			terminal.focus();
		},
		prefer() {
			webglLender.focus(id);
		},
		paste(text) {
			store.useTerminal(id);
			terminal.paste(text);
		},
		setFocused(focused) {
			paneFocused = focused;
			pace();
		},
		find: options => createTerminalFind(terminal, options),
		setInput(enabled) {
			terminal.options.disableStdin = !enabled;
			terminal.options.cursorBlink = enabled;
		},
		dispose() {
			disposed = true;
			window.removeEventListener("mouseup", onRelease);
			draws.stop();
			stopRedrawRequests();
			sizes.dispose();
			writer.dispose();
			stopColors();
			stopAppearance();
			stopLent();
			stopWidths();
			clearTimeout(retry);
			webglLender.remove(id);
			terminal.dispose();
			terminals.delete(id);
			host.remove();
		},
	};
	return view;
}

/** The view of a session, made the first time it is asked for. */
export function terminalView(store: AppStore, id: string): TerminalView {
	let view = views.get(id);
	if (!view) {
		view = createView(store, id);
		views.set(id, view);
	}
	return view;
}

/** Let go of the views of sessions that are gone. */
export function keepTerminalViews(ids: ReadonlySet<string>): void {
	for (const [id, view] of views) {
		if (ids.has(id)) continue;
		view.dispose();
		views.delete(id);
	}
}
