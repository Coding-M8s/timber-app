import type { IssueTracker } from "../../shared/model";
import { type FieldChoice, type FieldMenu, type IssueFieldChange, changeOf, choiceRuns, describeFieldButton, describeFieldMenuCommand } from "../issue-fields-format";
import { type ChoiceMenuState, useChoiceMenu } from "./ChoiceMenu";

/**
 * A field of the details panel's chip bar as a button that opens its menu
 * (issue 634): Priority, Sprint, Milestone, or Labels. The foot of the menu
 * shows the exact command of the entry with the keyboard or the pointer
 * before it runs; what the issue has now runs nothing, except a label,
 * which is taken off. While a change of the field runs, the chip says so
 * and opens nothing, and keeps the keyboard (`aria-disabled`, as Assign to's
 * button). Keys as in Assign to (./ChoiceMenu.tsx).
 */
export function FieldMenuButton({ tracker, issueKey, menu, value, busy, onPick, children }: {
	tracker: IssueTracker;
	issueKey: string;
	menu: FieldMenu;
	/** The chip's words for the field now. */
	value: string;
	busy: boolean;
	onPick: (change: IssueFieldChange) => void;
	/** What the chip shows; its words by default. */
	children?: React.ReactNode;
}) {
	const state = useChoiceMenu(menu.choices, choice => choice.value, choice => choice.current, busy, () => {}, choice => {
		if (choiceRuns(menu, choice)) onPick(changeOf(menu, choice));
	});
	const words = describeFieldButton(menu.field, value, busy);
	return (
		<span className="session-menu-anchor assignee-menu-anchor">
			<button
				ref={state.button}
				type="button"
				className="issue-details-field"
				aria-haspopup="menu"
				aria-expanded={state.open}
				aria-controls={state.open ? state.menuId : undefined}
				aria-label={words.label}
				title={words.title}
				aria-disabled={busy}
				onClick={state.toggle}
				onKeyDown={state.onButtonKey}
			>
				{children ?? <span className="issue-details-field-value">{value}</span>}
				{busy && <span className="assignee-menu-busy">Setting</span>}
				<svg aria-hidden="true" width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="m4 6 4 4 4-4" /></svg>
			</button>
			{state.open && <FieldMenuList tracker={tracker} issueKey={issueKey} menu={menu} state={state} />}
		</span>
	);
}

/** The open menu: its entries, the note, and the command of the entry with the keyboard or the pointer. */
function FieldMenuList({ tracker, issueKey, menu, state }: { tracker: IssueTracker; issueKey: string; menu: FieldMenu; state: ChoiceMenuState<FieldChoice> }) {
	const commandId = `${state.menuId}-command`;
	return (
		<div ref={state.list} className="session-menu assignee-menu" role="menu" id={state.menuId} aria-label={menu.title} onKeyDown={state.onMenuKey} onBlur={state.onMenuBlur}>
			<span className="assignee-menu-title" aria-hidden="true">{menu.title}</span>
			{menu.choices.map((choice, index) => (
				<button
					key={choice.value}
					type="button"
					role={menu.multiple ? "menuitemcheckbox" : "menuitemradio"}
					aria-checked={choice.current}
					aria-describedby={commandId}
					id={state.itemId(index)}
					className="session-menu-item assignee-menu-item"
					tabIndex={-1}
					onFocus={() => state.point(choice)}
					onPointerEnter={() => state.point(choice)}
					onClick={() => state.choose(choice)}
				>
					<span className="session-menu-label">{choice.name}</span>
					{choice.current && <span className="session-menu-detail">{menu.multiple ? "On" : "Now"}</span>}
				</button>
			))}
			{menu.note !== null && <p className="assignee-menu-note">{menu.note}</p>}
			<code id={commandId} className="assignee-menu-command">{describeFieldMenuCommand(tracker, issueKey, menu, menu.choices[state.shownIndex])}</code>
		</div>
	);
}
