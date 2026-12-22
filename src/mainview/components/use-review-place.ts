import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { type ReportPart, type ReviewPlace, holdPart, personScrolled, shiftOfPart } from "../review-place";

const partOf = (element: HTMLElement): ReportPart => {
	const { top, height } = element.getBoundingClientRect();
	return { key: element.dataset.place!, top, height };
};

/** Whether a part is drawn: one in a closed section is not, and has no place to hold. */
const drawn = (element: HTMLElement) => element.checkVisibility();

/** Keeps `place` for the panel `box`: `put` scrolls it there, and `follow` first takes a scroll of the person's own. */
function keeper(box: HTMLElement, place: ReviewPlace) {
	/** Where the panel was when it was last read or put: anything else since is a scroll. */
	let known = box.scrollTop;
	const edge = () => box.getBoundingClientRect().top;
	const wrap = () => `${box.clientWidth} ${getComputedStyle(box).fontSize}`;
	const note = () => {
		known = box.scrollTop;
		place.held = holdPart(known, [...box.querySelectorAll<HTMLElement>("[data-place]")].filter(drawn).map(partOf), edge(), wrap());
	};
	/** The held part as it is drawn now, or null for the top, or when it is gone. */
	const heldNow = (): ReportPart | null => {
		const { part } = place.held;
		if (part.kind === "top") return null;
		const element = box.querySelector<HTMLElement>(`[data-place="${CSS.escape(part.row)}"]`);
		return element !== null && drawn(element) ? partOf(element) : null;
	};
	const put = () => {
		const now = heldNow();
		// What was held is gone, as a decision taken back or a section closed is: hold what is there instead.
		if (now === null && place.held.part.kind === "row") return note();
		const by = shiftOfPart(place.held, box.scrollTop, now, edge(), wrap());
		if (by !== null) box.scrollTop += by;
		known = box.scrollTop;
	};
	const scrolled = () => personScrolled(known, box.scrollTop, box.scrollHeight - box.clientHeight);
	return {
		put,
		follow: () => (scrolled() ? note() : put()),
		listen: () => {
			if (scrolled()) note();
		},
	};
}

/**
 * Holds the person's place in the Review tab (issue 1175): put back before
 * the first paint, and after everything that changes the report's height or
 * wraps its text again, as a sync, a decision, a picture, the panel's width,
 * and the text size do. Only the person's own scrolls change what is held.
 * The browser's own anchoring is off in ReviewPanel.css, as not every one
 * has it. `body` is the report inside the panel, whose size is watched.
 */
export function useReviewPlace(panel: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>, place: ReviewPlace | null): void {
	const kept = useRef<{ place: ReviewPlace; keeper: ReturnType<typeof keeper> } | null>(null);

	// After every render, before paint. Another place, as with another round, is gone to whatever the panel shows.
	useLayoutEffect(() => {
		if (panel.current === null || place === null) return void (kept.current = null);
		if (kept.current?.place === place) return kept.current.keeper.follow();
		kept.current = { place, keeper: keeper(panel.current, place) };
		kept.current.keeper.put();
	});

	// A scroll whose event did not come yet is taken before the report goes.
	useLayoutEffect(() => () => kept.current?.keeper.listen(), []);

	useEffect(() => {
		const box = panel.current;
		if (box === null || body.current === null) return;
		const sized = new ResizeObserver(() => kept.current?.keeper.follow());
		const scrolled = () => kept.current?.keeper.listen();
		sized.observe(box);
		sized.observe(body.current);
		box.addEventListener("scroll", scrolled, { passive: true });
		return () => {
			sized.disconnect();
			box.removeEventListener("scroll", scrolled);
		};
	}, [panel, body]);
}
