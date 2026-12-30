import { Annotation, EditorState, type Extension, Prec, type Range, StateEffect, StateField, type Text, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { DiffSide } from "../../shared/diff-split";
import type { DiffLine } from "../../shared/file-changes";
import { type ClosedLines, type DiffPlan, type FoundPlace, type PlanInput, type PlanItem, type PlanPlace, planDiff } from "../diff-plan";
import { lineMatches } from "../diff-search";
import { withinScope } from "../text-editor-search";
import { describeUnchangedLines } from "../diff-unchanged";
import { type LineMarks, lineTone } from "./DiffNoting";
import type { DiffMarks } from "./DiffText";
import type { TabStop } from "./diff-view-parts";
import { GapWidget, HeaderWidget, type HostPlaces, HostWidget, leadOf, rowsOf } from "./diff-editor-rows";
import { fromDisk } from "./text-editor-core";

/*
 * A diff drawn around the text it is edited in (./DiffEditor.tsx): the plan
 * of the lines (../diff-plan.ts) kept with the editor's state, what it
 * draws, and unchanged lines that are not shown staying as they are.
 */

/** What the window gives the editor to draw, apart from the text. */
export interface DiffEditorModel {
	input: PlanInput;
	marks: DiffMarks;
	/** The first new line of each run that a commit would leave out. */
	notStaged: ReadonlySet<number>;
	/** How notes mark a line of the diff. */
	toneOf(place: PlanPlace, line: DiffLine, side: DiffSide | null): Omit<LineMarks, "notable">;
	tabStop: TabStop | null;
	/** What the diff's search marks, with its switches, and the part Find in selection keeps to. */
	find: { query: string; caseSensitive: boolean; wholeWord?: boolean; regex?: boolean; scope?: { from: number; to: number } | null } | null;
	/** Where the match stepped to is. */
	current: FoundPlace | null;
}

export const showModel = StateEffect.define<DiffEditorModel>();

interface Drawn {
	model: DiffEditorModel;
	plan: DiffPlan;
	blocks: DecorationSet;
	hidden: DecorationSet;
}

const docLines = (doc: Text) => doc.toJSON();

/** The text's range of closed lines. */
const closedRange = (doc: Text, { from, to }: ClosedLines) => ({ from: doc.line(from + 1).from, to: doc.line(to + 1).to });

/** The widgets of what goes before a line, neighbouring rows as one. */
function widgetsOf(model: DiffEditorModel, items: readonly PlanItem[], places: HostPlaces) {
	const widgets = [];
	for (let at = 0; at < items.length; at++) {
		const item = items[at]!;
		if (item.kind === "hunk-header") widgets.push(new HeaderWidget("diff-hunk-header", [item.text]));
		else if (item.kind === "section-header") widgets.push(new HeaderWidget("diff-header", item.lines));
		else if (item.kind === "host") widgets.push(new HostWidget(item.key, places));
		else {
			const rows = [item];
			for (let next = items[at + 1]; next?.kind === "row"; next = items[++at + 1]) rows.push(next);
			widgets.push(rowsOf(model, rows));
		}
	}
	return widgets;
}

function draw(model: DiffEditorModel, doc: Text, places: HostPlaces, plan = planDiff(model.input, docLines(doc))): Drawn {
	const blocks: Range<Decoration>[] = [];
	for (const [line, items] of plan.before) {
		const after = line >= doc.lines;
		const at = after ? doc.length : doc.line(line + 1).from;
		for (const widget of widgetsOf(model, items, places)) blocks.push(Decoration.widget({ widget, block: true, side: after ? 1 : -1 }).range(at));
	}
	const hidden = plan.closed.map(gap => {
		const { from, to } = closedRange(doc, gap);
		const widget = new GapWidget(gap.gap, describeUnchangedLines(gap.count));
		// A lone empty line has nothing to replace, and is drawn over all the same.
		return Decoration.replace({ widget, block: true }).range(from, to);
	});
	return { model, plan, blocks: Decoration.set([...blocks, ...hidden], true), hidden: Decoration.set(hidden) };
}

/** Before the window gave the editor anything to draw. */
const NO_MODEL: DiffEditorModel = {
	input: { sections: [], base: [], layout: "unified", hostsAt: () => [] },
	marks: { colors: null, words: [] },
	notStaged: new Set(),
	toneOf: () => ({ noting: false, dragAnchor: false, shown: false }),
	tabStop: null,
	find: null,
	current: null,
};

/** The classes of a line of the text: its kind, how notes mark it, and "not staged" at the first line of a run. */
function lineClass({ model, plan }: Drawn, at: number): string {
	const line = plan.lines[at]!;
	const split = model.input.layout === "split";
	const own = line.index === null || !line.same ? null : model.input.sections[line.section]!.hunks[line.hunk]!.lines[line.index]!;
	const marks = own === null ? { noting: false, dragAnchor: false, shown: false } : model.toneOf({ ...line, index: line.index! }, own, split ? "new" : null);
	const unstaged = own !== null && own.newLine !== null && model.notStaged.has(own.newLine);
	return `${lineTone(line, { ...marks, notable: own !== null })}${unstaged ? " not-staged" : ""}`;
}

/** The marks in a line's text: the words that changed, and the search's matches. */
function textMarks({ model, plan }: Drawn, at: number, from: number, text: string): Range<Decoration>[] {
	const line = plan.lines[at]!;
	const marks: Range<Decoration>[] = [];
	const word = line.same && line.index !== null ? model.marks.words[line.section]?.[line.hunk]?.[line.index] ?? null : null;
	if (word !== null) marks.push(Decoration.mark({ class: "diff-word" }).range(from + word.from, from + word.to));
	const { find, current } = model;
	for (const match of find === null ? [] : lineMatches(text, find.query, find.caseSensitive, find).filter(range => withinScope(find.scope, from + range.from, from + range.to))) {
		const here = current?.kind === "text" && current.line === at && current.from === match.from;
		marks.push(Decoration.mark({ tagName: "mark", class: here ? "diff-match current" : "diff-match" }).range(from + match.from, from + match.to));
	}
	return marks;
}

/** Lines `first` to `last` of the text, each with its numbers and its background, and apart from them the marks in its text. */
export function drawnLines(value: Drawn, doc: Text, first: number, last: number): { lines: DecorationSet; marks: DecorationSet } {
	const lines: Range<Decoration>[] = [];
	const marks: Range<Decoration>[] = [];
	for (let number = first; number <= last; number++) {
		const planned = value.plan.lines[number - 1];
		if (planned == null) continue;
		const { from, text } = doc.line(number);
		const attributes: Record<string, string> = { class: lineClass(value, number - 1) };
		if (value.model.input.layout === "split") attributes["data-side"] = "new";
		lines.push(Decoration.line({ attributes }).range(from), Decoration.widget({ widget: leadOf(value.model, planned, number - 1), side: -1 }).range(from));
		marks.push(...textMarks(value, number - 1, from, text));
	}
	return { lines: Decoration.set(lines, true), marks: Decoration.set(marks, true) };
}

/** Marks an edit asked of the whole file, such as Replace all: it goes through though it reaches lines not shown, which then show as edited ones do. */
export const wholeFile = Annotation.define<boolean>();

/** What draws the diff around the text, and keeps the lines not shown as they are. */
export interface DiffDrawing {
	extension: Extension;
	drawn: StateField<Drawn>;
}

export function diffDrawing({ places, onOpen }: {
	places: HostPlaces;
	/** An edit reached unchanged lines not shown, by their gaps' first lines: they are to show. */
	onOpen: (gaps: readonly number[]) => void;
}): DiffDrawing {
	const drawn = StateField.define<Drawn>({
		create: state => draw(NO_MODEL, state.doc, places),
		update(value, transaction) {
			const model = transaction.effects.reduce((model, effect) => (effect.is(showModel) ? effect.value : model), value.model);
			if (model === value.model && !transaction.docChanged) return value;
			const samePlan = model.input === value.model.input && !transaction.docChanged;
			return draw(model, transaction.newDoc, places, samePlan ? value.plan : undefined);
		},
		provide: field => [
			EditorView.decorations.from(field, value => value.blocks),
			EditorView.atomicRanges.of(view => view.state.field(field).hidden),
		],
	});

	const visibleLines = (view: EditorView) => {
		const { doc } = view.state;
		return drawnLines(view.state.field(drawn), doc, doc.lineAt(view.viewport.from).number, doc.lineAt(view.viewport.to).number);
	};
	const visible = ViewPlugin.fromClass(class {
		drawn: ReturnType<typeof visibleLines>;
		constructor(view: EditorView) {
			this.drawn = visibleLines(view);
		}
		update(update: ViewUpdate) {
			if (update.docChanged || update.viewportChanged || update.startState.field(drawn) !== update.state.field(drawn)) this.drawn = visibleLines(update.view);
		}
	}, {
		provide: plugin => [
			Prec.highest(EditorView.decorations.of(view => view.plugin(plugin)?.drawn.lines ?? Decoration.none)),
			// The lowest go around the rest, so a mark holds its code's colors in one piece.
			Prec.lowest(EditorView.decorations.of(view => view.plugin(plugin)?.drawn.marks ?? Decoration.none)),
		],
	});

	// An edit that reaches lines not shown changes nothing: they show instead.
	const guard = EditorState.transactionFilter.of(transaction => {
		if (!transaction.docChanged || transaction.annotation(fromDisk) || transaction.annotation(wholeFile)) return transaction;
		const reached = reachedGaps(transaction, transaction.startState.field(drawn).plan.closed);
		if (reached.length === 0) return transaction;
		queueMicrotask(() => onOpen(reached));
		return [];
	});

	return { drawn, extension: [drawn, visible, guard] };
}

/** The gaps an edit changes or touches. */
function reachedGaps(transaction: Transaction, closed: readonly ClosedLines[]): number[] {
	const { doc } = transaction.startState;
	const reached: number[] = [];
	transaction.changes.iterChangedRanges((from, to) => {
		for (const gap of closed) {
			const range = closedRange(doc, gap);
			if (from <= range.to && to >= range.from) reached.push(gap.gap);
		}
	});
	return reached;
}

/** The gaps to show once a new model is drawn: those the plan could not close, and what showed `before`. */
export function gapsAfter(before: Pick<Drawn, "model" | "plan">, now: Pick<Drawn, "model" | "plan">, { reloaded, caret }: {
	/** The text was read again from disk just now, which folds as a diff opened does; an edit saved here leaves what showed. */
	reloaded: boolean;
	caret: number | null;
}): number[] {
	const fresh = reloaded || before.model === NO_MODEL || before.model.input.sections === now.model.input.sections;
	return [...now.plan.forced, ...gapsToShow(fresh ? now.plan.closed : before.plan.closed, now.plan.closed, caret)];
}

/**
 * The gaps to show once the diff was read again: those whose lines all
 * showed before, so what a person had in front of them does not fold away,
 * and the one with the caret in it.
 */
function gapsToShow(before: readonly ClosedLines[], after: readonly ClosedLines[], caretLine: number | null): number[] {
	return after.filter(gap => (caretLine !== null && caretLine >= gap.from && caretLine <= gap.to) || !before.some(old => old.from <= gap.to && old.to >= gap.from)).map(gap => gap.gap);
}
