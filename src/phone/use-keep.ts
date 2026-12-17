import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArenaInspection } from "../shared/arenas";
import { messageOf } from "../shared/error-message";
import type { Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import { pickTakesArenaName } from "../mainview/arena-format";
import { type KeepOutcome, type KeepText, KEEP_OFF, foldersGoing, keepBlocker, keepOutcomeOf, keepText, keepTextKey, keepUnknownOf } from "./arena-view";
import { runTooSoon } from "./run-guard";
import { useBackCloses } from "./use-back-closes";
import { type HeldDrafts, type HeldEdits, useHeldEdits } from "./use-held-edits";

export interface UseKeepOptions {
	engine: PhoneEngine;
	repository: string;
	arena: string;
	sessions: readonly TerminalSession[];
	/** The repository's worktrees, and those (`Worktree.id`) where an agent sleeps. */
	worktrees: readonly Pick<Worktree, "id" | "path">[];
	sleeping: readonly string[];
	/** Whether the desktop can be asked now. */
	connected: boolean;
	/** The edits of files this phone keeps and has not saved (issue 823). */
	drafts: HeldDrafts;
	/** The comparison as last read, and a read of it again that answers what it read. */
	inspection: ArenaInspection | null;
	readInspection: () => Promise<ArenaInspection>;
	/** Read the repository and its arenas again, as after any outcome. Resolves once both answered. */
	readAgain: () => Promise<void>;
}

/** The Keep sheet that is open: its attempt, and the connection in which the comparison was last read for it. */
interface OpenSheet {
	winner: string;
	readIn: object | null;
}

/** Whether a press of Keep at `now` runs: none runs already, it is not too soon after what the sheet says was drawn, and nothing blocks it. */
export const mayKeep = ({ busy, blocker, drawnAt, now }: { busy: boolean; blocker: string | null; drawnAt: number; now: number }): boolean =>
	!busy && blocker === null && !runTooSoon(drawnAt, now);

/** Why Keep is off, or null, and whether this phone's edits (`held`) are the only reason, so that the sheet offers to discard them. */
export function whyKeepOff({ connected, inspection }: Pick<UseKeepOptions, "connected" | "inspection">, winner: string, fresh: boolean, held: readonly HeldEdits[]): { blocker: string | null; onlyEdits: boolean } {
	if (!connected) return { blocker: KEEP_OFF, onlyEdits: false };
	const blocker = keepBlocker(inspection, winner, fresh, held);
	return { blocker, onlyEdits: blocker !== null && keepBlocker(inspection, winner, fresh, []) === null };
}

/** Ask the desktop to keep the attempt, and what it came to. The command the sheet shows is the one that runs: whether it takes the arena's name is read from the same comparison. */
export async function askKeep({ engine, repository, arena, inspection }: Pick<UseKeepOptions, "engine" | "repository" | "arena" | "inspection">, winner: string): Promise<KeepOutcome> {
	try {
		return keepOutcomeOf(await engine.pickArena({ repository, arena, winner, takeName: pickTakesArenaName(inspection) }), winner);
	} catch (error) {
		return keepUnknownOf(winner, messageOf(error));
	}
}

/**
 * Keep an attempt (issue 920) from its sheet: the sheet opens, reads the comparison again, and Keep waits for that
 * answer. The connection going or another engine taking its place makes that answer old: Keep is off at once, and the
 * comparison is read again once the desktop can be asked. Keep runs once however often it is pressed, and says what the
 * desktop answered; an answer that did not come (the call threw) says that what it did is unknown. The repository and
 * its arenas are read again after every outcome, and `settled` says when they have answered, so the screen leaves an
 * arena that is no longer listed only after that.
 */
export function useKeep(options: UseKeepOptions) {
	const { engine, repository, arena, inspection, readInspection, readAgain } = options;
	const { sheet, fresh, setSheet } = useSheet(options.connected, readInspection);
	const [outcome, setOutcome] = useState<KeepOutcome | null>(null);
	const [running, setRunning] = useState(false);
	/** What the sheet said when Keep was pressed: it stays shown while Keep runs and after it, since the comparison read afterwards describes another pick. */
	const [ran, setRan] = useState<KeepText | null>(null);
	/** Whether a Keep has ended and the lists were read again after it. */
	const [settled, setSettled] = useState(false);
	const busy = useRef(false);
	useBackCloses(sheet !== null, () => {
		if (busy.current) return false;
		setSheet(null);
		return true;
	});
	// A sheet that is open when the screen goes ends nothing: the Keep it started goes on at the desktop.
	const alive = useRef(true);
	useEffect(() => () => {
		alive.current = false;
	}, []);

	const { shown, edits, drawnAt } = useShownKeep(options, sheet, fresh, ran);

	const open = useCallback((winner: string) => {
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setOutcome(null);
		setRan(null);
		setSettled(false);
		setSheet({ winner, readIn: null });
	}, []);

	const close = useCallback(() => {
		if (busy.current) return;
		setSheet(null);
		setOutcome(null);
	}, []);

	const run = async (winner: string, text: KeepText) => {
		busy.current = true;
		setRunning(true);
		setOutcome(null);
		setRan(text);
		const ended = await askKeep({ engine, repository, arena, inspection }, winner);
		setOutcome(ended);
		// Whatever it came to, what is listed now is read again, and the comparison with it.
		await readAgain().catch(() => undefined);
		if (alive.current) await readInspection();
		busy.current = false;
		setRunning(false);
		// A Keep that failed may be pressed again: the sheet says what it would run now.
		if (ended.tone === "failed") setRan(null);
		setSettled(true);
	};

	const keep = () => {
		if (shown === null) return;
		// The edits are looked up again, since one may have been kept since the sheet drew: then the reason shows.
		if (mayKeep({ busy: busy.current, blocker: whyKeepOff(options, shown.winner, fresh, edits.look()).blocker, drawnAt: drawnAt.current, now: performance.now() })) void run(shown.winner, shown.pick);
	};

	/** Drop this phone's edits in the attempts that go, under the same guard as Keep. Keep's own starts again with them gone. */
	const discardEdits = () => {
		if (mayKeep({ busy: busy.current, blocker: null, drawnAt: drawnAt.current, now: performance.now() })) edits.discard();
	};

	return { shown, outcome, running, settled, open, close, keep, discardEdits };
}

/**
 * The open sheet, with the comparison read for it: as it opens, and again in each new connection, which is another engine
 * or the same one after it was gone. `fresh` is whether it was read in this one.
 */
function useSheet(connected: boolean, readInspection: UseKeepOptions["readInspection"]) {
	const [sheet, setSheet] = useState<OpenSheet | null>(null);
	const winner = sheet?.winner ?? null;
	const connection = useMemo(() => ({}), [readInspection, connected]);
	useEffect(() => {
		if (winner === null || !connected) return;
		let current = true;
		void readInspection().then(() => {
			if (current) setSheet(before => (before === null ? before : { ...before, readIn: connection }));
		});
		return () => {
			current = false;
		};
	}, [winner, connection]);
	return { sheet, fresh: sheet !== null && sheet.readIn === connection, setSheet };
}

/**
 * What the open sheet says: what it ran (`ran`) or would run, and why Keep is off. With it this phone's edits in the
 * attempts that go, and when any of this last changed on the screen.
 */
function useShownKeep(options: UseKeepOptions, sheet: OpenSheet | null, fresh: boolean, ran: KeepText | null) {
	const winner = sheet?.winner ?? null;
	const edits = useHeldEdits(options.drafts, options.repository, winner === null ? [] : foldersGoing(options.inspection, winner));
	const shown = winner === null ? null : { winner, pick: ran ?? keepText({ ...options, winner }), ...whyKeepOff(options, winner, fresh, edits.held) };
	const drawnAt = useDrawnAt(shown === null ? null : keepTextKey(shown.winner, shown.pick, edits.held));
	return { shown, edits, drawnAt };
}

/** When what the sheet says last changed on the screen (`key`), by `performance.now()`: a tap that was on its way to the old text comes too soon after it. */
function useDrawnAt(key: string | null) {
	const drawnAt = useRef(0);
	useLayoutEffect(() => {
		drawnAt.current = performance.now();
	}, [key]);
	return drawnAt;
}
