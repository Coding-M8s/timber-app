import { type FormEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type SyntheticEvent, useCallback, useRef } from "react";

/** Where a press or a click landed, as a mouse event says it. */
interface Landing {
	target: unknown;
	currentTarget: unknown;
	clientX: number;
	clientY: number;
}

/** The dialog's box on screen, as `getBoundingClientRect()` gives it. */
interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * Whether a press landed on the backdrop: on the dialog element itself, and
 * outside its box. Inside the box the dialog element is hit only through
 * its own scrollbar or padding, which is still the dialog. A press on
 * anything in the dialog, or on a dialog shown over it, is not on its
 * backdrop.
 */
export function onBackdrop(landing: Landing, box: Box): boolean {
	if (landing.target !== landing.currentTarget) return false;
	const { clientX: x, clientY: y } = landing;
	return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

/**
 * Whether a click on the backdrop closes the dialog. It does whenever
 * Escape would, which the dialog's own close decides, except: the press
 * must have started on the backdrop too, so a drag that began inside, such
 * as selecting text, never closes it; and never while the dialog has
 * unsaved input or a running operation.
 */
export function backdropDismisses(state: { pressed: boolean; released: boolean; edited: boolean; busy: boolean }): boolean {
	return state.pressed && state.released && !state.edited && !state.busy;
}

/** An element that can say what it sits in and what it is marked with, as an `Element` can. */
interface Placed {
	closest(selector: string): unknown;
	getAttribute(name: string): string | null;
}

/**
 * What keeps unsaved input typed or chosen at `target`: the form it is in,
 * so a Settings section can forget its own once saved, or else the dialog.
 * Null when `target` belongs to a dialog shown over this one, or sits in the
 * dialog's header, which holds only a switch between views, such as New
 * worktree's modes, never a field.
 */
export function editScope(target: Placed, dialog: unknown): unknown {
	if (target.closest("dialog") !== dialog || target.closest("dialog header") !== null) return null;
	return target.closest("form") ?? dialog;
}

/** Whether a click picked an option of a list, such as a suggested name or model, which fills a field without typing in it. */
export function isPick(target: Placed): boolean {
	return target.closest('[role="option"]') !== null;
}

/** Whether a key picked the option a field has marked in its list, as Enter does in the Name, Model, and branch fields. */
export function isKeyPick(key: string, target: Placed): boolean {
	return key === "Enter" && (target.getAttribute("aria-activedescendant") ?? "") !== "";
}

export interface DismissOptions {
	/** Its only field searches, as in the command palette, so typing there is never unsaved input. */
	searchOnly?: boolean;
	/** Unsaved input the dialog holds where typing does not show it, such as text an agent wrote, or a Settings change made with a button. */
	unsaved?: boolean;
	/** An operation runs, so a click outside does nothing, even where Escape may still close. */
	busy?: boolean;
}

const placed = (target: EventTarget): target is Element & Placed => typeof (target as Partial<Placed>).closest === "function";

/**
 * How every dialog closes when asked: Escape, and a click on the backdrop
 * by `backdropDismisses`. Both call `dismiss`, the dialog's own answer to
 * Escape, so they always agree, and it keeps its own guards, such as never
 * while a command runs. Spread `props` on the `<dialog>`. `forget(form)`
 * says the input of that form was saved, as a Settings section's Save does.
 */
export function useDialogDismiss(dismiss: () => void, options: DismissOptions = {}) {
	const pressed = useRef(false);
	const edits = useRef(new Set<unknown>());
	const forget = useCallback((form: unknown) => {
		edits.current.delete(form);
	}, []);

	const mark = (target: EventTarget, dialog: HTMLDialogElement) => {
		if (options.searchOnly || !placed(target)) return;
		const scope = editScope(target, dialog);
		if (scope !== null) edits.current.add(scope);
	};

	const props = {
		onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
			// Never the browser's own close, and never a dialog under this one.
			event.preventDefault();
			event.stopPropagation();
			dismiss();
		},
		onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
			pressed.current = onBackdrop(event, event.currentTarget.getBoundingClientRect());
		},
		onInput: (event: FormEvent<HTMLDialogElement>) => mark(event.target, event.currentTarget),
		// Before the field's own keys, which stop the event once their list used it.
		onKeyDownCapture: (event: KeyboardEvent<HTMLDialogElement>) => {
			if (placed(event.target) && isKeyPick(event.key, event.target)) mark(event.target, event.currentTarget);
		},
		onClick: (event: MouseEvent<HTMLDialogElement>) => {
			if (placed(event.target) && isPick(event.target)) mark(event.target, event.currentTarget);
			const started = pressed.current;
			pressed.current = false;
			const released = onBackdrop(event, event.currentTarget.getBoundingClientRect());
			if (backdropDismisses({ pressed: started, released, edited: edits.current.size > 0 || (options.unsaved ?? false), busy: options.busy ?? false })) dismiss();
		},
	};
	return { props, forget };
}
