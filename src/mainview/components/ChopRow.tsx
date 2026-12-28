import type { HTMLAttributes, MouseEvent } from "react";
import { type ChopsPanelRow, chopRowMenuLabel, withRunning } from "../chops-panel-format";
import { MOVE_REPOSITORY_SHORTCUTS } from "../repository-drag";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import { ChopKindIcon, ChopRunningDot } from "./ChopIcons";
import { MoreIcon } from "./MoreIcon";
import { Marked } from "./search-box-parts";

/** A chop's name, with the word its group shares dimmed (`shared` letters, none in a search), and with what the search found marked in it, or the part of its text it was found in under it. */
function ChopRowWords({ row: { chop, match }, shared }: { row: ChopsPanelRow; shared: number }) {
	return (
		<span className="chop-row-words">
			<span className="chop-row-name">
				{shared > 0 && <span className="chop-row-shared">{chop.name.slice(0, shared)}</span>}
				<Marked text={chop.name.slice(shared)} positions={match?.namePositions ?? []} className="chop-mark" />
			</span>
			{match?.excerpt && <span className="chop-row-excerpt"><Marked {...match.excerpt} className="chop-mark" /></span>}
		</span>
	);
}

interface ChopRowActionsProps {
	row: ChopsPanelRow;
	/** Its key in the panel's layout: a recent chop has two rows. */
	rowKey: string;
	/** The ids of the row's text, its actions button, and the panel's footer. */
	ids: { text: string; actions: string; footer: string };
	menuOpen: boolean;
	current: boolean;
	onMenu: (event: MouseEvent<HTMLButtonElement>) => void;
	onRun: (clicks: number) => void;
}

/** A row's ⋯ and Run. */
function ChopRowActions({ row: { chop, blocked, label, word }, rowKey, ids, menuOpen, current, onMenu, onRun }: ChopRowActionsProps) {
	const tabIndex = current ? 0 : -1;
	return (
		<span className="chop-row-actions">
			<button
				type="button"
				id={ids.actions}
				data-chop-actions={rowKey}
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
				data-chop-run={rowKey}
				aria-label={label}
				// Not `disabled`, so the button keeps the keyboard while a session starts, and says why.
				aria-disabled={blocked !== null}
				aria-describedby={`${ids.text} ${ids.footer}`}
				title={blocked ?? undefined}
				tabIndex={tabIndex}
				onClick={event => onRun(event.detail)}
			>
				{word}
			</button>
		</span>
	);
}

/**
 * One chop on one line (issue 1451): its kind's icon, or a dot while it runs, its name, and, while
 * the row has the pointer or the keyboard or its card or menu is open, ⋯ and
 * Run. The row itself takes the keyboard; its card (ChopCard.tsx) is the
 * element after it. `current` is the list's one tab stop, `focusTarget` the
 * row the panel's shortcut gives the keyboard to, `picked` the search's
 * result that Enter runs. What the search found is marked in the name, or
 * shown under it when it is in the text (issue 1452). `on` is what the panel
 * listens for on the row.
 */
export function ChopRow({ row, rowKey, shared = 0, ids, open, menuOpen, picked, current, focusTarget, on, onMenu, onRun }: ChopRowActionsProps & {
	/** How many letters its name starts with that its group shares. */
	shared?: number;
	/** The id of the row while it is picked. */
	ids: { picked: string };
	open: boolean;
	picked: boolean;
	focusTarget: boolean;
	on: HTMLAttributes<HTMLElement>;
}) {
	const { chop } = row;
	return (
		<div
			id={picked ? ids.picked : undefined}
			className={["chop-row", (open || menuOpen) && "open", picked && "picked"].filter(Boolean).join(" ")}
			role="group"
			aria-label={withRunning(`${chop.name}, ${chop.kind}`, row.running)}
			aria-describedby={ids.text}
			aria-keyshortcuts={`Enter Space ${MOVE_REPOSITORY_SHORTCUTS} ${WORKTREE_MENU_SHORTCUTS}`}
			data-chop-main={rowKey}
			data-side-panel-focus={focusTarget ? "" : undefined}
			tabIndex={current ? 0 : -1}
			{...on}
		>
			{row.running === null ? <ChopKindIcon kind={chop.kind} /> : <ChopRunningDot />}
			<ChopRowWords row={row} shared={shared} />
			{/* What runs is said with the row, whether its card shows or not. */}
			<span id={ids.text} hidden>{chop.text}</span>
			<ChopRowActions row={row} rowKey={rowKey} ids={ids} menuOpen={menuOpen} current={current} onMenu={onMenu} onRun={onRun} />
		</div>
	);
}
