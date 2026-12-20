import { type PickArenaRequest, type PickArenaResult, unsavedPickRefusal } from "../shared/arenas";
import type { WhyNoPick } from "./arenas";

/**
 * How long the main process waits for the window to finish a phone's pick, in
 * milliseconds (issue 920). Electrobun's default for a request is 15 seconds,
 * and one request can say its own, `Infinity` included; a pick sleeps the
 * winner's sessions, runs Timber, reads the lists, and wakes them, so it
 * needs minutes, but not forever: a window that never answers must not hold a
 * phone's request open for good. Past it the answer is "unknown".
 */
export const WINDOW_PICK_TIME_LIMIT_MS = 10 * 60 * 1000;

export interface WindowPickOptions {
	/** Ask the window to run a pick, and wait for what it came to. */
	ask: (request: PickArenaRequest) => Promise<PickArenaResult>;
	/** The folders of the worktrees with text in the window that is not saved, as it last said. */
	unsavedWorktrees: () => readonly string[];
	/** Whether `path` is a repository in the app's list. A phone's pick of another is refused before the window is asked. Every path by default. */
	isListed?: (path: string) => Promise<boolean>;
}

export interface WindowPick {
	/**
	 * The pick a phone asks for, run by the window's own store so the winner's
	 * sessions sleep, move, and start again as they do for a pick made there.
	 * The window answers a failure that ran nothing when it cannot take the
	 * request. Any other way the question ends without an answer (no window, a
	 * timeout, a broken bridge) may have come after Timber ran, so it is told
	 * as unknown, never as not run. `whyGone` says why the phone may not go on,
	 * or null while it may. Never throws.
	 */
	pick(request: PickArenaRequest, whyGone: () => string | null): Promise<PickArenaResult>;
	/**
	 * What stops the pick the window now asks the main process for, right
	 * before a session ends and Timber runs: nothing for one made in the
	 * window. One a phone asked for stops once that phone is gone, once its
	 * request has ended, or while it would lose text that is not saved.
	 */
	whyNot(request: PickArenaRequest): WhyNoPick;
}

export function createWindowPick({ ask, unsavedWorktrees, isListed = async () => true }: WindowPickOptions): WindowPick {
	/** The phones' picks whose answer is still waited for, by the number each carries. */
	const asked = new Map<number, () => string | null>();
	let count = 0;
	return {
		async pick(request, whyGone) {
			const gone = whyGone();
			if (gone !== null) return { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: `${gone} Nothing was run.`, output: null } };
			if (!await isListed(request.repository)) return { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: `${request.repository} is not a repository in this app's list. Nothing was run.`, output: null } };
			const phonePick = ++count;
			asked.set(phonePick, whyGone);
			try {
				return await ask({ ...request, phonePick });
			} catch {
				return {
					outcome: "failed", ran: true, pick: null,
					failure: { command: null, diagnostic: "The window did not say how timber arena pick ended. What it did is unknown, so check the list before trying again.", output: null },
				};
			} finally {
				asked.delete(phonePick);
			}
		},
		whyNot(request) {
			const { phonePick } = request;
			if (phonePick === undefined) return () => null;
			return attempts => {
				const whyGone = asked.get(phonePick);
				return whyGone === undefined ? "The phone's request has ended." : whyGone() ?? unsavedPickRefusal(attempts, request, unsavedWorktrees());
			};
		},
	};
}
