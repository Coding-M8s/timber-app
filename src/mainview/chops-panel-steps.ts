import { type ChopArrangement, type ChopArrangements, type ChopRename, chopArrangementOf, renameInArrangements } from "../shared/chop-order";
import type { ListedChop, PersonalChop } from "../shared/chops";
import type { SavePreferencesResult } from "../shared/model";
import { type ChopForm, type ChopTarget, chopFormOf, chopRenames, chopTargetOf, chopsWithSaved } from "./chop-format";
import type { ChopDrag } from "./chops-panel-drag";
import type { ChopOpenMode, ChopsPanelRow } from "./chops-panel-format";

/*
 * What the chops panel decides when a form opens, closes, saves, or a chop
 * is moved, kept apart from the panel so it can be tested without a window.
 * The panel (components/ChopsPanel.tsx) does what these say.
 */

/** A repository as the panel's form names it: its primary checkout and its name. */
export interface PanelRepository {
	path: string;
	name: string;
}

/** What the panel is making, changing, showing, or asking to delete, with the repository whose list it was opened from. `at` is the key of the row or tile it was opened from, as a recent chop is drawn twice. */
export type Editing =
	| { mode: "new"; repository: PanelRepository; form: ChopForm }
	| { mode: "edit"; repository: PanelRepository; target: ChopTarget; form: ChopForm; at: string }
	| { mode: "view"; repository: PanelRepository; name: string; at: string }
	/** `from` is the edit form it was asked from, which Cancel goes back to. */
	| { mode: "delete"; repository: PanelRepository; target: ChopTarget; at: string; from?: Extract<Editing, { mode: "edit" }> };

/** A form of the panel: a new chop's or a changed one's. */
export type FormEditing = Extract<Editing, { mode: "new" | "edit" }>;

/** The form open in the panel, a new chop's or a changed one's, or null when none is. */
export function formEditing(editing: Editing | null): FormEditing | null {
	return editing !== null && (editing.mode === "new" || editing.mode === "edit") ? editing : null;
}

/** Whether `next` goes back to the form a delete was asked from: the file it chose is still its own. */
function backToForm(editing: Editing | null, next: Editing): boolean {
	return next.mode === "edit" && editing?.mode === "delete" && editing.from === next;
}

/** The file "Your own file" names in a changed chop's form, as it opens. */
function customSoundOf(next: Editing): string | undefined {
	return next.mode === "edit" && next.form.sound?.kind === "custom" ? next.form.sound.path : undefined;
}

/**
 * How opening `next` counts: a form or view opened anew counts once more,
 * so a file dialog that answers after it closed changes nothing, and takes
 * its own file; going back to the form a delete was asked from changes
 * neither.
 */
export function openedChange(editing: Editing | null, next: Editing, opened: number): { opened?: number; customSoundPath?: string | undefined } {
	if (backToForm(editing, next)) return {};
	return { opened: opened + 1, customSoundPath: customSoundOf(next) };
}

/** Whether a delete was asked from an edit form, which holds what was typed there too. */
function askedFromForm(editing: Editing | null): boolean {
	return editing?.mode === "delete" && editing.from !== undefined;
}

/**
 * What holds the panel while something else is asked to open: a form, whose
 * name field takes the keyboard back, or a delete asked from a form, whose
 * Cancel does. Null when nothing typed would be dropped.
 */
export function openFormControl(editing: Editing | null): "form" | "cancel" | null {
	if (formEditing(editing) !== null) return "form";
	return askedFromForm(editing) ? "cancel" : null;
}

/**
 * What opening a listed chop from its row shows, and where the keyboard
 * goes: a chop from the repository file shows as a view; the person's own
 * opens for Edit or Delete, unless their chops cannot change now
 * (`editBlocked`) or it is no longer saved. Null when nothing opens.
 */
export function chopOpening(
	chop: ListedChop, mode: ChopOpenMode, repository: PanelRepository, editBlocked: string | null, saved: readonly PersonalChop[], at = chop.name,
): { next: Editing; aim: "close" | "cancel" | "form" } | null {
	if (chop.source === "repository-file") return { next: { mode: "view", repository, name: chop.name, at }, aim: "close" };
	// As the menu's Edit and Delete are off: nothing of the person's can change now.
	if (editBlocked !== null) return null;
	const target = chopTargetOf(chop, repository.path)!;
	if (mode === "delete") return { next: { mode: "delete", repository, target, at }, aim: "cancel" };
	const form = chopFormOf(saved, target);
	return form === null ? null : { next: { mode: "edit", repository, target, form, at }, aim: "form" };
}

/** The name of the chop a form, view, or delete was opened for. */
function openedName(editing: Exclude<Editing, { mode: "new" }>): string {
	return editing.mode === "view" ? editing.name : editing.target.name;
}

/**
 * Where Cancel goes: the question asked from an edit form goes back to the
 * form, with what was typed; anything else closes, and the keyboard goes
 * back to the row it was opened from (none for a new chop).
 */
export function cancelTarget(editing: Editing): { form: Extract<Editing, { mode: "edit" }> } | { back: { key: string; name: string } | null } {
	if (editing.mode === "delete" && editing.from) return { form: editing.from };
	return { back: editing.mode === "new" ? null : { key: editing.at, name: openedName(editing) } };
}

/** Whether a chop's repository has left the list the app shows. */
function repositoryGone(path: string | null, repositories: readonly { path: string }[]): boolean {
	return path !== null && !repositories.some(repository => repository.path === path);
}

/**
 * What Save does with the form, from what is saved now: the chops to save
 * and the chop as saved, or what the panel says instead. A form with a
 * problem says it as an alert (`tried`); a form kept while its repository
 * left the list would save a chop for a repository the app no longer shows.
 */
export function chopSaveStep(
	now: { saved: readonly PersonalChop[]; repositories: readonly { path: string }[] }, original: ChopTarget | null, editing: FormEditing,
): { ok: true; chops: PersonalChop[]; chop: PersonalChop } | { ok: false; change: { tried: true } | { failure: string } } {
	const check = chopsWithSaved(now.saved, original, editing.form);
	if (!check.ok) return { ok: false, change: { tried: true } };
	if (repositoryGone(check.chop.repository, now.repositories)) return { ok: false, change: { failure: `${editing.repository.name} is no longer in the list. Choose Every repository, or cancel.` } };
	return check;
}

/** The renames a save of a changed chop makes, and the order on screen with them made, saved with it; null when nothing is renamed. */
export function savedChopOrder(order: ChopArrangements, original: ChopTarget | null, chops: readonly PersonalChop[], chop: PersonalChop): { renames: ChopRename[]; renamed: ChopArrangements | null } {
	const renames = original === null ? [] : chopRenames(chops, [{ from: original, to: chop }]);
	return { renames, renamed: renames.length === 0 ? null : renameInArrangements(order, renames) };
}

/** A repository's arrangement as it is saved: by the names listed, also for a chop renamed but not read again yet, saved under the new names. */
export function arrangementToSave(listed: ChopArrangement, repository: string, renames: readonly ChopRename[]): ChopArrangement {
	return renames.length === 0 ? listed : chopArrangementOf(renameInArrangements({ [repository]: listed }, renames), repository);
}

/** Whether a drag lands where it already did, so the panel keeps the drag it has. */
export function sameDrag(last: ChopDrag | null, next: ChopDrag): boolean {
	return last?.key === next.key && last.place?.favorite === next.place?.favorite && last.place?.before === next.place?.before;
}

/** What a file chop's sound save says: a failure, only in the view it was saved from, not in a form opened since. */
export function soundSaveSaid(result: SavePreferencesResult, sameView: boolean): { soundProblem?: string } {
	return result.outcome !== "saved" && sameView ? { soundProblem: `Not saved: ${result.message}` } : {};
}

/**
 * The repository a chop chosen from its row runs in, or null when it does
 * not run: while a session starts (the row is not `disabled`, so it keeps
 * the keyboard and says why), with no repository listed, or on a double
 * click's second click, since a prompt to a running agent waits for nothing
 * and would be sent again.
 */
export function chopRunRepository(row: Pick<ChopsPanelRow, "blocked">, repository: string | null, clicks: number): string | null {
	if (row.blocked !== null) return null;
	return clicks > 1 ? null : repository;
}

/**
 * Whether a press of a row may become a drag of its chop. A finger scrolls
 * the list, a press on one of the row's buttons is the button's, and nothing
 * moves while the chops cannot be saved (`blocked`).
 */
export function pressDrags({ button, pointerType }: { button: number; pointerType: string }, onButton: boolean, blocked: boolean): boolean {
	return button === 0 && pointerType !== "touch" && !onButton && !blocked;
}

/** A key as a row hears it. */
export interface RowKey {
	key: string;
	repeat: boolean;
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
}

/** What a key in the search box does: with something typed, the arrows pick another result and Enter runs the picked one, once while it is held; with nothing typed, Down goes into the list. Every other key is the box's own. */
export function searchBoxKey(event: RowKey, searching: boolean): "run" | "next" | "previous" | "list" | "nothing" {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return "nothing";
	if (!searching) return event.key === "ArrowDown" ? "list" : "nothing";
	if (event.key === "ArrowDown") return "next";
	if (event.key === "ArrowUp") return "previous";
	return event.key === "Enter" && !event.repeat ? "run" : "nothing";
}

/** Whether a key on the list types a character, which starts a search: Space is the row's, a shortcut is not text, and AltGr, which Windows reports as Ctrl+Alt, is. Not when something else took the key, such as an input method (`taken`). */
export function startsSearch(event: Pick<RowKey, "key" | "altKey" | "ctrlKey" | "metaKey">, { taken, altGraph }: { taken: boolean; altGraph: boolean }): boolean {
	const shortcut = event.metaKey || (!altGraph && (event.ctrlKey || event.altKey));
	return !taken && !shortcut && event.key !== " " && [...event.key].length === 1;
}

/** What a key on a row itself does: Space shows its card, Enter runs it, and any other plain key may move to another row. A held Enter runs once, as a double click does. */
export function plainRowKey(event: RowKey): "card" | "run" | "move" | "nothing" {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return "nothing";
	if (event.key === " ") return "card";
	if (event.key !== "Enter") return "move";
	return event.repeat ? "nothing" : "run";
}
