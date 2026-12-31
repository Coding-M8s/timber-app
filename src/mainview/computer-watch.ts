import type { ComputerReach } from "../shared/computers";

/**
 * Showing one of my computers, from switching to it until switching away (issue 1649): ask whether it can be reached,
 * open its page at the address that answered, and keep asking. A lost connection is said and comes back by itself,
 * and a computer that no longer takes this one has its page closed. Plain code over injected parts, without a window.
 */

export type ComputerPhase =
	/** Being asked, or its page is loading. The page is not shown yet. */
	| { phase: "connecting" }
	/** Its page shows. `lost`: it stopped answering, and is being asked again. */
	| { phase: "shown"; lost: boolean }
	/** It no longer takes this computer. Nothing of its page is left. */
	| { phase: "refused" }
	| { phase: "unreachable" };

export interface PageEvents {
	/** The page has the pairing, so it can be shown. */
	hosted(): void;
	/** The page is loading again, and has to be given the pairing again. */
	loading(): void;
}

export interface ComputerPage {
	setHidden(hidden: boolean): void;
	dispose(): void;
}

export interface WatchParts {
	/** `at` is the origin the open page is at, or null with none open. */
	check(at: string | null): Promise<ComputerReach>;
	/** A new page at this origin. */
	open(origin: string, events: PageEvents): ComputerPage;
	/** Whether the window shows. Nothing is asked while it does not. */
	visible(): boolean;
	/** Run this once after that long, unless cancelled by what it answers. */
	schedule(run: () => void, milliseconds: number): () => void;
	tell(phase: ComputerPhase): void;
}

export interface ComputerWatch {
	/** Something of this window lies where the page does, such as a dialog: the page is a layer over the window, so it has to go. */
	cover(covered: boolean): void;
	stop(): void;
}

export const CHECK_EVERY_MS = 10_000;
/** How long a page has to load and be given the pairing before it is closed and tried again. */
export const HOSTED_LIMIT_MS = 20_000;
/** A page whose address did not answer while another did, this often in a row, is opened again there. */
const ELSEWHERE_LIMIT = 2;

export function watchComputer(parts: WatchParts): ComputerWatch {
	let current: { page: ComputerPage; origin: string } | null = null;
	let phase: ComputerPhase = { phase: "connecting" };
	let covered = false;
	let stopped = false;
	let asking = false;
	let elsewhere = 0;
	let cancelNext = () => {};
	let cancelLimit = () => {};

	const hide = () => current?.page.setHidden(covered || phase.phase !== "shown");

	function become(next: ComputerPhase): void {
		const same = next.phase === phase.phase && (next.phase !== "shown" || (phase.phase === "shown" && phase.lost === next.lost));
		phase = next;
		hide();
		if (!same) parts.tell(next);
	}

	function close(): void {
		cancelLimit();
		current?.page.dispose();
		current = null;
		elsewhere = 0;
	}

	function awaitHosted(): void {
		cancelLimit();
		cancelLimit = parts.schedule(() => {
			// Out of sight a page may load slowly, and nothing is asked: give it the time again.
			if (!parts.visible()) return awaitHosted();
			close();
			become({ phase: "connecting" });
			void look();
		}, HOSTED_LIMIT_MS);
	}

	function open(origin: string): void {
		close();
		become({ phase: "connecting" });
		let page: ComputerPage | null = null;
		// Only the page that is open now is heard: a closed one may still send what was on its way.
		const mine = () => !stopped && page !== null && current?.page === page;
		page = parts.open(origin, {
			hosted() {
				if (!mine()) return;
				cancelLimit();
				become({ phase: "shown", lost: false });
			},
			loading() {
				if (!mine() || phase.phase !== "shown") return;
				become({ phase: "connecting" });
				awaitHosted();
			},
		});
		current = { page, origin };
		hide();
		awaitHosted();
	}

	/** Another address than the page's answered, so the page's own did not: whether to open the page there. */
	function moved(origin: string, lost: boolean): boolean {
		elsewhere = current !== null && origin !== current.origin ? elsewhere + 1 : 0;
		return elsewhere > 0 && (lost || elsewhere >= ELSEWHERE_LIMIT);
	}

	function reached(address: string): void {
		const origin = new URL(address).origin;
		if (current === null) return open(origin);
		if (phase.phase !== "shown") return;
		if (moved(origin, phase.lost)) return open(origin);
		become({ phase: "shown", lost: false });
	}

	function heard(reach: ComputerReach): void {
		if (reach.state === "reachable") return reached(reach.address);
		if (reach.state === "unreachable" && phase.phase === "shown") return become({ phase: "shown", lost: true });
		close();
		become({ phase: reach.state });
	}

	const later = () => {
		cancelNext = parts.schedule(() => {
			if (parts.visible()) void look();
			else later();
		}, CHECK_EVERY_MS);
	};

	async function look(): Promise<void> {
		if (asking || stopped) return;
		asking = true;
		cancelNext();
		// A check that fails says nothing about the computer, so it is tried again as one that is not there.
		const reach = await parts.check(current?.origin ?? null).catch((): ComputerReach => ({ state: "unreachable" }));
		asking = false;
		if (stopped) return;
		heard(reach);
		later();
	}

	parts.tell(phase);
	void look();

	return {
		cover(next) {
			covered = next;
			hide();
		},
		stop() {
			stopped = true;
			cancelNext();
			close();
		},
	};
}
