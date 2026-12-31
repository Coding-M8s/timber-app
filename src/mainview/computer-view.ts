import { HOSTED_MESSAGE, computerPartition } from "../shared/computers";
import type { ComputerPage, PageEvents } from "./computer-watch";

/**
 * The web view that shows another computer's page (issue 1649, decision 0006): Electrobun's `<electrobun-webview>`,
 * sandboxed, with a partition of its own, kept to that computer's origin. It is a native layer over the window's page,
 * placed where this element lies. It is made outside React, because it must not leave the document before Electrobun
 * has made the native view, or that view would be left behind.
 */

interface Frame {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The parts of Electrobun's element that are used. In a browser without Electrobun none of them is there. */
interface WebviewTag extends HTMLElement {
	on?(name: "host-message" | "dom-ready", listener: (event: CustomEvent) => void): void;
	toggleHidden?(hidden: boolean): void;
	/** Runs once the native view is made: from then on it can be hidden and removed. */
	setupObservers?(frame: Frame): void;
	_sync?: { options: { onSync(frame: Frame, masks: string): void } };
	/** Sends the element's place; `force` even when it has not changed. */
	syncDimensions?(force: boolean): void;
}

/**
 * Send again where the views in `parent` lie. The interface zoom resizes the window before the store has the new zoom,
 * so what was sent then was scaled by the old one, and nothing sends it again while the element stays where it is.
 */
export function placeViewsAgain(parent: HTMLElement): void {
	for (const tag of parent.children) (tag as WebviewTag).syncDimensions?.(true);
}

const scaled = (frame: Frame, by: number): Frame => ({ x: frame.x * by, y: frame.y * by, width: frame.width * by, height: frame.height * by });

/**
 * Electrobun 2.0.8 sends the element's place in CSS pixels, which the interface zoom makes larger on screen, so the
 * view would be drawn too small and over the title bar. Multiply what it sends, after its own clipping, which is in
 * CSS pixels too.
 */
function scaleFrames(tag: WebviewTag, zoom: () => number): void {
	const options = tag._sync?.options;
	if (options === undefined) return;
	const send = options.onSync;
	options.onSync = (frame, masks) => send(scaled(frame, zoom()), JSON.stringify((JSON.parse(masks) as Frame[]).map(mask => scaled(mask, zoom()))));
}

export function openComputerView(parent: HTMLElement, options: { id: string; name: string; origin: string; zoom: () => number }, events: PageEvents): ComputerPage {
	const tag = document.createElement("electrobun-webview") as WebviewTag;
	let made = false;
	let hidden = true;
	let gone = false;
	/** What the native view was last told, so it is told only of a change. */
	let told: boolean | null = null;

	const remove = () => {
		tag.toggleHidden?.(true);
		tag.remove();
	};
	const apply = () => {
		tag.style.visibility = hidden || gone ? "hidden" : "";
		if (!made || told === (hidden || gone)) return;
		told = hidden || gone;
		tag.toggleHidden?.(told);
	};

	const setup = tag.setupObservers?.bind(tag);
	if (setup !== undefined) {
		tag.setupObservers = frame => {
			setup(frame);
			scaleFrames(tag, options.zoom);
			made = true;
			if (gone) remove();
			else apply();
		};
	}

	tag.className = "computer-view";
	// Inline: Electrobun gives its element a size of 800 by 300 in a style of its own, which beats the app's layered ones.
	Object.assign(tag.style, { display: "block", width: "100%", height: "100%", background: "var(--bg-main)" });
	tag.setAttribute("aria-label", options.name);
	tag.setAttribute("sandbox", "");
	tag.setAttribute("partition", computerPartition(options.id));
	tag.setAttribute("navigation-rules", JSON.stringify(["^*", `${options.origin}/*`]));
	tag.setAttribute("src", `${options.origin}/`);
	apply();
	parent.append(tag);
	tag.on?.("host-message", event => {
		// The page is another computer's: all it can ask of this window is to be shown.
		if (!gone && event.detail === HOSTED_MESSAGE) events.hosted();
	});
	tag.on?.("dom-ready", () => {
		if (!gone) events.loading();
	});

	return {
		setHidden(next) {
			hidden = next;
			apply();
		},
		dispose() {
			gone = true;
			apply();
			// One whose native view is still being made is removed once it is.
			if (made || setup === undefined) remove();
		},
	};
}
