// Whether a case's "theirs" is a file somebody could have written (issue 1537). Pure: only the case is looked at.
import { isScript, parses } from "./compare-js";

export interface Versions {
	path: string;
	base: string | null;
	ours: string | null;
	theirs: string | null;
	landed: string | null;
}

/** Why no merge can be judged by these files, or null. A version that is not there says nothing. */
export function unreadable(files: readonly Versions[]): string | null {
	const broken = files.some(({ path, base, ours, theirs, landed }) =>
		isScript(path) && theirs !== null && !parses(theirs, path) && [base, ours, landed].every(text => text === null || parses(text, path)));
	return broken ? "theirs does not parse, though the other versions do" : null;
}
