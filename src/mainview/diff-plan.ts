import { type DiffSide, splitRows } from "../shared/diff-split";
import type { DiffLine, DiffLineKind } from "../shared/file-changes";
import type { DiffLayout } from "../shared/layout";
import type { ShownHunk, ShownSection } from "./diff-unchanged";
import { matchLines } from "./line-match";

/*
 * How an editable diff (issue 1213) lays out: the lines of the text being
 * edited, each with the line of the diff it is or came from, and what goes
 * between them, such as removed lines and closed unchanged lines. Worked
 * out afresh from the diff and the text after every change, so nothing has
 * to follow the edits. Pure, so it can be tested without a window.
 */

/** Which line of the file the diff was read with a line of the text is, or was edited from, by index; null for one typed since. */
export interface PairedLine {
	base: number | null;
	/** The line is that line still, unedited. */
	same: boolean;
}

/** Pair the lines of the text with those of the file. Between two lines both have, edited lines pair in order. */
export function pairLines(base: readonly string[], doc: readonly string[]): PairedLine[] {
	const matched = matchLines(base, doc);
	const paired: PairedLine[] = [];
	let from = 0;
	let nextBase = 0;
	const fill = (to: number, baseEnd: number) => {
		for (let at = from; at < to; at++) paired.push(nextBase < baseEnd ? { base: nextBase++, same: false } : { base: null, same: false });
	};
	matched.forEach((line, at) => {
		if (line === null) return;
		fill(at, line);
		paired.push({ base: line, same: true });
		from = at + 1;
		nextBase = line + 1;
	});
	fill(doc.length, base.length);
	return paired;
}

/** A line of the diff, by its place: its section, hunk, and index in the hunk. */
export interface PlanPlace {
	section: number;
	hunk: number;
	index: number;
}

/** A line of the text, as the diff draws it. */
export interface PlanLine {
	section: number;
	hunk: number;
	/** The line of the diff it is or was edited from; null for one typed since the last save. */
	index: number | null;
	kind: DiffLineKind;
	oldLine: number | null;
	/** Still the diff's line, unedited, so it takes a note. */
	same: boolean;
	/** In Split, the line of the diff beside it on the left. */
	left: number | null;
	/** The empty line after the file's last line break. */
	tail: boolean;
}

/** What goes between two lines of the text. */
export type PlanItem =
	| { kind: "section-header"; lines: readonly string[] }
	| { kind: "hunk-header"; text: string }
	/** Rows with no line of the text: removed lines, and Git's notes. `new` is only ever a note's. */
	| { kind: "row"; section: number; hunk: number; old: number | null; new: number | null }
	/** Something drawn by the window under a line, by its key: a note, or the field of one. */
	| { kind: "host"; key: string };

/** Unchanged lines not shown: the text's lines `from` to `to`, by index. */
export interface ClosedLines {
	from: number;
	to: number;
	count: number;
	/** The gap, by its first new line (`UnchangedGap.from`). */
	gap: number;
}

export interface DiffPlan {
	/** By line of the text; null for one in `closed`. */
	lines: readonly (PlanLine | null)[];
	/** What goes before a line of the text, by its index; the text's line count is the place after the last. */
	before: ReadonlyMap<number, readonly PlanItem[]>;
	closed: readonly ClosedLines[];
	/** Gaps that cannot stay closed, since a line in them was edited, by their first new line. */
	forced: readonly number[];
}

export interface PlanInput {
	/** The diff as shown (`shownSections`), or none when the text on disk is not known to be its new side. */
	sections: readonly ShownSection[];
	/** The file the diff was read with, split at its line breaks, so an ending one leaves an empty last line. */
	base: readonly string[];
	layout: DiffLayout;
	/** The keys of what the window draws under a line of the diff. */
	hostsAt(place: PlanPlace): readonly string[];
}

const NO_HOSTS: readonly string[] = [];
export const noHosts = () => NO_HOSTS;

/** The rows of a hunk in the order drawn: with one line each in Unified, on its own side. */
function hunkRows(lines: readonly DiffLine[], layout: DiffLayout): { old: number | null; new: number | null }[] {
	if (layout === "split") return splitRows(lines);
	return lines.map((line, index) => line.newLine === null ? { old: index, new: null } : { old: null, new: index });
}

/** The plan as it is put together, from the first line of the text to the last. */
class PlanDraft {
	readonly lines: (PlanLine | null)[] = [];
	readonly before = new Map<number, PlanItem[]>();
	readonly closed: ClosedLines[] = [];
	readonly forced: number[] = [];
	private pending: PlanItem[] = [];
	/** Where each line of the file is in the text. */
	private readonly at = new Map<number, number>();

	constructor(private readonly input: PlanInput, private readonly paired: readonly PairedLine[]) {
		paired.forEach(({ base }, index) => {
			if (base !== null) this.at.set(base, index);
		});
	}

	put(item: PlanItem): void {
		this.pending.push(item);
	}

	private flush(): void {
		if (this.pending.length === 0) return;
		this.before.set(this.lines.length, this.pending);
		this.pending = [];
	}

	/** The lines typed since, up to `to`: after the line above them, before what waits to go under it. */
	private typedUpTo(to: number, section: number, hunk: number): void {
		if (this.lines.length === 0 && to > 0) this.flush();
		while (this.lines.length < to) {
			this.lines.push({ section, hunk, index: null, kind: "added", oldLine: null, same: false, left: null, tail: false });
		}
	}

	private hosts(place: { section: number; hunk: number }, indexes: readonly (number | null)[]): void {
		for (const index of new Set(indexes)) {
			if (index !== null) for (const key of this.input.hostsAt({ ...place, index })) this.put({ kind: "host", key });
		}
	}

	/** One row of a hunk: a line of the text, or lines only the diff has. */
	row(section: number, hunk: number, lines: readonly DiffLine[], row: { old: number | null; new: number | null }): void {
		const line = row.new === null ? null : lines[row.new]!;
		const at = line === null || line.newLine === null ? undefined : this.at.get(line.newLine - 1);
		if (at === undefined || line === null) {
			const noted = line !== null && line.newLine === null ? row.new : null;
			if (row.old !== null || noted !== null) this.put({ kind: "row", section, hunk, old: row.old, new: noted });
		} else {
			this.typedUpTo(at, section, hunk);
			this.flush();
			this.lines.push({ section, hunk, index: row.new, kind: line.kind, oldLine: line.oldLine, same: this.paired[at]!.same, left: row.old, tail: false });
		}
		this.hosts({ section, hunk }, [row.old, row.new]);
	}

	/** Unchanged lines not shown. They stay so only while the text has every one of them, unedited. */
	gap(section: number, hunk: number, gap: { from: number; count: number }): void {
		const from = this.at.get(gap.from - 1);
		const whole = from !== undefined && Array.from({ length: gap.count }, (_, line) => this.paired[from + line]).every((line, index) => line?.same === true && line.base === gap.from - 1 + index);
		if (whole) {
			this.typedUpTo(from, section, Math.max(0, hunk - 1));
			this.flush();
			for (let line = 0; line < gap.count; line++) this.lines.push(null);
			this.closed.push({ from, to: from + gap.count - 1, count: gap.count, gap: gap.from });
			return;
		}
		this.forced.push(gap.from);
		for (let line = 0; line < gap.count; line++) {
			const at = this.at.get(gap.from - 1 + line);
			if (at === undefined) continue;
			this.typedUpTo(at, section, hunk);
			this.flush();
			this.lines.push({ section, hunk, index: null, kind: "context", oldLine: null, same: false, left: null, tail: false });
		}
	}

	/** The rest of the text: lines typed at its end, and the empty line after the last line break. */
	end(section: number, hunk: number): DiffPlan {
		const last = this.input.base.length - 1;
		const tail = this.input.base[last] === "" ? this.at.get(last) : undefined;
		const count = this.paired.length;
		if (tail !== undefined && this.paired[tail]!.same && tail === count - 1) {
			this.typedUpTo(tail, section, hunk);
			const closed = this.closed.at(-1);
			if (closed?.to === tail - 1 && this.pending.length === 0) {
				closed.to = tail;
				this.lines.push(null);
			} else {
				this.flush();
				this.lines.push({ section, hunk, index: null, kind: "context", oldLine: null, same: false, left: null, tail: true });
			}
		}
		this.typedUpTo(count, section, hunk);
		this.flush();
		return { lines: this.lines, before: this.before, closed: this.closed, forced: this.forced };
	}
}

function planHunk(draft: PlanDraft, section: number, hunk: number, shown: ShownHunk, layout: DiffLayout): void {
	const gap = shown.unchanged;
	if (gap !== null && !gap.shown) return draft.gap(section, hunk, gap);
	if (shown.header !== "") draft.put({ kind: "hunk-header", text: shown.header });
	for (const row of hunkRows(shown.lines, layout)) draft.row(section, hunk, shown.lines, row);
}

/** Lay out the text `doc`, by its lines, as the diff it was edited in. */
export function planDiff(input: PlanInput, doc: readonly string[]): DiffPlan {
	const { sections, layout, base } = input;
	const paired = pairLines(base, doc);
	const [section] = sections;
	if (section === undefined || section.hunks.length === 0) {
		// Nothing to compare with: every line as it is.
		return { lines: doc.map((_, at) => ({ section: 0, hunk: 0, index: null, kind: "context", oldLine: null, same: false, left: null, tail: at === doc.length - 1 && doc[at] === "" && at > 0 })), before: new Map(), closed: [], forced: [] };
	}
	const draft = new PlanDraft(input, paired);
	if (section.header.length > 0) draft.put({ kind: "section-header", lines: section.header });
	section.hunks.forEach((hunk, index) => planHunk(draft, 0, index, hunk, layout));
	return draft.end(0, section.hunks.length - 1);
}

/** The lines of the diff as they are with the edits, for its search, and which line of the text each is. */
export interface LiveDiff {
	sections: readonly ShownSection[];
	/** The line of the text a line of `sections` is, by `liveKey`. */
	docLine: ReadonlyMap<string, number>;
	/** The line of the diff only the diff has, or the left cell of a line, by its `lineKey`: its index in `sections`. */
	liveIndex: ReadonlyMap<string, number>;
}

/** Names a line of a hunk. */
export const lineKey = (section: number, hunk: number, index: number) => `${section}-${hunk}-${index}`;

/** The line of the text that a line of the diff is, is beside, or is drawn above. */
export function lineBeside(plan: DiffPlan, { section, hunk, index }: PlanPlace): number {
	const here = (item: { section: number; hunk: number }) => item.section === section && item.hunk === hunk;
	const rowOf = (item: PlanItem) => item.kind === "row" && here(item) && [item.old, item.new].includes(index);
	for (const [line, items] of plan.before) if (items.some(rowOf)) return line;
	return Math.max(0, plan.lines.findIndex(line => line !== null && here(line) && [line.index, line.left].includes(index)));
}

/** Gathers the lines of `LiveDiff`, hunk by hunk. */
class LiveDraft {
	readonly hunks = new Map<string, DiffLine[]>();
	readonly docLine = new Map<string, number>();
	readonly liveIndex = new Map<string, number>();
	constructor(readonly sections: readonly ShownSection[]) {}

	/** Add a line to a hunk, and answer its index there. */
	push(section: number, hunk: number, line: DiffLine): number {
		const key = `${section}-${hunk}`;
		const lines = this.hunks.get(key) ?? [];
		this.hunks.set(key, lines);
		return lines.push(line) - 1;
	}

	/** Add a line only the diff has; with `removed`, a kept line whose right side was edited. */
	fromDiff(section: number, hunk: number, index: number, removed = false): void {
		const line = this.sections[section]!.hunks[hunk]!.lines[index]!;
		const live = this.push(section, hunk, removed ? { ...line, kind: "removed", newLine: null } : line);
		this.liveIndex.set(lineKey(section, hunk, index), live);
	}

	/** Add the rows drawn above a line of the text. */
	rows(items: readonly PlanItem[]): void {
		for (const item of items) {
			if (item.kind !== "row") continue;
			for (const index of new Set([item.old, item.new])) if (index !== null) this.fromDiff(item.section, item.hunk, index);
		}
	}

	/** Add line `at` of the text, after its left side when that is another line now. */
	text(line: PlanLine, at: number, text: string, split: boolean): void {
		const { section, hunk, left } = line;
		const edited = split && left !== null && (line.kind !== "context" || !line.same);
		if (edited) this.fromDiff(section, hunk, left, true);
		const live = this.push(section, hunk, { kind: edited ? "added" : line.kind, text, oldLine: line.oldLine, newLine: at + 1 });
		this.docLine.set(lineKey(section, hunk, live), at);
		if (!edited && left !== null) this.liveIndex.set(lineKey(section, hunk, left), live);
	}
}

/** The diff's sections with the text as it is now in place of its new side. */
export function liveDiff({ sections, layout }: Pick<PlanInput, "sections" | "layout">, plan: DiffPlan, doc: readonly string[]): LiveDiff {
	const draft = new LiveDraft(sections);
	for (let at = 0; at <= plan.lines.length; at++) {
		// In Split the runs of a hunk pair by order, so the left lines of a run come before its right ones.
		draft.rows(plan.before.get(at) ?? []);
		const line = plan.lines[at];
		if (line && !line.tail) draft.text(line, at, doc[at]!, layout === "split");
	}
	return {
		sections: sections.map((section, s) => ({ ...section, hunks: section.hunks.map((hunk, h) => ({ ...hunk, lines: draft.hunks.get(`${s}-${h}`) ?? [] })) })),
		docLine: draft.docLine,
		liveIndex: draft.liveIndex,
	};
}

/** Where a match of the search is: in a line of the text, or in a line only the diff has, on its side. */
export type FoundPlace = { kind: "text"; line: number; from: number } | { kind: "diff"; key: string; from: number };

/** Where a match found in `live.sections` is drawn. */
export function foundPlace(live: LiveDiff, match: { section: number; hunk: number; line: number; side: DiffSide | null; from: number }): FoundPlace | null {
	const key = lineKey(match.section, match.hunk, match.line);
	const line = live.docLine.get(key);
	if (line !== undefined && match.side !== "old") return { kind: "text", line, from: match.from };
	for (const [diffKey, index] of live.liveIndex) {
		if (index === match.line && diffKey.startsWith(`${match.section}-${match.hunk}-`)) return { kind: "diff", key: diffKey, from: match.from };
	}
	return null;
}
