import { useEffect, useRef } from "react";

/**
 * Resolves once the history entry a closed sheet took off has gone, so a sheet opened right after one waits to push its
 * own: history.back() is asynchronous, and pushing before its popstate would be undone by it.
 */
let left: Promise<void> = Promise.resolve();

/**
 * While `shown`, the phone's back gesture closes the sheet instead of leaving the page (issue 807). The hook keeps one
 * extra history entry for the time the sheet is shown, so the gesture fires popstate and `onBack` runs. `onBack`
 * returns true when it closed the sheet, and false to refuse, such as while an action runs: the entry is pushed again,
 * so the gesture stays caught. A sheet closed another way takes its entry off with history.back(), so history does not
 * grow with every sheet.
 *
 * An entry pushed again after a refusal comes without a tap, so a browser may skip it: a second back gesture while an
 * action runs may still leave the page, and the action goes on at the desktop. This has not been checked on a phone.
 */
export function useBackCloses(shown: boolean, onBack: () => boolean): void {
	const latest = useRef(onBack);
	latest.current = onBack;
	useEffect(() => {
		if (!shown) return;
		let gone = false;
		let pushed = false;
		const push = () => {
			history.pushState(null, "");
			pushed = true;
		};
		const popped = () => {
			pushed = false;
			// Opening an address with a # in the same tab, such as a pairing link, fires popstate too. It is no back gesture: our entry is below the new one now, so only note that and push nothing over it. The page takes the # off the address itself.
			if (location.hash !== "") return;
			if (!latest.current()) push();
		};
		void left.then(() => {
			if (gone) return;
			push();
			window.addEventListener("popstate", popped);
		});
		return () => {
			gone = true;
			window.removeEventListener("popstate", popped);
			if (!pushed) return;
			left = new Promise<void>(resolve => window.addEventListener("popstate", () => resolve(), { once: true }));
			history.back();
		};
	}, [shown]);
}
