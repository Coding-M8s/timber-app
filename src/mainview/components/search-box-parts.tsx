import { type MouseEvent, type RefObject, useEffect } from "react";
import { type PointerAt, pointerMoved } from "../palette";
import { returnFocusToOpener } from "./OperationDialog";

/**
 * What the search boxes on the palette's frame share: the chop search and
 * quick open.
 */

/** Text with the letters at `positions` marked, as the palette marks a match. */
export function Marked({ text, positions }: { text: string; positions: readonly number[] }) {
	if (positions.length === 0) return <>{text}</>;
	const marked = new Set(positions);
	return <>{[...text].map((char, index) => marked.has(index) ? <mark key={index} className="palette-mark">{char}</mark> : char)}</>;
}

/** The keys a footer names, as in the mock: each key, then what it does. */
export function FooterKeys({ keys, className }: { keys: readonly { keys: string; words: string }[]; className: string }) {
	return (
		<span className={className}>
			{keys.map(key => <span key={key.keys}><kbd>{key.keys}</kbd> {key.words}</span>)}
		</span>
	);
}

/**
 * Opens the dialog as a modal when it is drawn, so the rest of the window is
 * inert, and gives the box the keyboard. Focus goes back where it was when
 * it closes with nothing new to show.
 */
export function useModalSearch(dialog: RefObject<HTMLDialogElement | null>, input: RefObject<HTMLInputElement | null>): void {
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		input.current?.focus();
		return () => {
			element?.close();
			if (opener instanceof HTMLElement) returnFocusToOpener(opener, document);
		};
	}, []);
}

/** A row's pointer move: it highlights the row only when the pointer really moved, not when the list scrolled under it. */
export function onRowPointer(pointer: RefObject<PointerAt | null>, event: MouseEvent, highlight: () => void): void {
	const next = { x: event.screenX, y: event.screenY };
	const moved = pointerMoved(pointer.current, next);
	pointer.current = next;
	if (moved) highlight();
}
