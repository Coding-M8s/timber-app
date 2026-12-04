import type { PhoneEngine } from "../shared/phone/methods";
import { type NewWorktreeRun, followSetup, waitDropped } from "./action-plan";

/**
 * The agents that wait for their worktree's setup, kept by the page (issue
 * 455), one wait for each worktree, and the lines Workspace shows for them
 * and for the latest New worktree run. A new run never ends another
 * worktree's wait. `publish` gets every line to show, the latest run's notes
 * first, then each wait's line, whenever any of them changes.
 */
export interface SetupWaits {
	/** A run ended: show its notes, and keep its wait, if it has one, on `engine`. An engine that `current` no longer says is the page's is not waited on, and the line says so. */
	run: (engine: PhoneEngine, current: () => PhoneEngine | null, run: NewWorktreeRun) => void;
	/** Ends every wait without starting anything, as when the engine is closed, replaced, or lost. Each says so in its line. */
	dropAll: () => void;
	/** The person has seen the notes: forget them and the lines of waits that ended. Waits still on stay. */
	seen: () => void;
}

export function createSetupWaits(publish: (lines: string[]) => void): SetupWaits {
	let notes: string[] = [];
	const lines = new Map<string, { text: string[]; live: boolean }>();
	const drops = new Map<string, () => void>();
	const show = () => publish([...notes, ...[...lines.values()].flatMap(line => line.text)]);

	return {
		run(engine, current, run) {
			notes = run.notes;
			const { waiting } = run;
			if (waiting === null) return show();
			if (current() !== engine) {
				lines.set(waiting.worktree, { text: [waitDropped(waiting)], live: false });
				return show();
			}
			drops.get(waiting.worktree)?.();
			drops.set(waiting.worktree, followSetup(engine, waiting, (text, live) => {
				if (text.length === 0) lines.delete(waiting.worktree);
				else lines.set(waiting.worktree, { text, live });
				show();
			}));
		},
		dropAll() {
			const ending = [...drops.values()];
			drops.clear();
			for (const drop of ending) drop();
		},
		seen() {
			notes = [];
			for (const [worktree, line] of lines) if (!line.live) lines.delete(worktree);
			show();
		},
	};
}
