import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { menuKey } from "../side-panel-format";

/**
 * A key in one of the side panel's menus, on the menu itself: moves the
 * keyboard between its items, or closes it (`menuKey`). Escape, and Tab
 * when `tabReturns`, are taken; a Tab that lets the keyboard go on is not.
 */
export function onMenuKey(event: ReactKeyboardEvent<HTMLElement>, tabReturns: boolean, close: (focusBack: boolean) => void) {
	const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role^='menuitem']")];
	const action = menuKey(event.key, items.indexOf(document.activeElement as HTMLElement), items.length, tabReturns);
	if (action === null) return;
	if (action.kind === "move") {
		event.preventDefault();
		items[action.to]!.focus();
		return;
	}
	if (action.focusBack) event.preventDefault();
	event.stopPropagation();
	close(action.focusBack);
}
