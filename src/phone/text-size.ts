/**
 * The Terminal screen's text size (issue 811), as plain decisions so they are tested without a window. The phone
 * keeps one choice for every terminal: a size in whole pixels from 8 to 24, or "fit", which picks the biggest size
 * at which every column shows with nothing to scroll sideways, and may go below 8. A pinch, with the
 * phone's switch for it on, makes such a whole size too (issue 954, see ./pinch.ts).
 */

export const MIN_SIZE = 8;
export const MAX_SIZE = 24;
/** Today's size, and the one the columns a sideways phone lends are worked out at, whatever size is shown. */
export const DEFAULT_SIZE = 12;
export const STANDARD_SIZE = DEFAULT_SIZE;
/** The least a fit may pick: xterm cannot draw a smaller font. */
const FIT_FLOOR = 1;

export type TextSizeChoice = { kind: "size"; px: number } | { kind: "fit" };

export const DEFAULT_CHOICE: TextSizeChoice = { kind: "size", px: DEFAULT_SIZE };

/** The saved choice: "fit" or a whole number from 8 to 24. Anything else, or nothing, is the default. */
export function readTextSize(raw: string | null): TextSizeChoice {
	if (raw === "fit") return { kind: "fit" };
	if (raw === null || !/^\d{1,2}$/.test(raw)) return DEFAULT_CHOICE;
	const px = Number(raw);
	return px >= MIN_SIZE && px <= MAX_SIZE ? { kind: "size", px } : DEFAULT_CHOICE;
}

export const serializeTextSize = (choice: TextSizeChoice): string => choice.kind === "fit" ? "fit" : String(choice.px);

/** The next whole size above `shown`, which may be a fit size with decimals or under 8. */
export const biggerSize = (shown: number): number => shown < MIN_SIZE ? MIN_SIZE : Math.min(MAX_SIZE, Math.floor(shown) + 1);

/** The next whole size below `shown`, never under 8. */
export const smallerSize = (shown: number): number => Math.max(MIN_SIZE, Math.ceil(shown) - 1);

export const canBigger = (shown: number): boolean => shown < MAX_SIZE;
export const canSmaller = (shown: number): boolean => shown > MIN_SIZE;

/**
 * The size at which the screen is as wide as the room: from the screen's width measured at `size`. Cut down to one
 * decimal, never up, and at most 24. Null while anything is not measured. The caller measures again after setting it,
 * since xterm rounds what it draws, and calls this again from the fresh measurement.
 */
export function fitSize({ available, screenWidth, size }: { available: number; screenWidth: number; size: number }): number | null {
	if (!(available > 0) || !(screenWidth > 0) || !(size > 0)) return null;
	const tenths = Math.floor((size * available / screenWidth) * 10 + 1e-9) / 10;
	return Math.min(MAX_SIZE, Math.max(FIT_FLOOR, tenths));
}

/** One step of a tenth of a pixel down, without the float dust. */
export const stepDown = (size: number): number => Math.round((size - 0.1) * 10) / 10;

/**
 * The size a fit sets next, or null when it is done: the size that fits, or one step down when the maths says the
 * size now fits and the page still scrolls sideways.
 */
export function nextFit({ overflows, ...measured }: { available: number; screenWidth: number; size: number; overflows: boolean }): number | null {
	const fits = fitSize(measured);
	if (fits === null) return null;
	const next = overflows && fits >= measured.size ? stepDown(measured.size) : fits;
	return next === measured.size ? null : next;
}

/** The size as the row says it: "12px", a fit size to one decimal. */
export const shownSizeText = (size: number): string => `${Math.round(size * 10) / 10}px`;
