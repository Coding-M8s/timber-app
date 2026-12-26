import type { SuggestedIssue } from "../../shared/issue-search";
import { ASSIGN_MENU_LABEL, ASSIGN_TO_ME_LABEL, type AssigneeChoice, type AssigneeMenu as Menu, describeAssignCommand, describeAssigneeButton, describeChoice, describeMenuCommand } from "../issue-assign-format";
import { type ChoiceMenuState, useChoiceMenu } from "./ChoiceMenu";
import { Assignee } from "./IssueParts";

/**
 * Assigning an issue on the issues board (issue 633). The board decides
 * whether an issue can be assigned here; a GitHub issue of another
 * repository cannot, since Timber reads a number in this one.
 */
export interface AssignActions {
	/** The Assign to menu of an issue, or null when it cannot be assigned here. */
	menu: (issue: SuggestedIssue) => Menu | null;
	/** Whether an assignment of the issue runs now. */
	busy: (issue: SuggestedIssue) => boolean;
	/** The menu opened: read who can be assigned, once. */
	onOpenMenu: (issue: SuggestedIssue) => void;
	onPick: (issue: SuggestedIssue, choice: AssigneeChoice) => void;
}

/**
 * The assignee as a button that opens the Assign to menu: the issue's
 * people, then Unassigned, the one who has it now checked. The keyboard
 * goes to the checked entry; the arrows move and wrap, Home and End jump,
 * Enter chooses, and Escape or Tab puts the menu away and gives the
 * keyboard back to the button. People read while it is open fill it in,
 * and the entry with the keyboard keeps it. The foot of the menu shows the exact
 * command of the entry with the keyboard or the pointer before it runs;
 * the one who has the issue now runs nothing. While an assignment runs, the
 * button says so and opens nothing, and keeps the keyboard: it is
 * `aria-disabled`, since a browser takes the keyboard off a `disabled` one.
 */
export function AssigneeMenuButton({ issue, menu, busy, onOpen, onPick, className }: {
	issue: SuggestedIssue;
	menu: Menu;
	busy: boolean;
	onOpen: () => void;
	onPick: (choice: AssigneeChoice) => void;
	className: string;
}) {
	const state = useAssigneeMenu(menu.choices, busy, onOpen, onPick);
	const words = describeAssigneeButton(issue.tracker, issue.key, issue.assignee, busy);
	return (
		<span className="session-menu-anchor assignee-menu-anchor">
			<button
				ref={state.button}
				type="button"
				className={className}
				aria-haspopup="menu"
				aria-expanded={state.open}
				aria-controls={state.open ? state.menuId : undefined}
				aria-label={words.label}
				title={words.title}
				aria-disabled={busy}
				onClick={state.toggle}
				onKeyDown={state.onButtonKey}
			>
				<Assignee name={issue.assignee} />
				{busy && <span className="assignee-menu-busy">Assigning</span>}
				<svg aria-hidden="true" width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="m4 6 4 4 4-4" /></svg>
			</button>
			{state.open && <AssigneeMenuList issue={issue} menu={menu} state={state} />}
		</span>
	);
}

/** The open menu: its entries, the note, and the command of the entry with the keyboard or the pointer. */
function AssigneeMenuList({ issue, menu, state }: { issue: SuggestedIssue; menu: Menu; state: MenuState }) {
	const commandId = `${state.menuId}-command`;
	return (
		<div ref={state.list} className="session-menu assignee-menu" role="menu" id={state.menuId} aria-label={ASSIGN_MENU_LABEL} onKeyDown={state.onMenuKey} onBlur={state.onMenuBlur}>
			<span className="assignee-menu-title" aria-hidden="true">{ASSIGN_MENU_LABEL}</span>
			{menu.choices.map((choice, index) => (
				<button
					key={choice.assignee}
					type="button"
					role="menuitemradio"
					aria-checked={choice.current}
					aria-describedby={commandId}
					id={state.itemId(index)}
					className="session-menu-item assignee-menu-item"
					tabIndex={-1}
					onFocus={() => state.point(choice)}
					onPointerEnter={() => state.point(choice)}
					onClick={() => state.choose(choice)}
				>
					<span className="session-menu-label">{describeChoice(choice)}</span>
					{choice.current && <span className="session-menu-detail">Assigned now</span>}
				</button>
			))}
			{menu.note !== null && <p className="assignee-menu-note">{menu.note}</p>}
			<code id={commandId} className="assignee-menu-command">{describeMenuCommand(issue.tracker, issue.key, menu.choices[state.shownIndex])}</code>
		</div>
	);
}

type MenuState = ChoiceMenuState<AssigneeChoice>;

/** The Assign to menu's state: entries are kept by their `--assignee` value, and who has the issue now runs nothing. */
const useAssigneeMenu = (choices: readonly AssigneeChoice[], busy: boolean, onOpen: () => void, onPick: (choice: AssigneeChoice) => void) =>
	useChoiceMenu(choices, choice => choice.assignee, choice => choice.current, busy, onOpen, choice => {
		if (!choice.current) onPick(choice);
	});

/** The one-click Assign to me of an unassigned card, whose tooltip shows the command before it runs. */
export function AssignToMe({ issue, busy, onPick }: { issue: SuggestedIssue; busy: boolean; onPick: () => void }) {
	const command = describeAssignCommand(issue.tracker, issue.key, "me");
	return (
		<button type="button" className="issue-card-assign-me" disabled={busy} title={command} aria-description={command} onClick={onPick}>
			<span className="issue-card-assign-me-mark" aria-hidden="true">+</span>
			{busy ? "Assigning" : ASSIGN_TO_ME_LABEL}
		</button>
	);
}
