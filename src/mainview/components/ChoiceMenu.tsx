import { type FocusEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { assigneeMenuKey } from "../issue-assign-format";
import { focusedItem, useSessionMenuClosing } from "./menu-parts";

export type ChoiceMenuState<Choice> = ReturnType<typeof useChoiceMenu<Choice>>;

/**
 * The state and keys of a menu that opens from a button on the issues
 * board, such as Assign to (issue 633) and the details panel's fields
 * (issue 634). The keyboard goes to the checked entry; the arrows move and
 * wrap, Home and End jump, Enter chooses, and Escape or Tab puts the menu
 * away and gives the keyboard back to the button. The entry with the
 * keyboard or the pointer is kept by its key, so it stays put when entries
 * read while the menu is open fill it in; a focus asked for before a render
 * goes where the latest render says. While `busy`, the menu closes and opens
 * no more; the button stays enabled to the browser, so it can keep the
 * keyboard (issue 1013), and says it is `aria-disabled`.
 */
export function useChoiceMenu<Choice>(choices: readonly Choice[], keyOf: (choice: Choice) => string, isCurrent: (choice: Choice) => boolean, busy: boolean, onOpen: () => void, onChoose: (choice: Choice) => void) {
	const [open, setOpen] = useState(false);
	const [pointed, setPointed] = useState<string | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const menuId = useId();
	const itemId = (index: number) => `${menuId}-item-${index}`;
	useSessionMenuClosing(open, busy, list, button, setOpen);
	const checkedIndex = Math.max(0, choices.findIndex(isCurrent));
	const pointedIndex = choices.findIndex(choice => keyOf(choice) === pointed);
	const shownIndex = pointedIndex >= 0 ? pointedIndex : checkedIndex;
	const target = useRef(shownIndex);
	target.current = shownIndex;
	const focusItem = (index: number) => document.getElementById(itemId(index))?.focus();
	// Entries came while the menu was open: the keyboard stays on the same one, or goes to the checked one.
	const listed = choices.map(keyOf).join("\n");
	useEffect(() => {
		if (open && list.current?.contains(document.activeElement)) focusItem(shownIndex);
	}, [listed]);

	const show = () => {
		if (busy) return;
		const checked = choices[checkedIndex];
		setPointed(checked === undefined ? null : keyOf(checked));
		setOpen(true);
		onOpen();
		setTimeout(() => focusItem(target.current), 0);
	};
	const close = () => {
		setOpen(false);
		button.current?.focus();
	};
	return {
		open, button, list, menuId, itemId, shownIndex,
		hide: () => setOpen(false),
		toggle: () => (open ? setOpen(false) : show()),
		point: (choice: Choice) => setPointed(keyOf(choice)),
		choose(choice: Choice) {
			close();
			onChoose(choice);
		},
		onButtonKey(event: KeyboardEvent<HTMLButtonElement>) {
			if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
			event.preventDefault();
			show();
		},
		onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
			// Keys here are the menu's: Escape must not close the details panel too.
			event.stopPropagation();
			const step = assigneeMenuKey(choices.length, focusedItem(choices.length, itemId), event.key);
			if (step === null) return;
			event.preventDefault();
			if (step === "close") close();
			else focusItem(step);
		},
		onMenuBlur(event: FocusEvent<HTMLDivElement>) {
			const next = event.relatedTarget;
			if (next !== null && !list.current?.contains(next) && !button.current?.contains(next)) setOpen(false);
		},
	};
}
