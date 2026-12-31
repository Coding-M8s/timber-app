import type { ContainerAction } from "../../shared/containers";
import { quickEntry } from "../container-action-format";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";
import { type ContainerMenuSubject, type ContainerRow, type ContainersPanelModel, containerMenu, EXPECTED_LABEL, EXPECTED_TOOLTIP, NOT_EXPECTED_LABEL, NOT_EXPECTED_TOOLTIP, NO_CONTAINERS_TEXT, NO_CONTAINERS_TITLE, UNLINKED_HEADING, type UnlinkedRow, type WorktreeGroup } from "../containers-format";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { MoreIcon } from "./MoreIcon";
import { PanelEmpty } from "./SidePanelStates";

/*
 * The containers of a repository's worktrees, then those of the machine that
 * are in none (issue 1619), and the menus that act on them (issue 1620). It
 * draws what it is given, knows no store, and imports no stylesheet, so the
 * phone draws it too (issue 1621) and styles it itself.
 */

export interface ContainersListProps {
	model: Extract<ContainersPanelModel, { kind: "listed" }>;
	/** Open a port's address in the browser. */
	onOpen: (address: string) => void;
	/** Open the menu of a container or a group, at the pointer, or under its button (`at` is null). */
	onMenu: (subject: ContainerMenuSubject, at: { left: number; top: number } | null) => void;
	/** Do at once what an entry of this label in the subject's menu does, as the button on its line does. */
	onRun: (subject: ContainerMenuSubject, label: string) => void;
	/** The name of the container or group whose menu is open. */
	menuOf: string | null;
	/** Mark a container in no worktree as expected, or take the mark back. Without it neither is offered, as on a phone: the marks are the window's. */
	onExpected?: ((name: string, expected: boolean) => void) | undefined;
	/** Draw ⋯ on a worktree's heading too, as a phone has no right-click or menu key for what its button does not do. */
	headingMore?: boolean | undefined;
	/** Put away what went wrong in a group: its worktree's path, or empty for those in no worktree. */
	onDismiss: (group: string) => void;
}

type RowProps = Pick<ContainersListProps, "onOpen" | "onMenu" | "onRun" | "menuOf">;
type MenuProps = Omit<RowProps, "onOpen">;

/** What the menu of a container or group opens under, by its name: its ⋯, or a worktree's name. */
export function containerMenuButton(name: string): HTMLElement | null {
	return [...document.querySelectorAll<HTMLElement>("[data-menu-of]")].find(button => button.dataset.menuOf === name) ?? null;
}

/** The handlers that open a menu from the line it is of: a right-click, and Shift+F10 or the menu key. */
function menuHandlers(subject: ContainerMenuSubject, onMenu: RowProps["onMenu"]) {
	return {
		onContextMenu: (event: MouseEvent) => {
			event.preventDefault();
			onMenu(subject, { left: event.clientX, top: event.clientY });
		},
		onKeyDown: (event: KeyboardEvent) => {
			if (!opensWorktreeMenu(event)) return;
			event.preventDefault();
			onMenu(subject, null);
		},
	};
}

function More({ subject, onMenu, menuOf }: Pick<MenuProps, "onMenu" | "menuOf"> & { subject: ContainerMenuSubject }) {
	return <button type="button" className="icon-button containers-more" data-menu-of={subject.name} aria-label={`Actions for ${subject.label}`} aria-haspopup="menu" aria-expanded={menuOf === subject.name} onClick={() => onMenu(subject, null)}><MoreIcon /></button>;
}

const QUICK_ICONS: Partial<Record<ContainerAction, string>> = {
	stop: "M4.5 4h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5z",
	start: "M5 3.2v9.6a.4.4 0 0 0 .6.34l7.6-4.8a.4.4 0 0 0 0-.68L5.6 2.86a.4.4 0 0 0-.6.34z",
};

/** Stop, or Start, in one press, with its command as the tooltip. Its place stays while an action runs, so nothing beside it moves. */
function Quick({ subject, onRun }: Pick<MenuProps, "onRun"> & { subject: ContainerMenuSubject }) {
	const quick = quickEntry(subject.entries);
	if (quick === null) return <span className="containers-quick" />;
	const { entry: { label, tooltip }, action } = quick;
	return (
		<button
			type="button"
			className="icon-button containers-quick"
			data-action={action}
			title={`${label}\n${tooltip}`}
			aria-label={`${label}: ${subject.label}`}
			onClick={event => {
				// The button goes while the action runs, so a key's press leaves the keyboard on the line.
				if (event.detail === 0) containerMenuButton(subject.name)?.focus();
				onRun(subject, label);
			}}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d={QUICK_ICONS[action]} /></svg>
		</button>
	);
}

/** What slides in at the end of a line that has the pointer or the keyboard. */
const Actions = ({ children }: { children: ReactNode }) => <div className="containers-actions">{children}</div>;

function Ports({ row, onOpen }: { row: ContainerRow; onOpen: RowProps["onOpen"] }) {
	return row.ports.map(({ key, hostPort, udp, address }) => address === null
		? <span key={key} className="containers-port" title={udp ? `${hostPort}, UDP` : `Port ${hostPort}`}>{hostPort}</span>
		: <button key={key} type="button" className="containers-port" title={`Open ${address}`} aria-label={`Open ${address}`} onClick={() => onOpen(address)}>{hostPort}</button>);
}

interface RowParts extends MenuProps {
	row: ContainerRow;
	/** The worktree it is in, or null for none. */
	group?: string | null;
	children: ReactNode;
}

/** One container on one line: its dot, `children`, and its buttons: Stop or Start for one in a worktree, and ⋯. A click on the line opens the menu too. */
function Row({ row, group = null, onMenu, onRun, menuOf, children }: RowParts) {
	const subject: ContainerMenuSubject = { name: row.name, label: row.name, details: row.tooltip, entries: containerMenu(row, group) };
	return (
		<li
			className={menuOf === row.name ? "containers-row menu-open" : "containers-row"}
			data-container={row.name}
			title={row.tooltip}
			onClick={event => {
				if ((event.target as Element).closest("button") === null) onMenu(subject, null);
			}}
			{...menuHandlers(subject, onMenu)}
		>
			<span className={`containers-dot ${row.running ? "running" : row.state.tone}`} aria-hidden="true" />
			{children}
			<Actions>
				{group !== null && <Quick subject={subject} onRun={onRun} />}
				<More subject={subject} onMenu={onMenu} menuOf={menuOf} />
			</Actions>
		</li>
	);
}

/** The container's name in the list. The dot's word is heard, and drawn when the dot alone does not say it. */
function Title({ row }: { row: ContainerRow }) {
	return (
		<>
			<span className="containers-title">{row.title}</span>
			{row.note === null ? <span className="visually-hidden">{row.state.word}</span> : <span className="containers-note">{row.note}</span>}
		</>
	);
}

/** A group's heading, with `button` while there is something to do to its containers. */
function Heading({ subject, button, children, onMenu, menuOf }: Pick<MenuProps, "onMenu" | "menuOf"> & { subject: ContainerMenuSubject; button: ReactNode; children: ReactNode }) {
	if (subject.entries.length === 0) return <div className="containers-head">{children}</div>;
	return <div className={menuOf === subject.name ? "containers-head menu-open" : "containers-head"} {...menuHandlers(subject, onMenu)}>{children}<Actions>{button}</Actions></div>;
}

/** What went wrong in a group, in Docker's words. */
function Problem({ group, text, onDismiss }: { group: string; text: string | null } & Pick<ContainersListProps, "onDismiss">) {
	return text !== null && (
		<div className="containers-problem" role="alert">
			<p>{text}</p>
			<button type="button" className="button small quiet" onClick={() => onDismiss(group)}>Dismiss</button>
		</div>
	);
}

function Group({ group, open, onToggle, onOpen, onDismiss, headingMore, ...menu }: RowProps & Pick<ContainersListProps, "onDismiss" | "headingMore"> & { group: WorktreeGroup; open: boolean; onToggle: () => void }) {
	const subject: ContainerMenuSubject = { name: group.path, label: group.label, entries: group.menu };
	return (
		<section className="containers-group" aria-label={group.label} data-worktree={group.path}>
			<Heading subject={subject} button={<><Quick subject={subject} onRun={menu.onRun} />{headingMore && <More subject={subject} {...menu} />}</>} {...menu}>
				<h3><button type="button" className="containers-heading" data-menu-of={group.path} aria-expanded={open} title={group.path} onClick={onToggle}>
					<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 2.5 3.5 3.5-3.5 3.5" /></svg>
					<span className="containers-title">{group.label}</span>
					{group.note !== null && <span className="containers-note">{group.note}</span>}
				</button></h3>
			</Heading>
			<Problem group={group.path} text={group.problem} onDismiss={onDismiss} />
			{open && <ul>{group.rows.map(row => <Row key={row.name} row={row} group={group.path} {...menu}><Title row={row} /><Ports row={row} onOpen={onOpen} /></Row>)}</ul>}
		</section>
	);
}

function Unlinked({ row, onExpected, ...menu }: MenuProps & Pick<ContainersListProps, "onExpected"> & { row: UnlinkedRow }) {
	return (
		<Row row={row} {...menu}>
			<div className="containers-unlinked"><Title row={row} /><div className="containers-reason">{row.reason}</div></div>
			{row.running && onExpected && <button type="button" className="button small quiet containers-expect" title={EXPECTED_TOOLTIP} aria-label={`${EXPECTED_LABEL}: ${row.name}`} onClick={() => onExpected(row.name, true)}>{EXPECTED_LABEL}</button>}
		</Row>
	);
}

function Expected({ rows, onExpected, ...menu }: MenuProps & Pick<ContainersListProps, "onExpected"> & { rows: readonly UnlinkedRow[] }) {
	return (
		<div className="containers-expected">
			<h4>{EXPECTED_LABEL}</h4>
			<ul>
				{rows.map(row => (
					<Row key={row.name} row={row} {...menu}>
						<Title row={row} />
						{onExpected && <button type="button" className="button small quiet" title={NOT_EXPECTED_TOOLTIP} aria-label={`${NOT_EXPECTED_LABEL}: ${row.name} is not expected`} onClick={() => onExpected(row.name, false)}>{NOT_EXPECTED_LABEL}</button>}
					</Row>
				))}
			</ul>
		</div>
	);
}

export function ContainersList({ model, onOpen, onExpected, onDismiss, headingMore, ...menu }: ContainersListProps) {
	/** The groups folded or unfolded by hand. The rest are as the model says, so a stack that starts unfolds. */
	const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
	const { groups, unlinked, expected, note } = model;
	const strays: ContainerMenuSubject = { name: "", label: "the containers not linked to a worktree", entries: model.menu };
	return (
		<>
			{groups.length === 0 && <PanelEmpty icon="containers" title={NO_CONTAINERS_TITLE} text={NO_CONTAINERS_TEXT} />}
			{groups.map(group => {
				const open = chosen[group.path] ?? !group.folded;
				return <Group key={group.path} group={group} open={open} onToggle={() => setChosen({ ...chosen, [group.path]: !open })} onOpen={onOpen} onDismiss={onDismiss} headingMore={headingMore} {...menu} />;
			})}
			{unlinked.length + expected.length > 0 && (
				<section className="containers-group containers-strays" aria-label={UNLINKED_HEADING}>
					<Heading subject={strays} button={<More subject={strays} {...menu} />} {...menu}><h3 className="containers-heading">{UNLINKED_HEADING}</h3></Heading>
					{note !== null && <p className="containers-reason">{note}</p>}
					<Problem group="" text={model.problem} onDismiss={onDismiss} />
					{unlinked.length > 0 && <ul>{unlinked.map(row => <Unlinked key={row.name} row={row} onExpected={onExpected} {...menu} />)}</ul>}
					{expected.length > 0 && <Expected rows={expected} onExpected={onExpected} {...menu} />}
				</section>
			)}
		</>
	);
}
