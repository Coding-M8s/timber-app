import { hasTextFocus, keyboardInset, keyboardIsOpen } from "./keyboard";
import { type PageSample, type ReportLog, createReportLog } from "./report-log";
import { SIDEWAYS_QUERY } from "./sideways";

/**
 * Watches the page for a problem report (issue 1188, see docs/phone.md) and
 * writes what happens into the last minute (src/phone/report-log.ts).
 *
 * What goes in is the browser's numbers, the names of events, the screen's
 * name, and for a focus or a touch the element's tag, input type and classes.
 * Never a value, a text, a label, an address, a data attribute, or a key event.
 * On the key row and the answer buttons not even the place of a touch: which
 * one was touched is what was typed.
 */

/** After a turn the page settles late, so it is looked at again. */
export const AFTER_TURN_MS = [250, 750, 1500, 4500];
/** Where a place would say what was pressed. */
const KEYS = ".key-bar";
const ANSWERS = ".answers, .card-crew-answer";

/** The part of an element a focus or a touch is told by. */
export interface Touched {
	tagName: string;
	className?: unknown;
	type?: unknown;
	closest(selector: string): unknown;
}

/** An element in a few words, with whether its place may be told. */
export function describeTarget(target: unknown): { words: string; placed: boolean } {
	const element = target as Partial<Touched> | null;
	if (typeof element?.tagName !== "string" || typeof element.closest !== "function") return { words: "page", placed: true };
	if (element.closest(KEYS)) return { words: "key row", placed: false };
	if (element.closest(ANSWERS)) return { words: "answers", placed: false };
	const tag = element.tagName.toLowerCase();
	const type = tag === "input" && typeof element.type === "string" ? `[${element.type}]` : "";
	const classes = typeof element.className === "string" ? element.className.split(/\s+/).filter(Boolean).map(name => `.${name}`).join("") : "";
	return { words: `${tag}${type}${classes}`, placed: true };
}

/** The browser as the recorder sees it, or a test's stand-in. */
export interface ReportPage {
	window: EventTarget & { scrollY: number };
	document: EventTarget & { visibilityState: string };
	visual: (EventTarget & { offsetTop: number; pageTop: number }) | null;
	orientation: EventTarget | null;
	landscape: Pick<EventTarget, "addEventListener" | "removeEventListener">;
	sample(): PageSample;
	screenName(): string;
	/** Hear that the page's content changed. Answers how to stop. */
	observe(changed: () => void): () => void;
	/** Run `act` before the next draw. */
	frame(act: () => void): void;
	after(ms: number, act: () => void): () => void;
	now(): number;
}

/** The record of the page: what a report takes of it. */
export interface ReportRecorder {
	/** The last minute, and the page as it is now. */
	snapshot(): ReportSnapshot;
	/** Something the page did itself, such as writing its viewport tag again. */
	note(what: string): void;
	stop(): void;
}

export interface ReportSnapshot {
	at: number;
	screen: string;
	now: PageSample;
	entries: ReturnType<ReportLog["entries"]>;
}

type Heard = [target: ReportPage["landscape"] | null, name: string, act: (event: Event) => void];

export function createReportRecorder(page: ReportPage): ReportRecorder {
	const log = createReportLog(page.now);
	let keyboard: boolean | null = null;
	let screen = "";
	let waiting = false;
	let stopLater: (() => void)[] = [];

	function look(): void {
		waiting = false;
		const sample = page.sample();
		if (keyboard !== null && sample.keyboard !== keyboard) log.add({ what: sample.keyboard ? "keyboard opened" : "keyboard closed" });
		keyboard = sample.keyboard;
		log.add({ what: "sizes", sample });
	}

	/** One look for all that happens before the next draw. A hidden page draws nothing, so it is looked at at once. */
	function soon(): void {
		if (page.document.visibilityState !== "visible") return look();
		if (waiting) return;
		waiting = true;
		page.frame(look);
	}

	const told = (what: string, detail?: string) => {
		log.add({ what, ...(detail === undefined ? {} : { detail }) });
		soon();
	};

	function turned(what: string): void {
		log.turn(what);
		soon();
		for (const stop of stopLater) stop();
		stopLater = AFTER_TURN_MS.map(ms => page.after(ms, () => {
			log.add({ what: `${ms} ms after the turn`, sample: page.sample(), turn: true });
		}));
	}

	function touched(what: string, event: Event): void {
		const { words, placed } = describeTarget(event.target);
		const touches = (event as { changedTouches?: ArrayLike<{ clientX: number; clientY: number }> }).changedTouches;
		const first = touches?.[0];
		const place = placed && first !== undefined ? ` at ${Math.round(first.clientX)},${Math.round(first.clientY)}` : "";
		log.add({ what, detail: `${words}${place}, ${touches?.length ?? 0} finger(s)` });
	}

	function changed(): void {
		const name = page.screenName();
		if (name === screen) return;
		screen = name;
		told("screen", name);
	}

	const heard: Heard[] = [
		[page.window, "orientationchange", () => turned("orientationchange")],
		[page.orientation, "change", () => turned("screen orientation change")],
		[page.landscape, "change", () => turned("orientation media change")],
		[page.window, "resize", () => told("window resize")],
		[page.visual, "resize", () => told("visual viewport resize")],
		[page.visual, "scroll", () => log.add({ what: "visual viewport scroll", detail: `offset ${Math.round(page.visual!.offsetTop)}, page top ${Math.round(page.visual!.pageTop)}` })],
		[page.window, "scroll", () => log.add({ what: "page scroll", detail: `${Math.round(page.window.scrollY)}` })],
		[page.window, "pageshow", () => told("pageshow")],
		[page.window, "pagehide", () => told("pagehide")],
		[page.document, "visibilitychange", () => told("visibility", page.document.visibilityState)],
		[page.document, "focusin", event => told("focus in", describeTarget(event.target).words)],
		[page.document, "focusout", event => told("focus out", describeTarget(event.target).words)],
		[page.document, "touchstart", event => touched("touch start", event)],
		[page.document, "touchmove", event => touched("touch move", event)],
		[page.document, "touchend", event => touched("touch end", event)],
		[page.document, "touchcancel", event => touched("touch cancel", event)],
	];
	// Capture, so that a part of the page that keeps an event to itself is heard too; passive, so that nothing waits.
	const options = { capture: true, passive: true };
	// A scroll of a panel is not the page's: the window hears its own scroll without capture.
	for (const [target, name, act] of heard) target?.addEventListener(name, act, name === "scroll" ? { passive: true } : options);
	const stopObserving = page.observe(changed);
	screen = page.screenName();
	look();

	return {
		snapshot: () => ({ at: page.now(), screen: page.screenName(), now: page.sample(), entries: log.entries() }),
		note: what => log.add({ what }),
		stop() {
			for (const [target, name, act] of heard) target?.removeEventListener(name, act, name === "scroll" ? undefined : { capture: true });
			for (const stop of stopLater) stop();
			stopObserving();
		},
	};
}

/** The screen that shows: the innermost screen's element. */
const shownScreen = (document: Document): HTMLElement | null => [...document.querySelectorAll<HTMLElement>("main[data-screen]")].at(-1) ?? null;

/** An element out of sight whose sides are the CSS lengths a script cannot read. */
function probe(window: Window & typeof globalThis): () => Pick<PageSample, "safe" | "heights"> {
	const { document } = window;
	const element = document.createElement("div");
	element.setAttribute("aria-hidden", "true");
	element.style.cssText = "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;box-sizing:content-box;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
	document.body.append(element);
	const high = (length: string): number => {
		element.style.height = length;
		const { paddingTop, paddingBottom } = window.getComputedStyle(element);
		return Math.round(element.getBoundingClientRect().height - parseFloat(paddingTop) - parseFloat(paddingBottom));
	};
	return () => {
		const { paddingTop, paddingRight, paddingBottom, paddingLeft } = window.getComputedStyle(element);
		const safe = [paddingTop, paddingRight, paddingBottom, paddingLeft].map(side => Math.round(parseFloat(side) || 0)) as PageSample["safe"];
		return { safe, heights: [high("100dvh"), high("100lvh"), high("100svh")] };
	};
}

/** Safari before iOS 14 has only the older addListener on a media query. */
function changes(query: MediaQueryList): ReportPage["landscape"] {
	if (typeof query.addEventListener === "function") return query;
	return {
		addEventListener: (_: string, act: unknown) => query.addListener(act as () => void),
		removeEventListener: (_: string, act: unknown) => query.removeListener(act as () => void),
	};
}

/** The browser's own page. */
export function browserReportPage(window: Window & typeof globalThis): ReportPage {
	const { document, screen } = window;
	// Safari before iOS 13 has none.
	const visualViewport = window.visualViewport ?? null;
	const lengths = probe(window);
	const landscape = window.matchMedia("(orientation: landscape)");
	const boxOf = (element: HTMLElement | null): PageSample["box"] => {
		if (element === null) return null;
		const { x, y, width, height } = element.getBoundingClientRect();
		return [Math.round(x), Math.round(y), Math.round(width), Math.round(height)];
	};
	return {
		window, document,
		visual: visualViewport,
		orientation: screen.orientation ?? null,
		landscape: changes(landscape),
		sample() {
			const { documentElement } = document;
			const visual = visualViewport === null ? null : {
				width: Math.round(visualViewport.width), height: Math.round(visualViewport.height), offsetLeft: Math.round(visualViewport.offsetLeft),
				offsetTop: Math.round(visualViewport.offsetTop), pageTop: Math.round(visualViewport.pageTop), scale: Math.round(visualViewport.scale * 100) / 100,
			};
			const open = visualViewport !== null && hasTextFocus(window) && keyboardIsOpen(keyboardInset({ innerHeight: window.innerHeight, height: visualViewport.height, offsetTop: visualViewport.offsetTop, scale: visualViewport.scale }, 0));
			// An iPhone before iOS 16.4 has only the window's own angle.
			const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? null;
			return {
				inner: [window.innerWidth, window.innerHeight],
				client: [documentElement.clientWidth, documentElement.clientHeight],
				screen: [screen.width, screen.height],
				ratio: window.devicePixelRatio,
				visual,
				scrollY: Math.round(window.scrollY),
				angle,
				orientation: screen.orientation?.type ?? null,
				landscape: landscape.matches,
				sideways: window.matchMedia(SIDEWAYS_QUERY).matches,
				...lengths(),
				box: boxOf(shownScreen(document)),
				keyboard: open,
			};
		},
		screenName: () => shownScreen(document)?.getAttribute("data-screen") ?? "none",
		observe(changed) {
			const observer = new window.MutationObserver(changed);
			observer.observe(document.body, { childList: true, subtree: true });
			return () => observer.disconnect();
		},
		frame: act => void window.requestAnimationFrame(act),
		after(ms, act) {
			const timer = setTimeout(act, ms);
			return () => clearTimeout(timer);
		},
		now: () => Date.now(),
	};
}
