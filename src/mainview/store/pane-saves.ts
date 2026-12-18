import type { Engine } from "../../shared/engine";
import { DOC_TABS_PER_WORKTREE, type DocRef, type PaneRef, type SavedTab } from "../../shared/saved-panes";
import type { Schedule } from "../../shared/schedule";
import type { SessionsSlept } from "../../shared/sleep";
import { leaves } from "../tiling/layout";
import { layoutOfSaved, savedPanesOf } from "../tiling/layout-saves";
import { ids, layoutSaveOf, layoutWorktrees, renameTabs, restoreLayout, subscribeLayouts } from "../tiling/layout-state";
import type { RestoreJob } from "./restore";
import { type AppState, type DocTab, chipId, chipsOf, docId, docsOf, shownChip } from "./state";

/**
 * Each worktree's pane layout kept from one run of the app to the next
 * (issue 840), with its kept file and diff tabs (issue 909). The layouts
 * live in ../tiling/layout-state.ts; this tells the
 * main process each one as it changes, so it is saved with the sessions,
 * puts the saved ones back after a restart, and keeps a tab in its place
 * when its chip wakes or sleeps under another id.
 */

/** How long the layouts settle before they are reported, so dragging a divider sends one report, not one per move. */
export const PANE_REPORT_MILLISECONDS = 300;

type PaneState = Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions" | "files" | "diffs" | "commitDiffs" | "shownDocs">;

/** A file or diff tab as it is kept: by what it shows. A preview tab is not kept. */
function docRefOf(doc: DocTab): DocRef | null {
	if (doc.kind === "diff") return doc.diff.preview ? null : { diff: doc.diff.file };
	// A commit's diff tab is not kept over a restart: the history it came from is read again.
	if (doc.kind === "commit") return null;
	return doc.view.preview ? null : { file: doc.view.path, ...(doc.view.outside ? { outside: true as const } : {}) };
}

export interface PaneSavesHost {
	engine: Pick<Engine, "reportPanes">;
	state(): PaneState;
	schedule: Schedule;
}

export function createPaneSaves(host: PaneSavesHost) {
	/** What was last reported of each worktree. */
	const sent = new Map<string, string>();
	let pending: (() => void) | null = null;

	/**
	 * A tab as the main process knows it: a running session by its id, a
	 * sleeping chip by its saved index, a kept file or diff tab by what it
	 * shows, at most the newest `DOC_TABS_PER_WORKTREE` of them. A preview
	 * tab is none.
	 */
	function refOf(worktree: string): (tab: string) => PaneRef | null {
		const state = host.state();
		const docs = new Map(docsOf(state, worktree).flatMap(doc => {
			const ref = docRefOf(doc);
			return ref === null ? [] : [[docId(doc), ref] as const];
		}).slice(-DOC_TABS_PER_WORKTREE));
		return tab => {
			const doc = docs.get(tab);
			if (doc !== undefined) return doc;
			if (state.terminals.some(session => session.id === tab)) return { session: tab };
			const chip = state.savedChips.find(candidate => candidate.id === tab && candidate.worktree === worktree);
			return chip === undefined || state.settledChips.includes(chip.id) ? null : { index: chip.index };
		};
	}

	/** Tell the main process each layout that changed since it was last told, and null for one that is gone. */
	function report(): void {
		pending = null;
		const now = new Map<string, string>();
		for (const worktree of layoutWorktrees()) {
			const save = layoutSaveOf(worktree);
			const panes = save && savedPanesOf(save.layout, save.pinned, save.expanded, refOf(worktree), host.state().shownDocs[worktree] ?? null);
			if (panes) now.set(worktree, JSON.stringify(panes));
		}
		for (const [worktree, text] of now) {
			if (sent.get(worktree) === text) continue;
			sent.set(worktree, text);
			send(worktree, JSON.parse(text));
		}
		for (const worktree of [...sent.keys()]) {
			if (now.has(worktree)) continue;
			sent.delete(worktree);
			send(worktree, null);
		}
	}

	function send(worktree: string, panes: Parameters<Engine["reportPanes"]>[1]): void {
		host.engine.reportPanes(worktree, panes).catch(() => {
			// Then the save keeps the layout it was told before; the next change tells it again.
			sent.delete(worktree);
		});
	}

	function scheduleReport(): void {
		pending ??= host.schedule(report, PANE_REPORT_MILLISECONDS);
	}

	/** A tab kept or made a preview, or another file or diff tab shown, changes what is saved, not the layout (issue 909). */
	function followDocs(change: Partial<AppState>): void {
		if (change.files || change.diffs || change.shownDocs) scheduleReport();
	}

	return {
		/** Report the layouts as they change. Answers how to stop. */
		start(): () => void {
			const stop = subscribeLayouts(scheduleReport);
			scheduleReport();
			return () => {
				stop();
				pending?.();
				pending = null;
			};
		},

		/**
		 * The saved layouts of the worktrees whose sessions or kept file and
		 * diff tabs came back, each made to follow the chips it has now and
		 * the file and diff tabs opened for it (`docIdOf`). Each is reported
		 * again, so one that came back with no tab leaves the save too.
		 */
		restore(jobs: readonly RestoreJob[], docIdOf: (worktree: string, doc: DocRef) => string | null = () => null): void {
			const state = host.state();
			for (const job of jobs) {
				if (job.panes === undefined) continue;
				// Never sent yet: the next report says what the worktree has now, or that it has nothing.
				if (!sent.has(job.worktreeId)) sent.set(job.worktreeId, "");
				const chips = chipsOf(state, job.worktreeId);
				const idOf = (tab: SavedTab): string | null => {
					if (typeof tab !== "number") return docIdOf(job.worktreeId, tab);
					const chip = chips.find(candidate => candidate.kind === "sleeping" ? candidate.chip.index === tab : candidate.session.restored?.worktree === job.worktreeId && candidate.session.restored.index === tab);
					return chip === undefined ? null : chipId(chip);
				};
				const restored = layoutOfSaved(job.panes, idOf, ids);
				const shown = shownChip(state, job.worktreeId);
				const tabs = [...chips.map(chipId), ...docsOf(state, job.worktreeId).map(docId)];
				const shownDoc = state.shownDocs[job.worktreeId];
				if (restored) restoreLayout(job.worktreeId, restored, tabs, shownDoc ?? (shown && chipId(shown)));
			}
			scheduleReport();
		},

		/** A sleeping chip that started is the session that came from it, in its place: called after each change of the state, which does nothing unless the sessions or chips changed. */
		follow(change: Partial<AppState>): void {
			followDocs(change);
			if (!change.terminals && !change.savedChips) return;
			const { savedChips, terminals } = host.state();
			for (const worktree of layoutWorktrees()) {
				const layout = layoutSaveOf(worktree)?.layout;
				if (!layout) continue;
				const tabs = new Set(leaves(layout.tree).flatMap(pane => pane.tabs));
				const renames = new Map<string, string>();
				for (const tab of tabs) {
					const chip = savedChips.find(candidate => candidate.id === tab);
					const session = chip && terminals.find(candidate => candidate.restored?.worktree === chip.worktree && candidate.restored.index === chip.index);
					if (session && !tabs.has(session.id)) renames.set(tab, session.id);
				}
				renameTabs(worktree, renames);
			}
		},

		/** Sessions put to sleep are their sleeping chips, in their places. `next`: the state with those chips, before it is set. */
		slept(slept: SessionsSlept, next: Pick<AppState, "savedChips">): void {
			const byWorktree = new Map<string, Map<string, string>>();
			for (const { id, tag } of slept.slept) {
				const chip = next.savedChips.find(candidate => candidate.worktree === tag.worktree && candidate.index === tag.index);
				if (chip === undefined) continue;
				const renames = byWorktree.get(tag.worktree) ?? new Map<string, string>();
				renames.set(id, chip.id);
				byWorktree.set(tag.worktree, renames);
			}
			for (const [worktree, renames] of byWorktree) renameTabs(worktree, renames);
		},

		/** Report now what has not been reported yet, as before a quit, so the save at quit has the last change. */
		flush(): void {
			if (pending === null) return;
			pending();
			report();
		},
	};
}

export type PaneSaves = ReturnType<typeof createPaneSaves>;
