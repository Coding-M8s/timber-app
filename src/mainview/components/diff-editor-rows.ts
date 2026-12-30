import { type EditorView, WidgetType } from "@codemirror/view";
import type { DiffSide } from "../../shared/diff-split";
import type { DiffLine, DiffLineKind } from "../../shared/file-changes";
import { type LineSegment, lineSegments } from "../diff-highlight";
import type { PlanItem, PlanLine } from "../diff-plan";
import { lineKey } from "../diff-plan";
import { lineMatches } from "../diff-search";
import { notableLine } from "../../shared/review";
import { lineTarget, lineTone, lineWords } from "./DiffNoting";
import { markerOf } from "./DiffText";
import type { DiffEditorModel } from "./diff-editor-state";

/*
 * What a diff's text editor (./DiffEditor.tsx) draws around its lines: the
 * numbers and marker before each, the old line on the left in Split, and
 * the rows between lines, such as removed ones. Plain elements with the
 * classes ./DiffView.tsx gives its own, so both look alike. Clicks on them
 * are heard by the editor's host, by their `data-line`.
 */

/** One drawn piece: its element's classes, which change alone as notes mark it, and its content, by `key`. */
interface Piece {
	className: string;
	side: DiffSide | null;
	key: string;
	fill(element: HTMLElement): void;
}

function span(className: string, text: string): HTMLElement {
	const element = document.createElement("span");
	element.className = className;
	element.textContent = text;
	return element;
}

const NOTE_TITLES = {
	unified: "Add a note. Drag the + over more lines of this hunk, or Shift+click one, for a range.",
	split: "Add a note. Drag the + over more lines of this side of the hunk, or Shift+click one, for a range.",
};

/** The numbers of a line: a button that starts a note when `target` names the line, as in ./DiffView.tsx. */
interface Numbers {
	values: readonly (number | null)[];
	target: { name: string; label: string; side: DiffSide | null; tabStop: boolean } | null;
}

function numberElements({ values, target }: Numbers): HTMLElement[] {
	const numbers = values.map(value => span("diff-number", value === null ? "" : String(value)));
	if (target === null) return numbers;
	const button = document.createElement("button");
	button.type = "button";
	button.className = "diff-note-target";
	button.tabIndex = target.tabStop ? 0 : -1;
	button.dataset.line = target.name;
	if (target.side !== null) button.dataset.side = target.side;
	button.setAttribute("aria-label", target.label);
	button.title = target.side === null ? NOTE_TITLES.unified : NOTE_TITLES.split;
	const plus = span("diff-note-plus", "+");
	plus.setAttribute("aria-hidden", "true");
	button.append(plus, ...numbers);
	return [button];
}

function markerElement(kind: DiffLineKind): HTMLElement {
	const marker = span("diff-marker", markerOf({ kind }));
	marker.setAttribute("aria-hidden", "true");
	return marker;
}

/** A line's text, colored as code, with its changed words and the search's matches marked, as `DiffText` draws it. */
function textElement(segments: readonly LineSegment[], matches: readonly { from: number; to: number }[], current: number | null): HTMLElement {
	const text = span("diff-text", "");
	let mark = text;
	let found: number | null = null;
	for (const segment of segments) {
		if (segment.found !== found) {
			found = segment.found;
			mark = text;
			if (found !== null) {
				mark = document.createElement("mark");
				mark.className = matches[found]!.from === current ? "diff-match current" : "diff-match";
				text.append(mark);
			}
		}
		const className = [segment.word ? "diff-word" : "", segment.className ?? ""].filter(name => name !== "").join(" ");
		mark.append(className === "" ? segment.text : span(className, segment.text));
	}
	return text;
}

/** The numbers of a line of the diff: a note can go on it while it is the diff's line still. */
export function numbersOf(model: DiffEditorModel, place: { section: number; hunk: number; index: number }, line: DiffLine, side: DiffSide | null, values: Numbers["values"]): Numbers {
	if (!notableLine(line)) return { values, target: null };
	const stop = model.tabStop;
	const tabStop = stop !== null && stop.section === place.section && stop.hunk === place.hunk && stop.line === place.index && stop.side === side;
	return { values, target: { name: lineTarget(place.section, place.hunk, place.index, side), label: `Add a note on ${lineWords(line)}`, side, tabStop } };
}

/** A line only the diff has, whole: a removed line, the left of a row in Split, or a note of Git's. */
function linePiece(model: DiffEditorModel, place: { section: number; hunk: number; index: number }, side: DiffSide | null): Piece {
	const { section, hunk, index } = place;
	const line = model.input.sections[section]!.hunks[hunk]!.lines[index]!;
	const numbers = numbersOf(model, place, line, side, side === null ? [line.oldLine, line.newLine] : [side === "old" ? line.oldLine : line.newLine]);
	// A line only the diff has is in no part of the text selected.
	const matches = model.find === null || model.find.scope ? [] : lineMatches(line.text, model.find.query, model.find.caseSensitive, model.find);
	const current = model.current?.kind === "diff" && model.current.key === lineKey(section, hunk, index) ? model.current.from : null;
	const quiet = line.kind === "note";
	const segments = lineSegments(line.text, quiet ? [] : model.marks.colors?.[section]?.[hunk]?.[index] ?? [], quiet ? null : model.marks.words[section]?.[hunk]?.[index] ?? null, matches);
	return {
		className: `${lineTone(line, { ...model.toneOf(place, line, side), notable: numbers.target !== null })}${side === null ? "" : " diff-cell"}`,
		side,
		key: JSON.stringify([numbers, line.kind, segments, current]),
		fill: element => element.append(...numberElements(numbers), markerElement(line.kind), textElement(segments, matches, current)),
	};
}

const EMPTY_CELL: Piece = { className: "diff-cell-empty", side: null, key: "", fill: element => element.setAttribute("aria-hidden", "true") };

function pieceElement(piece: Piece): HTMLElement {
	const element = document.createElement("div");
	element.className = piece.className;
	if (piece.side !== null) element.dataset.side = piece.side;
	piece.fill(element);
	return element;
}

/** Elements drawn from pieces, which stay in place, with the keyboard in them, while only how notes mark them changes. */
abstract class PiecesWidget extends WidgetType {
	constructor(readonly pieces: readonly Piece[]) {
		super();
	}

	/** The element with the pieces' elements in it, in order. */
	abstract build(elements: readonly HTMLElement[]): HTMLElement;
	/** What a widget is besides its pieces. */
	abstract readonly shape: string;

	private sameContent(other: PiecesWidget): boolean {
		return other.shape === this.shape && other.pieces.length === this.pieces.length && other.pieces.every((piece, at) => piece.key === this.pieces[at]!.key && piece.side === this.pieces[at]!.side);
	}

	override eq(other: PiecesWidget): boolean {
		return this.sameContent(other) && other.pieces.every((piece, at) => piece.className === this.pieces[at]!.className);
	}

	override toDOM(): HTMLElement {
		const elements = this.pieces.map(pieceElement);
		const root = this.build(elements);
		elements.forEach(element => element.setAttribute("data-piece", ""));
		return root;
	}

	override updateDOM(dom: HTMLElement, _view: EditorView, from: WidgetType): boolean {
		if (!(from instanceof PiecesWidget) || !this.sameContent(from)) return false;
		dom.querySelectorAll<HTMLElement>("[data-piece]").forEach((element, at) => {
			element.className = this.pieces[at]!.className;
		});
		return true;
	}

	// The diff hears its own clicks, and text in it is selected as on any page.
	override ignoreEvent(): boolean {
		return true;
	}
}

/** What is before a line's text: its numbers and marker, and in Split the old line on the left. */
export class LeadWidget extends PiecesWidget {
	readonly shape: string;

	constructor(private readonly numbers: Numbers, private readonly kind: DiffLineKind, left: Piece | null) {
		super(left === null ? [] : [left]);
		this.shape = JSON.stringify([numbers, kind]);
	}

	build(elements: readonly HTMLElement[]): HTMLElement {
		const lead = span("diff-lead", "");
		lead.append(...elements, ...numberElements(this.numbers), markerElement(this.kind));
		return lead;
	}

	/** The caret at the start of a line stands after its numbers, also in an empty line. */
	override coordsAt(dom: HTMLElement): { left: number; right: number; top: number; bottom: number } {
		const marker = dom.lastElementChild!.getBoundingClientRect();
		const { right } = dom.getBoundingClientRect();
		return { left: right, right, top: marker.top, bottom: marker.top + Math.min(marker.height, parseFloat(getComputedStyle(dom).lineHeight) || marker.height) };
	}
}

/** The lead of a line of the text. */
export function leadOf(model: DiffEditorModel, line: PlanLine, at: number): LeadWidget {
	const split = model.input.layout === "split";
	const number = line.tail ? null : at + 1;
	const values = split ? [number] : [line.oldLine, number];
	const own = line.index === null || !line.same ? null : model.input.sections[line.section]!.hunks[line.hunk]!.lines[line.index]!;
	const numbers = own === null ? { values, target: null } : numbersOf(model, { ...line, index: line.index! }, own, split ? "new" : null, values);
	const left = !split ? null : line.left === null ? EMPTY_CELL : linePiece(model, { ...line, index: line.left }, "old");
	return new LeadWidget(numbers, line.kind, left);
}

/** A run of rows between two lines of the text, such as removed lines. */
export class RowsWidget extends PiecesWidget {
	readonly shape: string;

	constructor(rows: readonly (readonly Piece[])[]) {
		super(rows.flat());
		this.shape = rows.map(row => row.length).join();
	}

	build(elements: readonly HTMLElement[]): HTMLElement {
		const root = document.createElement("div");
		root.className = "diff-rows";
		let at = 0;
		for (const cells of this.shape.split(",").map(Number)) {
			if (cells === 1) root.append(elements[at]!);
			else {
				const row = document.createElement("div");
				row.className = "diff-split-row";
				row.append(...elements.slice(at, at + cells));
				root.append(row);
			}
			at += cells;
		}
		return root;
	}

	override get estimatedHeight(): number {
		return this.shape.split(",").length * 18;
	}
}

type RowItem = Extract<PlanItem, { kind: "row" }>;

export function rowsOf(model: DiffEditorModel, items: readonly RowItem[]): RowsWidget {
	return new RowsWidget(items.map(({ section, hunk, old, new: now }) => {
		const piece = (index: number | null, side: DiffSide | null) => index === null ? EMPTY_CELL : linePiece(model, { section, hunk, index }, side);
		return model.input.layout === "split" ? [piece(old, "old"), piece(now, "new")] : [piece(old ?? now, null)];
	}));
}

/** One line of the diff's own words: a hunk's header, or what Git says before the hunks. */
export class HeaderWidget extends WidgetType {
	constructor(readonly className: string, readonly lines: readonly string[]) {
		super();
	}

	override eq(other: HeaderWidget): boolean {
		return other.className === this.className && other.lines.join("\n") === this.lines.join("\n");
	}

	override toDOM(): HTMLElement {
		const header = document.createElement("div");
		header.className = this.className;
		if (this.lines.length === 1 && this.className === "diff-hunk-header") header.textContent = this.lines[0]!;
		else for (const line of this.lines) header.append(Object.assign(document.createElement("div"), { textContent: line }));
		return header;
	}

	override get estimatedHeight(): number {
		return this.lines.length * 18 + 4;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

const SVG = "http://www.w3.org/2000/svg";

/** The row in place of unchanged lines, which shows them. */
export class GapWidget extends WidgetType {
	constructor(readonly gap: number, readonly words: string) {
		super();
	}

	override eq(other: GapWidget): boolean {
		return other.gap === this.gap && other.words === this.words;
	}

	override toDOM(): HTMLElement {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "diff-gap";
		button.dataset.gap = String(this.gap);
		const icon = document.createElementNS(SVG, "svg");
		for (const [name, value] of Object.entries({ "aria-hidden": "true", width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round", "stroke-linejoin": "round" })) icon.setAttribute(name, value);
		const path = document.createElementNS(SVG, "path");
		path.setAttribute("d", "m7 15 5 5 5-5M7 9l5-5 5 5");
		icon.append(path);
		button.append(icon, this.words);
		return button;
	}

	override get estimatedHeight(): number {
		return 24;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** Where the window draws notes and their field: elements by key, told as they come and go. */
export interface HostPlaces {
	add(key: string, element: HTMLElement): void;
	remove(key: string, element: HTMLElement): void;
}

/** A place the window draws in, under a line. */
export class HostWidget extends WidgetType {
	constructor(readonly key: string, private readonly places: HostPlaces) {
		super();
	}

	override eq(other: HostWidget): boolean {
		return other.key === this.key;
	}

	override toDOM(): HTMLElement {
		const element = document.createElement("div");
		element.className = "diff-host";
		this.places.add(this.key, element);
		return element;
	}

	override destroy(dom: HTMLElement): void {
		this.places.remove(this.key, dom);
	}

	override get estimatedHeight(): number {
		return 60;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}
