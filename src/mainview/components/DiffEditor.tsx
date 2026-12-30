import { findScope, setFindScope, withinScope } from "../text-editor-search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { Compartment, EditorState, type Extension, Text } from "@codemirror/state";
import { EditorView, drawSelection, highlightSpecialChars, keymap } from "@codemirror/view";
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { type DiffSide, MIN_SPLIT_WIDTH } from "../../shared/diff-split";
import type { DiffLine } from "../../shared/file-changes";
import type { DiffLayout } from "../../shared/layout";
import { type ReviewNote, sameNotedLine } from "../../shared/review";
import { type FoundPlace, type LiveDiff, type PlanPlace, foundPlace, lineBeside, lineKey, liveDiff, noHosts, planDiff } from "../diff-plan";
import { type DiffMatch, type DiffReplace, everyChange, matchChange } from "../diff-search";
import type { ShownSection } from "../diff-unchanged";
import { type EditorLanguage, codeHighlighting, pickLanguage } from "../editor-language";
import type { AppStore } from "../store/store";
import type { FileView } from "../store/state";
import { type FileEditMemory, indentUnitOf } from "../text-editor-format";
import { type DiffDrawing, type DiffEditorModel, diffDrawing, gapsAfter, showModel, wholeFile } from "./diff-editor-state";
import { hostHandlers, hostsByLine, notedPlace, underLines } from "./diff-editor-events";
import type { HostPlaces } from "./diff-editor-rows";
import { DraftForm, type Noting, hunkMarks } from "./DiffNoting";
import type { DiffMarks } from "./DiffText";
import { firstTabStop, inShownRange } from "./diff-view-parts";
import { InlineNote } from "./ReviewNotes";
import { type DraftLink, createCommitter, editorKeys, followDraft, giveChange, keptState, loadLanguage, reloadFromDisk } from "./text-editor-core";
import { loadedSupport } from "./text-editor-parts";

/** The text a diff's editor starts from and measures against. */
export interface EditedText {
	/** The store's draft, or the file as read while there is none. */
	draft: string;
	/** The file as last read or saved, with plain new lines. */
	base: string;
	/** The file the diff was read with, split at its line breaks: what the lines are laid out against. */
	laidOver: readonly string[];
}

/** What Find in selection reads of the diff's editor. */
export interface DiffSelection {
	scope: { from: number; to: number } | null;
	selected: boolean;
}

const selectionOf = (state: EditorState): DiffSelection => ({ scope: state.field(findScope), selected: !state.selection.main.empty });

/** What the rest of the diff asks of its editor. */
export interface DiffEditorHandle {
	/** Give the store the text now, as before a save. */
	commit(): void;
	/** Bring a note's last line into the drawn part, at the middle, then do `then` once it is drawn. */
	revealNote(note: ReviewNote, then: () => void): void;
	revealMatch(match: DiffMatch, then: () => void): void;
	/** Replace a match of the diff's search in the file's text. Gives what was put in, or null when it is not there, as on a removed line. */
	replace(match: DiffMatch, search: DiffReplace): string | null;
	/** Replace every match in the file's whole text, or in the part Find in selection keeps to, as one undo step. */
	replaceAll(search: DiffReplace): void;
	/** Turn Find in selection on for the text selected, or off. */
	setScope(on: boolean): void;
	/** Of the diff's matches in these lines, the ones inside the part Find in selection keeps to. */
	scoped(matches: DiffMatch[], sections: readonly ShownSection[]): DiffMatch[];
}


/** The lines the diff's search reads, with the edits in them, and where each match is drawn. */
export interface LiveText {
	live: LiveDiff;
	place(match: DiffMatch | null): FoundPlace | null;
}

/** The diff's lines with the draft as the store has it, for the search. */
export function useLiveText(text: EditedText | null, sections: readonly ShownSection[], layout: DiffLayout): LiveText | null {
	const draft = text?.draft ?? null;
	const laidOver = text?.laidOver ?? null;
	return useMemo(() => {
		if (draft === null || laidOver === null) return null;
		const doc = draft.split("\n");
		const input = { sections, base: laidOver, layout, hostsAt: noHosts };
		const live = liveDiff(input, planDiff(input, doc), doc);
		return { live, place: match => match === null ? null : foundPlace(live, match) };
	}, [draft, laidOver, sections, layout]);
}

interface DiffEditorProps {
	store: AppStore;
	view: FileView;
	memory: FileEditMemory;
	text: EditedText;
	sections: readonly ShownSection[];
	notStaged: readonly number[];
	marks: DiffMarks;
	layout: DiffLayout;
	/** Split shown anyway in a tab too narrow for it. */
	cramped: boolean;
	noting: Noting;
	find: DiffEditorModel["find"];
	current: FoundPlace | null;
	/** Told what Find in selection keeps to, and whether text is selected, as they change. */
	onSelection: (selection: DiffSelection) => void;
	/** Show unchanged lines that cannot stay folded away, by their gaps' first lines. */
	openGaps: (gaps: readonly number[]) => void;
	/** The diff's scrolling body, which takes the keyboard on Escape. */
	body: RefObject<HTMLElement | null>;
	handle: RefObject<DiffEditorHandle | null>;
}

/** The first line of each run of new lines that are not staged. */
const runStarts = (lines: readonly number[]): ReadonlySet<number> => new Set(lines.filter((line, at) => lines[at - 1] !== line - 1));

/** What the window draws under the diff's lines: its notes and the field of the one being written, by key, and under which line each goes. */
function useNotesUnder(noting: Noting, sections: readonly ShownSection[]) {
	const places = underLines(sections, noting.notes, noting.draft);
	const nodes = new Map(places.map(({ host, line, note }): [string, ReactNode] => [host, note === null
		? <DraftForm noting={noting} draft={noting.draft!} last={line} />
		: <InlineNote key={note.id} worktree={noting.worktree} note={note} />]));
	const known = JSON.stringify(hostsByLine(places));
	const hostsAt = useMemo(() => {
		const byLine = new Map(JSON.parse(known) as [string, string[]][]);
		return ({ section, hunk, index }: PlanPlace) => byLine.get(lineKey(section, hunk, index)) ?? [];
	}, [known]);
	return { nodes, hostsAt };
}

/** Whether a line is marked for a moment, for the note or the review finding whose reference was just chosen. */
function justShown({ shown, shownRange }: Noting, line: DiffLine, side: DiffSide | null): boolean {
	if (shown?.lines.some(noted => sameNotedLine(noted, line))) return true;
	return side !== "old" && inShownRange(line, shownRange);
}

/** How notes mark each line, as ./DiffView.tsx marks its rows. */
function toneOf(noting: Noting, sections: readonly ShownSection[]): DiffEditorModel["toneOf"] {
	const hunks = new Map<string, ReturnType<typeof hunkMarks>>();
	return ({ section, hunk, index }, line, side) => {
		const key = `${section}-${hunk}`;
		let marks = hunks.get(key);
		if (marks === undefined) hunks.set(key, marks = hunkMarks(noting, section, hunk, sections[section]!.hunks[hunk]!.lines));
		return { noting: marks.chosen(index, side), dragAnchor: marks.anchored(index, side), shown: justShown(noting, line, side) };
	};
}

/** The elements the editor made for the window to draw in. They change while the editor draws, and are filled before the next frame. */
function useHostPlaces(): { places: HostPlaces; elements: ReadonlyMap<string, HTMLElement>; measured: RefObject<() => void> } {
	const [elements, setElements] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
	const measured = useRef<() => void>(() => {});
	const [places] = useState<HostPlaces>(() => {
		const now = new Map<string, HTMLElement>();
		let asked = false;
		const tell = () => {
			if (asked) return;
			asked = true;
			queueMicrotask(() => {
				asked = false;
				flushSync(() => setElements(new Map(now)));
				measured.current();
			});
		};
		return {
			add(key, element) {
				now.set(key, element);
				tell();
			},
			remove(key, element) {
				if (now.get(key) !== element) return;
				now.delete(key);
				tell();
			},
		};
	});
	return { places, elements, measured };
}

/** What the mounted editor is worked with by. */
interface Mounted {
	editor: EditorView;
	drawing: DiffDrawing;
	link: DraftLink;
	committer: ReturnType<typeof createCommitter>;
}

/** The parts of the editor that are switched while it shows. */
function useSlots(path: string, draft: string) {
	const [slots] = useState(() => ({ readOnly: new Compartment(), languageSlot: new Compartment(), historySlot: new Compartment() }));
	const [language] = useState<EditorLanguage>(() => pickLanguage(path, { lines: draft.split("\n").length, length: draft.length }));
	return { ...slots, language };
}

function extensionsOf({ view, text, layout, body, onSelection }: DiffEditorProps, slots: ReturnType<typeof useSlots>, drawing: DiffDrawing, link: DraftLink, committer: Mounted["committer"]): Extension[] {
	const leave = () => {
		body.current?.focus({ preventScroll: true });
		return true;
	};
	return [
		drawing.extension,
		findScope,
		highlightSpecialChars(),
		drawSelection(),
		slots.historySlot.of(history()),
		indentUnit.of(indentUnitOf(text.draft)),
		// As wide as in a diff that is only read.
		EditorState.tabSize.of(8),
		slots.readOnly.of(EditorState.readOnly.of(view.saving)),
		slots.languageSlot.of(loadedSupport(slots.language)),
		codeHighlighting,
		bracketMatching(),
		closeBrackets(),
		layout === "split" ? EditorView.lineWrapping : [],
		// Escape leaves the text, so Alt+Up and Alt+Down step through the files again.
		keymap.of([...closeBracketsKeymap, { key: "Escape", run: leave }, indentWithTab, ...editorKeys(defaultKeymap), ...editorKeys(historyKeymap)]),
		EditorView.contentAttributes.of({ "aria-label": `Text of ${view.path}`, spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
		EditorView.domEventHandlers({ blur: (_, editor) => committer.commit(editor) }),
		EditorView.updateListener.of(update => {
			if (update.docChanged) giveChange(update, link, committer);
			const before = selectionOf(update.startState);
			const now = selectionOf(update.state);
			if (before.scope !== now.scope || before.selected !== now.selected) onSelection(now);
		}),
	];
}

/** Do `then` once what a scroll brought into view is drawn. */
const onceDrawn = (then: () => void) => requestAnimationFrame(() => requestAnimationFrame(then));

function handleOf({ editor, drawing, committer }: Mounted, latest: RefObject<DiffEditorProps>): DiffEditorHandle {
	const showLine = (line: number, then: () => void) => {
		const { doc } = editor.state;
		editor.dispatch({ effects: EditorView.scrollIntoView(doc.line(Math.min(line + 1, doc.lines)).from, { y: "center" }) });
		onceDrawn(then);
	};
	const lineOf = (place: PlanPlace) => lineBeside(editor.state.field(drawing.drawn).plan, place);
	return {
		commit: () => committer.commit(editor),
		replace(match, search) {
			// Typing not given to the store yet may have moved the match.
			committer.commit(editor);
			const place = foundPlace(liveNow(latest.current, editor), match);
			const change = editor.state.readOnly ? null : matchChange(editor.state.doc, place, search);
			if (change === null || !withinScope(editor.state.field(findScope), change.from, change.to)) return null;
			editor.dispatch({ changes: change, userEvent: "input.replace" });
			committer.commit(editor);
			return change.insert;
		},
		replaceAll(search) {
			const changes = editor.state.readOnly ? [] : everyChange(editor.state.doc, search, editor.state.field(findScope));
			if (changes.length === 0) return;
			editor.dispatch({ changes, userEvent: "input.replace.all", annotations: wholeFile.of(true) });
			committer.commit(editor);
		},
		setScope(on) {
			const { from, to } = editor.state.selection.main;
			editor.dispatch({ effects: setFindScope.of(on && from < to ? { from, to } : null) });
		},
		scoped(matches, sections) {
			const scope = editor.state.field(findScope);
			if (scope === null) return matches;
			const live = liveNow({ ...latest.current, sections }, editor);
			return matches.filter(match => {
				const place = foundPlace(live, match);
				if (place?.kind !== "text") return false;
				const start = editor.state.doc.line(place.line + 1).from;
				return withinScope(scope, start + place.from, start + place.from + match.to - match.from);
			});
		},
		revealNote(note, then) {
			const place = notedPlace(latest.current.sections, note);
			if (place === null) then();
			else showLine(lineOf(place), then);
		},
		revealMatch(match, then) {
			const live = liveNow(latest.current, editor);
			const place = foundPlace(live, match);
			if (place === null) return then();
			if (place.kind === "text") return showLine(place.line, then);
			const [section, hunk, index] = place.key.split("-").map(Number) as [number, number, number];
			showLine(lineOf({ section, hunk, index }), then);
		},
	};
}

function liveNow({ sections, text, layout }: DiffEditorProps, editor: EditorView): LiveDiff {
	const doc = editor.state.doc.toJSON();
	const input = { sections, base: text.laidOver, layout, hostsAt: noHosts };
	return liveDiff(input, planDiff(input, doc), doc);
}

/** Make the editor once, in `host`, and keep its state, undo history and all, in the file's memory as it goes. */
function useMounted(props: DiffEditorProps, places: HostPlaces, measured: RefObject<() => void>) {
	const host = useRef<HTMLDivElement>(null);
	const mounted = useRef<Mounted | null>(null);
	const { store, view, memory, text, handle } = props;
	const slots = useSlots(view.path, text.draft);
	const baseText = useMemo(() => Text.of(text.base.split("\n")), [text.base]);
	const link = useRef({ baseText, editable: true });
	link.current = { baseText, editable: true };
	const latest = useRef(props);
	latest.current = props;
	useLayoutEffect(() => {
		const drawing = diffDrawing({ places, onOpen: gaps => latest.current.openGaps(gaps) });
		const draftLink: DraftLink = { store, fileId: view.id, latest: link };
		const committer = createCommitter(draftLink, memory);
		const state = keptState(memory, extensionsOf(props, slots, drawing, draftLink, committer), text.draft, slots.historySlot);
		const editor = new EditorView({ state, parent: host.current! });
		// The file's tab, or an editor before this one, may have left a part searched: a new editor starts with none.
		editor.dispatch({ effects: setFindScope.of(null) });
		props.onSelection(selectionOf(editor.state));
		committer.settle(state.doc);
		mounted.current = { editor, drawing, link: draftLink, committer };
		handle.current = handleOf(mounted.current, latest);
		measured.current = () => editor.requestMeasure();
		const stopLoading = loadLanguage(editor, { ...slots, setLanguageProblem: () => {} });
		return () => {
			stopLoading();
			committer.commit(editor);
			editor.dispatch({ effects: setFindScope.of(null) });
			memory.state = editor.state;
			props.onSelection({ scope: null, selected: false });
			handle.current = null;
			mounted.current = null;
			measured.current = () => {};
			editor.destroy();
		};
	}, []);
	return { host, mounted, slots, baseText };
}

/** Show the file read again from disk while the editor held the text before, and answer whether anything changed. */
function showReload(editor: EditorView, before: Text, draft: string, historySlot: Compartment): boolean {
	const specs = editor.state.doc.eq(before) ? reloadFromDisk(editor.state, draft, historySlot) : null;
	for (const spec of specs ?? []) editor.dispatch(spec);
	return specs !== null;
}

/** The store's text and the switches go into the editor as they change, then what is drawn around it. */
function useFollows(props: DiffEditorProps, model: DiffEditorModel, { mounted, slots, baseText }: ReturnType<typeof useMounted>) {
	const { view, text, openGaps } = props;
	const shownBase = useRef(baseText);
	const reloaded = useRef(false);
	useLayoutEffect(() => {
		const before = shownBase.current;
		shownBase.current = baseText;
		const now = mounted.current;
		if (now === null) return;
		if (before !== baseText) reloaded.current ||= showReload(now.editor, before, text.draft, slots.historySlot);
		followDraft(now.editor, now.link, now.committer);
	}, [baseText, text.draft]);
	useLayoutEffect(() => {
		mounted.current?.editor.dispatch({ effects: slots.readOnly.reconfigure(EditorState.readOnly.of(view.saving)) });
	}, [view.saving]);
	useLayoutEffect(() => {
		const now = mounted.current;
		if (now === null) return;
		const { editor, drawing } = now;
		const before = editor.state.field(drawing.drawn);
		keepingFocus(editor, () => editor.dispatch({ effects: showModel.of(model) }));
		const caret = editor.hasFocus ? editor.state.doc.lineAt(editor.state.selection.main.head).number - 1 : null;
		const open = gapsAfter(before, editor.state.field(drawing.drawn), { reloaded: reloaded.current, caret });
		reloaded.current = false;
		if (open.length > 0) openGaps(open);
	}, [model]);
}

/** Do `change`, and give the keyboard back to the line number that had it, should its element be drawn anew. */
function keepingFocus(editor: EditorView, change: () => void) {
	const active = editor.dom.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
	change();
	if (active === document.activeElement) return;
	const line = active?.dataset.line;
	if (line !== undefined) editor.dom.querySelector<HTMLElement>(`[data-line="${line}"]`)?.focus({ preventScroll: true });
}

/**
 * A diff that is edited where it shows (issue 1213): the file's whole text
 * in one small editor, with what the diff adds drawn around its lines:
 * numbers, markers, removed lines, unchanged lines folded away, and notes.
 * In Split the old lines are on the left of the new ones, in the same row.
 * It shares its text, undo history included, with the file's own tab
 * (./TextEditor.tsx), and draws only the lines in view, so a long file
 * types as quickly as a short one. The numbers follow the typing; the
 * diff's marks are those of the last time it was read, until a save.
 */
export function DiffEditor(props: DiffEditorProps) {
	const { sections, text, layout, marks, noting, find, current, notStaged, cramped } = props;
	const { places, elements, measured } = useHostPlaces();
	const { nodes, hostsAt } = useNotesUnder(noting, sections);
	const input = useMemo(() => ({ sections, base: text.laidOver, layout, hostsAt }), [sections, text.laidOver, layout, hostsAt]);
	const { shown, shownRange, draft, drag } = noting;
	const model = useMemo<DiffEditorModel>(() => ({
		input, marks, notStaged: runStarts(notStaged), toneOf: toneOf(noting, sections), tabStop: firstTabStop(sections, layout), find, current,
	}), [input, marks, notStaged, shown, shownRange, draft?.anchor, draft?.end, draft?.hunk, draft?.side, drag, find?.query, find?.caseSensitive, find?.wholeWord, find?.regex, find?.scope, current === null ? "" : JSON.stringify(current)]);
	const mounted = useMounted(props, places, measured);
	useFollows(props, model, mounted);
	return (
		<>
			<div ref={mounted.host} className="diff-text-editor" data-layout={layout} style={cramped ? { minWidth: MIN_SPLIT_WIDTH } : undefined} {...hostHandlers(props)} />
			{[...elements].map(([key, element]) => nodes.has(key) && createPortal(nodes.get(key), element, key))}
		</>
	);
}
