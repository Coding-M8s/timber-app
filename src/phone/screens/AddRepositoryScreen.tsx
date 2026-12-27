import { useEffect, useRef } from "react";
import type { HostFolderEntry } from "../../shared/host-folders";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { childPath, isListed, moreWords } from "../repository-words";
import { useKeepPlace } from "../use-keep-place";
import { type HostListing, useAdding, useHostFolders } from "../use-host-folders";
import { Chevron, ConnectionStatus, HeaderButtons, type Status } from "./parts";

export interface AddRepositoryScreenProps {
	engine: PhoneEngine;
	/** The list as the page last read it, for telling a folder that is added already. */
	repositories: readonly Repository[] | null;
	status: Status;
	onBack: () => void;
	/** The repository was added: the page goes to Workspace and shows its row. */
	onAdded: (repository: Repository) => void;
}

/**
 * Add repository (issue 914): the folders of the desktop's home folder, one level at a time, with each Git repository
 * marked and an Add button beside it. Names only; the desktop checks every path again against its disk.
 */
export function AddRepositoryScreen({ engine, repositories, status, onBack, onAdded }: AddRepositoryScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	const { asked, state, open } = useHostFolders(engine, status);
	const { adding, problem, add } = useAdding(engine, onAdded);
	// Another folder starts at the top of its list.
	useEffect(() => {
		if (scroller.current !== null) scroller.current.scrollTop = 0;
	}, [asked]);
	return (
		<main className="screen" data-screen="add-repository">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<h1>Add repository</h1>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller host-folders">
				<AddRepositoryBody state={state} asked={asked} repositories={repositories} adding={adding} problem={problem} onOpen={open} onAdd={add} />
			</div>
		</main>
	);
}

export interface AddRepositoryBodyProps {
	state: HostListing;
	asked: string | null;
	repositories: readonly Repository[] | null;
	adding: string | null;
	problem: string | null;
	onOpen: (path: string | null) => void;
	onAdd: (folder: string, name: string) => void;
}

/** Loading, where to allow it when phones may not, why the folder could not be read, or the folder's list. */
export function AddRepositoryBody({ state, asked, repositories, adding, problem, onOpen, onAdd }: AddRepositoryBodyProps) {
	if (state.phase === "loading") return <p className="empty" data-loading="true">Loading…</p>;
	if (state.phase === "off") return <p className="repository-problem" role="alert" data-problem="off">{state.message}</p>;
	if (state.phase === "failed") {
		return (
			<>
				<p className="repository-problem" role="alert" data-problem="failed">{state.message}</p>
				<div className="host-actions">
					<button type="button" className="button-second" data-action="try-again" onClick={() => onOpen(asked)}>Try again</button>
					{asked !== null && <button type="button" className="button-second" data-action="home" onClick={() => onOpen(null)}>Home folder</button>}
				</div>
			</>
		);
	}
	const { listing } = state;
	return (
		<>
			<p className="note mono host-path" data-host-path={listing.path}>{listing.path}</p>
			{problem !== null && <p className="repository-problem" role="alert" data-problem="add">{problem}</p>}
			{listing.parent !== null && <UpRow parent={listing.parent} onOpen={onOpen} />}
			{listing.folders.map(folder => {
				const path = childPath(listing.path, folder.name);
				return <FolderRow key={folder.name} folder={folder} path={path} listed={isListed(repositories, path)} adding={adding} onOpen={onOpen} onAdd={onAdd} />;
			})}
			{listing.more > 0 && <p className="note" data-note="more">{moreWords(listing.more)}</p>}
			{listing.folders.length === 0 && <p className="empty" data-empty="folders">No folders here.</p>}
		</>
	);
}

function UpRow({ parent, onOpen }: { parent: string; onOpen: (path: string) => void }) {
	return (
		<button type="button" className="row host-up" data-action="up" onClick={() => onOpen(parent)}>
			<Chevron back size={16} />
			<span className="row-name">Up</span>
		</button>
	);
}

interface FolderRowProps {
	folder: HostFolderEntry;
	path: string;
	listed: boolean;
	/** The folder an add is running for, or null. Only one add runs at a time. */
	adding: string | null;
	onOpen: (path: string) => void;
	onAdd: (folder: string, name: string) => void;
}

/** One folder: its button opens it, and a Git repository has Add (or Added) beside that button, never inside it. */
function FolderRow({ folder, path, listed, adding, onOpen, onAdd }: FolderRowProps) {
	return (
		<div className="host-folder" data-folder={folder.name} data-path={path}>
			<button type="button" className="row host-folder-open" data-action="open" onClick={() => onOpen(path)}>
				<span className="row-text">
					<span className="row-name">{folder.name}</span>
					{folder.repository && <span className="row-detail" data-mark="repository">Git repository</span>}
				</span>
				<Chevron size={16} />
			</button>
			{folder.repository && (listed
				? <span className="host-added" data-added="true">Added</span>
				: <button type="button" className="host-folder-add" data-action="add" aria-label={`Add ${folder.name}`} disabled={adding !== null} onClick={() => onAdd(path, folder.name)}>{adding === path ? "Adding…" : "Add"}</button>)}
		</div>
	);
}
