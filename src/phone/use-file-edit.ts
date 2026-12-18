import { type MutableRefObject, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhoneSaveResult } from "../shared/phone/file-saves";
import { NOT_SAVED, type WorktreeFileRequest, editableText, lineEndingProblem, textToSaveProblem } from "../shared/worktree-files";
import { type DiskStep, type EditBase, type EditStart, baseOf, diskStep, diskTextIn, diskTextOf, readIsNews } from "./edit-session";
import type { EditorReport, PhoneEditor } from "./file-editor";
import type { FileDrafts } from "./file-drafts";
import type { FileRead } from "./use-open-file";

/** After this long without typing the text is kept on the phone. Also at once when the page is hidden or left. */
const KEEP_MS = 400;
/** While typing goes on without a pause, it is kept this often all the same. */
const KEEP_AT_MOST_MS = 2000;

const KEPT_HERE = "Your edits are kept on this phone.";
const NOT_LOADED = "The editor could not be loaded. Check the connection and open the file again.";
const NO_ROOM = "This phone could not keep your unsaved edits. Save before you leave this page.";

export interface FileEditOptions {
	engine: PhoneEngine;
	place: WorktreeFileRequest;
	start: EditStart;
	/** The line to open at, from 1. */
	line: number;
	/** The file as last read. */
	read: FileRead | null;
	saves: MutableRefObject<number>;
	drafts: FileDrafts;
	/** Read the file again, as when a save ends after the editor closed: the read asked for at the close is older than it. */
	reread: () => void;
	/** A save went through. */
	onSaved?: (() => void) | undefined;
}

/** What stands between the edit and the file, for the banner. */
export type EditTrouble =
	/** The file holds another text now. `disk` is what it holds. */
	| { kind: "conflict"; disk: string }
	/** The file is gone or no longer a text. */
	| { kind: "lost"; why: string };

const NOTHING: EditorReport = { dirty: false, canUndo: false, canRedo: false, lines: 1, found: null };

export interface FileEdit {
	host: RefObject<HTMLDivElement | null>;
	editor: RefObject<PhoneEditor | null>;
	/** The editor's packages have loaded. */
	ready: boolean;
	report: EditorReport;
	saving: boolean;
	saved: boolean;
	/** The desktop's newer text took the place of the one shown, with nothing unsaved here. */
	reloaded: boolean;
	trouble: EditTrouble | null;
	problem: string | null;
	save: () => void;
	/** Give up the edit for the text on disk. False when that text cannot be edited here, and the editor is to close. */
	takeDisk: () => boolean;
	/** Save the edit over the text on disk that the banner told of, and no other. */
	saveOver: () => void;
	/** Keep the unsaved text on this phone now, as before the screen closes, so the file's screen offers all of it. */
	keep: () => void;
}

/**
 * One edit of a file: the editor, what it started from, its draft on this
 * phone, and its saves. The text is kept here, in the editor and in the draft,
 * until the desktop says it is saved.
 */
export function useFileEdit(options: FileEditOptions): FileEdit {
	const { engine, place, read, saves, drafts, reread, onSaved } = options;
	const { host, editor, base, alive, busy } = useEditRefs(options.start.base);
	const [ready, setReady] = useState(false);
	const [report, setReport] = useState(NOTHING);
	const { saving, setSaving, saved, setSaved, reloaded, setReloaded, trouble, setTrouble, problem, setProblem } = useEditNotes();
	const keeper = useDraftKeeper(place, drafts, editor, base, setProblem);

	/** The text is the file's again: show what is saved, and keep a draft only of what was typed since. */
	const settle = useCallback((next: EditBase) => {
		base.current = next;
		editor.current?.settle(next.text);
		keeper.now();
		setTrouble(null);
	}, [keeper]);

	const saveNow = useCallback(() => runSave({ engine, place, drafts, saves, editor, base, busy, alive, keeper, reread, onSaved, settle, setProblem, setSaving, setSaved, setTrouble }), [engine, place, drafts, saves, settle, keeper, reread, onSaved]);

	const latestSave = useRef(saveNow);
	latestSave.current = saveNow;
	const first = useRef(options);
	useEffect(() => {
		alive.current = true;
		const { start, line } = first.current;
		const onEdit = () => {
			setSaved(false);
			setReloaded(false);
			keeper.soon();
		};
		const mounted = (open: typeof import("./file-editor")["openPhoneEditor"]) => {
			if (!alive.current || host.current === null || editor.current !== null) return;
			editor.current = open(host.current, { path: place.path, text: start.text, saved: start.base.text, line, onReport: setReport, onEdit, onSave: () => void latestSave.current() });
			setReady(true);
			editor.current.focus();
		};
		import("./file-editor").then(module => mounted(module.openPhoneEditor), () => alive.current && setProblem(NOT_LOADED));
		return () => {
			keeper.now();
			alive.current = false;
			editor.current?.destroy();
			editor.current = null;
		};
	}, [place, keeper]);

	useDiskFollow({ read, ready, saving, saves, editor, base }, { settle, setTrouble, setProblem, setSaved, setReloaded });

	const takeDisk = () => {
		if (trouble?.kind !== "conflict" || editor.current === null) return true;
		setProblem(null);
		editor.current.replace(editableText(trouble.disk));
		settle(baseOf(trouble.disk));
		// A text with mixed line endings is not edited here: the file's screen says why.
		return lineEndingProblem(trouble.disk) === null;
	};
	const saveOver = () => {
		if (trouble?.kind !== "conflict") return;
		// From here the edit counts as started from the text the person was told of: a newer one is refused again.
		base.current = baseOf(trouble.disk);
		editor.current?.settle(base.current.text);
		setTrouble(null);
		void saveNow();
	};
	return { host, editor, ready, report, saving, saved, reloaded, trouble, problem, save: () => void saveNow(), takeDisk, saveOver, keep: keeper.now };
}

interface SaveContext {
	engine: PhoneEngine;
	place: WorktreeFileRequest;
	drafts: FileDrafts;
	saves: MutableRefObject<number>;
	editor: RefObject<PhoneEditor | null>;
	base: RefObject<EditBase>;
	busy: MutableRefObject<boolean>;
	alive: RefObject<boolean>;
	keeper: DraftKeeper;
	reread: () => void;
	onSaved: (() => void) | undefined;
	settle: (next: EditBase) => void;
	setProblem: (problem: string | null) => void;
	setSaving: (saving: boolean) => void;
	setSaved: (saved: boolean) => void;
	setTrouble: (trouble: EditTrouble | null) => void;
}

/** Save the editor's text over the file, unless a save is on its way, and show what came of it. */
export async function runSave(edit: SaveContext): Promise<void> {
	const open = edit.editor.current;
	if (open === null || edit.busy.current) return;
	const from = edit.base.current;
	const text = diskTextOf(from, open.text());
	edit.keeper.now();
	edit.setProblem(null);
	const tooLarge = textToSaveProblem(text);
	if (tooLarge !== null) return edit.setProblem(`${tooLarge} ${KEPT_HERE}`);
	edit.busy.current = true;
	edit.saves.current += 1;
	edit.setSaving(true);
	const answer = await sendSave(edit.engine, { ...edit.place, text, base: from.digest });
	edit.saves.current += 1;
	edit.busy.current = false;
	// The screen may be gone by now: what it left as a draft is saved, unless more was typed.
	if (answer.outcome === "saved") {
		settleDraft(edit.drafts, edit.place, text);
		edit.onSaved?.();
	}
	if (!edit.alive.current) return edit.reread();
	edit.setSaving(false);
	if (answer.outcome === "saved") {
		edit.settle(baseOf(text));
		return edit.setSaved(true);
	}
	const refused = refusalOf(answer, edit.place.path);
	if (refused.kind === "conflict") edit.setTrouble(refused);
	else edit.setProblem(refused.problem);
}

/** A save sent, answered as failed when it is not known whether it was saved. */
const sendSave = (engine: PhoneEngine, request: Parameters<PhoneEngine["saveWorktreeFile"]>[0]): Promise<PhoneSaveResult> =>
	engine.saveWorktreeFile(request).catch((error: unknown): PhoneSaveResult => ({ outcome: "failed", message: messageOf(error) }));

/** What a read of the file means here. One asked for before a save ended says nothing of the file now. */
function useDiskFollow(
	at: { read: FileRead | null; ready: boolean; saving: boolean; saves: MutableRefObject<number>; editor: RefObject<PhoneEditor | null>; base: RefObject<EditBase> },
	edit: DiskFollowers,
): void {
	const { read, ready, saving, saves, editor, base } = at;
	const { settle } = edit;
	const followers = useRef(edit);
	followers.current = edit;
	useEffect(() => {
		const open = editor.current;
		if (open === null || !readIsNews(read, { ready, saving, saves: saves.current })) return;
		followDisk(diskStep(base.current, open.text(), read.result), open, followers.current);
	}, [read, ready, saving, saves, settle, editor, base]);
}

/** Why a save that did not go through did not, for the screen: the file's other text, or the reason. */
function refusalOf(answer: Exclude<PhoneSaveResult, { outcome: "saved" }>, path: string): { kind: "conflict"; disk: string } | { kind: "problem"; problem: string } {
	const disk = answer.outcome === "changed" ? diskTextIn({ outcome: "read", path, content: answer.content }) : null;
	return disk === null ? { kind: "problem", problem: `${answer.message} ${KEPT_HERE}` } : { kind: "conflict", disk };
}

interface DiskFollowers {
	settle: (next: EditBase) => void;
	setTrouble: (trouble: EditTrouble | null) => void;
	setProblem: (problem: string | null) => void;
	setSaved: (saved: boolean) => void;
	setReloaded: (reloaded: boolean) => void;
}

/** What a read of the file found, shown in the editor. */
export function followDisk(step: DiskStep, open: PhoneEditor, edit: DiskFollowers): void {
	switch (step.kind) {
		case "same":
			return edit.setTrouble(null);
		case "saved":
			// As after a save whose answer was lost on the way.
			edit.settle(step.base);
			edit.setProblem(null);
			return edit.setSaved(true);
		case "conflict":
			return edit.setTrouble({ kind: "conflict", disk: step.disk });
		case "lost":
			return edit.setTrouble({ kind: "lost", why: step.why });
		case "reload":
			open.replace(step.start.text);
			edit.settle(step.start.base);
			return edit.setReloaded(true);
	}
}

/** What the edit holds on to between draws: the editor and its host, the text it started from, whether the screen is there, and whether a save is on its way. */
function useEditRefs(start: EditBase) {
	const host = useRef<HTMLDivElement>(null);
	const editor = useRef<PhoneEditor | null>(null);
	const base = useRef<EditBase>(start);
	const alive = useRef(true);
	const busy = useRef(false);
	return { host, editor, base, alive, busy };
}

/** What the screen says of the edit: a save on its way, saved, read again, what stands in the way, and the last problem. */
function useEditNotes() {
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState(false);
	const [reloaded, setReloaded] = useState(false);
	const [trouble, setTrouble] = useState<EditTrouble | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	return { saving, setSaving, saved, setSaved, reloaded, setReloaded, trouble, setTrouble, problem, setProblem };
}

/** A save went through: the draft of that text goes, and one of a newer text now starts from what was saved. */
function settleDraft(drafts: FileDrafts, place: WorktreeFileRequest, text: string): void {
	const draft = drafts.read(place);
	if (draft === null) return;
	if (diskTextOf(draft, draft.text) === text) drafts.remove(place);
	else drafts.keep(place, { ...draft, base: baseOf(text).digest });
}

interface DraftKeeper {
	/** Keep the text once typing stops. */
	soon(): void;
	/** Keep it at once, or drop the draft when nothing is unsaved. */
	now(): void;
}

/** Keeps the editor's unsaved text on this phone: a moment after typing stops, and at once when the page is hidden or left. */
function useDraftKeeper(place: WorktreeFileRequest, drafts: FileDrafts, editor: RefObject<PhoneEditor | null>, base: RefObject<EditBase>, say: (problem: string | null) => void): DraftKeeper {
	const [keeper] = useState(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** When the oldest edit not kept yet was made, or null. */
		let since: number | null = null;
		const now = () => {
			clearTimeout(timer);
			since = null;
			const open = editor.current;
			if (open === null) return;
			const text = open.text();
			if (text === base.current.text) return drafts.remove(place);
			if (!drafts.keep(place, { text, base: base.current.digest, crlf: base.current.crlf, at: Date.now() })) say(NO_ROOM);
		};
		return {
			now,
			soon: () => {
				clearTimeout(timer);
				since ??= Date.now();
				timer = setTimeout(now, Math.min(KEEP_MS, Math.max(0, since + KEEP_AT_MOST_MS - Date.now())));
			},
		};
	});
	useEffect(() => {
		const hidden = () => {
			if (document.visibilityState === "hidden") keeper.now();
		};
		window.addEventListener("pagehide", keeper.now);
		document.addEventListener("visibilitychange", hidden);
		return () => {
			window.removeEventListener("pagehide", keeper.now);
			document.removeEventListener("visibilitychange", hidden);
		};
	}, [keeper]);
	return keeper;
}

export const conflictText = (path: string): string => `${path} changed on the desktop since you opened it. ${NOT_SAVED} ${KEPT_HERE}`;
export const lostText = (why: string): string => `${why} ${KEPT_HERE}`;
