/** What a merge of outlines carries down with it. */

import type { Unit } from "./outline";

export interface Merge {
	/** One sentence for each place both sides touched. */
	rules: string[];
	/** The lists both sides changed, to say something when no rule does. */
	touched: string[];
	/** Whether the file is sentences, as Markdown is, and not code. */
	prose: boolean;
	/** Whether what is being merged stands in a function, where statements run one after the other. */
	body?: boolean;
	/** The key of a declaration a side made to hold a moved list: it may use what the other declares beside it. */
	made?: string;
}

/** Where a unit stands, for reasons and rules. */
export interface Place {
	label: string;
	line: number;
	/** The kind of entry it is, when it is one. */
	kind?: string;
}

/** How the units of two entries are put together; passed down so that the list merge need not import it. */
export type MergeUnits = (base: Unit, ours: Unit, theirs: Unit, place: Place, merge: Merge) => Unit;
