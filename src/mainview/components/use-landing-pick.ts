/*
 * What Pick holds (issue 1538): the worktrees that can land, the ticks, the
 * check as typed, and the plan of the ticked branches, asked again shortly
 * after they change. A stale answer is dropped.
 */
import { useEffect, useState } from "react";
import type { LandingPlan, LandingPlanAnswer } from "../../shared/landing";
import type { Repository } from "../../shared/model";
import { type PickChoices, pickChoices, tickedBranches } from "../landing-format";
import { useAppState, useStore } from "../store/react";
import { sessionsOf } from "../store/state";
import type { AppStore } from "../store/store";

/** How long after a tick the plan is asked for, so a run of ticks asks once. */
const PLAN_DELAY_MILLISECONDS = 250;

export interface LandingPick {
	choices: PickChoices;
	ticked: string[];
	/** The plan of exactly the ticked branches, or null while it is worked out. */
	plan: LandingPlan | null;
	working: boolean;
	problem: string | null;
	check: string;
	toggle: (branch: string) => void;
	type: (check: string) => void;
	/** Ask for the plan anew, as after a start that was refused. */
	replan: () => void;
	/** Make the landing the plan shows, and keep the check for this repository. Answers why it was refused, or null. */
	start: () => Promise<string | null>;
}

function usePlan(repository: string, branches: readonly string[], heads: string, asked: number) {
	const store = useStore();
	const key = JSON.stringify([branches, heads, asked]);
	const [answer, setAnswer] = useState<{ key: string; answer: LandingPlanAnswer } | null>(null);
	useEffect(() => {
		const [chosen] = JSON.parse(key) as [string[]];
		if (chosen.length === 0) return;
		let stale = false;
		const timer = setTimeout(() => void store.planLanding({ repository, branches: chosen }).then(next => {
			if (!stale) setAnswer({ key, answer: next });
		}), PLAN_DELAY_MILLISECONDS);
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	}, [store, repository, key]);
	const current = answer?.key === key ? answer.answer : null;
	return {
		plan: current?.outcome === "planned" ? current.plan : null,
		problem: current?.outcome === "failed" ? current.message : null,
		working: branches.length > 0 && current === null,
	};
}

/** The check the field shows: as typed, else the saved one, else what the repository's files suggest. */
function useCheck(repository: string, active: boolean) {
	const store = useStore();
	const saved = useAppState().preferences.landingChecks[repository];
	const [typed, setTyped] = useState(() => store.landingDraft(repository).check);
	const [suggested, setSuggested] = useState<string | null>(null);
	useEffect(() => {
		if (!active) return;
		let stale = false;
		void store.suggestLandingCheck(repository).then(command => {
			if (!stale) setSuggested(command);
		});
		return () => {
			stale = true;
		};
	}, [store, repository, active]);
	const type = (check: string) => {
		setTyped(check);
		store.keepLandingDraft(repository, { check });
	};
	return { check: typed ?? saved ?? suggested ?? "", type };
}

/** Keep the check for this repository when it changed, then make the landing the plan shows. Answers why it was refused, or null. */
export async function startPlanned(store: AppStore, path: string, { plan, ticked, check }: { plan: LandingPlan; ticked: string[]; check: string }): Promise<string | null> {
	const command = check.trim();
	const { landingChecks } = store.getState().preferences;
	if (command !== (landingChecks[path] ?? "")) {
		const { [path]: _before, ...others } = landingChecks;
		const saved = await store.savePreferences({ landingChecks: command === "" ? others : { ...others, [path]: command } });
		if (saved.outcome === "failed") return saved.message;
	}
	store.keepLandingDraft(path, { started: { conflicts: plan.conflicts, branches: ticked } });
	const answer = await store.startLanding({ repository: path, branches: plan.branches, main: plan.main, branch: plan.branch, check: command, command: plan.command });
	return answer.outcome === "done" ? null : answer.message;
}

export function useLandingPick(repository: Repository, active: boolean): LandingPick {
	const store = useStore();
	const state = useAppState();
	const { path } = repository;
	const choices = pickChoices(repository, { pullRequests: state.pullRequests[path], sessionsOf: worktree => sessionsOf(state, worktree.id) });
	const [chosen, setChosen] = useState(() => store.landingDraft(path).ticked);
	const [asked, setAsked] = useState(0);
	const ticked = active ? tickedBranches(choices.finished, chosen) : [];
	const heads = choices.finished.filter(row => ticked.includes(row.branch)).map(row => row.worktree.head).join();
	const { plan, working, problem } = usePlan(path, ticked, heads, asked);
	const { check, type } = useCheck(path, active);
	const replan = () => setAsked(number => number + 1);

	const toggle = (branch: string) => {
		const row = choices.finished.find(candidate => candidate.branch === branch);
		if (row === undefined) return;
		const next = { ...chosen, [branch]: !(chosen[branch] ?? row.ready) };
		setChosen(next);
		store.keepLandingDraft(path, { ticked: next });
	};

	const start = async () => {
		if (plan === null) return null;
		const refused = await startPlanned(store, path, { plan, ticked, check });
		if (refused !== null) replan();
		return refused;
	};

	return { choices, ticked, plan, working, problem, check, toggle, type, replan, start };
}
