import type { KeyboardEvent } from "react";
import type { PlacedGroup } from "../chops-panel-layout";
import { ChevronIcon, ChopRunningDot } from "./ChopIcons";

/** The heading of a group of chops (issue 1453): the word they share and how many there are, with a dot while it is closed and one of them runs (issue 1455). It opens and closes the group. `rowsId` is its list, drawn while it is open. */
export function ChopGroupHeading({ group, rowsId, current, focusTarget, onFocus, onKeyDown, onToggle }: {
	group: PlacedGroup;
	rowsId: string;
	current: boolean;
	focusTarget: boolean;
	onFocus: () => void;
	onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
	onToggle: () => void;
}) {
	return (
		<button
			type="button"
			className="chop-group"
			aria-expanded={group.open}
			aria-controls={group.open ? rowsId : undefined}
			aria-keyshortcuts="ArrowLeft ArrowRight"
			data-chop-group={group.key}
			data-side-panel-focus={focusTarget ? "" : undefined}
			tabIndex={current ? 0 : -1}
			onFocus={onFocus}
			onKeyDown={onKeyDown}
			onClick={onToggle}
		>
			<ChevronIcon />
			<span className="chop-group-word">{group.word}</span>
			{!group.open && group.chops.some(({ row }) => row.running !== null) && <ChopRunningDot says />}
			<span className="chop-group-count" aria-label={`${group.chops.length} chops`}>{group.chops.length}</span>
		</button>
	);
}
