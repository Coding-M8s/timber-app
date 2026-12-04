import { useId, useState } from "react";
import {
	CHOP_SHORTCUT_IDS, SHORTCUT_LABELS, SHORTCUT_WORDS, type Chord, type ChordKeys, type ShortcutContext, type ShortcutId, type ShortcutSettings, chordOf, defaultChord, describeChord,
	pressedKeyProblem, reservedReason, resetShortcut, sameShortcuts, shortcutChord, shortcutProblem, withShortcut,
} from "../../../shared/shortcuts";
import type { ZoomStep } from "../../../shared/zoom";
import { isMac } from "../../platform";
import { zoomKey } from "../../zoom-keys";
import { useAppState } from "../../store/react";
import { type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** Said once, as the first group's line: a shortcut is taken from a program in a terminal too. */
export const TERMINAL_NOTE = "Each key in General, Panels, New, and Chops works in a terminal too, so the program there does not get it.";

/** What the Chops group says in place of its keys while "Use chops" is off. */
export const CHOPS_OFF_NOTE = "The chop shortcuts are listed here while Use chops is on, in Settings, Chops.";

/** What a field shows for a shortcut with no key. */
export const NO_KEY = "None";

/** What a field says under its key about the default: that it is the default, or what the default is. */
export function defaultNote(chord: Chord | null, id: ShortcutId, mac: boolean): string {
	const fallback = defaultChord(id);
	if (chord === fallback) return fallback === null ? "No key by default. Press one to set it." : "The default.";
	return fallback === null ? "The default is no key." : `The default is ${describeChord(fallback, mac)}.`;
}

/** The modifier keys, which a shortcut field lets pass while the chord is being pressed. */
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"]);

const ZOOM_WORDS: Readonly<Record<ZoomStep, string>> = { in: "zooms in", out: "zooms out", reset: "zooms back to 100%" };

/**
 * Why a pressed key cannot be a shortcut, or null when it can: as
 * `pressedKeyProblem` and `shortcutProblem` say, or, on a keyboard where
 * the chord types a zoom key's character (on AZERTY Ctrl and the 6 key
 * types Ctrl+-), that it zooms. The key a shortcut has already is no
 * problem.
 */
export function pressedShortcutProblem(event: ChordKeys, id: ShortcutId, settings: ShortcutSettings, context: ShortcutContext): string | null {
	const mac = context.mac ?? false;
	const pressed = chordOf(event, mac);
	if (pressed === null) {
		// A zoom key that is not one of the kept chords, such as Ctrl+Shift+= typing +, says it zooms.
		const zoom = zoomKey(event, mac);
		const kept = reservedReason(`Ctrl+${event.shiftKey ? "Shift+" : ""}${event.key}`, mac);
		return zoom !== null && kept === null ? `That key ${ZOOM_WORDS[zoom]}, so it cannot be a shortcut.` : pressedKeyProblem(event, mac);
	}
	if (pressed === shortcutChord(settings, id)) return null;
	const refused = shortcutProblem(id, pressed, settings, context);
	if (refused !== null) return refused;
	const zoom = zoomKey(event, mac);
	return zoom === null ? null : `On this keyboard ${describeChord(pressed, mac)} ${ZOOM_WORDS[zoom]}, so it cannot be the key that ${SHORTCUT_WORDS[id]}.`;
}

/** What a press or a Reset in a shortcut field does: the problem it says, or null, and the settings to change to, or null for none. */
export interface ShortcutChange {
	problem: string | null;
	next: ShortcutSettings | null;
}

/**
 * What a key pressed in a shortcut field does, or null for a key the field
 * lets pass: Tab, Escape, and the modifiers alone. A key refused says why;
 * a new key that can be the shortcut's is set.
 */
export function pressedShortcutChange(event: ChordKeys, id: ShortcutId, settings: ShortcutSettings, context: ShortcutContext): ShortcutChange | null {
	if (event.key === "Tab" || event.key === "Escape" || MODIFIER_KEYS.has(event.key)) return null;
	const problem = pressedShortcutProblem(event, id, settings, context);
	const pressed = chordOf(event, context.mac ?? false);
	const changes = problem === null && pressed !== null && pressed !== shortcutChord(settings, id);
	return { problem, next: changes ? withShortcut(settings, id, pressed) : null };
}

/** What Reset does: back to the default, or why not when another shortcut has it now. Going back to no key clashes with nothing. */
export function resetShortcutChange(id: ShortcutId, settings: ShortcutSettings, context: ShortcutContext): ShortcutChange {
	const fallback = defaultChord(id);
	const problem = fallback === null ? null : shortcutProblem(id, fallback, settings, context);
	return { problem, next: problem === null ? resetShortcut(settings, id) : null };
}

/** A group of shortcuts in Settings, Shortcuts: its heading and its keys, in the order shown. */
export interface ShortcutGroup {
	title: string;
	ids: readonly ShortcutId[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
	{ title: "General", ids: ["palette", "quick-open", "settings", "next-waiting", "next-working", "session-chips"] },
	{ title: "Panels", ids: ["files-panel", "changes-panel"] },
	{ title: "New", ids: ["new-worktree", "new-terminal", "new-agent-session"] },
	{ title: "Chops", ids: CHOP_SHORTCUT_IDS },
];

/** The groups Settings, Shortcuts shows, in order. While "Use chops" is off the Chops group lists no keys and says where they went. */
export function shortcutGroups(useChops: boolean): ShortcutGroup[] {
	return SHORTCUT_GROUPS.map(group => ({ title: group.title, ids: useChops ? group.ids : group.ids.filter(id => !CHOP_SHORTCUT_IDS.includes(id)) }));
}

/** The app's keys that cannot be changed, as Settings lists them in Fixed keys, under the ones that can. */
export function fixedKeys(mac: boolean): { keys: string; words: string }[] {
	return mac
		? [
			{ keys: "Cmd+Shift+[ and Cmd+Shift+]", words: "Go to the previous or next session of the worktree, from a terminal" },
			{ keys: "Cmd+C and Cmd+V", words: "Copy and paste in a terminal" },
			{ keys: "Cmd+=, Cmd+-, and Cmd+0", words: "Zoom in, zoom out, and back to 100%" },
		]
		: [
			{ keys: "Ctrl+PageUp and Ctrl+PageDown", words: "Go to the previous or next session of the worktree, from a terminal" },
			{ keys: "Ctrl+Shift+C and Ctrl+Shift+V", words: "Copy and paste in a terminal" },
			{ keys: "Ctrl+=, Ctrl+-, and Ctrl+0", words: "Zoom in, zoom out, and back to 100%" },
		];
}

/**
 * One shortcut, set by pressing it: the field shows the key as set, or
 * None, and takes the next Ctrl and a letter or digit, with or without
 * Shift, or Ctrl and a comma (Cmd on macOS), pressed in it. A key that is taken, by a terminal, the text
 * editor, text fields, zoom, or another shortcut, is refused with the
 * reason, and the key shown stays. Tab and
 * Escape do what they always do. Reset goes back to the default.
 */
export function ShortcutField({ id, settings, context, onChange }: { id: ShortcutId; settings: ShortcutSettings; context: ShortcutContext; onChange: (next: ShortcutSettings) => void }) {
	const fieldId = useId();
	const [problem, setProblem] = useState<string | null>(null);
	const mac = context.mac ?? false;
	const label = SHORTCUT_LABELS[id];
	const chord = shortcutChord(settings, id);
	const fallback = defaultChord(id);
	const isDefault = chord === fallback;
	return (
		<div className="field shortcut-field" data-shortcut={id}>
			<label className="field-label" htmlFor={fieldId}>{label}</label>
			<div className="shortcut-row">
				<input
					id={fieldId}
					className="field-input mono"
					type="text"
					readOnly
					value={chord === null ? NO_KEY : describeChord(chord, mac)}
					aria-describedby={`${fieldId}-hint`}
					aria-invalid={problem !== null}
					onKeyDown={event => {
						const change = pressedShortcutChange(event.nativeEvent, id, settings, context);
						if (change === null) return;
						event.preventDefault();
						setProblem(change.problem);
						if (change.next !== null) onChange(change.next);
					}}
					onBlur={event => {
						// The error stays while the keyboard goes to Reset, which may say its own.
						if (!(event.relatedTarget instanceof HTMLElement && event.currentTarget.parentElement?.contains(event.relatedTarget))) setProblem(null);
					}}
				/>
				{!isDefault && (
					<button
						type="button"
						className="button quiet"
						aria-label={`Reset ${label} to ${fallback === null ? "no key" : describeChord(fallback, mac)}`}
						onClick={() => {
							const change = resetShortcutChange(id, settings, context);
							setProblem(change.problem);
							if (change.next !== null) onChange(change.next);
						}}
					>
						Reset
					</button>
				)}
			</div>
			{problem === null
				? <span id={`${fieldId}-hint`} className="field-hint">{defaultNote(chord, id, mac)}</span>
				: <span id={`${fieldId}-hint`} className="field-error" role="alert">{problem}</span>}
		</div>
	);
}

/** A shortcut group's line: the terminal note for the first, where the chop shortcuts went for an empty Chops, or none. */
function groupLine(group: ShortcutGroup, first: boolean): { description?: string } {
	if (first) return { description: TERMINAL_NOTE };
	return group.ids.length === 0 ? { description: CHOPS_OFF_NOTE } : {};
}

export interface ShortcutsSectionViewProps {
	/** Whether to name the keys as on macOS: Cmd for Ctrl. */
	mac?: boolean;
	/** The keys as shown: what is saved, or what the person pressed. */
	shortcuts: ShortcutSettings;
	/** "Use chops" as saved: off, the chop shortcuts are not listed. */
	useChops: boolean;
	canSave: boolean;
	save: SectionSave;
	onChange: (next: ShortcutSettings) => void;
	onSave: () => void;
}

/** Settings, Shortcuts as drawn from its data, so it can be tested without a window. */
export function ShortcutsSectionView({ mac = false, shortcuts, useChops, canSave, save, onChange, onSave }: ShortcutsSectionViewProps) {
	const context: ShortcutContext = { mac, useChops };
	const modifier = mac ? "Cmd" : "Ctrl";
	return (
		<SettingsSection
			title="Shortcuts"
			description={`The app's keys, each ${modifier} and a letter or digit, with or without Shift, or ${modifier} and a comma. To change one, focus its field and press the new key; a key that is taken is refused with the reason.`}
			save={save}
			canSave={canSave}
			onSave={onSave}
		>
			{shortcutGroups(useChops).map((group, index) => (
				<SettingsGroup key={group.title} title={group.title} {...groupLine(group, index === 0)}>
					{group.ids.length > 0 && (
						<SettingsRows>
							{group.ids.map(id => <ShortcutField key={id} id={id} settings={shortcuts} context={context} onChange={onChange} />)}
						</SettingsRows>
					)}
				</SettingsGroup>
			))}
			<SettingsGroup title="Fixed keys" description="These follow the ways of terminals and browsers.">
				<dl className="settings-rows shortcut-fixed-list">
					{fixedKeys(mac).map(entry => (
						<div key={entry.keys} className="shortcut-fixed-row">
							<dt className="mono">{entry.keys}</dt>
							<dd>{entry.words}</dd>
						</div>
					))}
				</dl>
			</SettingsGroup>
		</SettingsSection>
	);
}

/**
 * Settings, Shortcuts: every app shortcut with its key as set, each changed
 * by pressing the new key or reset to its default, and saved with the
 * section's Save. It is the only section that saves `shortcuts`, so no two
 * drafts of them write over each other.
 */
export function ShortcutsSection() {
	const state = useAppState();
	const saved = state.preferences.shortcuts;
	const { draft, save, change, commit } = useDraftSection(saved);
	const mac = isMac();
	const canSave = !sameShortcuts(draft, saved);
	return (
		<ShortcutsSectionView
			mac={mac}
			shortcuts={draft}
			useChops={state.preferences.useChops}
			canSave={canSave}
			save={save}
			onChange={change}
			onSave={() => {
				if (canSave) void commit({ shortcuts: draft });
			}}
		/>
	);
}
