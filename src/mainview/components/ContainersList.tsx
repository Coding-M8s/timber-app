import type { ReactNode } from "react";
import { type ContainerRow, type ContainersPanelModel, NO_CONTAINERS, STRAYS_HEADING, STRAYS_SCOPE, type StrayGroup } from "../containers-format";
import { PortButtons } from "./PortButtons";

/*
 * The containers of a repository's worktrees, then the machine's strays
 * (issue 1619). It draws what it is given and knows no store, so the phone
 * can draw it too (issue 1621).
 */

export interface ContainersListProps {
	model: Extract<ContainersPanelModel, { kind: "listed" }>;
	/** Open a port's address in the browser. */
	onOpen: (address: string) => void;
	onCopy: (address: string) => void;
	/** What else a container's row offers, at its end, such as a menu (issue 1620). */
	rowActions?: (row: ContainerRow) => ReactNode;
}

type RowProps = Omit<ContainersListProps, "model">;

function ContainerItem({ row, onOpen, onCopy, rowActions }: RowProps & { row: ContainerRow }) {
	return (
		<li className="containers-item" data-container={row.name} title={`${row.name}, from the image ${row.image}`}>
			<div className="containers-item-head">
				<span className="containers-item-title">{row.title}</span>
				<span className={`containers-state ${row.state.tone}`}>{row.state.word}</span>
				{row.since !== null && <span className="containers-since">{row.since}</span>}
				{rowActions?.(row)}
			</div>
			{row.detail !== null && <div className="containers-item-detail mono">{row.detail}</div>}
			{row.ports.length > 0 && (
				<ul className="containers-ports">
					{row.ports.map(port => (
						<li key={port.key}>
							<span className="ports-port">{port.text}</span>
							{port.address !== null && <span className="ports-actions"><PortButtons small address={port.address} onOpen={onOpen} onCopy={onCopy} /></span>}
						</li>
					))}
				</ul>
			)}
		</li>
	);
}

function ContainerItems({ rows, ...actions }: RowProps & { rows: readonly ContainerRow[] }) {
	return <ul className="containers-items">{rows.map(row => <ContainerItem key={row.name} row={row} {...actions} />)}</ul>;
}

/** The folder a stray Compose project was started in, struck through once it is gone, or that Compose started none of these. */
function StrayFolder({ folder }: { folder: StrayGroup["folder"] }) {
	if (folder === null) return <p className="containers-folder">Not started by Compose</p>;
	return (
		<p className="containers-folder mono">
			{folder.exists ? folder.path : <><s>{folder.path}</s><span className="visually-hidden"> (the folder is gone)</span></>}
		</p>
	);
}

export function ContainersList({ model, ...actions }: ContainersListProps) {
	return (
		<>
			{model.groups.map(group => (
				<section key={group.path} className="containers-group" aria-label={group.label} data-worktree={group.path}>
					<h3 className="containers-heading" title={group.path}>{group.label}</h3>
					{group.rows.length === 0 ? <p className="containers-none">{NO_CONTAINERS}</p> : <ContainerItems rows={group.rows} {...actions} />}
				</section>
			))}
			{model.strays.length > 0 && (
				<section className="containers-group containers-strays" aria-label={`${STRAYS_HEADING}. ${STRAYS_SCOPE}`}>
					<h3 className="containers-heading">{STRAYS_HEADING}</h3>
					<p className="containers-scope">{STRAYS_SCOPE}</p>
					{model.note !== null && <p className="containers-scope">{model.note}</p>}
					{model.strays.map(group => (
						<div key={group.folder?.path ?? ""} className="containers-stray-group">
							<StrayFolder folder={group.folder} />
							<ContainerItems rows={group.rows} {...actions} />
						</div>
					))}
				</section>
			)}
		</>
	);
}
