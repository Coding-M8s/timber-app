import { messageOf } from "../shared/error-message";
import type { Landing, LandingAnswer, LandingApproveRequest, LandingChangeRequest, LandingPlan, LandingPlanAnswer } from "../shared/landing";
import type { LandingColors, LandingLook } from "../shared/landing-colors";
import type { PhoneEngine } from "../shared/phone/methods";
import type { LandingDraft, LandingPage, LandingPlace } from "../mainview/store/landing-reads";
import { LANDING_PHONE_TEXT, describeWriteProblem } from "./landing";

/**
 * What the phone's Landing reads and keeps (issue 1549), as the window's store
 * does (../mainview/store/landing-reads.ts): whether Landing is on at the
 * desktop, each repository's landing, and what the person ticked, typed and
 * looks at, kept while the desktop is the same so that a lost connection or
 * leaving the screen loses nothing. No React here, so it is tested on its own.
 */

/** How long after a tick the plan is asked for, so a run of ticks asks once. */
export const PLAN_DELAY_MILLISECONDS = 250;

/** The plan of exactly the ticked branches, or its answer not come yet. */
export interface Planned {
	of: string;
	/** The connection it was asked on: on a new one it is asked again. */
	connection: number;
	answer: LandingPlanAnswer | null;
}

export interface RepositoryLanding extends LandingDraft {
	/** Undefined until read. */
	landing?: Landing | null | undefined;
	/** The check the desktop suggests: the saved one, else the files'. Undefined until read. */
	suggested?: string | null | undefined;
	place?: LandingPlace | undefined;
	/** The branch chosen in List or Cards. */
	selected: string | null;
	planned?: Planned | undefined;
	/** Why the last write or read did nothing, until the next write. */
	problem: string | null;
	/** A write waits, so the buttons are off and a double tap sends once. */
	busy: boolean;
}

export interface LandingReads {
	/** Whether Mass-merge is on at the desktop. Null until read. */
	shown: boolean | null;
	/** The colors picked at the desktop for the states of a branch. */
	colors: LandingColors;
	/** Goes up with each connection, so that a screen asks its plan and check again. */
	connection: number;
	repositories: Readonly<Record<string, RepositoryLanding>>;
}

export type LandingEngine = Pick<PhoneEngine, "readLandingLook" | "onLandingLookChanged" | "readLanding" | "onLandingChanged" | "planLanding" | "suggestLandingCheck" | "startLanding" | "changeLanding" | "approveLanding">;

/** Run `act` after `milliseconds`, unless the answer is called first. */
export type Later = (act: () => void, milliseconds: number) => () => void;

const laterByTimer: Later = (act, milliseconds) => {
	const timer = setTimeout(act, milliseconds);
	return () => clearTimeout(timer);
};

const NOTHING: RepositoryLanding = { ticked: {}, selected: null, problem: null, busy: false };

/** What a plan was asked for: the branches and the commits they were at. */
export const planKey = (branches: readonly string[], heads: readonly (string | null)[]): string => JSON.stringify([branches, heads]);

export type PhoneLanding = ReturnType<typeof createPhoneLanding>;

export function createPhoneLanding(later: Later = laterByTimer) {
	let state: LandingReads = { shown: null, colors: {}, connection: 0, repositories: {} };
	const listeners = new Set<() => void>();
	let engine: LandingEngine | null = null;
	/** Goes up when everything is dropped, so what was asked before counts for nothing. */
	let dropped = 0;
	let listed: readonly string[] = [];
	/** The repositories read on this connection. */
	const read = new Set<string>();
	/** How many times each repository's landing was told: a read begun before the last one is older. */
	const told = new Map<string, number>();
	const timers = new Map<string, () => void>();

	const set = (next: LandingReads) => {
		state = next;
		for (const listener of [...listeners]) listener();
	};
	const of = (repository: string): RepositoryLanding => state.repositories[repository] ?? NOTHING;
	const keep = (repository: string, change: Partial<RepositoryLanding>) =>
		set({ ...state, repositories: { ...state.repositories, [repository]: { ...of(repository), ...change } } });

	function heard(repository: string, landing: Landing | null): void {
		told.set(repository, (told.get(repository) ?? 0) + 1);
		keep(repository, { landing });
	}

	async function readOne(repository: string): Promise<void> {
		const current = engine;
		if (current === null) return;
		const before = told.get(repository) ?? 0;
		const mine = dropped;
		try {
			const landing = await current.readLanding(repository);
			if (mine === dropped && (told.get(repository) ?? 0) === before) keep(repository, { landing });
		} catch {
			// What was read before stays, and the next connection reads again.
			read.delete(repository);
		}
	}

	function readListed(): void {
		if (state.shown !== true) return;
		for (const repository of listed) {
			if (read.has(repository)) continue;
			read.add(repository);
			void readOne(repository);
		}
	}

	function show({ shown, colors }: LandingLook): void {
		if (shown !== state.shown || JSON.stringify(colors) !== JSON.stringify(state.colors)) set({ ...state, shown, colors });
		if (shown) readListed();
		else read.clear();
	}

	/** Send one write of a repository, unless one waits. Answers the answer that came, or null. */
	async function write(repository: string, ask: (current: LandingEngine) => Promise<LandingAnswer>): Promise<LandingAnswer | null> {
		if (of(repository).busy) return null;
		const current = engine;
		if (current === null) {
			keep(repository, { problem: LANDING_PHONE_TEXT.notConnected });
			return null;
		}
		const mine = dropped;
		const before = told.get(repository) ?? 0;
		keep(repository, { busy: true, problem: null });
		try {
			const answer = await ask(current);
			if (mine !== dropped) return null;
			// The answer's own landing is shown at once, though its event may still be on the way. One told while the write
			// waited is as new or newer: a Stop's answer can still say it runs after the event that says it stopped.
			if (answer.outcome === "done" && (told.get(repository) ?? 0) === before) heard(repository, answer.landing);
			keep(repository, { busy: false, problem: answer.outcome === "done" ? null : answer.message });
			return answer;
		} catch (error) {
			if (mine !== dropped) return null;
			keep(repository, { busy: false, problem: describeWriteProblem(messageOf(error)) });
			void readOne(repository);
			return null;
		}
	}

	return {
		getState: () => state,
		of,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		keep,
		/** Read from this engine and hear its changes until the answer is called. */
		open(next: LandingEngine): () => void {
			engine = next;
			set({ ...state, connection: state.connection + 1 });
			read.clear();
			let switched = false;
			const stops = [
				next.onLandingLookChanged(look => {
					switched = true;
					show(look);
				}),
				next.onLandingChanged(({ repository, landing }) => heard(repository, landing)),
			];
			const mine = dropped;
			// A read that failed keeps what was read before.
			next.readLandingLook().then(look => void (engine === next && mine === dropped && !switched && show(look)), () => undefined);
			readListed();
			return () => {
				for (const stop of stops) stop();
				if (engine === next) engine = null;
			};
		},
		/** The repositories the workspace lists now. */
		listed(repositories: readonly string[]): void {
			listed = repositories;
			readListed();
		},
		/** Everything goes: another desktop, or none. */
		clear(): void {
			dropped += 1;
			for (const stop of timers.values()) stop();
			timers.clear();
			read.clear();
			told.clear();
			listed = [];
			set({ shown: null, colors: {}, connection: state.connection, repositories: {} });
		},
		/** Ask for the plan of these branches shortly, unless it was asked already on this connection. */
		want(repository: string, branches: readonly string[], heads: readonly (string | null)[]): void {
			const key = planKey(branches, heads);
			const planned = of(repository).planned;
			if (planned?.of === key && planned.connection === state.connection && (planned.answer !== null || timers.has(repository))) return;
			timers.get(repository)?.();
			timers.delete(repository);
			const current = engine;
			if (current === null || branches.length === 0) return;
			const mine: Planned = { of: key, connection: state.connection, answer: null };
			keep(repository, { planned: mine });
			timers.set(repository, later(() => {
				void current.planLanding({ repository, branches: [...branches] })
					.catch((error: unknown): LandingPlanAnswer => ({ outcome: "failed", message: messageOf(error) }))
					.then(answer => {
						// Ticks changed meanwhile, or the plan was dropped: a stale answer.
						if (of(repository).planned !== mine) return;
						timers.delete(repository);
						keep(repository, { planned: { ...mine, answer } });
					});
			}, PLAN_DELAY_MILLISECONDS));
		},
		async suggest(repository: string): Promise<void> {
			const current = engine;
			if (current === null) return;
			const mine = dropped;
			const suggested = await current.suggestLandingCheck(repository).catch(() => undefined);
			// Without an answer the field stays empty, and can be typed in.
			if (mine === dropped) keep(repository, { suggested: suggested === undefined ? of(repository).suggested ?? null : suggested });
		},
		showPage(repository: string, id: string, view: LandingPage): void {
			keep(repository, { place: { id, view } });
		},
		/** Make the landing the plan shows. */
		async start(repository: string, plan: LandingPlan, ticked: string[], check: string): Promise<void> {
			if (of(repository).busy) return;
			keep(repository, { started: { conflicts: plan.conflicts, branches: ticked } });
			const command = check.trim();
			const answer = await write(repository, current => current.startLanding({ repository, branches: plan.branches, main: plan.main, branch: plan.branch, check: command, command: plan.command }));
			// Main or a branch may have moved: the plan is asked again.
			if (answer !== null && answer.outcome !== "done") keep(repository, { planned: undefined });
		},
		async change(repository: string, id: string, action: LandingChangeRequest["action"]): Promise<void> {
			const answer = await write(repository, current => current.changeLanding({ repository, id, action }));
			// A new landing, or none: the text written for the old one is not its.
			if (answer?.outcome !== "done" || (action !== "forget" && action !== "again")) return;
			const { title: _title, body: _body, planned: _planned, ...rest } = of(repository);
			set({ ...state, repositories: { ...state.repositories, [repository]: rest } });
		},
		async approve(request: LandingApproveRequest): Promise<void> {
			await write(request.repository, current => current.approveLanding(request));
		},
	};
}
