import { useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import { closesAtOnce } from "./phone-format";
import { useBackCloses } from "./use-back-closes";

type Closed = Pick<TerminalSession, "id" | "name" | "state">;

/** What the Sessions tab shows of its closes. */
export interface CloseState {
	/** The session the sheet was last opened for, or null. */
	askedId: string | null;
	/** The sessions whose close is running. */
	closing: readonly string[];
	/** Why the sheet's close failed, or null. */
	sheetProblem: string | null;
	/** Why the close of an ended session failed, or null. */
	listProblem: string | null;
}

const NOTHING_CLOSING: CloseState = { askedId: null, closing: [], sheetProblem: null, listProblem: null };

export interface SessionCloserOptions {
	close: (id: string) => Promise<void>;
	changed: (state: CloseState) => void;
}

/**
 * The closes of one Sessions tab (issue 813). The x of a running session asks first, in a sheet; the x of one that
 * ended closes it at once, as the desktop's Dismiss does. A failure shows in the sheet when it came from the sheet, and
 * above the list otherwise. A session leaves the list before its close is answered, so another one's sheet may be open
 * by then: an answer only ever touches the sheet of its own session.
 */
export function createSessionCloser({ close, changed }: SessionCloserOptions) {
	let state = NOTHING_CLOSING;
	const set = (change: Partial<CloseState>): void => {
		state = { ...state, ...change };
		changed(state);
	};

	/** Closes a session, unless its close already runs, then says how it ended. */
	const run = async (id: string, ended: (problem: string | null) => Partial<CloseState>): Promise<void> => {
		if (state.closing.includes(id)) return;
		set({ closing: [...state.closing, id], sheetProblem: null, listProblem: null });
		const problem = await close(id).then(() => null, messageOf);
		set({ ...ended(problem), closing: state.closing.filter(other => other !== id) });
	};

	/** What the sheet's own close changes once answered: nothing when the sheet is another session's by then. */
	const sheetEnded = (id: string, problem: string | null): Partial<CloseState> => {
		if (state.askedId !== id) return {};
		return problem === null ? { askedId: null } : { sheetProblem: problem };
	};

	return {
		/** The x of a session: its sheet when it runs, and its close at once when it ended. */
		press(session: Closed): void {
			if (closesAtOnce(session)) void run(session.id, problem => problem === null ? {} : { listProblem: `${session.name} did not close: ${problem}` });
			else set({ askedId: session.id, sheetProblem: null });
		},
		/** Close session in the sheet. */
		confirm(): void {
			const id = state.askedId;
			if (id !== null) void run(id, problem => sheetEnded(id, problem));
		},
		/** Puts the sheet away, and says whether it did: not while its close runs. */
		cancel(): boolean {
			if (state.askedId !== null && state.closing.includes(state.askedId)) return false;
			set({ askedId: null });
			return true;
		},
	};
}

/**
 * `createSessionCloser` for the Sessions tab. `asking` is the session the sheet is about, from the list as it is now,
 * so the sheet goes when the session leaves it. The phone's back gesture closes the sheet, and is refused while it
 * closes.
 */
export function useCloseSession(engine: Pick<PhoneEngine, "closeTerminal">, sessions: readonly TerminalSession[]) {
	const latest = useRef(engine);
	latest.current = engine;
	const [state, setState] = useState<CloseState>(NOTHING_CLOSING);
	const [closer] = useState(() => createSessionCloser({ close: id => latest.current.closeTerminal(id), changed: setState }));
	const asking = sessions.find(session => session.id === state.askedId) ?? null;
	useBackCloses(asking !== null, closer.cancel);
	return { ...state, asking, press: closer.press, confirm: closer.confirm, cancel: closer.cancel };
}
