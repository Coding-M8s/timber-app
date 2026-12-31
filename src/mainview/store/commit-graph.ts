import type { CommitFilesResult, CommitHistoryResult } from "../../shared/commit-history";
import type { Engine } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import { type FoldingSection, type Layout, chooseSectionFolded } from "../../shared/layout";
import type { RemoteBranchesResult } from "../../shared/remote-branches";
import type { FactsProblem, LocalBranchesResult, RepositoryCountsResult, RepositoryFactsRequest, Stash, StashesResult } from "../../shared/repository-facts";
import { changesSectionShown } from "../changes-sections-format";
import type { DocTabs } from "./doc-tabs";
import type { AppState, CommitDiffTab, GraphChoice, ShownCommit, ShownCommitFile, ShownFilesResult } from "./state";

/**
 * The Changes view's commit graph, and the sections under it, in the store (issue
 * 836): where each worktree's graph reads from, which parts are folded (kept
 * in the saved layout), the reads themselves, and the commits' diff tabs.
 * The pages of the graph are the component's own: only what should outlast
 * it is kept here.
 */
export interface CommitGraphDeps {
	engine: Pick<Engine, "readCommitHistory" | "readCommitFiles" | "readCommitFileDiff" | "readLocalBranches" | "readStashes" | "readRepositoryCounts" | "readRemoteBranches">;
	state: () => AppState;
	update: (patch: Partial<AppState>) => void;
	/** Show this layout and save it, unless it is the one shown. */
	showLayout: (layout: Layout) => void;
	/** A worktree of the list, by its identity, with its repository's path. */
	worktreeOf: (worktreeId: string) => { repository: string; path: string } | null;
	/** Show the hidden graph again, for every worktree. */
	showGraph: () => void;
	/** The file and diff tabs, which the commits' diff tabs are among. */
	docs: Pick<DocTabs, "showing" | "closed">;
}

export interface CommitGraphStore {
	/** Read the graph of a worktree from somewhere else: This branch, All, or one branch. */
	setGraphChoice(worktreeId: string, choice: GraphChoice): void;
	/** Read one branch into a worktree's graph, as Branches and Remotes do: a local one ("ref"), or a remote one ("remote", named with its remote). The graph unfolds, and a hidden one shows again, so the branch is seen. */
	showBranchInGraph(worktreeId: string, ref: string, scope?: "ref" | "remote"): void;
	/** Fold or unfold a part of the Changes view, for every worktree. */
	setSectionFolded(section: FoldingSection, folded: boolean): void;
	/** One page of a worktree's history (see `Engine.readCommitHistory`). Never throws. */
	readHistory(worktreeId: string, choice: GraphChoice, tips: string[] | null, skip: number): Promise<CommitHistoryResult>;
	/** The message and files of one commit. Never throws. */
	readCommitFiles(worktreeId: string, commit: string): Promise<CommitFilesResult>;
	/**
	 * The files of one stash (issue 1609), its untracked ones last. A stash
	 * that left the list since it was read answers `failed`. Never throws.
	 */
	readStashFiles(worktreeId: string, stash: string): Promise<ShownFilesResult>;
	/** What Branches, Stashes, Remotes, and Repository show, each read by itself. They never throw. */
	readLocalBranches(worktreeId: string): Promise<LocalBranchesResult>;
	readStashes(worktreeId: string): Promise<StashesResult>;
	readRemoteBranches(worktreeId: string): Promise<RemoteBranchesResult>;
	readRepositoryCounts(worktreeId: string): Promise<RepositoryCountsResult>;
	/**
	 * Open one file of a commit in a commit's diff tab and show it: the tab
	 * that shows it already, else `into`, else the preview tab a single click
	 * replaces, else a new one. A double click (`sticky`), or the setting
	 * Opening a file (issue 910), keeps the tab, but not one stepped `into`.
	 * A stash's diff is read each time, so one dropped meanwhile says so.
	 */
	openCommitFile(worktreeId: string, commit: ShownCommit, files: readonly ShownCommitFile[], file: ShownCommitFile, sticky?: boolean, into?: string): Promise<void>;
	/** The previous or next file of the commit, round at either end, in the same tab. Answers the file it opened, or null. */
	stepCommitFile(id: string, by: 1 | -1): Promise<ShownCommitFile | null>;
	closeCommitDiff(id: string): void;
}

/** A stash can hold one path twice, as a change and as an untracked file, so where it is from counts too. */
export const sameFile = (one: Pick<ShownCommitFile, "path" | "previousPath" | "from">, other: Pick<ShownCommitFile, "path" | "previousPath" | "from">) =>
	one.path === other.path && one.previousPath === other.previousPath && one.from === other.from;

/** Why nothing was read: the worktree left the list. */
const GONE = "The worktree is no longer in the list.";

/** Why a stash's files or diff were not read once it left the list. Its commit would still read, so the list is asked. */
const STASH_GONE = "This stash is no longer in the list: it was dropped or popped since the list was read.";

export function createCommitGraph({ engine, state, update, showLayout, worktreeOf, showGraph, docs }: CommitGraphDeps): CommitGraphStore {
	/** Runs a read, turning a throw into a failure with its reason. */
	async function guarded<Result>(read: () => Promise<Result>, failed: (message: string) => Result): Promise<Result> {
		try {
			return await read();
		} catch (error) {
			return failed(messageOf(error));
		}
	}

	async function readDiffInto(id: string): Promise<void> {
		const tab = state().commitDiffs[id];
		const place = tab && worktreeOf(tab.worktree);
		if (!tab || !place) return;
		const stash = tab.commit.stash ? await listedStash(tab.worktree, tab.commit.hash) : null;
		const answer = stash && "outcome" in stash ? stash : await guarded(
			() => engine.readCommitFileDiff({ repository: place.repository, worktree: place.path, commit: tab.file.from ?? tab.commit.hash, file: { kind: tab.file.kind, path: tab.file.path, previousPath: tab.file.previousPath } }),
			message => ({ outcome: "failed" as const, message }),
		);
		const now = state().commitDiffs[id];
		// The tab moved on to another file, or closed, while this was read.
		if (!now || now.commit.hash !== tab.commit.hash || !sameFile(now.file, tab.file)) return;
		update({ commitDiffs: { ...state().commitDiffs, [id]: { ...now, diff: answer } } });
	}

	async function openCommitFile(worktreeId: string, commit: ShownCommit, files: readonly ShownCommitFile[], file: ShownCommitFile, sticky = false, into?: string): Promise<void> {
		const { id, open, patch } = docs.showing("commitDiffs", {
			worktree: worktreeId,
			same: tab => tab.commit.hash === commit.hash && sameFile(tab.file, file),
			sticky,
			into,
			tab: ({ id, preview }, open): CommitDiffTab => ({ id, worktree: worktreeId, commit: { hash: commit.hash, subject: commit.subject, ...(commit.stash ? { stash: true as const } : {}) }, files: [...files], file, preview, diff: open?.diff ?? null }),
		});
		update(patch);
		if (!open?.diff || commit.stash) await readDiffInto(id);
	}

	function setGraphChoice(worktreeId: string, choice: GraphChoice): void {
		const now = state().graphChoices[worktreeId];
		if (now?.scope === choice.scope && now.ref === choice.ref) return;
		update({ graphChoices: { ...state().graphChoices, [worktreeId]: choice } });
	}

	function setSectionFolded(section: FoldingSection, folded: boolean): void {
		showLayout(chooseSectionFolded(state().layout, section, folded));
	}

	/** One section's read in the worktree; a call that failed is a problem to show. */
	async function readFacts<Read>(worktreeId: string, read: (place: RepositoryFactsRequest) => Promise<Read>): Promise<Read | FactsProblem> {
		const place = worktreeOf(worktreeId);
		if (!place) return { outcome: "not-listed", message: GONE };
		return guarded<Read | FactsProblem>(() => read({ repository: place.repository, worktree: place.path }), message => ({ outcome: "failed" as const, message }));
	}

	/** The stash of the list with this commit, or why there is none to read. */
	async function listedStash(worktreeId: string, hash: string): Promise<{ stash: Stash } | FactsProblem> {
		const read = await readFacts<StashesResult>(worktreeId, place => engine.readStashes(place));
		if (read.outcome !== "read") return read;
		const stash = read.stashes.find(listed => listed.hash === hash);
		return stash ? { stash } : { outcome: "failed", message: STASH_GONE };
	}

	async function readCommitFiles(worktreeId: string, commit: string): Promise<CommitFilesResult> {
		const place = worktreeOf(worktreeId);
		if (!place) return { outcome: "not-listed", message: GONE };
		return guarded(() => engine.readCommitFiles({ repository: place.repository, worktree: place.path, commit }), message => ({ outcome: "failed" as const, message }));
	}

	async function readStashFiles(worktreeId: string, hash: string): Promise<ShownFilesResult> {
		const found = await listedStash(worktreeId, hash);
		if ("outcome" in found) return found;
		const { untracked } = found.stash;
		const [changed, added] = await Promise.all([readCommitFiles(worktreeId, hash), untracked === null ? null : readCommitFiles(worktreeId, untracked)]);
		if (changed.outcome !== "read" || added === null) return changed;
		if (added.outcome !== "read") return added;
		return { ...changed, files: [...changed.files, ...added.files.map(file => ({ ...file, from: untracked! }))], more: changed.more || added.more };
	}

	return {
		setGraphChoice,
		showBranchInGraph(worktreeId, ref, scope = "ref") {
			setGraphChoice(worktreeId, { scope, ref });
			setSectionFolded("graph", false);
			if (!changesSectionShown(state(), "graph")) showGraph();
		},
		setSectionFolded,
		async readHistory(worktreeId, choice, tips, skip) {
			const place = worktreeOf(worktreeId);
			if (!place) return { outcome: "not-listed", message: GONE };
			return guarded(
				() => engine.readCommitHistory({ repository: place.repository, worktree: place.path, scope: choice.scope, ref: choice.ref, tips, skip }),
				message => ({ outcome: "failed" as const, message }),
			);
		},
		readCommitFiles,
		readStashFiles,
		readLocalBranches: id => readFacts(id, place => engine.readLocalBranches(place)),
		readStashes: id => readFacts(id, place => engine.readStashes(place)),
		readRepositoryCounts: id => readFacts(id, place => engine.readRepositoryCounts(place)),
		readRemoteBranches: id => readFacts(id, place => engine.readRemoteBranches(place)),
		openCommitFile,
		async stepCommitFile(id, by) {
			const tab = state().commitDiffs[id];
			if (!tab || tab.files.length < 2) return null;
			const at = tab.files.findIndex(file => sameFile(file, tab.file));
			const next = tab.files[(at + by + tab.files.length) % tab.files.length]!;
			await openCommitFile(tab.worktree, tab.commit, tab.files, next, false, id);
			return next;
		},
		closeCommitDiff(id) {
			if (state().commitDiffs[id]) update(docs.closed(id));
		},
	};
}
