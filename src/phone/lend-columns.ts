import { MIN_FIT_COLUMNS, type PhoneFit } from "../shared/phone/methods";

/**
 * When a Terminal screen asks the desktop for columns (issues 862 and 1161), as plain decisions so they are tested
 * without a page. The listening is in ./use-lend-columns.ts.
 */

export interface LenderParts {
	/** The session has this phone's own width (issue 1161). Else it is only lent more columns, sideways. */
	fits: boolean;
	/** The columns that fit now, given what was asked for last. Null before a cell is measured. */
	columns(asked: number | null): number | null;
	/** Whether the page is out of sight. */
	hidden(): boolean;
	/** Answers whether the desktop got it. */
	give(cols: number | null, fit?: PhoneFit): Promise<boolean>;
	/** The person uses the session on the desktop, until they take the width here again. It outlives a lender: a reconnect makes a new one. */
	taken: { get(): boolean; set(taken: boolean): void };
	/** A person's act asks for the width next: they opened the session, came back to the page, or tapped the button. A reconnect is none. It outlives a lender too. */
	act: { current: boolean };
}

export interface Lender {
	/** Ask for what fits, if that is news. Never once the desktop has its width back. */
	ask(): void;
	/** A person's act: ask also when the desktop had its width back. */
	take(): void;
	giveBack(): void;
	/** The desktop has its width back. */
	lost(): void;
}

export function createLender({ fits, columns, hidden, give, taken, act }: LenderParts): Lender {
	let lent: number | null = null;
	const ask = () => {
		if (hidden() || taken.get()) return;
		const cols = columns(lent);
		if (cols === null || cols === lent) return;
		const fit = act.current ? "take" : "keep";
		lent = cols;
		// The act is spent once the desktop heard of it. An iPhone that was locked asks on a connection that is gone, and again on the next.
		void (fits ? give(cols, fit) : give(cols)).then(heard => {
			if (heard && fit === "take") act.current = false;
		});
	};
	return {
		ask,
		take() {
			taken.set(false);
			act.current = true;
			ask();
		},
		giveBack() {
			if (lent === null) return;
			lent = null;
			void give(null);
		},
		lost() {
			lent = null;
			taken.set(true);
		},
	};
}

/**
 * The columns to have a session at, from those that fit by the cell as drawn now. xterm rounds the width of what it
 * draws, so the measure moves by one with the columns themselves: what was asked for stays while it shows whole and is no more
 * than one off, or the two could take turns.
 */
export function steadyColumns({ measured, asked, shown, overflows }: { measured: number; asked: number | null; shown: number; overflows: boolean }): number {
	const cols = Math.max(MIN_FIT_COLUMNS, measured);
	return asked !== null && shown === asked && !overflows && Math.abs(cols - asked) <= 1 ? asked : cols;
}
