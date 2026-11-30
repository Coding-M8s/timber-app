import { type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { DEFAULT_PORT_ADDRESS, portAddressOf } from "../../shared/port-addresses";
import { portAddress } from "../../shared/ports";
import { type PortGroup, type PortLine, clashMarksOf, describePortsItem, portGroups } from "../ports-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";

/**
 * The ports item of the workspace header, such as "6 ports", and the list it
 * opens, grouped by Docker and sessions. Reads the worktree's ports when it
 * is selected, whenever its repository reloads (a new `worktree` object), and
 * when the list opens. The engine holds reads to its gap and skips them while
 * the window is hidden, so there is no timer here.
 */
export function PortsItem({ repository, worktree }: { repository: Repository; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const [open, setOpen] = useState(false);
	const listId = useId();
	const holder = useRef<HTMLSpanElement>(null);
	const button = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (worktree.pathExists) void store.readPorts(repository.path, worktree.id);
	}, [store, repository.path, worktree]);

	// Another worktree starts with the list closed.
	useEffect(() => setOpen(false), [worktree.path]);

	useCloseOnPointerOutside(open, holder, setOpen);

	const result = state.ports[worktree.path];
	const marks = useMemo(() => clashMarksOf(state.portClashes, state.repositories), [state.portClashes, state.repositories]);
	const item = describePortsItem(result);
	if (item === null) return null;
	const groups = portGroups(result, marks.get(worktree.path) ?? []);

	const toggle = () => {
		if (!open) void store.readPorts(repository.path, worktree.id);
		setOpen(!open);
	};

	return (
		<span
			className="ports"
			ref={holder}
			// On the holder, so Escape closes the list whether focus is on the button or in the list.
			onKeyDown={event => {
				if (event.key !== "Escape" || !open) return;
				event.stopPropagation();
				setOpen(false);
				button.current?.focus();
			}}
		>
			<button
				type="button"
				className="ports-button"
				ref={button}
				title={item.tooltip}
				aria-expanded={open}
				aria-controls={open ? listId : undefined}
				onClick={toggle}
			>
				{item.text}
			</button>
			{open && portsList({
				store,
				listId,
				repository: repository.path,
				template: portAddressOf(state.portAddresses, repository.path),
				worktree,
				tooltip: item.tooltip,
				groups,
				onClose: () => setOpen(false),
			})}
		</span>
	);
}

/** While the list is open, a press anywhere outside the holder closes it. */
function useCloseOnPointerOutside(open: boolean, holder: RefObject<HTMLSpanElement | null>, setOpen: (open: boolean) => void) {
	useEffect(() => {
		if (!open) return;
		const onPointer = (event: PointerEvent) => {
			if (holder.current && !holder.current.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", onPointer);
		return () => document.removeEventListener("pointerdown", onPointer);
	}, [open]);
}

/** One port of the list, with its clash note and its Open and Copy buttons, at the repository's address. */
function portLine(store: AppStore, line: PortLine, template: string | null) {
	const address = portAddress(line.hostPort, template);
	return (
		<li key={line.key} className="ports-line">
			<span className="ports-owner">{line.owner}</span>
			<span className="ports-port">{line.port}</span>
			{line.alsoClaimedBy.length > 0 && (
				<span className="ports-clash" title={`Port ${line.hostPort} is also claimed by ${line.alsoClaimedBy.join(" and ")}.`}>
					also {line.alsoClaimedBy.join(", ")}
				</span>
			)}
			<span className="ports-actions">
				<button type="button" className="button quiet" title={`Open ${address}`} onClick={() => void store.openLink(address)}>
					Open in browser
				</button>
				<button
					type="button"
					className="button quiet"
					title={`Copy ${address}`}
					onClick={() => {
						void store.copyText(address);
						store.showToast(`Copied ${address}`);
					}}
				>
					Copy
				</button>
			</span>
		</li>
	);
}

/**
 * The open list of ports by group, or the item's tooltip when there are
 * none, and Address... to set where the repository's ports open. Exported
 * for its tests.
 */
export function portsList({ store, listId, repository, template, worktree, tooltip, groups, onClose }: {
	store: AppStore;
	listId: string;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The repository's address template, or null for localhost. */
	template: string | null;
	worktree: Worktree;
	tooltip: string;
	groups: PortGroup[];
	/** Close the list, as the dialog opens over it. */
	onClose: () => void;
}) {
	const firstPort = groups[0]?.lines[0]?.hostPort ?? null;
	return (
		<div
			id={listId}
			className="ports-list"
			role="group"
			aria-label={`Ports of ${worktree.branch ?? worktree.path}`}
		>
			{groups.length === 0 && <p className="ports-empty">{tooltip}</p>}
			{groups.map(group => (
				<section key={group.title} className="ports-group">
					<h2 className="ports-group-title">{group.title}</h2>
					<ul>
						{group.lines.map(line => portLine(store, line, template))}
					</ul>
				</section>
			))}
			<div className="ports-foot">
				<button
					type="button"
					className="button quiet"
					title={`Ports of this repository open at ${template ?? DEFAULT_PORT_ADDRESS}. Change it.`}
					onClick={() => {
						onClose();
						store.openDialog({ kind: "port-address", repository, port: firstPort });
					}}
				>
					Address...
				</button>
			</div>
		</div>
	);
}
