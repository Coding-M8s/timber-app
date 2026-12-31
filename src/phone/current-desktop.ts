import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalChange } from "../shared/terminal";
import { FORGET_REASONS, NOT_ALLOWED_REASON, REMOVED_REASON, STALE_REASON, endsSetupWaits, failureReason, forgetReload, reloadsOnce, settleStep } from "./app-parts";
import { type ConnectionLog, type LogFacts, followConnection } from "./connection-log";
import { LEFT_NOTE } from "./home-screen";
import type { PhonePlatform } from "./platform";
import { type SavedDesktop, anotherDesktop, parseSavedDesktop, serializeSavedDesktop } from "../shared/phone/saved-desktop";
import type { Asking, Connection, SocketEngine } from "./socket-engine";
import type { WorkspaceReads } from "./workspace-reads";

/**
 * The current desktop (issue 1078): the paired desktop, or the demo, that the phone page talks to now, and what the
 * phone keeps for it until it leaves. No React here, so it is tested on its own (tests/phone-current-desktop.test.ts).
 *
 * It holds one engine at a time, the desktop's socket or the demo's mock, and wires the same engine events to the
 * workspace reads for either. A socket's answer counts while that socket is still held; a start of the demo counts
 * while no later start, link, or connect came first. What a desktop keeps registers its exits with `keep` where it is
 * made, and the exits nest: every exit ends the engine (`ended`), a drop empties the page's view of it (`drop`), and
 * leaving the demo or forgetting the saved desktop drops it first (`leaveDemo`, `forget`).
 *
 * Connecting, settling the answer, keeping a pairing, a refusal, the stale reload, and following the connection are
 * here. The page maps each `Outcome` to a screen, and says the words of Welcome.
 */

/** What a desktop keeps, by the exits that clear it. Each is optional. */
export interface Kept {
	/** The held engine was closed, replaced, lost, or revoked: what waits on that one engine goes. */
	ended?(): void;
	/** The page's view of the desktop or the demo is emptied: the socket was lost for good, stale, or refused, the demo was left, or the saved desktop forgotten. */
	drop?(): void;
	/** The demo was left: what it held in memory goes. */
	leaveDemo?(): void;
	/** The saved desktop is forgotten, with the reason Welcome shows (null for Disconnect): what this phone saved for it goes. */
	forget?(reason: string | null): void;
	/** A connect asked from Confirm starts: another desktop may hold another repository at the same path. */
	pairing?(): void;
	/** A pairing of another desktop than the saved one was kept, so the saved one's place is taken. */
	replaced?(): void;
}

export type HeldKind = "socket" | "demo";

export interface DesktopSnapshot {
	/** What the page talks to now, or null. */
	held: HeldKind | null;
	/** The held socket's connection; lost while none is held. */
	connection: Connection;
	/** A start of the demo is loading. */
	startingDemo: boolean;
	/** The browser did not keep the pairing this page made. */
	notKept: boolean;
}

/**
 * How a connect ended. `failed` proves nothing about the pairing. `refused` forgot only the pairing under way; it
 * `dropped` the page's view unless a saved desktop stays and it was asked from Confirm. `forgotten` forgot the saved
 * desktop. `stale` is still stale after its one reload. `gone`: a later connect, demo, or forget came first, or the
 * page reloads, so there is nothing to show.
 */
export type Outcome =
	| { outcome: "connected" }
	| { outcome: "failed"; reason: string }
	| { outcome: "refused"; reason: string; dropped: boolean }
	| { outcome: "forgotten"; reason: string }
	| { outcome: "stale"; reason: string }
	| { outcome: "gone" };

export type DemoOutcome = { outcome: "started" } | { outcome: "failed"; reason: string } | { outcome: "gone" };

/** The reads the engine events go to, for whichever engine is held. */
export type DesktopReads = Pick<WorkspaceReads<PhoneEngine>, "reload" | "fetchChanged" | "sidebarChanged" | "pullRequestsChanged" | "sleepingChanged" | "sleepingSessionsChanged" | "orchestrationChanged" | "planLimitsChanged" | "dispatchesTold" | "crewQuestionsChanged">;

export interface CurrentDesktopOptions {
	platform: Pick<PhonePlatform, "secret" | "pending" | "left" | "homeScreen">;
	createSocketEngine: (saved: SavedDesktop, ask?: Asking) => SocketEngine;
	createDemoEngine: () => Promise<PhoneEngine>;
	/** Got lazily, since the reads ask this module for the engine. */
	reads: () => DesktopReads;
	/** A session started, changed, or ended: applied at once, with no read. */
	terminalChanged: (change: TerminalChange) => void;
	log: Pick<ConnectionLog, "add">;
	/** What the browser says now of the network and whether the page is in front, for the connection log. */
	facts: () => Omit<LogFacts, "pairing">;
	/** Load the page again. */
	reload: () => void;
	/** Where the one stale reload is noted (sessionStorage). */
	storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
	/** The module forgot the saved desktop by itself: the desktop said in an encrypted frame that this phone was removed. */
	onForgotten: (reason: string) => void;
}

export interface CurrentDesktop {
	snapshot: () => DesktopSnapshot;
	subscribe: (listener: () => void) => () => void;
	/** The engine the page reads now: the demo's while it runs, else the desktop's, or null. */
	engine: () => PhoneEngine | null;
	/** The desktop's socket, while one is held. */
	socket: () => SocketEngine | null;
	/** The long-term key of the desktop the held socket was made for, or null. While another desktop is being paired, this is not yet the saved one's. */
	desktopKey: () => string | null;
	/** Registers what a desktop keeps. Answers a function that unregisters it. */
	keep: (kept: Kept) => () => void;
	/** Connect to `saved`, in place of the demo or another socket. `asked`: Pair on Confirm asked for it. */
	connect: (saved: SavedDesktop, asked: boolean) => Promise<Outcome>;
	/**
	 * Ask the desktop to allow this phone (issue 1224), with a pairing made for it. `told` gets the check to show. The
	 * pairing is kept as pending only from then on, so nothing is kept of an ask that never showed one, and only a
	 * press of Connect asks: a later connect of a kept one says hello as any paired phone does.
	 */
	ask: (pairing: SavedDesktop, told: (check: string) => void) => Promise<Outcome>;
	/** Start the demo, in place of any desktop, once its engine has loaded. */
	startDemo: () => Promise<DemoOutcome>;
	/** Leave the demo, or a start of it still loading. Nothing else changes. */
	leaveDemo: () => void;
	/** End the socket of a pairing that was cancelled, and forget that pairing. */
	cancelPairing: () => void;
	/** Forget the saved desktop, with the reason Welcome shows (null for Disconnect). */
	forget: (reason: string | null) => void;
}

interface Held {
	kind: HeldKind;
	engine: PhoneEngine;
	socket: SocketEngine | null;
	/** The key of the desktop the socket was made for. */
	key: string | null;
	stops: (() => void)[];
}

const LOST: Connection = { state: "lost", replaced: false };
const GONE: Outcome = { outcome: "gone" };

export function createCurrentDesktop(options: CurrentDesktopOptions): CurrentDesktop {
	const { platform } = options;
	let held: Held | null = null;
	/** The start of the demo that is loading, or 0. */
	let demoStart = 0;
	let starts = 0;
	const kept = new Set<Kept>();
	const listeners = new Set<() => void>();
	let snap: DesktopSnapshot = { held: null, connection: LOST, startingDemo: false, notKept: false };

	const set = (change: Partial<DesktopSnapshot>) => {
		snap = { ...snap, ...change };
		for (const listener of [...listeners]) listener();
	};
	const run = (exit: (each: Kept) => void) => {
		for (const each of [...kept]) exit(each);
	};
	const savedDesktop = () => parseSavedDesktop(platform.secret.get());
	const isPending = (desktop: SavedDesktop) => parseSavedDesktop(platform.pending.get())?.deviceId === desktop.deviceId;

	/** The same events reach the reads for a socket and for the demo. */
	const wire = (engine: PhoneEngine): (() => void)[] => {
		const reads = options.reads();
		return [
			engine.onTerminalChanged(change => options.terminalChanged(change)),
			engine.onRepositoryChanged(path => void reads.reload(engine, path)),
			engine.onFetchChanged(status => reads.fetchChanged(engine, status)),
			// What only the desktop's settings hold, and the pull requests, arrive as events, so no read follows them (issue 867).
			engine.onSidebarChanged(state => reads.sidebarChanged(engine, state)),
			engine.onPullRequestsChanged(path => reads.pullRequestsChanged(engine, path)),
			// The worktrees where an agent sleeps, told with the whole set (issue 920).
			engine.onSleepingChanged(worktrees => reads.sleepingChanged(engine, worktrees)),
			// Where any session sleeps, and which worktrees are snoozed (issue 1221): read again.
			engine.onSleepingSessionsChanged(() => reads.sleepingSessionsChanged(engine)),
			engine.onOrchestrationChanged(shown => reads.orchestrationChanged(engine, shown)),
			engine.onPlanLimitsChanged(state => reads.planLimitsChanged(engine, state)),
			engine.onDispatchesTold(state => reads.dispatchesTold(engine, state)),
			engine.onCrewQuestionsChanged(questions => reads.crewQuestionsChanged(engine, questions)),
		];
	};

	/** Ends the held engine: its listeners stop before a socket closes, so nothing it says later is heard. */
	const endEngine = () => {
		const was = held;
		held = null;
		if (was !== null) {
			for (const stop of was.stops) stop();
			was.socket?.close();
		}
		run(each => each.ended?.());
	};

	const drop = () => {
		endEngine();
		run(each => each.drop?.());
		set({ held: null, connection: LOST });
	};

	const forget = (reason: string | null) => {
		// A start of the demo still loading gives up: Disconnect, a refusal, or a removal wins over it.
		demoStart = 0;
		platform.secret.clear();
		run(each => each.forget?.(reason));
		platform.pending.clear();
		platform.left.set(reason ?? LEFT_NOTE);
		endEngine();
		run(each => each.drop?.());
		set({ held: null, connection: LOST, notKept: false, startingDemo: false });
	};

	const leaveDemo = () => {
		const starting = demoStart !== 0;
		demoStart = 0;
		if (held?.kind !== "demo") {
			if (starting) set({ startingDemo: false });
			return;
		}
		endEngine();
		run(each => each.drop?.());
		run(each => each.leaveDemo?.());
		set({ held: null, startingDemo: false, connection: LOST });
	};

	/**
	 * Follows the socket's connection, writes it in the connection log, ends the setup waits when it is lost, and
	 * forgets the desktop when it says in an encrypted frame that this phone was removed. A refusal counts as one of
	 * the pairing code only before the engine made for a pairing has connected.
	 */
	const watch = (next: SocketEngine, pairing: boolean) => {
		const logged = followConnection(pairing);
		return next.onChange(change => {
			set({ connection: change });
			const reason = logged(change, options.facts());
			if (reason !== null) options.log.add(reason);
			if (endsSetupWaits(change.state)) run(each => each.ended?.());
			if (change.state !== "revoked") return;
			forget(REMOVED_REASON);
			options.onForgotten(REMOVED_REASON);
		});
	};

	/** A desktop that connected while it was being paired is saved from now on. Answers whether it was, and the phone kept it. */
	const keepPaired = (connected: SavedDesktop): boolean => {
		if (!isPending(connected)) return false;
		// Where the person left off was in the worktrees of the desktop saved before, if another (issue 911).
		if (anotherDesktop(savedDesktop(), connected)) run(each => each.replaced?.());
		// The mark of an ask is of the pairing under way only.
		const { asked: _, ...paired } = connected;
		const saved = platform.secret.set(serializeSavedDesktop(paired));
		platform.pending.clear();
		platform.left.clear();
		set({ notKept: !saved });
		return saved;
	};

	/**
	 * The desktop refused this phone. A refused pairing forgets only itself: a desktop saved before it stays, and when
	 * Confirm asked, the page's view of it stays too. A refusal of the saved desktop forgets that.
	 */
	const refused = (saved: SavedDesktop, asked: boolean, reason: string): Outcome => {
		if (!isPending(saved)) {
			forget(reason);
			return { outcome: "forgotten", reason };
		}
		platform.pending.clear();
		if (asked && savedDesktop() !== null) return { outcome: "refused", reason, dropped: false };
		drop();
		return { outcome: "refused", reason, dropped: true };
	};

	/**
	 * A stale page reloads once for the desktop's build; still stale after that, it says so. The saved desktop stays: a
	 * stale page is not a refusal.
	 */
	const stale = (build: string): Outcome => {
		if (reloadsOnce(options.storage, build)) {
			options.reload();
			return GONE;
		}
		drop();
		return { outcome: "stale", reason: STALE_REASON };
	};

	/** What to do with how a connection went. Safari has read this page's manifest by the time a tab pairs, so the tab that pairs the app loads once more. */
	const settle = (result: Connection, saved: SavedDesktop, asked: boolean): Outcome => {
		const step = settleStep(result, asked);
		if (result.state === "stale") return stale(result.build);
		if (step === "failed") return { outcome: "failed", reason: failureReason(result, saved.origin) };
		if (step !== "connected" && step !== "stale") return refused(saved, asked, FORGET_REASONS[step]);
		forgetReload(options.storage);
		if (keepPaired(saved) && platform.homeScreen.separateApp() && platform.homeScreen.linked()) {
			options.reload();
			return GONE;
		}
		return { outcome: "connected" };
	};

	/** Make `saved`'s socket the held one, in place of any, and connect it. `pairing`: a refusal is of the pairing code. Null when another came first. */
	const open = async (saved: SavedDesktop, pairing: boolean, ask?: Asking): Promise<Connection | null> => {
		const next = options.createSocketEngine(saved, ask);
		held = { kind: "socket", engine: next, socket: next, key: saved.desktopKey, stops: [...wire(next), watch(next, pairing)] };
		set({ held: "socket", connection: next.connection() });
		const result = await next.connect();
		return held?.socket === next ? result : null;
	};

	/** A desktop wins over the demo, even one still loading, and over the socket held before. */
	const clearFor = (pairing: boolean) => {
		leaveDemo();
		endEngine();
		if (pairing) run(each => each.pairing?.());
	};

	const connect = async (saved: SavedDesktop, asked: boolean): Promise<Outcome> => {
		clearFor(asked);
		// Pair on Confirm keeps the desktop as pending, and so does a home-screen app that pairs by its own code with no Confirm screen.
		const result = await open(saved, isPending(saved));
		return result === null ? GONE : settle(result, saved, asked);
	};

	const ask = async (pairing: SavedDesktop, told: (check: string) => void): Promise<Outcome> => {
		clearFor(true);
		const record: SavedDesktop = { ...pairing, asked: true };
		const result = await open(pairing, true, {
			shownBefore: isPending(pairing),
			onCheck: check => {
				platform.pending.set(serializeSavedDesktop(record));
				told(check);
			},
		});
		if (result === null) return GONE;
		// A no costs only this pairing: there may be none kept yet, and never the saved desktop.
		if (result.state === "refused") {
			platform.pending.clear();
			drop();
			return { outcome: "refused", reason: NOT_ALLOWED_REASON, dropped: true };
		}
		return settle(result, pairing, true);
	};

	const startDemo = async (): Promise<DemoOutcome> => {
		starts += 1;
		const mine = starts;
		demoStart = mine;
		set({ startingDemo: true });
		let made: PhoneEngine;
		try {
			made = await options.createDemoEngine();
		} catch (error) {
			if (demoStart !== mine) return { outcome: "gone" };
			demoStart = 0;
			set({ startingDemo: false });
			return { outcome: "failed", reason: `The demo could not start. ${messageOf(error)}` };
		}
		if (demoStart !== mine) return { outcome: "gone" };
		demoStart = 0;
		// Whatever was shown before goes, held or not: a cancelled pairing leaves its list with no engine.
		endEngine();
		run(each => each.drop?.());
		held = { kind: "demo", engine: made, socket: null, key: null, stops: wire(made) };
		set({ held: "demo", startingDemo: false, connection: LOST });
		return { outcome: "started" };
	};

	const cancelPairing = () => {
		endEngine();
		platform.pending.clear();
		set({ held: null, connection: LOST });
	};

	return {
		snapshot: () => snap,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		engine: () => held?.engine ?? null,
		socket: () => held?.socket ?? null,
		desktopKey: () => held?.key ?? null,
		keep(each) {
			kept.add(each);
			return () => void kept.delete(each);
		},
		connect,
		ask,
		startDemo,
		leaveDemo,
		cancelPairing,
		forget,
	};
}
