import type { ArenaModel, ArenaModelList } from "../shared/arenas";
import { fuzzy } from "./fuzzy";

/**
 * Model suggestions for an arena group's Model field, without markup. The
 * models are Timber's (`timber __app-arena models <tool>`); the app keeps no
 * list of its own, and whatever is typed goes to Timber as it is.
 */

/** A tool's models as the dialog holds them: still being read, or Timber's answer. */
export type ArenaModelSuggestions = { state: "reading" } | ArenaModelList;

/** How many matching models are listed at once. Typing narrows the list; Cursor alone lists hundreds. */
export const SHOWN_MODELS = 50;

/**
 * The models that match the typed text, best first: the letters typed, in
 * order, in the model's value or Timber's label for it, whatever their case
 * (see ./fuzzy.ts). Models that match as well keep Timber's order, and every
 * model shows in Timber's order when nothing is typed.
 */
export function matchModels(models: readonly ArenaModel[], text: string): ArenaModel[] {
	const query = text.trim().toLowerCase();
	if (query === "") return [...models];
	return models
		.flatMap((model, index) => {
			const scores = [fuzzy(model.value, query), fuzzy(model.label, query)].flatMap(found => found === null ? [] : [found.score]);
			return scores.length === 0 ? [] : [{ model, index, score: Math.max(...scores) }];
		})
		.sort((a, b) => b.score - a.score || a.index - b.index)
		.map(entry => entry.model);
}

/**
 * Timber's label for a model, shown beside its value, without the value
 * Timber repeats in parentheses at its end. Null when nothing is left to add.
 */
export function modelNote(model: ArenaModel): string | null {
	const suffix = ` (${model.value})`;
	const note = (model.label.endsWith(suffix) ? model.label.slice(0, -suffix.length) : model.label).trim();
	return note === "" || note === model.value ? null : note;
}

/**
 * The quiet line in the open list, or null: that the models are being read,
 * that there are none to suggest, why they could not be read, or Timber's
 * advice. `name` is the tool's agent, such as Codex. Typing a model works
 * in every case.
 */
export function modelsNote(suggestions: ArenaModelSuggestions | undefined, name: string, matches: number, unmatched?: string): string | null {
	if (suggestions === undefined || suggestions.state === "reading") return `Reading ${name} models`;
	if (suggestions.state === "none") return `The Timber found suggests no ${name} models. Type one.`;
	if (suggestions.state === "failed") return `The ${name} models could not be read: ${suggestions.message} Type one.`;
	if (suggestions.models.length === 0) return suggestions.warning ?? `Timber knows no ${name} models to suggest. Type one.`;
	if (matches === 0) return unmatched ?? `No ${name} model Timber knows matches. Timber checks what is typed.`;
	return suggestions.warning;
}

/** What the Model field shows for its text and state. */
export interface ModelListView {
	/** Every model that matches, best first. */
	matches: ArenaModel[];
	/** The first `SHOWN_MODELS` of them, the rows of the list. */
	shown: ArenaModel[];
	note: string | null;
	/** Whether the list shows: only while the field has the keyboard, and until Escape or a pick. */
	open: boolean;
	/** The row marked by an arrow key, or -1 for none. */
	active: number;
}

export interface ModelFieldState {
	suggestions: ArenaModelSuggestions | undefined;
	toolName: string;
	value: string;
	focused: boolean;
	/** Escape or a pick closed the list, until the text changes or an arrow key opens it again. */
	closed: boolean;
	disabled: boolean;
	marked: number;
	/** The note where nothing listed matches, when it is not the arena's. */
	unmatched?: string | undefined;
}

/** The list for the Model field's state. */
export function modelListView(field: ModelFieldState): ModelListView {
	const models = field.suggestions?.state === "listed" ? field.suggestions.models : [];
	const matches = matchModels(models, field.value);
	const shown = matches.slice(0, SHOWN_MODELS);
	const note = modelsNote(field.suggestions, field.toolName, matches.length, field.unmatched);
	const open = field.focused && !field.closed && !field.disabled && (shown.length > 0 || note !== null);
	return { matches, shown, note, open, active: open && field.marked < shown.length ? field.marked : -1 };
}

/**
 * What a key pressed in the Model field does to the list, or null for a key
 * it leaves alone: an arrow marks the next or the one before, Enter takes
 * the marked model, and Escape closes an open list. Enter with none marked
 * and Escape with no list are left to the dialog, to submit or close it.
 */
export type ModelKeyAction = { kind: "mark"; step: 1 | -1 } | { kind: "pick"; model: ArenaModel } | { kind: "close" } | null;

export function modelKeyAction(key: string, view: ModelListView): ModelKeyAction {
	if ((key === "ArrowDown" || key === "ArrowUp") && view.shown.length > 0) return { kind: "mark", step: key === "ArrowDown" ? 1 : -1 };
	if (key === "Enter" && view.active >= 0) return { kind: "pick", model: view.shown[view.active]! };
	if (key === "Escape" && view.open) return { kind: "close" };
	return null;
}
