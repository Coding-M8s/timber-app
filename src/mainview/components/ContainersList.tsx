import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";
import { type ContainerRow, type ContainersPanelModel, EXPECTED_LABEL, EXPECTED_TOOLTIP, NOT_EXPECTED_LABEL, NOT_EXPECTED_TOOLTIP, NO_CONTAINERS_TEXT, NO_CONTAINERS_TITLE, UNLINKED_HEADING, type UnlinkedRow, type WorktreeGroup } from "../containers-format";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { MoreIcon } from "./MoreIcon";
import { PanelEmpty } from "./SidePanelStates";

/*
 * The containers of a repository's worktrees, then those of the machine that
 * are in none (issue 1619). It draws what it is given and knows no store, so
 * the phone can draw it too (issue 1621).
 */

export interface ContainersListProps {
	model: Extract<ContainersPanelModel, { kind: "listed" }>;
	/** Open a port's address in the browser. */
	onOpen: (address: string) => void;
	/** Open a container's menu, at the pointer, or under its button (`at` is null). */
	onMenu: (row: ContainerRow, at: { left: number; top: number } | null) => void;
	/** The container whose menu is open. */
	menuOf: string | null;
	/** Mark a container in no worktree as expected, or take the mark back. */
	onExpected: (name: string, expected: boolean) => void;
}

type RowProps = Pick<ContainersListProps, "onOpen" | "onMenu" | "menuOf">;

/** The button that opens a container's menu, by the container's name. */
export function containerMenuButton(name: string): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-container="${name}"] .containers-more`);
}

function Ports({ row, onOpen }: { row: ContainerRow; onOpen: RowProps["onOpen"] }) {
	return row.ports.map(({ key, hostPort, address }) => address === null
		? <span key={key} className="containers-port" title={`${hostPort}, UDP`}>{hostPort}</span>
		: <button key={key} type="button" className="containers-port" title={`Open ${address}`} aria-label={`Open ${address}`} onClick={() => onOpen(address)}>{hostPort}</button>);
}

/** One container on one line: its dot, `children`, and ⋯, which shows while the row has the pointer or the keyboard. */
function Row({ row, onMenu, menuOf, children }: Omit<RowProps, "onOpen"> & { row: ContainerRow; children: ReactNode }) {
	const open = menuOf === row.name;
	return (
		<li
			className={open ? "containers-row menu-open" : "containers-row"}
			data-container={row.name}
			title={row.tooltip}
			onContextMenu={(event: MouseEvent) => {
				event.preventDefault();
				onMenu(row, { left: event.clientX, top: event.clientY });
			}}
			onKeyDown={(event: KeyboardEvent) => {
				if (!opensWorktreeMenu(event)) return;
				event.preventDefault();
				onMenu(row, null);
			}}
		>
			<span className={`containers-dot ${row.running ? "running" : row.state.tone}`} aria-hidden="true" />
			{children}
			<button type="button" className="icon-button containers-more" aria-label={`Actions for ${row.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => onMenu(row, null)}><MoreIcon /></button>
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

function Group({ group, open, onToggle, onOpen, ...menu }: RowProps & { group: WorktreeGroup; open: boolean; onToggle: () => void }) {
	return (
		<section className="containers-group" aria-label={group.label} data-worktree={group.path}>
			<h3>
				<button type="button" className="containers-heading" aria-expanded={open} title={group.path} onClick={onToggle}>
					<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 2.5 3.5 3.5-3.5 3.5" /></svg>
					<span className="containers-title">{group.label}</span>
					{group.note !== null && <span className="containers-note">{group.note}</span>}
				</button>
			</h3>
			{open && <ul>{group.rows.map(row => <Row key={row.name} row={row} {...menu}><Title row={row} /><Ports row={row} onOpen={onOpen} /></Row>)}</ul>}
		</section>
	);
}

function Unlinked({ row, onExpected, ...menu }: Omit<RowProps, "onOpen"> & Pick<ContainersListProps, "onExpected"> & { row: UnlinkedRow }) {
	return (
		<Row row={row} {...menu}>
			<div className="containers-unlinked"><Title row={row} /><div className="containers-reason">{row.reason}</div></div>
			{row.running && <button type="button" className="button small quiet containers-expect" title={EXPECTED_TOOLTIP} aria-label={`${EXPECTED_LABEL}: ${row.name}`} onClick={() => onExpected(row.name, true)}>{EXPECTED_LABEL}</button>}
		</Row>
	);
}

function Expected({ rows, onExpected, ...menu }: Omit<RowProps, "onOpen"> & Pick<ContainersListProps, "onExpected"> & { rows: readonly UnlinkedRow[] }) {
	return (
		<div className="containers-expected">
			<h4>{EXPECTED_LABEL}</h4>
			<ul>
				{rows.map(row => (
					<Row key={row.name} row={row} {...menu}>
						<Title row={row} />
						<button type="button" className="button small quiet" title={NOT_EXPECTED_TOOLTIP} aria-label={`${NOT_EXPECTED_LABEL}: ${row.name} is not expected`} onClick={() => onExpected(row.name, false)}>{NOT_EXPECTED_LABEL}</button>
					</Row>
				))}
			</ul>
		</div>
	);
}

export function ContainersList({ model, onOpen, onExpected, ...menu }: ContainersListProps) {
	/** The groups folded or unfolded by hand. The rest are as the model says, so a stack that starts unfolds. */
	const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
	const { groups, unlinked, expected, note } = model;
	return (
		<>
			{groups.length === 0 && <PanelEmpty icon="containers" title={NO_CONTAINERS_TITLE} text={NO_CONTAINERS_TEXT} />}
			{groups.map(group => {
				const open = chosen[group.path] ?? !group.folded;
				return <Group key={group.path} group={group} open={open} onToggle={() => setChosen({ ...chosen, [group.path]: !open })} onOpen={onOpen} {...menu} />;
			})}
			{unlinked.length + expected.length > 0 && (
				<section className="containers-group containers-strays" aria-label={UNLINKED_HEADING}>
					<h3 className="containers-heading">{UNLINKED_HEADING}</h3>
					{note !== null && <p className="containers-reason">{note}</p>}
					{unlinked.length > 0 && <ul>{unlinked.map(row => <Unlinked key={row.name} row={row} onExpected={onExpected} {...menu} />)}</ul>}
					{expected.length > 0 && <Expected rows={expected} onExpected={onExpected} {...menu} />}
				</section>
			)}
		</>
	);
}
