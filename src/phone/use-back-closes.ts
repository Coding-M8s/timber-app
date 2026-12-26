import { useEffect, useRef } from "react";

/** A shown sheet with its history entry. */
interface Held {
	/** Its entry is in the history, so a back gesture may be its to take. */
	pushed: boolean;
	popped(): void;
}

/** The shown sheets, the one opened last at the end. */
const held: Held[] = [];

/** Set while the popstate of an entry this module took off is on its way. */
let taken: (() => void) | null = null;

/**
 * Resolves once the history entries closed sheets took off have gone, so a sheet opened right after one waits to push
 * its own: history.back() is asynchronous, and pushing before its popstate would be undone by it.
 */
let left: Promise<void> = Promise.resolve();

/** One listener for all: a back gesture is the topmost sheet's alone, and one of our own history.back() is nobody's. */
function popped(): void {
	if (taken !== null) {
		const done = taken;
		taken = null;
		return done();
	}
	// Opening an address with a # in the same tab, such as a pairing link, fires popstate too. It is no back gesture:
	// every sheet's entry is below the new one now, so only note that. The page takes the # off the address itself.
	if (location.hash !== "") {
		for (const sheet of held) sheet.pushed = false;
		return;
	}
	// The gesture is still the newest sheet's when every entry lies under a # address (issue 1192).
	(held.findLast(sheet => sheet.pushed) ?? held.at(-1))?.popped();
}

/** Take the topmost entry off, after any that is on its way. */
function takeOff(): void {
	left = left.then(() => new Promise<void>(resolve => {
		taken = resolve;
		history.back();
	}));
}

/** Hold a sheet's history entry until the answer is called: `useBackCloses` without React, for its tests. */
export function holdBack(onBack: () => boolean): () => void {
	let gone = false;
	const push = () => {
		history.pushState(null, "");
		sheet.pushed = true;
	};
	const sheet: Held = {
		pushed: false,
		popped() {
			sheet.pushed = false;
			if (!onBack()) push();
		},
	};
	void left.then(() => {
		if (gone) return;
		window.addEventListener("popstate", popped);
		held.push(sheet);
		push();
	});
	return () => {
		gone = true;
		const at = held.indexOf(sheet);
		if (at >= 0) held.splice(at, 1);
		if (sheet.pushed) takeOff();
	};
}

/**
 * While `shown`, the phone's back gesture closes the sheet instead of leaving the page (issue 807). The hook keeps one
 * extra history entry for the time the sheet is shown, so the gesture fires popstate and `onBack` runs. Over several
 * shown sheets the gesture is the one's opened last (issue 1188: a report opened over a sheet). `onBack` returns true
 * when it closed the sheet, and false to refuse, such as while an action runs: the entry is pushed again, so the
 * gesture stays caught. A sheet closed another way takes its entry off with history.back(), so history does not grow
 * with every sheet.
 *
 * An entry pushed again after a refusal comes without a tap, so a browser may skip it: a second back gesture while an
 * action runs may still leave the page, and the action goes on at the desktop. This has not been checked on a phone.
 */
export function useBackCloses(shown: boolean, onBack: () => boolean): void {
	const latest = useRef(onBack);
	latest.current = onBack;
	useEffect(() => (shown ? holdBack(() => latest.current()) : undefined), [shown]);
}
