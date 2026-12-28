import type { HTMLAttributes } from "react";
import { type ChopsPanelRow, withRunning } from "../chops-panel-format";
import { MOVE_REPOSITORY_SHORTCUTS } from "../repository-drag";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import { ChopKindIcon, ChopRunningDot, PlayIcon } from "./ChopIcons";

/**
 * A favorite in the chops panel (issue 1453): a tile that one click runs.
 * Its kind's icon turns into a play mark under the pointer or the keyboard,
 * unless it cannot run now, which its card and the footer say. While it runs
 * it has a dot instead, and a click shows its session (issue 1455). It has no
 * buttons of its own: its menu opens with a right click or the menu key, and
 * its card has the rest. `on` is what the panel listens for on it.
 */
export function ChopTile({ row, tileKey, ids, open, current, focusTarget, on, onRun }: {
	row: ChopsPanelRow;
	tileKey: string;
	/** The ids of the tile's text and of the panel's footer. */
	ids: { text: string; footer: string };
	open: boolean;
	current: boolean;
	focusTarget: boolean;
	on: HTMLAttributes<HTMLElement>;
	onRun: (clicks: number) => void;
}) {
	return (
		<button
			type="button"
			className={open ? "chop-tile open" : "chop-tile"}
			aria-label={withRunning(row.label, row.running)}
			aria-describedby={`${ids.text} ${ids.footer}`}
			aria-keyshortcuts={`Enter Space ${MOVE_REPOSITORY_SHORTCUTS} Alt+ArrowLeft Alt+ArrowRight ${WORKTREE_MENU_SHORTCUTS}`}
			// Not `disabled`, so it keeps the keyboard while a session starts, and its card says why.
			aria-disabled={row.blocked !== null}
			data-chop-main={tileKey}
			data-side-panel-focus={focusTarget ? "" : undefined}
			tabIndex={current ? 0 : -1}
			{...on}
			onClick={event => onRun(event.detail)}
		>
			{row.running === null ? <><ChopKindIcon kind={row.chop.kind} /><PlayIcon /></> : <ChopRunningDot />}
			<span className="chop-tile-name">{row.chop.name}</span>
			{/* What runs is said with the tile, whether its card shows or not. */}
			<span id={ids.text} hidden>{row.chop.text}</span>
		</button>
	);
}
