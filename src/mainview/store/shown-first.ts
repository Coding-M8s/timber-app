import type { SavePreferencesResult } from "../../shared/model";
import type { Preferences } from "../../shared/preferences";
import { latestReads } from "./latest-read";

/**
 * Shown-first preference: the one rule for a preference whose new value is
 * held while it is saved (see GLOSSARY.md). The value is pending, and shown
 * in place of the saved one, until the latest save of that preference answers.
 * A failed latest save shows the saved value again and is told once.
 *
 * The zoom is held but not shown: everything draws `preferences.zoom`, and the
 * pending value is only what the next zoom key steps from.
 *
 * Nothing here saves until the preferences were read, and nothing saves over
 * preferences that could not be read: the window holds the defaults then, and
 * each of these values is built from what the window holds.
 */

type ShownFirstKey = "chopOrder" | "recentChops" | "sidePanelOrder" | "changesSectionOrder" | "dialogFrames" | "zoom";

/** The values waiting for their save to answer. A preference with none is absent. */
export type ShownFirst = Partial<Pick<Preferences, ShownFirstKey>>;

interface ShownFirstState {
	shownFirst: ShownFirst;
	preferences: Preferences;
	preferencesAtStart: Preferences | null;
	preferencesProblem: string | null;
}

/** A preference as the latest choice has it: the pending value, or the saved one. */
export function shownFirstValue<Key extends ShownFirstKey>(state: Pick<ShownFirstState, "shownFirst" | "preferences">, key: Key): Preferences[Key] {
	return (state.shownFirst as Partial<Preferences>)[key] ?? state.preferences[key];
}

const NOT_READ_YET = "The saved settings have not been read yet.";
const UNREADABLE = "The saved settings could not be read. Open Settings to see why.";

interface Dependencies {
	state: () => ShownFirstState;
	update: (patch: { shownFirst: ShownFirst }) => void;
	savePreferences: (change: Partial<Preferences>) => Promise<SavePreferencesResult>;
	/** Say that a save failed. */
	tell: (text: string) => void;
}

export function createShownFirst({ state, update, savePreferences, tell }: Dependencies) {
	const saves = latestReads<ShownFirstKey>();

	/**
	 * Why nothing can be saved now, or null. Unreadable preferences are told,
	 * after `failure`. Before the first read answers, which takes a moment at
	 * the start, nothing is said.
	 */
	function refusal(failure?: string): string | null {
		const { preferencesAtStart, preferencesProblem } = state();
		if (preferencesAtStart === null) return NOT_READ_YET;
		if (preferencesProblem === null) return null;
		if (failure !== undefined) tell(`${failure} ${UNREADABLE}`);
		return UNREADABLE;
	}

	/**
	 * Hold `value` as the preference and save it, with `also` in the same
	 * write. `failure` says what could not be saved. Without it nothing is
	 * told, and the caller says it from the result.
	 */
	async function save<Key extends ShownFirstKey>(key: Key, value: Preferences[Key], { failure, also }: { failure?: string; also?: Omit<Partial<Preferences>, Key> } = {}): Promise<SavePreferencesResult> {
		const refused = refusal(failure);
		if (refused !== null) return { outcome: "failed", message: refused };
		const ticket = saves.begin(key);
		update({ shownFirst: { ...state().shownFirst, [key]: value } });
		const result = await savePreferences({ ...also, [key]: value });
		if (!ticket.latest()) return result;
		const { [key]: _answered, ...waiting } = state().shownFirst;
		update({ shownFirst: waiting });
		if (result.outcome === "failed" && failure !== undefined) tell(`${failure} ${result.message}`);
		return result;
	}

	return { save, refusal };
}
