import type { PhoneEngine } from "../shared/phone/methods";
import { type NewWorktreeRun, followSetup, waitDropped } from "./action-plan";

/**
 * The agents that wait for their worktree's setup, kept by the page (issue
 * 455), one wait for each setup session, and the lines Workspace shows for
 * them and for the latest New worktree run. A new run never ends an earlier
 * wait, also on the same worktree, where each start of a workflow (issue 918)
 * runs a setup of its own. `publish` gets every line to show, the latest run's notes
 * first, then each wait's line, whenever any of them changes.
 */
export interface SetupWaits {
	/** A New worktree run ended, or a workflow was started on a worktree (issue 918): show its notes, and keep its wait, if it has one, on `engine`. An engine that `current` no longer says is the page's is not waited on, and the line says so. */
	run: (engine: PhoneEngine, current: () => PhoneEngine | null, run: Pick<NewWorktreeRun, "notes" | "waiting">) => void;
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
			const key = waiting.setup.id;
			if (current() !== engine) {
				lines.set(key, { text: [waitDropped(waiting)], live: false });
				return show();
			}
			drops.get(key)?.();
			drops.set(key, followSetup(engine, waiting, (text, live) => {
				if (text.length === 0) lines.delete(key);
				else lines.set(key, { text, live });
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
			for (const [key, line] of lines) if (!line.live) lines.delete(key);
			show();
		},
	};
}
