import type { Engine } from "../../shared/engine";
import type { Repository, Worktree } from "../../shared/model";
import type { WorktreeFolderChange, WorktreeFolderWatch } from "../../shared/worktree-folders";
import { sameTreeMarks, treeMarks } from "../file-marks";
import { type FolderListing, type WorktreeTree, parentFolders, readingListing, shownFolders, withAllClosed, withFolder } from "../file-tree";
import { latestReads } from "./latest-read";
import { mergeOverlapping } from "./merge";
import type { AppState } from "./state";

/*
 * The Files panel's tree: its folder reads, its Git status marks, and what
 * the engine watches (see docs/architecture.md, "The file tree module").
 * Each read of a folder is a latest read, so only the latest answer for it
 * lands. What the engine was last asked to watch is kept, so it is told only
 * of a change, and the worktree it watched, so folders shown again after the
 * panel was hidden or another worktree selected are read again. It is the
 * only writer of `fileTree`. The store composes it (see ./store.ts) and calls
 * `follow` at the end of every update, before the file viewer's.
 */

/** What the module asks of the engine. */
export type FileTreeEngine = Pick<Engine, "listWorktreeFolder" | "readFileChanges" | "watchWorktreeFolders">;

/** What the store gives the module. */
export interface FileTreeHost {
	engine: FileTreeEngine;
	state(): Pick<AppState, "fileTree" | "repositories" | "preferences">;
	/**
	 * The selected worktree, as listed, while the Files panel shows, or null.
	 * The listed objects themselves: a reload lists the worktree as a new
	 * object, which reads its marks again.
	 */
	shown(): { repository: Repository; worktree: Worktree } | null;
	/** Whether the store runs, so the tree follows the panel. */
	attending(): boolean;
	update(patch: Partial<AppState>): void;
}

export function createFileTree(host: FileTreeHost) {
	const { engine } = host;
	const folderReads = latestReads<string>();
	let watchedFolders: string | null = null;
	let watchedTree: string | null = null;
	/** Whether the folders of `watchedTree` were last read with ignored entries, so a change of Show ignored files reads them again. */
	let treeShowsIgnored: boolean | null = null;
	let following = false;
	/**
	 * The worktree, as last listed, whose marks were read last. A reload of its
	 * repository lists it as a new object, so the marks are read again then, as
	 * the Changes view is. Null while the file explorer shows no worktree.
	 */
	let markedWorktree: Worktree | null = null;

	const trees = () => host.state().fileTree.trees;

	function changeTree(worktreeId: string, tree: WorktreeTree): void {
		const { fileTree } = host.state();
		host.update({ fileTree: { ...fileTree, trees: { ...fileTree.trees, [worktreeId]: tree } } });
	}

	async function readFolder(worktreeId: string, folder: string): Promise<void> {
		const tree = trees()[worktreeId];
		if (!tree) return;
		const reading = folderReads.begin(`${worktreeId}\0${folder}`);
		changeTree(worktreeId, { ...tree, listings: { ...tree.listings, [folder]: readingListing(tree.listings[folder]) } });
		const answer = await engine.listWorktreeFolder({ repository: tree.repository, worktree: tree.worktree, folder, ignored: host.state().preferences.showIgnoredFiles });
		const now = trees()[worktreeId];
		// A newer read of it, another worktree at that identity, or the folder closed meanwhile: this answer is old.
		if (!reading.latest() || !now || now.worktree !== tree.worktree || !(folder in now.listings)) return;
		const before = now.listings[folder];
		// A folder that went away closes. The worktree's own folder says why instead.
		if (answer.outcome === "missing" && folder !== "") return changeTree(worktreeId, withFolder(now, folder, false));
		const listing: FolderListing = answer.outcome === "listed"
			? { entries: answer.entries, more: answer.more, reading: false, failure: null }
			: { entries: before?.entries ?? null, more: before?.more ?? 0, reading: false, failure: answer.message };
		changeTree(worktreeId, { ...now, listings: { ...now.listings, [folder]: listing } });
	}

	/**
	 * Read the Git status marks of a worktree's tree: its uncommitted changes,
	 * whatever the Changes view compares with. Quiet: it is no operation, so
	 * nothing dims or spins, and a read that fails keeps the last marks. One
	 * runs at a time per worktree; one asked for meanwhile runs after it.
	 */
	const readMarks = mergeOverlapping<string>(async worktreeId => {
		const tree = trees()[worktreeId];
		if (!tree) return;
		const answer = await engine.readFileChanges({ repository: tree.repository, worktree: tree.worktree, compare: "uncommitted" });
		const now = trees()[worktreeId];
		if (answer.outcome !== "read" || !now || now.worktree !== tree.worktree || now.repository !== tree.repository) return;
		const marks = treeMarks(answer.files, answer.more);
		if (!sameTreeMarks(now.marks, marks)) changeTree(worktreeId, { ...now, marks });
	});

	function readFileMarks(worktreeId: string): void {
		void readMarks(worktreeId);
	}

	/** Read the folders that show for a worktree again. */
	function readShownFolders(worktreeId: string): void {
		const tree = trees()[worktreeId];
		if (tree) for (const folder of shownFolders(tree)) void readFolder(worktreeId, folder);
	}

	/** Trees of worktrees that left the list are forgotten. */
	function forgetGoneTrees(): void {
		const { fileTree, repositories } = host.state();
		const known = new Set(repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		const gone = Object.keys(fileTree.trees).filter(id => !known.has(id));
		if (gone.length > 0) host.update({ fileTree: { ...fileTree, trees: Object.fromEntries(Object.entries(fileTree.trees).filter(([id]) => known.has(id))) } });
	}

	/** Keep the tree of the worktree the file explorer shows, and say which of its folders to watch. */
	function followTree(target: { repository: Repository; worktree: Worktree }): WorktreeFolderWatch {
		const id = target.worktree.id;
		const tree = trees()[id];
		const { showIgnoredFiles } = host.state().preferences;
		// Show ignored files changed in Settings, or the saved choice arrived after a first read.
		const ignoredChanged = treeShowsIgnored !== showIgnoredFiles;
		treeShowsIgnored = showIgnoredFiles;
		if (!tree || tree.worktree !== target.worktree.path || tree.repository !== target.repository.path) {
			changeTree(id, { repository: target.repository.path, worktree: target.worktree.path, expanded: [], listings: {} });
			void readFolder(id, "");
		} else if (watchedTree !== id || ignoredChanged) {
			readShownFolders(id);
		}
		watchedTree = id;
		const watch = { repository: target.repository.path, worktree: target.worktree.path, folders: shownFolders(trees()[id]!) };
		if (markedWorktree !== target.worktree) {
			markedWorktree = target.worktree;
			readFileMarks(id);
		}
		return watch;
	}

	/** Keep the engine watching the folders that show, or nothing. */
	function tellWatchedFolders(watch: WorktreeFolderWatch | null): void {
		const key = watch === null ? null : JSON.stringify(watch);
		if (key === watchedFolders) return;
		try {
			engine.watchWorktreeFolders(watch);
			watchedFolders = key;
		} catch {
			// The bridge may not be up yet. The next change tells the engine again.
			watchedFolders = null;
		}
	}

	return {
		readFolder,
		readShownFolders,

		/**
		 * After every change: while the file explorer shows a worktree, keep its
		 * tree, read its own folder the first time, read what shows again when it
		 * comes back into view, and keep the engine watching the folders that
		 * show. Otherwise nothing is watched. Trees of worktrees that left the
		 * list are forgotten.
		 */
		follow(): void {
			if (!host.attending() || following) return;
			following = true;
			try {
				forgetGoneTrees();
				const found = host.shown();
				const target = found && found.worktree.pathExists ? found : null;
				const watch = target ? followTree(target) : null;
				if (!target) {
					watchedTree = null;
					markedWorktree = null;
				}
				tellWatchedFolders(watch);
			} finally {
				following = false;
			}
		},

		/** Open or close a folder; one that opens is read. */
		toggle(worktreeId: string, folder: string, open: boolean): void {
			const tree = trees()[worktreeId];
			if (!tree) return;
			const next = withFolder(tree, folder, open);
			if (next === tree) return;
			changeTree(worktreeId, next);
			if (open) void readFolder(worktreeId, folder);
		},

		/** Close every folder of a worktree's tree. Nothing is read. */
		closeAll(worktreeId: string): void {
			const tree = trees()[worktreeId];
			if (!tree) return;
			const next = withAllClosed(tree);
			if (next !== tree) changeTree(worktreeId, next);
		},

		/** Open the folders on the way to a new file and read them, and its mark, again, while the tree is still that worktree's. */
		showNewFile(worktreeId: string, worktree: string, path: string): void {
			const now = trees()[worktreeId];
			if (!now || now.worktree !== worktree) return;
			const folders = parentFolders(path);
			changeTree(worktreeId, folders.reduce((opened, folder) => withFolder(opened, folder, true), now));
			// Each folder on the way, the top one too, now shows something new.
			for (const folder of ["", ...folders]) void readFolder(worktreeId, folder);
			readFileMarks(worktreeId);
		},

		/** A folder the engine watches changed: read it again if it still shows, and the marks. */
		heard(change: WorktreeFolderChange): void {
			const id = watchedTree;
			const tree = id === null ? undefined : trees()[id];
			if (id === null || tree?.worktree !== change.worktree) return;
			if (shownFolders(tree).includes(change.folder)) void readFolder(id, change.folder);
			// A file made, removed, or saved there may change its mark before the repository is read again.
			readFileMarks(id);
		},

		/** A repository changed: what Git ignores may have changed with it, in folders the watch does not see. */
		repositoryChanged(path: string): void {
			if (watchedTree !== null && trees()[watchedTree]?.repository === path) readShownFolders(watchedTree);
		},
	};
}
