import type { Engine } from "../../shared/engine";
import type { PaneRef } from "../../shared/saved-panes";
import type { Schedule } from "../../shared/schedule";
import type { SessionsSlept } from "../../shared/sleep";
import { leaves } from "../tiling/layout";
import { layoutOfSaved, savedPanesOf } from "../tiling/layout-saves";
import { ids, layoutSaveOf, layoutWorktrees, renameTabs, restoreLayout, subscribeLayouts } from "../tiling/layout-state";
import type { RestoreJob } from "./restore";
import { type AppState, chipId, chipsOf, shownChip } from "./state";

/**
 * Each worktree's pane layout kept from one run of the app to the next
 * (issue 840). The layouts live in ../tiling/layout-state.ts; this tells the
 * main process each one as it changes, so it is saved with the sessions,
 * puts the saved ones back after a restart, and keeps a tab in its place
 * when its chip wakes or sleeps under another id.
 */

/** How long the layouts settle before they are reported, so dragging a divider sends one report, not one per move. */
export const PANE_REPORT_MILLISECONDS = 300;

type PaneState = Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions">;

export interface PaneSavesHost {
	engine: Pick<Engine, "reportPanes">;
	state(): PaneState;
	schedule: Schedule;
}

export function createPaneSaves(host: PaneSavesHost) {
	/** What was last reported of each worktree. */
	const sent = new Map<string, string>();
	let pending: (() => void) | null = null;

	/** A tab as the main process knows it: a running session by its id, a sleeping chip by its saved index. A file or diff tab is none. */
	function refOf(worktree: string): (tab: string) => PaneRef | null {
		const state = host.state();
		return tab => {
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
			const panes = save && savedPanesOf(save.layout, save.pinned, save.expanded, refOf(worktree));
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

		/** The saved layouts of the worktrees whose sessions came back, each made to follow the chips it has now. */
		restore(jobs: readonly RestoreJob[]): void {
			const state = host.state();
			for (const job of jobs) {
				if (job.panes === undefined) continue;
				const chips = chipsOf(state, job.worktreeId);
				const idOf = (index: number): string | null => {
					const chip = chips.find(candidate => candidate.kind === "sleeping" ? candidate.chip.index === index : candidate.session.restored?.worktree === job.worktreeId && candidate.session.restored.index === index);
					return chip === undefined ? null : chipId(chip);
				};
				const restored = layoutOfSaved(job.panes, idOf, ids);
				const shown = shownChip(state, job.worktreeId);
				if (restored) restoreLayout(job.worktreeId, restored, chips.map(chipId), shown && chipId(shown));
			}
		},

		/** A sleeping chip that started is the session that came from it, in its place: called after each change of the state, which does nothing unless the sessions or chips changed. */
		follow(change: Partial<AppState>): void {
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
