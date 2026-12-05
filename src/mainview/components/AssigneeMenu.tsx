import { type FocusEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import { menuIndexAfterKey } from "../agent-format";
import { ASSIGN_MENU_LABEL, ASSIGN_TO_ME_LABEL, type AssigneeChoice, type AssigneeMenu as Menu, describeAssignCommand, describeAssigneeButton, describeChoice, describeMenuCommand } from "../issue-assign-format";
import { Assignee } from "./IssueParts";
import { focusedItem, useSessionMenuClosing } from "./TerminalPanel";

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
 * button says so and opens nothing.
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
				disabled={busy}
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

type MenuState = ReturnType<typeof useAssigneeMenu>;

/**
 * The menu's state and keys. The entry with the keyboard or the pointer is
 * kept by its `--assignee` value, so it stays put when the people fill the
 * menu in; a focus asked for before a render goes where the latest render
 * says.
 */
function useAssigneeMenu(choices: readonly AssigneeChoice[], busy: boolean, onOpen: () => void, onPick: (choice: AssigneeChoice) => void) {
	const [open, setOpen] = useState(false);
	const [pointed, setPointed] = useState<string | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const menuId = useId();
	const itemId = (index: number) => `${menuId}-item-${index}`;
	useSessionMenuClosing(open, busy, list, button, setOpen);
	const checkedIndex = Math.max(0, choices.findIndex(choice => choice.current));
	const pointedIndex = choices.findIndex(choice => choice.assignee === pointed);
	const shownIndex = pointedIndex >= 0 ? pointedIndex : checkedIndex;
	const target = useRef(shownIndex);
	target.current = shownIndex;
	const focusItem = (index: number) => document.getElementById(itemId(index))?.focus();
	// The people came while the menu was open: the keyboard stays on the same choice, or goes to who has it now.
	const listed = choices.map(choice => choice.assignee).join("\n");
	useEffect(() => {
		if (open && list.current?.contains(document.activeElement)) focusItem(shownIndex);
	}, [listed]);

	const show = () => {
		setPointed(choices[checkedIndex]?.assignee ?? null);
		setOpen(true);
		onOpen();
		setTimeout(() => focusItem(target.current), 0);
	};
	const close = () => {
		setOpen(false);
		button.current?.focus();
	};
	return {
		open, button, list, menuId, itemId, shownIndex,
		toggle: () => (open ? setOpen(false) : show()),
		point: (choice: AssigneeChoice) => setPointed(choice.assignee),
		choose(choice: AssigneeChoice) {
			close();
			if (!choice.current) onPick(choice);
		},
		onButtonKey(event: KeyboardEvent<HTMLButtonElement>) {
			if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
			event.preventDefault();
			show();
		},
		onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
			// Keys here are the menu's: Escape must not close the details panel too.
			event.stopPropagation();
			const next = menuIndexAfterKey(choices.length, focusedItem(choices.length, itemId), event.key);
			if (next !== null) focusItem(next);
			if (next !== null || event.key === "Escape" || event.key === "Tab") event.preventDefault();
			if (event.key === "Escape" || event.key === "Tab") close();
		},
		onMenuBlur(event: FocusEvent<HTMLDivElement>) {
			const next = event.relatedTarget;
			if (next !== null && !list.current?.contains(next) && !button.current?.contains(next)) setOpen(false);
		},
	};
}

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
