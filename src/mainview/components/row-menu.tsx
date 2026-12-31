import { type KeyboardEvent, type MouseEvent, useState } from "react";
import { type OpenRowMenu, WORKTREE_MENU_SHORTCUTS, openRowMenu, opensWorktreeMenu } from "../worktree-menu-format";
import { underBox } from "./ChopsPanel";
import { type MenuEntry, WorktreeMenu } from "./WorktreeMenu";

/** A row whose menu is open, and its button, which gets the keyboard back. */
type MenuRow = { name: string; button: HTMLElement };

export interface RowMenuContent {
	/** The menu's name, such as "Actions for feat-x". */
	label: string;
	items: readonly MenuEntry<string>[];
	onChoose: (id: string, button: HTMLElement) => void;
}

/**
 * The menus of the rows of a section at the foot of the Changes view (issues
 * 1613 and 1618), one open at a time: a right-click, Shift+F10, or the menu
 * key opens a row's, and so does a click where the row takes `row`.
 * `content` is what the menu of the row named `key` holds, or null once there
 * is no such row. The menu is drawn in the section's body, so scrolling the
 * section, or the foot, puts it away.
 */
export function useRowMenu(content: (key: string) => RowMenuContent | null) {
	const [open, setOpen] = useState<OpenRowMenu<MenuRow> | null>(null);
	const shown = open === null ? null : content(open.row.name);
	// A row that leaves the list takes its menu with it, so the menu does not come back when the row does.
	// Set while rendering, as React allows for state that follows props.
	if (open !== null && shown === null) setOpen(null);
	/** Open the menu of a row at a point, or under its button. */
	const show = (key: string, button: HTMLElement, at: OpenRowMenu<MenuRow>["at"] | null) =>
		setOpen(now => openRowMenu(now, { name: key, button }, at, underBox(button.getBoundingClientRect())));
	/** For a button whose own click does something else. */
	const context = (key: string) => ({
		"aria-keyshortcuts": WORKTREE_MENU_SHORTCUTS,
		onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
			event.preventDefault();
			show(key, event.currentTarget, { left: event.clientX, top: event.clientY });
		},
		onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
			if (!opensWorktreeMenu(event)) return;
			event.preventDefault();
			show(key, event.currentTarget, null);
		},
	});
	/** For a button a click opens the menu of. */
	const row = (key: string) => ({
		...context(key),
		"aria-haspopup": "menu" as const,
		"aria-expanded": open?.row.name === key,
		onClick: (event: MouseEvent<HTMLButtonElement>) => show(key, event.currentTarget, null),
	});
	const menu = open !== null && shown !== null && (
		<WorktreeMenu
			key={shown.label}
			label={shown.label}
			items={shown.items}
			at={open.at}
			onClose={backToRow => {
				setOpen(null);
				// A scroll closes it too: giving the row the keyboard must not scroll back to the row.
				if (backToRow) open.row.button.focus({ preventScroll: true });
			}}
			onChoose={id => shown.onChoose(id, open.row.button)}
		/>
	);
	// `openKey` is the row whose menu is open, or null.
	return { row, context, show, menu, openKey: open?.row.name ?? null };
}
