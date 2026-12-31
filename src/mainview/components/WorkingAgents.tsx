import { type FocusEvent, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { shortcutChord } from "../../shared/shortcuts";
import { menuIndexAfterKey } from "../agent-format";
import { useAppState, useStore } from "../store/react";
import { timberReady, workingAgents } from "../store/state";
import { WORKING_MENU_LABEL, describeWorking, describeWorkingButton, describeWorkingFor, describeWorkingWhere, workingHint } from "../working-agents";
import { StatusGlyph } from "./StatusGlyph";
import { typedAgentName } from "../terminal-format";
import { focusedItem, useSessionMenuClosing } from "./menu-parts";
import { chipKind, focusSoon } from "./TerminalPanel";

/** The clock while `ticking`, once a second, so the times in the open menu go on. Read again before the menu is first painted, so no time shows short. */
function useNow(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useLayoutEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}

/**
 * The title bar's working agents (issue 561): "3 working" with the Working
 * glyph, beside the Needs you / Done button and apart from it, shown while
 * any agent works, an agent typed into a Terminal chip too (issue 693). A
 * click opens a menu of every working agent in every repository, the one
 * that has worked longest first, each with its agent's icon, its name, its
 * repository and branch, and how long it has worked.
 * Choosing one reveals it as a notification's click does. The menu takes the
 * keyboard at its first entry: the arrows move and wrap, Home and End jump,
 * Enter chooses, and Escape closes it and gives the keyboard back to the
 * button. A press outside, the keyboard going elsewhere, or the last agent
 * stopping closes it; an agent that stops while its entry has the keyboard
 * hands it to the first entry.
 */
export function WorkingAgents({ mac }: { mac: boolean }) {
	const store = useStore();
	const state = useAppState();
	// Hidden while Timber is not ready, as the rest of the window is.
	const agents = timberReady(state) ? workingAgents(state) : [];
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const menuId = useId();
	const itemId = (index: number) => `${menuId}-item-${index}`;
	const shown = open && agents.length > 0;
	const now = useNow(shown);
	useSessionMenuClosing(open, agents.length === 0, menu, button, setOpen);
	// An agent that stops working leaves the open menu: if it had the keyboard, the first entry takes it, so the keys still work.
	const listed = agents.map(agent => agent.session.id).join("\n");
	useEffect(() => {
		if (shown && document.activeElement === document.body) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	}, [shown, listed]);
	if (agents.length === 0) return null;

	const show = (index: number) => {
		setOpen(true);
		focusSoon(itemId(index));
	};
	const close = () => {
		setOpen(false);
		button.current?.focus();
	};
	const choose = (id: string) => {
		setOpen(false);
		store.revealSession(id, true);
	};
	// The keyboard going elsewhere, such as to a terminal a shortcut showed or to a dialog, puts the menu away.
	const onMenuBlur = (event: FocusEvent<HTMLDivElement>) => {
		const next = event.relatedTarget;
		if (next !== null && !menu.current?.contains(next) && !button.current?.contains(next)) setOpen(false);
	};
	const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		event.preventDefault();
		show(event.key === "ArrowDown" ? 0 : agents.length - 1);
	};
	const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
		// Keys here are the menu's: none of them may reach a terminal.
		event.stopPropagation();
		const next = menuIndexAfterKey(agents.length, focusedItem(agents.length, itemId), event.key);
		if (next !== null) {
			event.preventDefault();
			document.getElementById(itemId(next))?.focus();
		} else if (event.key === "Escape") {
			event.preventDefault();
			close();
		} else if (event.key === "Tab") {
			// The focused entry goes with the menu, so Tab moves on from the button.
			button.current?.focus();
			setOpen(false);
		}
	};

	const words = describeWorking(agents.length);
	return (
		<span className="session-menu-anchor">
			<button
				ref={button}
				type="button"
				className="titlebar-working"
				aria-label={describeWorkingButton(agents.length)}
				aria-haspopup="menu"
				aria-expanded={shown}
				aria-controls={shown ? menuId : undefined}
				title={workingHint(mac, shortcutChord(state.preferences.shortcuts, "next-working"))}
				onClick={() => (shown ? setOpen(false) : show(0))}
				onKeyDown={onButtonKey}
			>
				<span className="titlebar-working-part">
					<StatusGlyph status={{ kind: "working", progress: null }} />
					{words}
				</span>
			</button>
			{shown && (
				<div ref={menu} className="session-menu end working-menu" role="menu" id={menuId} aria-label={WORKING_MENU_LABEL} onKeyDown={onMenuKey} onBlur={onMenuBlur}>
					{agents.map(({ session, repository, branch }, index) => {
						const where = describeWorkingWhere(repository, branch);
						const time = describeWorkingFor(session.workingSince, now);
						// An agent typed into a Terminal chip shows by its mark; its name is said, as the chip says it (issue 693).
						const typed = typedAgentName(session);
						return (
							<button
								key={session.id}
								type="button"
								role="menuitem"
								id={itemId(index)}
								className="session-menu-item working-menu-item"
								tabIndex={-1}
								// No tooltip, which would cover the menu: the entry's words are its name, the where cut short only to the eye.
								onClick={() => choose(session.id)}
							>
								{chipKind(session)}
								<span className="session-menu-label">{session.name}</span>
								{typed !== null && <span className="visually-hidden">, running {typed}</span>}
								<span className="session-menu-detail working-menu-where">{where}</span>
								<span className="working-menu-time">{time}</span>
							</button>
						);
					})}
				</div>
			)}
		</span>
	);
}
