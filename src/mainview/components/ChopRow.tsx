import type { HTMLAttributes, MouseEvent } from "react";
import { type ChopsPanelRow, chopRowMenuLabel } from "../chops-panel-format";
import { MOVE_REPOSITORY_SHORTCUTS } from "../repository-drag";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import { ChopKindIcon } from "./ChopIcons";
import { MoreIcon } from "./MoreIcon";

/**
 * One chop on one line (issue 1451): its kind's icon, its name, and, while
 * the row has the pointer or the keyboard or its card or menu is open, ⋯ and
 * Run. The row itself takes the keyboard; its card (ChopCard.tsx) is the
 * element after it. `current` is the list's one tab stop, `focusTarget` the
 * row the panel's shortcut gives the keyboard to. `on` is what the panel
 * listens for on the row.
 */
export function ChopRow({ row, ids, open, menuOpen, current, focusTarget, on, onMenu, onRun }: {
	row: ChopsPanelRow;
	/** The ids of its text, its actions button, and the panel's footer. */
	ids: { text: string; actions: string; footer: string };
	open: boolean;
	menuOpen: boolean;
	current: boolean;
	focusTarget: boolean;
	on: HTMLAttributes<HTMLDivElement>;
	onMenu: (event: MouseEvent<HTMLButtonElement>) => void;
	onRun: (clicks: number) => void;
}) {
	const { chop, blocked } = row;
	const tabIndex = current ? 0 : -1;
	return (
		<div
			className={open || menuOpen ? "chop-row open" : "chop-row"}
			role="group"
			aria-label={`${chop.name}, ${chop.kind}`}
			aria-describedby={ids.text}
			aria-keyshortcuts={`Enter Space ${MOVE_REPOSITORY_SHORTCUTS} ${WORKTREE_MENU_SHORTCUTS}`}
			data-chop-main={chop.name}
			data-side-panel-focus={focusTarget ? "" : undefined}
			tabIndex={tabIndex}
			{...on}
		>
			<ChopKindIcon kind={chop.kind} />
			<span className="chop-row-name">{chop.name}</span>
			{/* What runs is said with the row, whether its card shows or not. */}
			<span id={ids.text} hidden>{chop.text}</span>
			<span className="chop-row-actions">
				<button
					type="button"
					id={ids.actions}
					data-chop-actions={chop.name}
					className="icon-button chop-row-more"
					aria-label={chopRowMenuLabel(chop.name)}
					aria-haspopup="menu"
					aria-expanded={menuOpen}
					// No tooltip while its menu is open: it would cover the menu.
					title={menuOpen ? undefined : chopRowMenuLabel(chop.name)}
					tabIndex={tabIndex}
					onClick={onMenu}
				>
					<MoreIcon />
				</button>
				<button
					type="button"
					className="chop-row-run"
					data-chop-run={chop.name}
					aria-label={row.label}
					// Not `disabled`, so the button keeps the keyboard while a session starts, and says why.
					aria-disabled={blocked !== null}
					aria-describedby={`${ids.text} ${ids.footer}`}
					title={blocked ?? undefined}
					tabIndex={tabIndex}
					onClick={event => onRun(event.detail)}
				>
					{row.word}
				</button>
			</span>
		</div>
	);
}
