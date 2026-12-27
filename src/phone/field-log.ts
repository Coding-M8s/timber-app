/**
 * The last changes to the hidden field a phone's keyboard types into, for a problem report (issue 1359, see
 * docs/phone.md): what kind each was, how long the field was before and after, and what was selected. Lengths and
 * positions only: never the field's text, nor an event's. Kept apart from the last minute (./report-log.ts), with no
 * age limit, so that typing pushes no turn out of it, and going to Settings to report loses nothing. Pure.
 */

export const MAX_FIELD_ENTRIES = 100;

/** The field as the log reads it. */
export interface LoggedField {
	value: { length: number };
	selectionStart: number;
	selectionEnd: number;
}

export interface FieldEntry {
	at: number;
	/** When the last of its repeats came. */
	until: number;
	count: number;
	/** The browser's `inputType`, or what else happened. */
	what: string;
	/** The field's length before the change, where the browser said it was coming. */
	from: number | null;
	length: number;
	/** What was selected before the change, or is selected now. Null for a caret at the end, and where it is not known. */
	selected: [number, number] | null;
	composing: boolean;
}

export interface FieldLog {
	/** A change is coming. */
	before(field: LoggedField): void;
	changed(field: LoggedField, what: string, composing: boolean): void;
	/** A composition started or ended. */
	composed(field: LoggedField, what: string, composing: boolean): void;
	/** The caret or the selection moved. Only one that is not a caret at the end is kept. */
	moved(field: LoggedField, composing: boolean): void;
	/** Oldest first. */
	entries(): FieldEntry[];
}

type Change = Omit<FieldEntry, "at" | "until" | "count">;

function selectionOf({ value, selectionStart, selectionEnd }: LoggedField): [number, number] | null {
	return selectionStart === value.length && selectionEnd === value.length ? null : [selectionStart, selectionEnd];
}

const MOVED = "selection moved";

const isCaret = ({ selected }: Change): boolean => selected !== null && selected[0] === selected[1];

/** A letter typed or deleted at the end. Anything larger keeps a line of its own: its lengths are what tells. */
const isStep = ({ from, length, selected }: Change): boolean => from !== null && selected === null && Math.abs(length - from) === 1;

/** Whether `next` only goes on with `last`, as held Backspace and plain typing do. */
function goesOn(last: FieldEntry, next: Change, lastStep: number): boolean {
	const same = last.what === next.what && last.composing === next.composing && last.length === next.from;
	return same && isStep(next) && last.selected === null && next.length - next.from! === lastStep;
}

export function createFieldLog(now: () => number): FieldLog {
	const held: FieldEntry[] = [];
	let coming: { from: number; selected: [number, number] | null } | null = null;
	/** How the last entry's last change moved the length, when it was one letter, else 0. */
	let step = 0;

	function add(change: Change): void {
		const at = now();
		const last = held.at(-1);
		if (last !== undefined && goesOn(last, change, step)) {
			Object.assign(last, { until: at, count: last.count + 1, length: change.length });
			return;
		}
		step = isStep(change) ? change.length - change.from! : 0;
		held.push({ ...change, at, until: at, count: 1 });
		if (held.length > MAX_FIELD_ENTRIES) held.shift();
	}

	return {
		before(field) {
			coming = { from: field.value.length, selected: selectionOf(field) };
		},
		changed(field, what, composing) {
			add({ what, from: coming?.from ?? null, length: field.value.length, selected: coming?.selected ?? null, composing });
			coming = null;
		},
		composed(field, what, composing) {
			add({ what, from: null, length: field.value.length, selected: selectionOf(field), composing });
		},
		moved(field, composing) {
			const selected = selectionOf(field);
			if (selected === null) return;
			const change = { what: MOVED, from: null, length: field.value.length, selected, composing };
			const last = held.at(-1);
			// A caret dragged along, as by the space bar, is one line. Each selection has its own.
			if (last?.what === MOVED && isCaret(last) && isCaret(change)) Object.assign(last, { until: now(), count: last.count + 1, selected, length: change.length });
			else add(change);
		},
		entries: () => held.map(entry => ({ ...entry })),
	};
}
