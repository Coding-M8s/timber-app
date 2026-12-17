import { useEffect, useMemo, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import { type DiscardSheetPlan, runDiscard } from "./discard-plan";
import { runTooSoon } from "./run-guard";
import { useBackCloses } from "./use-back-closes";

/** What the Discard sheet shows of its taps. */
export interface DiscardTapState {
	/** The `key` of the plan the button was armed for, or null. */
	armedFor: string | null;
	running: boolean;
	problem: string | null;
}

/** What the taps tell the sheet's owner. */
export interface DiscardTapCalls {
	/** The plan whose discard runs now, or null once it ended without discarding. */
	onRunning: (plan: DiscardSheetPlan | null) => void;
	/** The files went. */
	onDiscarded: () => void;
}

export interface DiscardTapperOptions extends DiscardTapCalls {
	engine: Pick<PhoneEngine, "discardFiles">;
	/** A clock in milliseconds, `performance.now` in the page. */
	now: () => number;
	changed: (state: DiscardTapState) => void;
}

/**
 * The two taps of the Discard sheet without React (issue 458): the first arms the button, the second sends the request.
 * A tap right after the sheet drew, right after the button armed, or right after what would be lost changed is ignored,
 * so a double tap cannot arm and fire, and none lands on files nobody read. The button is armed for one plan: another
 * one has to be armed again.
 */
export function createDiscardTapper({ engine, now, onRunning, onDiscarded, changed }: DiscardTapperOptions) {
	let state: DiscardTapState = { armedFor: null, running: false, problem: null };
	let since = now();
	let shownKey: string | null = null;
	const set = (change: Partial<DiscardTapState>): void => {
		state = { ...state, ...change };
		changed(state);
	};
	/** The sheet shows this plan now. */
	const shown = (plan: DiscardSheetPlan): void => {
		if (shownKey === plan.key) return;
		const first = shownKey === null;
		shownKey = plan.key;
		if (!first) since = now();
		if (state.armedFor !== null) set({ armedFor: null });
	};
	const run = async (plan: DiscardSheetPlan, request: NonNullable<DiscardSheetPlan["request"]>): Promise<void> => {
		set({ running: true });
		onRunning(plan);
		const end = await runDiscard(engine, request);
		if (end.outcome === "discarded") {
			set({ running: false });
			return onDiscarded();
		}
		set({ armedFor: null, running: false, problem: end.problem });
		onRunning(null);
	};
	return {
		shown,
		/** Whether the discard runs, so the back gesture waits. */
		busy: (): boolean => state.running,
		tap: async (plan: DiscardSheetPlan): Promise<void> => {
			shown(plan);
			if (runTooSoon(since, now()) || state.running || plan.request === null || plan.blocker !== null) return;
			if (state.armedFor === plan.key) return run(plan, plan.request);
			since = now();
			set({ armedFor: plan.key, problem: null });
		},
	};
}

/** The two taps of the Discard sheet (issue 458), drawn: `createDiscardTapper`. */
export function useDiscardTap(
	engine: Pick<PhoneEngine, "discardFiles">,
	plan: DiscardSheetPlan,
	calls: DiscardTapCalls & { onCancel: () => void },
): { armed: boolean; running: boolean; problem: string | null; tap: () => Promise<void> } {
	const [state, setState] = useState<DiscardTapState>({ armedFor: null, running: false, problem: null });
	const latest = useRef({ engine, ...calls });
	latest.current = { engine, ...calls };
	const tapper = useMemo(
		() => createDiscardTapper({
			engine: { discardFiles: request => latest.current.engine.discardFiles(request) },
			now: () => performance.now(),
			onRunning: running => latest.current.onRunning(running),
			onDiscarded: () => latest.current.onDiscarded(),
			changed: setState,
		}),
		[],
	);
	const shown = useRef(plan);
	shown.current = plan;
	useEffect(() => tapper.shown(shown.current), [tapper, plan.key]);
	useBackCloses(true, () => {
		if (tapper.busy()) return false;
		latest.current.onCancel();
		return true;
	});
	return { armed: state.armedFor === plan.key, running: state.running, problem: state.problem, tap: () => tapper.tap(plan) };
}
