/**
 * How large the Review tab's text is drawn (issue 663), where 1 is the tab's
 * usual size. It scales only the Review tab, on top of the interface zoom
 * (./zoom.ts), which the window applies to everything. Everything here is pure.
 */
import { choicesWith } from "./zoom";

export const DEFAULT_REVIEW_TEXT_SIZE = 1;
const MIN_REVIEW_TEXT_SIZE = 0.8;
const MAX_REVIEW_TEXT_SIZE = 1.5;

/** The sizes Settings offers. */
export const REVIEW_TEXT_SIZES: readonly number[] = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

/** A size from outside, to two decimals, or undefined when it is not a number within the limits. */
export function readReviewTextSize(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
	const size = Math.round(value * 100) / 100;
	return size >= MIN_REVIEW_TEXT_SIZE && size <= MAX_REVIEW_TEXT_SIZE ? size : undefined;
}

/** The sizes to offer, in order. A saved size that is not one of them, as after editing the file by hand, is offered too. */
export function reviewTextSizeChoices(saved: number): number[] {
	return choicesWith(REVIEW_TEXT_SIZES, saved);
}
