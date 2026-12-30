import { type KeyboardEvent, type ReactNode, type Ref, type RefObject, type UIEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MenuCount } from "../changes-sections-format";
import { tagColorVariable } from "../../shared/worktree-tags";
import { type WorktreeMenuItem, type WorktreeMenuItemId, type WorktreeMenuKeyAction, placeMenu, worktreeMenuKeyAction } from "../worktree-menu-format";

/** An entry of a menu drawn here. A worktree's menu has `WorktreeMenuItem`s; a repository's menu has its own ids. */
export type MenuEntry<Id extends string = WorktreeMenuItemId> = Omit<WorktreeMenuItem, "id" | "submenu"> & {
	id: Id;
	/** The entries of the menu this entry opens beside it. */
	submenu?: { label: string; items: readonly MenuEntry<Id>[] };
	count?: MenuCount;
	/** Drawn in red, as an entry that deletes something. */
	danger?: true;
	/** Shown when the pointer rests on it. Only for a command too long to stand under the entry, as a container's is; `description` says it to assistive technology. */
	tooltip?: string;
};

export interface WorktreeMenuViewProps<Id extends string = WorktreeMenuItemId> {
	/** The menu's name, such as "Actions for feat-x". */
	label: string;
	items: readonly MenuEntry<Id>[];
	/** Where the menu asked to be, in window pixels. It is moved inside the window once it is drawn. */
	at: { left: number; top: number };
	menuRef?: Ref<HTMLDivElement>;
	idBase: string;
	onChoose?: (id: Id) => void;
	onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
	/** The menu scrolled its own entries, as one too tall for the window does. */
	onScroll?: (event: UIEvent<HTMLDivElement>) => void;
	/** The position of the entry whose menu is open beside it, and that menu, drawn inside this one's entry. */
	open?: { index: number; menu: ReactNode } | null;
	/** Open the menu of the entry at this position, as a click or the pointer resting on it does. */
	onOpen?: (index: number) => void;
	/** The pointer came onto the entry at this position. */
	onPoint?: (index: number) => void;
	/** Drawn as a menu opened beside an entry. */
	inner?: boolean;
}

export const worktreeMenuItemId = (idBase: string, index: number) => `${idBase}-item-${index}`;

/** The mark before an entry's label: a tag color, or an empty ring for No color. Its words are the label. */
function Swatch({ swatch }: { swatch: NonNullable<MenuEntry["swatch"]> }) {
	return <span className={swatch === "none" ? "tag-swatch none" : "tag-swatch"} style={swatch === "none" ? undefined : { background: tagColorVariable(swatch) }} aria-hidden="true" />;
}

/**
 * How a worktree row's menu looks. Stateless, so it can be drawn without a
 * window. A disabled entry stays focusable, as menus do, and says why under it. A Push
 * that runs at once shows its command there.
 * No entry but a container's action has a tooltip, which would cover the menu; what an entry does is
 * its description, for assistive technology. An entry with a menu of its own
 * says so, and draws that menu beside it while it is open; an entry of a
 * choice of one, such as a tag, is a radio item that says whether it is chosen.
 */
export function WorktreeMenuView<Id extends string = WorktreeMenuItemId>({ label, items, at, menuRef, idBase, onChoose, onKeyDown, onScroll, open = null, onOpen, onPoint, inner = false }: WorktreeMenuViewProps<Id>) {
	return (
		<div
			ref={menuRef}
			className={inner ? "worktree-menu worktree-submenu" : "worktree-menu"}
			role="menu"
			aria-label={label}
			style={{ left: at.left, top: at.top }}
			onKeyDown={onKeyDown}
			onScroll={onScroll}
			// The webview's own menu never shows over this one.
			onContextMenu={event => {
				event.preventDefault();
				event.stopPropagation();
			}}
		>
			{items.map((item, index) => {
				const noteId = `${idBase}-note-${index}`;
				// No tooltip: it would cover the menu. The note shows; the description is for assistive technology only.
				const description = item.note === null ? item.description : null;
				const descriptionId = `${idBase}-description-${index}`;
				const opens = item.submenu !== undefined;
				return (
					// Only menu items and their notes are inside a menu; the wrapper and the note have no role of their own.
					<div key={item.id} className="worktree-menu-entry" role="none">
						<button
							type="button"
							role={entryRole(item)}
							id={worktreeMenuItemId(idBase, index)}
							className={entryClass(opens, item.danger === true)}
							tabIndex={-1}
							title={item.tooltip}
							aria-disabled={item.disabled || undefined}
							aria-checked={item.checked}
							aria-haspopup={opens ? "menu" : undefined}
							aria-expanded={opens ? open?.index === index : undefined}
							aria-describedby={item.note !== null ? noteId : description !== null ? descriptionId : undefined}
							onClick={() => (opens ? onOpen?.(index) : onChoose?.(item.id))}
							onPointerEnter={() => onPoint?.(index)}
						>
							{item.swatch !== undefined && <Swatch swatch={item.swatch} />}
							<span className="session-menu-label">{item.label}</span>
							<MenuCountMark count={item.count} />
							{item.checked && <MenuCheck />}
							{opens && <span className="worktree-menu-more" aria-hidden="true">{"\u203a"}</span>}
						</button>
						{item.note !== null && <p id={noteId} className="worktree-menu-note" role="none">{item.note}</p>}
						{description !== null && <span id={descriptionId} hidden>{description}</span>}
						{open?.index === index && open.menu}
						<SeparatorAfter item={item} />
					</div>
				);
			})}
		</div>
	);
}

function entryClass(opens: boolean, danger: boolean): string {
	return ["session-menu-item worktree-menu-item", opens && "opens", danger && "danger"].filter(Boolean).join(" ");
}

/** The mark at the end of an entry that is chosen or on. Its role says it to assistive technology. */
export function MenuCheck() {
	return <span className="worktree-menu-check" aria-hidden="true">{"\u2713"}</span>;
}

/** What an entry counts, such as the notes of a hidden Review: the number for the eye, the words for a screen reader. */
export function MenuCountMark({ count }: { count: MenuCount | undefined }) {
	return count !== undefined && (
		<>
			<span className="worktree-menu-count" aria-hidden="true">{count.count}</span>
			<span className="visually-hidden">{count.spoken}</span>
		</>
	);
}

/** An entry's role: a plain entry, one of a choice of one such as a tag, or one that is on or off by itself such as a filter. */
function entryRole(item: Pick<WorktreeMenuItem, "checked" | "checkbox">): "menuitem" | "menuitemradio" | "menuitemcheckbox" {
	if (item.checked === undefined) return "menuitem";
	return item.checkbox ? "menuitemcheckbox" : "menuitemradio";
}

/** The line after an entry that the menu sets apart, such as Set up with Timber. */
function SeparatorAfter({ item }: { item: Pick<WorktreeMenuItem, "separatorAfter"> }) {
	return item.separatorAfter ? <div className="session-menu-separator" role="separator" /> : null;
}

/** Where a menu opened beside an entry goes: right of its menu, else left of it, and inside the window. */
export function placeSubmenu(menu: { left: number; right: number }, entryTop: number, size: { width: number; height: number }, window: { width: number; height: number }): { left: number; top: number } {
	const right = menu.right - 2;
	const left = right + size.width <= window.width - 4 ? right : menu.left - size.width + 2;
	return placeMenu({ left, top: entryTop - 5 }, size, window);
}

interface WorktreeMenuProps<Id extends string> {
	label: string;
	items: readonly MenuEntry<Id>[];
	at: { left: number; top: number };
	/**
	 * Puts the menu away. `backToRow` gives the keyboard back to the row, as
	 * Escape does and as choosing does before a dialog opens, so the dialog
	 * hands it back to the row when it closes.
	 */
	onClose: (backToRow: boolean) => void;
	/** An enabled entry was chosen. The menu is already closed and the row has the keyboard. */
	onChoose: (id: Id) => void;
	/** The entry that has the keyboard when it opens: the first, unless it was opened with Up. */
	start?: "first" | "last";
}

/** The entry whose menu is open beside it, and whether the keyboard went in with it. */
type OpenEntry = { index: number; keyboard: boolean } | null;

/**
 * A menu opened beside an entry stays where it was placed, so it goes when the
 * entries scroll under it. The keyboard, when it was in there, goes back to
 * the entry, without scrolling the menu back to it.
 */
function leaveSubmenu(submenu: HTMLElement | null, entry: string): void {
	if (submenu?.contains(document.activeElement)) document.getElementById(entry)?.focus({ preventScroll: true });
}

/** Whether the entry with this id, in the menu or in a menu beside one of its entries, does something when chosen: it is enabled and opens no menu. */
export function isChoosable<Id extends string>(items: readonly MenuEntry<Id>[], id: Id): boolean {
	const all = items.flatMap(item => [item, ...(item.submenu?.items ?? [])]);
	const item = all.find(candidate => candidate.id === id);
	return item?.disabled === false && item.submenu === undefined;
}

/** Whether the entry at this position opens a menu beside it: it has one, and it is enabled. */
export function opensSubmenu<Id extends string>(items: readonly MenuEntry<Id>[], index: number): boolean {
	return items[index]?.submenu !== undefined && !items[index]?.disabled;
}

const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Kept inside the window, before it shows. */
function useMenuPlacement(menu: RefObject<HTMLDivElement | null>, at: { left: number; top: number }) {
	useLayoutEffect(() => {
		const element = menu.current;
		if (!element) return;
		const box = element.getBoundingClientRect();
		moveTo(element, placeMenu(at, { width: box.width, height: box.height }, windowSize()));
	}, [at]);
}

/**
 * Where the engine counts a fixed menu's place from, in window pixels: the
 * window's corner, or that of the side panel, a size container, in an engine
 * where one holds fixed boxes. Asked of the menu itself, since engines differ.
 */
export function fixedOrigin(menu: HTMLElement): { left: number; top: number } {
	const { position, left, top } = menu.style;
	Object.assign(menu.style, { position: "fixed", left: "0px", top: "0px" });
	const box = menu.getBoundingClientRect();
	Object.assign(menu.style, { position, left, top });
	return { left: box.left, top: box.top };
}

/** Put a menu where it was placed in the window. */
function moveTo(element: HTMLElement, placed: { left: number; top: number }) {
	const origin = fixedOrigin(element);
	element.style.left = `${placed.left - origin.left}px`;
	element.style.top = `${placed.top - origin.top}px`;
}

/** Put an inner menu beside the entry that opens it in its owner menu, or beside the owner's top when the entry is not drawn. */
function placeBeside(element: HTMLElement, owner: HTMLElement, entry: HTMLElement | null) {
	const box = element.getBoundingClientRect();
	const ownerBox = owner.getBoundingClientRect();
	moveTo(element, placeSubmenu({ left: ownerBox.left, right: ownerBox.right }, entry?.getBoundingClientRect().top ?? ownerBox.top, { width: box.width, height: box.height }, windowSize()));
}

/** Which entry of an entry's inner menu takes the keyboard: the checked one, or the first. */
export function checkedSubmenuIndex<Id extends string>(items: readonly MenuEntry<Id>[], index: number): number {
	const entries = items[index]?.submenu?.items ?? [];
	return Math.max(0, entries.findIndex(entry => entry.checked));
}

/** Give the keyboard to the inner menu when it was opened from the keyboard. */
function focusSubmenu<Id extends string>(open: NonNullable<OpenEntry>, innerBase: string, items: readonly MenuEntry<Id>[]) {
	if (!open.keyboard) return;
	document.getElementById(worktreeMenuItemId(innerBase, checkedSubmenuIndex(items, open.index)))?.focus();
}

interface SubmenuPlacement<Id extends string> {
	inner: RefObject<HTMLDivElement | null>;
	menu: RefObject<HTMLDivElement | null>;
	open: OpenEntry;
	idBase: string;
	innerBase: string;
	items: readonly MenuEntry<Id>[];
}

/** The inner menu goes beside its entry, and takes the keyboard when it was opened from the keyboard. */
function useSubmenuPlacement<Id extends string>({ inner, menu, open, idBase, innerBase, items }: SubmenuPlacement<Id>) {
	useLayoutEffect(() => {
		const element = inner.current;
		const owner = menu.current;
		if (!element || !owner || open === null) return;
		placeBeside(element, owner, document.getElementById(worktreeMenuItemId(idBase, open.index)));
		focusSubmenu(open, innerBase, items);
	}, [open, idBase, innerBase, items]);
}

/** Whether a scroll of this target moves the menu: the page's, or that of something that holds the menu. */
function scrollMoves(target: EventTarget | null, menu: HTMLElement | null): boolean {
	if (target === document) return true;
	return target instanceof Node && menu !== null && target.contains(menu);
}

/** A click elsewhere, scrolling, resizing, or leaving the window put the menu away. */
function useMenuDismissal(menu: RefObject<HTMLDivElement | null>, close: RefObject<(backToRow: boolean) => void>) {
	useEffect(() => {
		const inside = (target: EventTarget | null) => target instanceof Node && menu.current?.contains(target) === true;
		// A click elsewhere puts the keyboard where it clicked, so the menu only goes.
		const away = (event: Event) => {
			if (!inside(event.target)) close.current(false);
		};
		// Anything else that puts the menu away gives the keyboard back to the row, if the menu had it.
		const leave = () => close.current(inside(document.activeElement));
		// Only a scroll that moves the row, of the sidebar, its list, or the page, would leave the menu behind,
		// not the menu's own, of entries too many for the window.
		const scrolled = (event: Event) => {
			if (event.target !== menu.current && scrollMoves(event.target, menu.current)) leave();
		};
		document.addEventListener("pointerdown", away, true);
		window.addEventListener("scroll", scrolled, true);
		window.addEventListener("resize", leave);
		window.addEventListener("blur", leave);
		return () => {
			document.removeEventListener("pointerdown", away, true);
			window.removeEventListener("scroll", scrolled, true);
			window.removeEventListener("resize", leave);
			window.removeEventListener("blur", leave);
		};
	}, []);
}

interface MenuEffects<Id extends string> extends SubmenuPlacement<Id> {
	at: { left: number; top: number };
	start: "first" | "last";
	close: RefObject<(backToRow: boolean) => void>;
}

/** Everything the open menu does to the page, in the order it always did it. */
function useMenuEffects<Id extends string>(effects: MenuEffects<Id>) {
	const { menu, idBase, items, at, start, close } = effects;
	useMenuPlacement(menu, at);
	useSubmenuPlacement(effects);

	const first = start === "last" ? Math.max(0, items.length - 1) : 0;
	useEffect(() => {
		document.getElementById(worktreeMenuItemId(idBase, first))?.focus();
		// Only on opening: the entries may change while it is open, and the keyboard stays where it is.
	}, [idBase]);

	useMenuDismissal(menu, close);
}

interface MenuKeys<Id extends string> {
	items: readonly MenuEntry<Id>[];
	open: OpenEntry;
	idBase: string;
	innerBase: string;
	setOpen: (open: OpenEntry) => void;
	openAt: (index: number, keyboard: boolean) => void;
	close: RefObject<(backToRow: boolean) => void>;
}

/** The position of the focused entry among the `count` entries drawn with this id base, or the first when none has the keyboard. */
function focusedEntry(idBase: string, count: number): number {
	const ids = Array.from({ length: count }, (_, index) => worktreeMenuItemId(idBase, index));
	return Math.max(0, ids.indexOf(document.activeElement?.id ?? ""));
}

const focusEntry = (idBase: string, index: number) => document.getElementById(worktreeMenuItemId(idBase, index))?.focus();

type KeyAction = NonNullable<WorktreeMenuKeyAction>;

/** What each kind of key action does in one menu. */
type KeyActions = { [Kind in KeyAction["kind"]]: (action: Extract<KeyAction, { kind: Kind }>) => void };

/**
 * Do what a key asks of a menu. Every action but a close stops the browser's
 * own use of the key; a close stops it only when it says so, so Tab keeps its
 * own use and moves on from the row.
 */
function applyKeyAction(event: KeyboardEvent<HTMLDivElement>, action: WorktreeMenuKeyAction, actions: KeyActions) {
	if (action === null) return;
	if (action.kind !== "close" || action.preventDefault) event.preventDefault();
	(actions[action.kind] as (action: KeyAction) => void)(action);
}

/** The keys of the menu, and of the menu open beside one of its entries. */
function menuKeys<Id extends string>({ items, open, idBase, innerBase, setOpen, openAt, close }: MenuKeys<Id>) {
	// The focused entry goes with the menu.
	const closeMenu = () => close.current(true);
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// Keys here are the menu's: none of them may reach the row or the sidebar.
		event.stopPropagation();
		const index = focusedEntry(idBase, items.length);
		const action = worktreeMenuKeyAction(items.length, index, event.key, { opens: items[index]?.submenu !== undefined });
		applyKeyAction(event, action, {
			move: ({ index: next }) => {
				setOpen(null);
				focusEntry(idBase, next);
			},
			open: () => openAt(index, true),
			// Only a menu opened beside an entry goes back.
			back: () => {},
			close: closeMenu,
		});
	};

	const entries = open === null ? [] : items[open.index]?.submenu?.items ?? [];
	const onInnerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// The outer menu never hears these keys too.
		event.stopPropagation();
		if (open === null) return;
		const action = worktreeMenuKeyAction(entries.length, focusedEntry(innerBase, entries.length), event.key, { inner: true });
		applyKeyAction(event, action, {
			move: ({ index: next }) => focusEntry(innerBase, next),
			// An entry in here opens no menu of its own.
			open: () => {},
			back: () => {
				setOpen(null);
				focusEntry(idBase, open.index);
			},
			close: closeMenu,
		});
	};
	return { onKeyDown, onInnerKeyDown };
}

/**
 * A worktree row's menu, open. The arrows, Home, and End move through it and
 * wrap; Escape closes it and gives the keyboard back to the row; Tab, a click
 * elsewhere, scrolling, resizing, or leaving the window put it away. A
 * disabled entry does nothing and leaves the menu open. An entry with a menu
 * of its own opens it beside it with a click, Enter, Space, Right, or the
 * pointer resting on it; in there, Left and Escape go back to the entry.
 */
export function WorktreeMenu<Id extends string = WorktreeMenuItemId>({ label, items, at, onClose, onChoose, start = "first" }: WorktreeMenuProps<Id>) {
	const idBase = useId();
	const innerBase = useId();
	const menu = useRef<HTMLDivElement>(null);
	const inner = useRef<HTMLDivElement>(null);
	const close = useRef(onClose);
	close.current = onClose;
	// The entry whose menu is open beside it, and whether the keyboard went in with it.
	const [open, setOpen] = useState<OpenEntry>(null);

	useMenuEffects({ inner, menu, open, idBase, innerBase, items, at, start, close });

	const choose = (id: Id) => {
		if (!isChoosable(items, id)) return;
		close.current(true);
		onChoose(id);
	};

	const openAt = (index: number, keyboard: boolean) => {
		if (!opensSubmenu(items, index)) return;
		setOpen({ index, keyboard });
	};

	const { onKeyDown, onInnerKeyDown } = menuKeys({ items, open, idBase, innerBase, setOpen, openAt, close });

	const submenu = open === null ? null : items[open.index]?.submenu;
	return (
		<WorktreeMenuView
			label={label}
			items={items}
			at={at}
			menuRef={menu}
			idBase={idBase}
			onChoose={choose}
			onKeyDown={onKeyDown}
			onScroll={event => {
				// A scroll of the menu opened beside an entry comes here too.
				if (open === null || event.target !== event.currentTarget) return;
				leaveSubmenu(inner.current, worktreeMenuItemId(idBase, open.index));
				setOpen(null);
			}}
			onOpen={index => openAt(index, true)}
			// Resting on an entry with a menu opens it, without taking the keyboard; resting on another closes it.
			onPoint={index => (items[index]?.submenu !== undefined ? openAt(index, false) : setOpen(null))}
			open={open === null || !submenu ? null : {
				index: open.index,
				menu: <WorktreeMenuView label={submenu.label} items={submenu.items} at={{ left: 0, top: 0 }} menuRef={inner} idBase={innerBase} onChoose={choose} onKeyDown={onInnerKeyDown} inner />,
			}}
		/>
	);
}
