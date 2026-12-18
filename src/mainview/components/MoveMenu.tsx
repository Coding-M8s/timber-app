import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MoveChoices, MoveTarget } from "../issue-move-format";
import { MOVE_TO_LABEL } from "../issue-move-format";

/**
 * The Move to menu of one issue (issue 631): the keyboard's way to do what a
 * drag does, on a card and in the List's Status column. Each status the
 * issue can go to shows the command choosing it runs, before it runs. A
 * status the Timber found cannot reach is shown disabled, with the reason.
 */

/** How wide the menu is drawn, as MoveMenu.css has it. */
const MENU_WIDTH = 340;

/**
 * Where the menu goes: under its button, its left edge with the button's,
 * kept inside the window. It is drawn over the page rather than in the
 * card, whose column scrolls and clips what it holds.
 */
function menuPlace(button: HTMLElement | null): { left: number; top: number } {
	const box = button?.getBoundingClientRect() ?? { left: 0, bottom: 0 };
	return { left: Math.max(8, Math.min(box.left, window.innerWidth - MENU_WIDTH - 8)), top: box.bottom + 4 };
}

/** The menu's items that can be chosen, as elements, in order. */
const enabledItems = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([aria-disabled=true])") ?? [])];

/** Up and Down move between the items, Home and End go to the ends; any other key is left alone. */
function moveFocus(event: KeyboardEvent<HTMLElement>, menu: HTMLElement | null): void {
	const items = enabledItems(menu);
	if (items.length === 0) return;
	const at = items.indexOf(document.activeElement as HTMLButtonElement);
	const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
	if (next === undefined) return;
	event.preventDefault();
	items[(next + items.length) % items.length]?.focus();
}

/**
 * Closes on Escape, putting the keyboard back on the button, on a press
 * outside the button and the menu, and when the keyboard leaves both. The
 * menu is drawn apart from its button (see `MoveMenu`), so both count.
 */
function useDismiss(open: boolean, anchor: React.RefObject<HTMLElement | null>, popup: React.RefObject<HTMLElement | null>, button: React.RefObject<HTMLButtonElement | null>, close: () => void, follow: () => void) {
	useEffect(() => {
		if (!open) return;
		const inside = (node: Node) => anchor.current?.contains(node) === true || popup.current?.contains(node) === true;
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			close();
			button.current?.focus();
		};
		const onPress = (event: PointerEvent) => {
			if (event.target instanceof Node && inside(event.target)) return;
			close();
		};
		const onLeave = (event: FocusEvent) => {
			if (event.relatedTarget instanceof Node && !inside(event.relatedTarget)) close();
		};
		// The page scrolling or resizing would leave the menu where its button was: it follows the button.
		const onMoved = (event: Event) => {
			if (!(event.target instanceof Node && popup.current?.contains(event.target))) follow();
		};
		const elements = [anchor.current, popup.current];
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPress);
		window.addEventListener("scroll", onMoved, true);
		window.addEventListener("resize", onMoved);
		for (const element of elements) element?.addEventListener("focusout", onLeave);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPress);
			window.removeEventListener("scroll", onMoved, true);
			window.removeEventListener("resize", onMoved);
			for (const element of elements) element?.removeEventListener("focusout", onLeave);
		};
	}, [open]);
}

function MoveItem({ target, onChoose }: { target: MoveTarget; onChoose: () => void }) {
	const blocked = target.blocked !== null;
	return (
		<button
			type="button"
			role="menuitem"
			className={blocked ? "move-menu-item blocked" : "move-menu-item"}
			aria-disabled={blocked}
			onClick={blocked ? undefined : onChoose}
		>
			<span className="move-menu-name">{target.status.name}</span>
			{blocked ? <span className="move-menu-why">{target.blocked}</span> : <code className="move-menu-command">{target.command}</code>}
		</button>
	);
}

/**
 * A button that opens the menu under it. `onOpen` gets the moves ready as
 * it opens; the choices fill in as they are read. Choosing a status closes
 * the menu, gives the keyboard back to the button, and runs the move.
 */
export function MoveMenu({ label, className, choices, onOpen, onMove, owner, children }: {
	label: string;
	/** What the button stands for, such as the issue's address, so the keyboard can find it again once the move draws it elsewhere. */
	owner: string;
	className: string;
	choices: MoveChoices;
	onOpen: () => void;
	onMove: (target: MoveTarget) => void;
	children: ReactNode;
}) {
	const [open, setOpen] = useState<{ left: number; top: number } | null>(null);
	const anchor = useRef<HTMLSpanElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const id = useId();
	useDismiss(open !== null, anchor, popup, button, () => setOpen(null), () => setOpen(menuPlace(button.current)));
	const ready = choices.kind === "targets";
	// The keyboard goes to the first item once there are items, also when they come after the menu opened.
	useEffect(() => {
		if (open !== null && ready && !menu.current?.contains(document.activeElement)) enabledItems(menu.current)[0]?.focus();
	}, [open !== null, ready]);
	const toggle = () => {
		if (open !== null) return setOpen(null);
		onOpen();
		setOpen(menuPlace(button.current));
	};
	const choose = (target: MoveTarget) => {
		setOpen(null);
		button.current?.focus();
		onMove(target);
		// The move draws the card in its new column at once, as a new element: the keyboard goes to its button there.
		requestAnimationFrame(() => {
			if (button.current?.isConnected) return;
			[...document.querySelectorAll<HTMLElement>("[data-move-owner]")].find(element => element.dataset.moveOwner === owner)?.focus();
		});
	};
	return (
		<span ref={anchor} className="move-menu-anchor">
			<button
				ref={button}
				type="button"
				className={className}
				aria-label={label}
				title={label}
				data-move-owner={owner}
				aria-haspopup="menu"
				aria-expanded={open !== null}
				aria-controls={open !== null ? id : undefined}
				onClick={toggle}
				onKeyDown={event => {
					if (open === null && event.key === "ArrowDown") {
						event.preventDefault();
						toggle();
					}
				}}
			>{children}</button>
			{open !== null && createPortal(
				<div ref={popup} id={id} className="move-menu" style={open} onKeyDown={event => moveFocus(event, menu.current)}>
					<p className="move-menu-title">{MOVE_TO_LABEL}</p>
					{choices.kind === "targets"
						? (
							<div ref={menu} role="menu" aria-label={label}>
								{choices.targets.map(target => <MoveItem key={target.status.name} target={target} onChoose={() => choose(target)} />)}
							</div>
						)
						: <p className="move-menu-note" role="status">{choices.text}</p>}
				</div>,
				document.body,
			)}
		</span>
	);
}
