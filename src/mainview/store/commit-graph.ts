import type { CommitFile, CommitFilesResult, CommitHistoryResult, CommitSummary } from "../../shared/commit-history";
import type { Engine, RepositoryRemote } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import { type FoldingSection, type Layout, chooseSectionFolded } from "../../shared/layout";
import type { TrialSectionsResult } from "../../shared/trial-sections";
import { changesSectionShown } from "../changes-sections-format";
import type { AppState, CommitDiffTab, GraphChoice } from "./state";

/**
 * The Changes view's commit graph and trial sections in the store (issue
 * 836): where each worktree's graph reads from, which parts are folded (kept
 * in the saved layout), the reads themselves, and the commits' diff tabs.
 * The pages of the graph are the component's own: only what should outlast
 * it is kept here.
 */
export interface CommitGraphDeps {
	engine: Pick<Engine, "readCommitHistory" | "readCommitFiles" | "readCommitFileDiff" | "readTrialSections" | "listRemotes">;
	state: () => AppState;
	update: (patch: Partial<AppState>) => void;
	/** Show this layout and save it, unless it is the one shown. */
	showLayout: (layout: Layout) => void;
	/** A worktree of the list, by its identity, with its repository's path. */
	worktreeOf: (worktreeId: string) => { repository: string; path: string } | null;
	newDocId: () => string;
	/** Show the hidden graph again, for every worktree. */
	showGraph: () => void;
	/** What shows a tab of a worktree: the worktree selected, its Workspace tab, and the tab shown there. */
	docShown: (worktreeId: string, id: string) => Partial<AppState>;
	/** The preview tab a single-click open replaces, or null. */
	previewToReplace: (worktreeId: string) => string | null;
	/** Whether a file opened now keeps a tab of its own (a double click, or the Opening a file setting). */
	keepsTab: (sticky: boolean) => boolean;
	/** The file and diff tabs without `id`. */
	withoutDoc: (id: string) => Pick<AppState, "files" | "diffs" | "commitDiffs">;
	/** What closing a tab changes. */
	closedDoc: (id: string) => Partial<AppState>;
}

export interface CommitGraphStore {
	/** Read the graph of a worktree from somewhere else: This branch, All, or one branch. */
	setGraphChoice(worktreeId: string, choice: GraphChoice): void;
	/** Read one branch into a worktree's graph, as a click in the trial sections does. The graph unfolds, and a hidden one shows again, so the branch is seen. */
	showBranchInGraph(worktreeId: string, ref: string): void;
	/** Fold or unfold a part of the Changes view, for every worktree. */
	setSectionFolded(section: FoldingSection, folded: boolean): void;
	/** One page of a worktree's history (see `Engine.readCommitHistory`). Never throws. */
	readHistory(worktreeId: string, choice: GraphChoice, tips: string[] | null, skip: number): Promise<CommitHistoryResult>;
	/** The message and files of one commit. Never throws. */
	readCommitFiles(worktreeId: string, commit: string): Promise<CommitFilesResult>;
	/** What the trial sections show, and the repository's remotes. Never throws. */
	readTrialSections(worktreeId: string): Promise<{ sections: TrialSectionsResult; remotes: RepositoryRemote[] }>;
	/**
	 * Open one file of a commit in a commit's diff tab and show it: the tab
	 * that shows it already, else `into`, else the preview tab a single click
	 * replaces, else a new one. A double click (`sticky`), or the setting
	 * Opening a file (issue 910), keeps the tab, but not one stepped `into`.
	 */
	openCommitFile(worktreeId: string, commit: Pick<CommitSummary, "hash" | "subject">, files: readonly CommitFile[], file: CommitFile, sticky?: boolean, into?: string): Promise<void>;
	/** The previous or next file of the commit, round at either end, in the same tab. Answers the file it opened, or null. */
	stepCommitFile(id: string, by: 1 | -1): Promise<CommitFile | null>;
	closeCommitDiff(id: string): void;
}

const sameFile = (one: Pick<CommitFile, "path" | "previousPath">, other: Pick<CommitFile, "path" | "previousPath">) => one.path === other.path && one.previousPath === other.previousPath;

/** Why nothing was read: the worktree left the list. */
const GONE = "The worktree is no longer in the list.";

export function createCommitGraph({ engine, state, update, showLayout, worktreeOf, newDocId, showGraph, docShown, previewToReplace, keepsTab, withoutDoc, closedDoc }: CommitGraphDeps): CommitGraphStore {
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
		const answer = await guarded(
			() => engine.readCommitFileDiff({ repository: place.repository, worktree: place.path, commit: tab.commit.hash, file: { kind: tab.file.kind, path: tab.file.path, previousPath: tab.file.previousPath } }),
			message => ({ outcome: "failed" as const, message }),
		);
		const now = state().commitDiffs[id];
		// The tab moved on to another file, or closed, while this was read.
		if (!now || now.commit.hash !== tab.commit.hash || !sameFile(now.file, tab.file)) return;
		update({ commitDiffs: { ...state().commitDiffs, [id]: { ...now, diff: answer } } });
	}

	async function openCommitFile(worktreeId: string, commit: Pick<CommitSummary, "hash" | "subject">, files: readonly CommitFile[], file: CommitFile, sticky = false, into?: string): Promise<void> {
		const all = state().commitDiffs;
		const open = Object.values(all).find(tab => tab.worktree === worktreeId && tab.commit.hash === commit.hash && sameFile(tab.file, file));
		const stepsInto = into !== undefined && all[into] !== undefined;
		const keep = sticky || (!stepsInto && keepsTab(false));
		const id = open?.id ?? (stepsInto ? into : null) ?? (keep ? null : previewToReplace(worktreeId)) ?? newDocId();
		const was = open ?? all[id];
		const kept = keep || was?.preview === false;
		const rest = withoutDoc(id);
		const unchanged = open !== undefined && open.diff !== null;
		const tab: CommitDiffTab = { id, worktree: worktreeId, commit: { hash: commit.hash, subject: commit.subject }, files: [...files], file, preview: !kept, diff: unchanged ? open.diff : null };
		update({ ...docShown(worktreeId, id), files: rest.files, diffs: rest.diffs, commitDiffs: { ...rest.commitDiffs, [id]: tab } });
		if (!unchanged) await readDiffInto(id);
	}

	function setGraphChoice(worktreeId: string, choice: GraphChoice): void {
		const now = state().graphChoices[worktreeId];
		if (now?.scope === choice.scope && now.ref === choice.ref) return;
		update({ graphChoices: { ...state().graphChoices, [worktreeId]: choice } });
	}

	function setSectionFolded(section: FoldingSection, folded: boolean): void {
		showLayout(chooseSectionFolded(state().layout, section, folded));
	}

	return {
		setGraphChoice,
		showBranchInGraph(worktreeId, ref) {
			setGraphChoice(worktreeId, { scope: "ref", ref });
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
		async readCommitFiles(worktreeId, commit) {
			const place = worktreeOf(worktreeId);
			if (!place) return { outcome: "not-listed", message: GONE };
			return guarded(() => engine.readCommitFiles({ repository: place.repository, worktree: place.path, commit }), message => ({ outcome: "failed" as const, message }));
		},
		async readTrialSections(worktreeId) {
			const place = worktreeOf(worktreeId);
			if (!place) return { sections: { outcome: "not-listed", message: GONE }, remotes: [] };
			const [sections, remotes] = await Promise.all([
				guarded(() => engine.readTrialSections({ repository: place.repository, worktree: place.path }), message => ({ outcome: "failed" as const, message })),
				guarded(() => engine.listRemotes(place.repository), () => [] as RepositoryRemote[]),
			]);
			return { sections, remotes };
		},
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
			if (state().commitDiffs[id]) update(closedDoc(id));
		},
	};
}
