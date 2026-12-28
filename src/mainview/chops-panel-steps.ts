import { type ChopArrangement, type ChopArrangements, type ChopRename, chopArrangementOf, renameInArrangements } from "../shared/chop-order";
import { type ListedChop, type PersonalChop, sameChopName } from "../shared/chops";
import type { SavePreferencesResult } from "../shared/model";
import { type ChopForm, type ChopTarget, chopFormOf, chopRenames, chopTargetOf, chopsWithSaved } from "./chop-format";
import type { ChopDrag } from "./chops-panel-drag";
import type { ChopsPanelRow } from "./chops-panel-format";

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

/** What the panel is making, changing, or showing in the list's place, with the repository whose list it was opened from. `at` is the key of the row or tile it was opened from, as a recent chop is drawn twice. */
export type Editing =
	| { mode: "new"; repository: PanelRepository; form: ChopForm }
	| { mode: "edit"; repository: PanelRepository; target: ChopTarget; form: ChopForm; at: string }
	| { mode: "view"; repository: PanelRepository; name: string; at: string };

/** A form of the panel: a new chop's or a changed one's. */
export type FormEditing = Extract<Editing, { mode: "new" | "edit" }>;

/** The form open in the panel, a new chop's or a changed one's, or null when none is. */
export function formEditing(editing: Editing | null): FormEditing | null {
	return editing !== null && editing.mode !== "view" ? editing : null;
}

/** The file "Your own file" names in a changed chop's form, as it opens. */
export function customSoundOf(next: Editing): string | undefined {
	return next.mode === "edit" && next.form.sound?.kind === "custom" ? next.form.sound.path : undefined;
}

/** Whether "More options" starts open: when what is in it says something, a description or a sound. */
export function moreStartsOpen({ description, sound }: Pick<ChopForm, "description" | "sound">): boolean {
	return description !== "" || sound !== null;
}

/** The same for what opens: a form by what it holds, a file chop's view by the chop as listed. */
export function moreStartsOpenFor(next: Editing, listed: readonly ListedChop[]): boolean {
	const shown = next.mode === "view" ? listed.find(chop => sameChopName(chop.name, next.name)) : next.form;
	return shown !== undefined && moreStartsOpen(shown);
}

/** Whether the keyboard may move once a delete or its Undo is saved: nothing has it, or still the deleted chop's row. `row` is the key of the row that has it, if one does. */
export function keyboardFree(active: "nothing" | { row: string | undefined }, key: string): boolean {
	return active === "nothing" || active.row === key;
}

/**
 * What opening a listed chop from its row shows: a chop from the repository
 * file as a view; the person's own in a form, unless their chops cannot
 * change now (`editBlocked`) or it is no longer saved. Null when nothing opens.
 */
export function chopOpening(chop: ListedChop, repository: PanelRepository, editBlocked: string | null, saved: readonly PersonalChop[], at = chop.name): Editing | null {
	const target = chopTargetOf(chop, repository.path);
	if (target === null) return { mode: "view", repository, name: chop.name, at };
	// As the menu's Edit is off: nothing of the person's can change now.
	const form = editBlocked === null ? chopFormOf(saved, target) : null;
	return form === null ? null : { mode: "edit", repository, target, form, at };
}

/** The row the keyboard goes back to once a form or view closes: the one it was opened from, or none for a new chop. */
export function openedFrom(editing: Editing): { key: string; name: string } | null {
	if (editing.mode === "new") return null;
	return { key: editing.at, name: editing.mode === "view" ? editing.name : editing.target.name };
}

/** The chop the keyboard goes to once `name` is deleted: the next one drawn, else the one before, or null when no other is. */
export function besideDeleted(drawn: readonly { key: string; row: { chop: { name: string } } }[], key: string, name: string): { key: string; name: string } | null {
	const at = drawn.findIndex(chop => chop.key === key);
	const other = (chop: (typeof drawn)[number]) => !sameChopName(chop.row.chop.name, name);
	const beside = drawn.slice(at + 1).find(other) ?? drawn.slice(0, Math.max(0, at)).findLast(other);
	return beside === undefined ? null : { key: beside.key, name: beside.row.chop.name };
}

/** Whether a chop's repository has left the list the app shows. */
function repositoryGone(path: string | null, repositories: readonly { path: string }[]): boolean {
	return path !== null && !repositories.some(repository => repository.path === path);
}

/**
 * What Save does with the form, from what is saved now: the chops to save
 * and the chop as saved, or what the panel says instead. A form with a
 * problem says it as an alert (`tried`); a form kept while its repository
 * left the list would save a chop for a repository the app no longer shows,
 * so More options opens at For.
 */
export function chopSaveStep(
	now: { saved: readonly PersonalChop[]; repositories: readonly { path: string }[] }, original: ChopTarget | null, editing: FormEditing,
): { ok: true; chops: PersonalChop[]; chop: PersonalChop } | { ok: false; change: { tried: true } | { failure: string; more: true } } {
	const check = chopsWithSaved(now.saved, original, editing.form);
	if (!check.ok) return { ok: false, change: { tried: true } };
	if (repositoryGone(check.chop.repository, now.repositories)) return { ok: false, change: { failure: `${editing.repository.name} is no longer in the list. Choose Every repository, or cancel.`, more: true } };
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
