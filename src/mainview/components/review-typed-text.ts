import { type FocusEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../store/react";

/** A Review tab field's text as typed, and how leaving it saves it (issue 951). */
export interface TypedText {
	/** The text shown: what was typed, or else what is saved, so a sync's newer answer shows while nothing is typed. */
	text: string;
	/** Whether text was typed and not saved yet. */
	typed: boolean;
	edit(text: string): void;
	/** Forget what was typed, as picking another choice does: the saved text shows again. Runs nothing. */
	drop(): void;
	/** Save what was typed, as Save does; it stays when the save is refused. */
	leave(): void;
	/** On the field's whole group: focus leaving it saves, and a click inside it does not. */
	group: {
		onPointerDownCapture: (event: PointerEvent<HTMLElement>) => void;
		onBlur: (event: FocusEvent<HTMLElement>) => void;
	};
}

/**
 * Whether focus moving to `next` leaves a field's group: not while a press
 * inside it is under way, not when the window itself lost focus, and not
 * when `next` is inside the group.
 */
export function leavesGroup(group: { contains(node: Node | null): boolean }, next: EventTarget | null, pressedInside: boolean, windowFocused: boolean): boolean {
	return !pressedInside && windowFocused && !(next !== null && group.contains(next as Node));
}

/**
 * Text typed in a Review tab field: a note for Other, or an answer. Typing
 * runs nothing. The text is saved by `save` when focus leaves the field's
 * group for somewhere outside it, when the field goes away (another tab or
 * worktree), and before another round shows or the app quits, through the
 * store's `holdReviewText`. `save` answers whether the text is done with:
 * saved, or nothing to save; when it was refused the text stays. `left`
 * runs once focus left the group with no text held.
 *
 * Leaving the window itself saves nothing, so a note half written is not
 * pushed when the person looks at another app. A click inside the group
 * is not leaving it, even where the browser gives the clicked radio or
 * button no focus, as WebKit on macOS does.
 */
export function useTypedText(worktreeId: string, saved: string, save: (text: string) => boolean, left?: () => void): TypedText {
	const store = useStore();
	const [typed, setTyped] = useState<string | null>(null);
	// The same text as a ref, so a blur followed by the field going away saves only once.
	const current = useRef<string | null>(null);
	const saveNow = useRef(save);
	saveNow.current = save;
	const clickedInside = useRef(false);
	// The store's hold on the text while it is not saved, released the moment it is saved or dropped.
	const release = useRef<(() => void) | null>(null);
	const leftNow = useRef(left);
	leftNow.current = left;

	const reset = useCallback(() => {
		current.current = null;
		release.current?.();
		release.current = null;
		setTyped(null);
	}, []);
	const leave = useCallback(() => {
		const text = current.current;
		if (text !== null && saveNow.current(text)) reset();
	}, [reset]);
	/** Focus left the group: save, and say so when nothing is held any more. */
	const leaveGroup = () => {
		leave();
		if (current.current === null) leftNow.current?.();
	};

	// The field going away, as with another tab or worktree, is leaving it; text Timber would refuse goes with it.
	useEffect(() => () => {
		leave();
		release.current?.();
		release.current = null;
	}, [leave]);

	return {
		text: typed ?? saved,
		typed: typed !== null,
		edit(text) {
			current.current = text;
			release.current ??= store.holdReviewText(worktreeId, leave);
			setTyped(text);
		},
		drop: reset,
		leave,
		group: {
			onPointerDownCapture(event) {
				const group = event.currentTarget;
				clickedInside.current = true;
				// Once the press and its click are done: a press on a spot that takes no focus left focus outside the group, and that is leaving it.
				window.addEventListener("pointerup", () => setTimeout(() => {
					clickedInside.current = false;
					if (leavesGroup(group, document.activeElement, false, document.hasFocus())) leaveGroup();
				}, 0), { once: true });
			},
			onBlur(event) {
				if (leavesGroup(event.currentTarget, event.relatedTarget, clickedInside.current, document.hasFocus())) leaveGroup();
			},
		},
	};
}
