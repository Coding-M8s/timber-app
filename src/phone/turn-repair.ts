import { isZoomed } from "./keyboard";

/**
 * Turning an iPhone (issue 1159): the words for a screen that does not turn, and a repair of the home-screen app after
 * it has turned. iOS can leave the app's page shorter than its window, with an empty band where the clock was and taps
 * that land beside what they touch (webkit.org/b/322083). Writing the viewport tag again makes it lay the page out anew.
 */

/** What the phone's Settings say. A page cannot read the rotation lock, so this is said to everyone with an iPhone or iPad. */
export const TURN_HELP = {
	title: "If the screen does not turn",
	tab: "Turn off Portrait Orientation Lock in Control Center (Rotation Lock on an iPad).",
	app: "Turn off Portrait Orientation Lock in Control Center (Rotation Lock on an iPad). If only this app does not turn, close it and open it again, or use Timber in Safari. Do the same, with the phone upright, if a turn leaves an empty strip. If the keyboard covers what you type, leave the app and come back.",
};

/** The note for this phone, or null where it is no iPhone or iPad. */
export function turnHelp(phone: { apple(): boolean; ownApp(): boolean }): { title: string; note: string } | null {
	if (!phone.apple()) return null;
	return { title: TURN_HELP.title, note: phone.ownApp() ? TURN_HELP.app : TURN_HELP.tab };
}

/** What the page says of its size. */
export interface PageSize {
	innerWidth: number;
	innerHeight: number;
	clientHeight: number;
	pageTop: number;
	scale: number;
}

/** The size of `window`'s page, or a stand-in's. */
export function pageSize({ innerWidth, innerHeight, scrollY, visualViewport, document }: {
	innerWidth: number;
	innerHeight: number;
	scrollY: number;
	visualViewport: Pick<VisualViewport, "pageTop" | "scale"> | null;
	document: { documentElement: { clientHeight: number } };
}): PageSize {
	const { pageTop, scale } = visualViewport ?? { pageTop: scrollY, scale: 1 };
	return { innerWidth, innerHeight, clientHeight: document.documentElement.clientHeight, pageTop: Math.min(scrollY, pageTop), scale };
}

/**
 * Whether the page was left shorter than its window, or starting below its top. A pinch zoom says nothing of it. Its
 * height says so only sideways: upright, an iPhone's `clientHeight` can stay short of a page that fills the screen (issue 1187).
 */
export const leftShort = ({ innerWidth, innerHeight, clientHeight, pageTop, scale }: PageSize): boolean =>
	!isZoomed(scale) && ((innerWidth > innerHeight && clientHeight < innerHeight - 1) || pageTop < -1);

const sameSize = (a: PageSize, b: PageSize): boolean => a.innerWidth === b.innerWidth && a.innerHeight === b.innerHeight && a.clientHeight === b.clientHeight && a.pageTop === b.pageTop;

/** The viewport tag without its `viewport-fit`, which is what makes iOS lay the page out anew. */
export const withoutFit = (content: string): string => content.split(",").filter(part => !part.trim().startsWith("viewport-fit")).join(",");

/** The browser, as the repair sees it, or a test's stand-in. */
export interface TurnPage {
	window: EventTarget;
	document: EventTarget & { visibilityState: string };
	size(): PageSize;
	/** Whether a text field has the focus, so the keyboard may be open. */
	typing(): boolean;
	/** Whether a finger is on the page. */
	touched(): boolean;
	/** The viewport tag. */
	tag: { content: string };
	/** The tag was written again, which a problem report tells of. */
	rewrote?(): void;
	/** Run `act` after `ms`. Answers how to stop it. */
	after(ms: number, act: () => void): () => void;
}

/** The page settles about a second after a turn, so it is looked at more than once. */
const LOOK_EVERY_MS = 500;
const LOOKS = 8;
/** How long the tag is without its `viewport-fit`. Shorter than a Terminal waits before it asks for columns (use-lend-columns.ts). */
const REWRITE_MS = 50;
const REPAIRS = 2;

/**
 * Looks at the page for a while after each turn, each return to the front, and each time a text field is left, and
 * writes the viewport tag again when two looks one after the other found it short the same way: a page that bounces at
 * its end is not. Never while a finger is down or the keyboard may be open. Answers how to stop.
 */
export function watchTurns(page: TurnPage): () => void {
	const content = page.tag.content;
	let stopLooking = () => {};
	let stopRewrite = () => {};
	const restore = () => {
		stopRewrite();
		if (page.tag.content !== content) page.tag.content = content;
	};
	const rewrite = () => {
		page.tag.content = withoutFit(content);
		page.rewrote?.();
		stopRewrite = page.after(REWRITE_MS, restore);
	};
	const start = () => {
		stopLooking();
		let before: PageSize | null = null;
		let repairs = 0;
		const look = (left: number) => {
			const size = page.size();
			const short = !page.touched() && !page.typing() && leftShort(size);
			const twice = short && before !== null && sameSize(before, size);
			before = short && !twice ? size : null;
			if (twice) {
				repairs += 1;
				rewrite();
			}
			if (left > 1 && repairs < REPAIRS) stopLooking = page.after(LOOK_EVERY_MS, () => look(left - 1));
		};
		stopLooking = page.after(LOOK_EVERY_MS, () => look(LOOKS));
	};
	const shown = () => {
		if (page.document.visibilityState === "visible") return start();
		stopLooking();
		restore();
	};
	const heard: [EventTarget, string, () => void][] = [
		[page.window, "orientationchange", start],
		[page.document, "visibilitychange", shown],
		[page.document, "focusout", start],
	];
	for (const [target, name, act] of heard) target.addEventListener(name, act);
	start();
	return () => {
		for (const [target, name, act] of heard) target.removeEventListener(name, act);
		stopLooking();
		restore();
	};
}
