/**
 * How much of the screen the phone's keyboard covers (issue 862, after issue 450), so the Terminal screen ends
 * above it and the field stays in sight. Pure, so it is tested without a window.
 */

/** What `window` and its `visualViewport` say. */
export interface ViewportReading {
	innerHeight: number;
	height: number;
	offsetTop: number;
	scale: number;
	/** The keyboard is known to be closed, whatever was read before (issue 1159). */
	closed?: boolean;
}

/** Above this the page is pinch zoomed. Chrome and Safari rest a little off 1. */
const ZOOMED = 1.01;

export const isZoomed = (scale: number): boolean => scale > ZOOMED;

/** The layout's height less the visible part's. While pinch zoomed, `previous`: a zoom shrinks the visible part too and is no keyboard. */
export function keyboardInset(reading: ViewportReading, previous: number): number {
	if (isZoomed(reading.scale)) return previous;
	return Math.max(0, Math.round(reading.innerHeight - reading.height - reading.offsetTop));
}

/** Above this many pixels the keyboard is open: the stripes some phones keep above the home bar are not. */
const KEYBOARD_OPEN = 60;

export const keyboardIsOpen = (inset: number): boolean => inset > KEYBOARD_OPEN;

/** The Terminal screen's `data-keyboard` mark: "open" while the keyboard is open, none otherwise. */
export const keyboardMark = (inset: number): "open" | undefined => openMark(keyboardIsOpen(inset));
export const openMark = (open: boolean): "open" | undefined => open ? "open" : undefined;

/** The page a reading is taken of: `window`, or a test's stand-in. */
export interface PageMeasures {
	innerWidth: number;
	innerHeight: number;
	document: { documentElement: { clientWidth: number; clientHeight: number }; activeElement?: { matches(selector: string): boolean } | null };
}

const TEXT_FIELD = "input, textarea, select, [contenteditable]:not([contenteditable=false])";

/** Whether something that takes text has the focus: a phone's keyboard is open for nothing else. */
export const hasTextFocus = (page: Pick<PageMeasures, "document">): boolean => page.document.activeElement?.matches(TEXT_FIELD) === true;

/**
 * Reads the page's visible part. While pinch zoomed a reading says nothing of the keyboard, so the last one from before
 * the zoom stands; but not once the phone was turned (issue 954), also when it is turned back: that keyboard's height belongs to the other way, and
 * would leave a strip of the screen. So a zoomed page that was turned is read as if it were not zoomed: the visible
 * part times the zoom, against the page's own size, which a zoom does not change.
 *
 * After a turn an iPhone's home-screen app (`ownApp`) can keep the visible part of a keyboard that is closed
 * (webkit.org/b/259902), or say a height below zero (webkit.org/b/336381). Such a height is no reading anywhere, and in
 * the app the keyboard counts as closed while no text field has the focus: the screen is then the whole page (issue 1159).
 */
export function viewportReader(page: PageMeasures, viewport: Pick<VisualViewport, "height" | "offsetTop" | "scale">, ownApp = false): () => ViewportReading & { innerWidth: number } {
	let width: number | null = null;
	let turned = false;
	return () => {
		const { clientWidth, clientHeight } = page.document.documentElement;
		const { height, offsetTop, scale } = viewport;
		if (!(height > 0) || (ownApp && !hasTextFocus(page))) {
			width = clientWidth;
			turned = false;
			const whole = Math.max(page.innerHeight, clientHeight);
			return { innerWidth: page.innerWidth, innerHeight: whole, height: whole, offsetTop: 0, scale: 1, closed: true };
		}
		// Until the page is no longer zoomed: turned back, what was last measured is the other way's.
		turned = isZoomed(scale) && (turned || (width !== null && width !== clientWidth));
		if (turned) {
			const seen = height * scale;
			// The browser's own bars are no keyboard.
			return { innerWidth: clientWidth, innerHeight: clientHeight, height: keyboardIsOpen(clientHeight - seen) ? seen : clientHeight, offsetTop: 0, scale: 1 };
		}
		if (!isZoomed(scale)) width = clientWidth;
		return { innerWidth: page.innerWidth, innerHeight: page.innerHeight, height, offsetTop, scale };
	};
}

/** Hear every change of the page's visible part, and once at the start. Answers how to stop. */
export function watchViewport(viewport: VisualViewport, changed: () => void): () => void {
	viewport.addEventListener("resize", changed);
	viewport.addEventListener("scroll", changed);
	changed();
	return () => {
		viewport.removeEventListener("resize", changed);
		viewport.removeEventListener("scroll", changed);
	};
}

/** How long after a field is left the page is read again: the focus may only be on its way to another field. */
const LEFT_FIELD_MS = 100;

/** `watchViewport`, and in an iPhone's home-screen app also each time a text field is entered or left, since there the focus says whether the keyboard is closed. */
export function watchKeyboard(viewport: VisualViewport, fields: EventTarget, ownApp: boolean, changed: () => void): () => void {
	const stopViewport = watchViewport(viewport, changed);
	if (!ownApp) return stopViewport;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const entered = () => {
		clearTimeout(timer);
		changed();
	};
	const left = () => {
		clearTimeout(timer);
		timer = setTimeout(changed, LEFT_FIELD_MS);
	};
	fields.addEventListener("focusin", entered);
	fields.addEventListener("focusout", left);
	return () => {
		stopViewport();
		clearTimeout(timer);
		fields.removeEventListener("focusin", entered);
		fields.removeEventListener("focusout", left);
	};
}

/** Where the screen goes while the keyboard is open (issue 949), in the page's own pixels. */
export interface VisiblePart {
	top: number;
	height: number;
}

/** What is remembered between readings: the tallest the page was at this width, and where the screen goes. */
export interface VisibleState {
	width: number;
	tallest: number;
	part: VisiblePart | null;
}

export const NO_KEYBOARD: VisibleState = { width: 0, tallest: 0, part: null };

/**
 * The visible part of the page exactly, while the keyboard is open: an iPhone may push the page up under the clock
 * (`offsetTop`), and says different heights to `100dvh`, `innerHeight` and the visible part, so a height worked out
 * from two of them leaves a gap. Open means a good deal less shows than the tallest seen at this width. While pinch
 * zoomed nothing changes. Null, the whole screen, when it is closed. A keyboard known to be closed starts the tallest anew.
 */
export function visiblePart({ innerWidth, innerHeight, height, offsetTop, scale, closed = false }: ViewportReading & { innerWidth: number }, before: VisibleState): VisibleState {
	if (isZoomed(scale)) return before;
	const tallest = Math.max(innerHeight, height, !closed && before.width === innerWidth ? before.tallest : 0);
	const part = keyboardIsOpen(tallest - height) ? { top: offsetTop, height } : null;
	const same = part?.top === before.part?.top && part?.height === before.part?.height;
	return same && before.width === innerWidth && before.tallest === tallest ? before : { width: innerWidth, tallest, part };
}

/** The terminal screen's place while it is typed into directly: exactly that part, or its own whole height. */
export const partStyle = (part: VisiblePart | null) => part === null ? undefined : { position: "fixed", left: 0, right: 0, top: part.top, height: part.height } as const;

/** Open the phone's keyboard on a field, inside the tap that asks for it, as an iPhone needs. A field that kept the focus after Android's back button is blurred first, or the keyboard would stay closed. */
export function showKeyboard(field: { blur(): void; focus(options: FocusOptions): void } | null, open: boolean): void {
	if (!open) field?.blur();
	field?.focus({ preventScroll: true });
}
