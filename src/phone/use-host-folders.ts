import { useEffect, useMemo, useRef, useState } from "react";
import type { HostFoldersResult } from "../shared/host-folders";
import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { PERMISSION_REFUSED } from "../shared/phone/settings";
import { addProblem } from "./repository-words";
import type { Status } from "./screens/parts";
import { usePermissions } from "./use-permissions";

/** What the Add repository screen knows of the folder it asked for. */
export type HostListing =
	| { phase: "loading" }
	| { phase: "listed"; listing: Extract<HostFoldersResult, { outcome: "listed" }> }
	/** `off` is the phone permission, and shows while it is off whatever was asked. */
	| { phase: "off"; message: string }
	| { phase: "failed"; message: string };

const errorWords = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** A listing result as the screen holds it: anything that is not a listing is `failed`, with the desktop's words. */
export function listingOf(result: HostFoldersResult): HostListing {
	return result.outcome === "listed" ? { phase: "listed", listing: result } : { phase: "failed", message: result.message };
}

/** Whether the desktop can be asked: the connection, and whether it lets phones browse (null while that is not known). */
export interface Reach {
	status: Status;
	allowed: boolean | null;
}

/** Whether the folder is asked for again: the phone is back, or phones are allowed again, and no listing shows. */
export function asksAgain(before: Reach, now: Reach, phase: HostListing["phase"]): boolean {
	if (phase === "listed") return false;
	const back = before.status === "not-connected" && now.status !== "not-connected";
	return back || (before.allowed === false && now.allowed === true);
}

/**
 * Asks for folders, one at a time as far as the screen is concerned: only the newest folder asked for may show, so an
 * answer to an older ask, which came late, is dropped. `show` hears "loading" at once and then the answer.
 */
export function createHostAsker(engine: Pick<PhoneEngine, "listHostFolders">, show: (state: HostListing) => void) {
	let newest = 0;
	return {
		ask(path: string | null): void {
			const mine = ++newest;
			show({ phase: "loading" });
			const shown = (state: HostListing) => {
				if (mine === newest) show(state);
			};
			// A call may throw (not connected, no answer in time): the person reads why.
			engine.listHostFolders({ path }).then(result => shown(listingOf(result)), error => shown({ phase: "failed", message: errorWords(error) }));
		},
	};
}

export interface AdderHooks {
	/** The folder an add runs for, or null when none runs. */
	onAdding: (folder: string | null) => void;
	/** Why the last add did not add, or null. */
	onProblem: (problem: string | null) => void;
	onAdded: (repository: Repository) => void;
}

/** Adds one folder at a time: a press while an add runs does nothing. Resolves when the add has ended. */
export function createAdder(engine: Pick<PhoneEngine, "addRepositoryFolder">, hooks: AdderHooks) {
	let running = false;
	return {
		async add(folder: string, name: string): Promise<void> {
			if (running) return;
			running = true;
			hooks.onAdding(folder);
			hooks.onProblem(null);
			try {
				const result = await engine.addRepositoryFolder({ folder });
				if (result.outcome === "added") hooks.onAdded(result.repository);
				else hooks.onProblem(addProblem(result, name));
			} catch (error) {
				hooks.onProblem(errorWords(error));
			}
			running = false;
			hooks.onAdding(null);
		},
	};
}

/**
 * The folder the Add repository screen shows (issue 914). `open` asks for a folder, null for the home folder. A listing
 * that failed or was still loading is asked again once the phone is connected again, or allowed again. While the desktop
 * does not let phones add repositories (the `repositories` phone permission) it says so in place of any listing.
 */
export function useHostFolders(engine: PhoneEngine, status: Status) {
	const [asked, setAsked] = useState<string | null>(null);
	const [state, setState] = useState<HostListing>({ phase: "loading" });
	const asker = useMemo(() => createHostAsker(engine, setState), [engine]);
	const allowed = usePermissions(engine, status !== "not-connected")?.repositories ?? null;
	const before = useRef<Reach | null>(null);
	const latest = useRef({ asked, state });
	latest.current = { asked, state };
	const open = (path: string | null) => {
		setAsked(path);
		asker.ask(path);
	};
	useEffect(() => {
		const last = before.current;
		const now = { status, allowed };
		before.current = now;
		if (last === null) open(null);
		else if (asksAgain(last, now, latest.current.state.phase)) open(latest.current.asked);
	}, [status, allowed]);
	const shown: HostListing = allowed === false ? { phase: "off", message: PERMISSION_REFUSED.repositories } : state;
	return { asked, state: shown, open };
}

/** The one add that may run at a time: the folder it is for, and why the last add did not add. An add that added hands the repository on. */
export function useAdding(engine: PhoneEngine, onAdded: (repository: Repository) => void) {
	const [adding, setAdding] = useState<string | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const added = useRef(onAdded);
	added.current = onAdded;
	// An add that ends after the person left the screen does not pull them back: the desktop's own change brings the row.
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const adder = useMemo(() => createAdder(engine, { onAdding: setAdding, onProblem: setProblem, onAdded: repository => void (mounted.current && added.current(repository)) }), [engine]);
	return { adding, problem, add: (folder: string, name: string) => void adder.add(folder, name) };
}
