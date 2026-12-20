/**
 * Hands out the window's WebGL contexts to the terminals on screen, the
 * most recently focused first (issue 841).
 *
 * The web view keeps 16 live WebGL contexts and takes one from the oldest
 * when a 17th starts (docs/decisions/0001-side-by-side-sessions.md). So the
 * window decides who draws with WebGL instead: the terminals on screen, in
 * the order they last had the keyboard, take one each up to a budget below
 * that limit, and the rest draw with elements. A terminal off screen holds
 * none. The few spare cover contexts let go of but still counted: WebKit
 * counts one until the garbage collector takes it, and takes the oldest
 * first, so a context let go of is the first it drops.
 */

/** Contexts handed out at most: 4 under the web view's 16, for the ones let go of and not yet collected. */
export const WEBGL_CONTEXT_BUDGET = 12;

/** A terminal on screen, as the plan reads it. */
export interface ContextCandidate {
	readonly id: string;
	/** When it last had the keyboard, larger is later; 0 for never. */
	readonly stamp: number;
	/** Whether it draws with WebGL now. */
	readonly holds: boolean;
	/** Whether it would draw with WebGL if given a context. */
	readonly wants: boolean;
}

/** Who lets go of a context and who takes one. */
export interface ContextPlan {
	release: string[];
	take: string[];
}

/**
 * Which terminals on screen should hold a context: the `budget` most
 * recently focused that want one, the earlier shown first among those never
 * focused. Every other one lets go of the one it holds.
 */
export function contextPlan(shown: readonly ContextCandidate[], budget: number): ContextPlan {
	const ranked = shown
		.map((candidate, place) => ({ candidate, place }))
		.sort((a, b) => b.candidate.stamp - a.candidate.stamp || a.place - b.place)
		.map(({ candidate }) => candidate);
	const chosen = new Set(ranked.filter(candidate => candidate.wants).slice(0, Math.max(0, budget)).map(candidate => candidate.id));
	return {
		release: shown.filter(candidate => candidate.holds && !chosen.has(candidate.id)).map(candidate => candidate.id),
		take: shown.filter(candidate => !candidate.holds && chosen.has(candidate.id)).map(candidate => candidate.id),
	};
}

/** A terminal's WebGL drawing, as the lender drives it. */
export interface ContextHolder {
	holds(): boolean;
	wants(): boolean;
	/** Draw with WebGL. It may fail, and then it holds none. */
	take(): void;
	/** Draw with elements, letting the context go. */
	release(): void;
}

export interface WebglLender {
	/** How many contexts it hands out; lowered by tests. */
	budget: number;
	/** A terminal came on screen; `focused` when it is its worktree's focused pane. */
	show(id: string, holder: ContextHolder, focused: boolean): void;
	/** A terminal left the screen: it lets its context go at once. */
	hide(id: string): void;
	/** A terminal took the keyboard: it is first in line now. */
	focus(id: string): void;
	/** A terminal ended. */
	remove(id: string): void;
	/** Hand out the contexts again, once, after the calls of this task. */
	arrange(): void;
}

/**
 * The lender. It hands out in one go after the calls of a task, before the
 * window paints: a worktree switch hides and shows many terminals at once,
 * and each in between would take a context only to let it go again.
 */
export function createWebglLender(budget: number, later: (run: () => void) => void = queueMicrotask): WebglLender {
	const entries = new Map<string, { holder: ContextHolder; stamp: number; shown: boolean }>();
	let stamps = 0;
	let pending = false;
	const arrangeNow = () => {
		pending = false;
		const shown = [...entries]
			.filter(([, entry]) => entry.shown)
			.map(([id, entry]) => ({ id, stamp: entry.stamp, holds: entry.holder.holds(), wants: entry.holder.wants() }));
		const plan = contextPlan(shown, lender.budget);
		// Let go first, so a context is free before another is taken.
		for (const id of plan.release) entries.get(id)?.holder.release();
		for (const id of plan.take) entries.get(id)?.holder.take();
		// One that could not start WebGL wants none any more: the next in line takes its place.
		if (plan.take.some(id => entries.get(id)?.holder.wants() === false)) lender.arrange();
	};
	const lender: WebglLender = {
		budget,
		show(id, holder, focused) {
			const stamp = focused ? ++stamps : entries.get(id)?.stamp ?? 0;
			entries.set(id, { holder, stamp, shown: true });
			lender.arrange();
		},
		hide(id) {
			const entry = entries.get(id);
			if (!entry) return;
			entry.shown = false;
			entry.holder.release();
			lender.arrange();
		},
		focus(id) {
			const entry = entries.get(id);
			if (!entry) return;
			entry.stamp = ++stamps;
			if (entry.shown) lender.arrange();
		},
		remove(id) {
			lender.hide(id);
			entries.delete(id);
		},
		arrange() {
			if (pending) return;
			pending = true;
			later(arrangeNow);
		},
	};
	return lender;
}
