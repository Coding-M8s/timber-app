import { type Remembered, remember, restoreBy } from "../shared/keep-place";

/**
 * Where the person left off in a worktree's review (issue 1175), kept while
 * the app runs. The place is the part of the report at the top of the view,
 * named by its `data-place`, and how far it sat from the top edge, so it
 * holds when the text wraps again. The decisions are plain here;
 * components/use-review-place.ts measures and scrolls.
 */

/** The sections that fold out, and the reasons for a finding's points, by its slug (issue 1176). */
export type ReviewFold = "score" | "evidence" | "dismissed" | `points ${string}`;

/** A part of the report as it is drawn: its name, and where it is on the screen. */
export interface ReportPart {
	key: string;
	top: number;
	height: number;
}

/** The part held, how tall it was, and what its text wrapped by then: the panel's width and text size. */
export interface HeldPart {
	part: Remembered<string>;
	height: number;
	wrap: string;
}

/** One worktree's place, in the round of the branch's review it was left in. */
export interface ReviewPlace {
	branch: string;
	round: number;
	held: HeldPart;
	open: Set<ReviewFold>;
}

/** The place kept for this branch and round, or a new one at the top with every section closed: another round starts there. */
export function reviewPlaceIn(kept: ReviewPlace | undefined, branch: string, round: number): ReviewPlace {
	if (kept !== undefined && kept.branch === branch && kept.round === round) return kept;
	return { branch, round, held: { part: { kind: "top" }, height: 0, wrap: "" }, open: new Set() };
}

/** What to hold of the report as it is drawn now. `parts` are in reading order, and `edge` is the top of the view. */
export function holdPart(scrollTop: number, parts: readonly ReportPart[], edge: number, wrap: string): HeldPart {
	const first = parts.find(part => part.top + part.height > edge);
	return { part: remember(scrollTop, first === undefined ? null : { row: first.key, top: first.top }, edge), height: first?.height ?? 0, wrap };
}

/**
 * How many pixels to scroll by to put the held part back, or null for none.
 * A part the top edge cut through, wrapped again since, is put back at the
 * same share of its height, so the same words are at the top.
 */
export function shiftOfPart({ part, height, wrap }: HeldPart, scrollTop: number, now: ReportPart | null, edge: number, wrapNow: string): number | null {
	const cut = part.kind === "row" && part.offset < 0 && height > 0 && wrap !== wrapNow && now !== null;
	const place = cut ? { ...part, offset: part.offset * now.height / height } : part;
	return restoreBy(place, scrollTop, now?.top ?? null, edge);
}

/**
 * Whether the person scrolled since the panel was last at `known`. Not when
 * the browser itself moved the panel up to its new end because the report
 * got shorter: what is held then is still where the person was.
 */
export function personScrolled(known: number, scrollTop: number, end: number): boolean {
	return scrollTop !== known && !(scrollTop < known && scrollTop >= end - 1);
}
