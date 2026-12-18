import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * The height the commit message box was stretched to by hand, as its
 * inline `height`, or null while it fits its text. The Changes view keeps
 * it, so it holds across Base and Uncommitted (issue 908).
 */
export interface HandHeight {
	height: string | null;
	setHeight: (height: string | null) => void;
}

/**
 * The size set by hand for one worktree's message box, let go of when its
 * message is emptied, by hand or by a commit, whether or not the box shows
 * then: a commit may end while Base shows in its place.
 */
export function useHandHeight(message: string): HandHeight {
	const [height, setHeight] = useState<string | null>(null);
	const before = useRef(message);
	useLayoutEffect(() => {
		const emptied = message === "" && before.current !== "";
		before.current = message;
		if (emptied) setHeight(null);
	}, [message]);
	return { height, setHeight };
}

/** The ancestors of an element that are scrolled down, with how far. */
function scrolledAncestors(element: HTMLElement): { parent: HTMLElement; top: number }[] {
	const found: { parent: HTMLElement; top: number }[] = [];
	for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
		if (parent.scrollTop > 0) found.push({ parent, top: parent.scrollTop });
	}
	return found;
}

/**
 * Grow the message box with its text, as it is typed, pasted, or written
 * by an agent, so the whole message shows. The stylesheet's `max-height`
 * stops it, and the box scrolls inside past that. A size set by hand,
 * with the box's grip, is kept and the box stops growing; the Changes view
 * lets go of it when the message is emptied (`useHandHeight`), which a
 * commit does too, and the box goes back to its rows.
 *
 * A grip drag is told from a fit by the inline height: the browser writes
 * its own there, and any other one than the height last fitted is the
 * person's. The same observer fits the text again when the box gets
 * wider or narrower, as its lines wrap differently then.
 */
export function useFittedMessageBox(box: RefObject<HTMLTextAreaElement | null>, message: string, hand: HandHeight): void {
	const written = useRef("");
	const latest = useRef({ message, hand });
	latest.current = { message, hand };

	const fit = useRef(() => {
		const element = box.current;
		if (element === null) return;
		const { message: text, hand: kept } = latest.current;
		if (kept.height !== null) {
			written.current = kept.height;
			element.style.height = kept.height;
			return;
		}
		if (text === "") {
			written.current = "";
			element.style.height = "";
			return;
		}
		// Measured at no height of its own, then set back where it was scrolled to, so the text does not jump.
		const scrolled = element.scrollTop;
		// Collapsing the box shortens whatever scrolls around it, and the browser clamps that scroll, so it is put back too.
		const around = scrolledAncestors(element);
		element.style.height = "auto";
		const height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
		written.current = height;
		element.style.height = height;
		element.scrollTop = scrolled;
		for (const { parent, top } of around) parent.scrollTop = top;
	});

	useLayoutEffect(() => fit.current(), [message, hand.height]);

	useEffect(() => {
		const element = box.current;
		if (element === null || typeof ResizeObserver === "undefined") return;
		let width = element.offsetWidth;
		const observer = new ResizeObserver(() => {
			const drawn = element.style.height;
			if (drawn !== "" && drawn !== written.current) {
				written.current = drawn;
				latest.current.hand.setHeight(drawn);
				return;
			}
			if (element.offsetWidth === width) return;
			width = element.offsetWidth;
			fit.current();
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [box]);
}
