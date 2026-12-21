import { useEffect, useId, useState } from "react";
import { DEFAULT_TERMINAL_FONT, TERMINAL_CURSORS, type TerminalAppearance } from "../../../shared/terminal-appearance";
import type { Preferences } from "../../../shared/preferences";
import { useAppState, useStore } from "../../store/react";
import { type KeptSessionsPlan, SESSION_NAMINGS, type SessionNaming } from "../../../shared/terminal";
import { KEEP_SESSIONS_HINT, KEEP_SESSIONS_LABEL, QUIT_GROUP_TEXT, QUIT_GROUP_TITLE, RECORDINGS_GROUP_TEXT, RECORDINGS_GROUP_TITLE, RECORD_TERMINALS_HINT, RECORD_TERMINALS_LABEL, backgroundCount, describeBackgroundSessions, describeStopResult } from "../../kept-sessions-format";
import { CTRL_COPY_PASTE_HINT, CTRL_COPY_PASTE_LABEL, CTRL_COPY_PASTE_MAC, COPY_PASTE_GROUP_TITLE, EMOJI_GROUP_TITLE, EMOJI_WIDTH_HINT, EMOJI_WIDTH_LABEL, PROGRAM_COPY_HINT, PROGRAM_COPY_LABEL, keptTerminalCount } from "../../terminal-format";
import { TERMINAL_FIND_GROUP_TITLE, TERMINAL_FIND_LABEL, terminalFindHint } from "../../terminal-find-format";
import { shortcutKeys } from "../../../shared/shortcuts";
import { isMac } from "../../platform";
import {
	NEW_SESSIONS_TEXT, SESSION_NAMING_HINTS, SESSION_NAMING_LABELS, TERMINAL_APPEARANCE_TEXT, TERMINAL_CURSOR_HINTS, TERMINAL_CURSOR_LABELS, TERMINAL_FONT_HINT,
	TERMINAL_SECTION_DESCRIPTION, TERMINAL_SIZE_HINT, type TerminalDraft, missingFontNote, terminalDraftModel, terminalDraftOf,
} from "../../terminal-appearance-format";
import { terminalFontInstalled } from "../../terminal-look";
import { FieldNote, type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** The group "When Timber quits", as drawn from its data. */
export interface KeepSessionsView {
	/** Whether the switch is on, as chosen. */
	checked: boolean;
	/** Why sessions cannot be kept here, or null where they can. */
	unavailable: string | null;
	/** How many sessions run in the background. */
	background: number;
	/** What the last Stop all said, or null. */
	stopped: string | null;
	stopping: boolean;
	onChange: (checked: boolean) => void;
	onStop: () => void;
}

/** The group "Copy and paste", as drawn from its data. */
export interface CopyPasteView {
	mac: boolean;
	/** Whether Ctrl+C and Ctrl+V copy and paste, as chosen. Off and disabled on macOS. */
	ctrlKeys: boolean;
	onCtrlKeys: (checked: boolean) => void;
	/** Whether programs may copy to the clipboard, as chosen. */
	programs: boolean;
	onPrograms: (checked: boolean) => void;
}

export interface TerminalSectionViewProps {
	draft: TerminalDraft;
	saved: TerminalAppearance;
	/** How new sessions are named, as chosen, and as saved. */
	naming: SessionNaming;
	savedNaming: SessionNaming;
	save: SectionSave;
	/** Whether the typed font is on this computer. */
	fontInstalled: boolean;
	onEdit: (change: Partial<TerminalDraft>) => void;
	onNaming: (naming: SessionNaming) => void;
	onSave: () => void;
	/** Whether one of the section's switches differs from what is saved. */
	keepChanged?: boolean;
	/** The group "When Timber quits". Left out, the section shows none. */
	keep?: KeepSessionsView;
	/** The group "Recordings": whether the app records, as chosen. Left out, the section shows none. */
	record?: { checked: boolean; onChange: (checked: boolean) => void };
	/** The group "Copy and paste". Left out, the section shows none. */
	copyPaste?: CopyPasteView;
	/** The group "Find": whether text can be found in a terminal, as chosen, and the key that opens it. Left out, the section shows none. */
	find?: { checked: boolean; keys: string; onChange: (checked: boolean) => void };
	/** The group "Emoji": whether emoji take the cells agents count, as chosen. Left out, the section shows none. */
	emoji?: { checked: boolean; onChange: (checked: boolean) => void };
}

/** Whether there is something to save, and the appearance can be: a changed font or size, naming, or choice to keep sessions. */
function canSaveSection(model: ReturnType<typeof terminalDraftModel>, namingChanged: boolean, keepChanged: boolean): boolean {
	return model.appearance !== null && (model.canSave || namingChanged || keepChanged);
}

/** The section's switches, on or off. */
type TerminalSwitches = Pick<Preferences, "keepSessions" | "recordTerminals" | "terminalCtrlCopyPaste" | "terminalProgramCopy" | "terminalFind" | "terminalGraphemes">;

/** Whether a switch differs from what is saved. */
export function switchesDiffer(chosen: TerminalSwitches, saved: TerminalSwitches): boolean {
	return (Object.keys(saved) as (keyof TerminalSwitches)[]).some(name => chosen[name] !== saved[name]);
}

/** The Terminal section as drawn from its data, so it can be tested without a window. */
export function TerminalSectionView({ draft, saved, naming, savedNaming, save, fontInstalled, onEdit, onNaming, onSave, keepChanged = false, keep, record, copyPaste, find, emoji }: TerminalSectionViewProps) {
	const fontId = useId();
	const fontNoteId = useId();
	const model = terminalDraftModel(draft, saved);
	const missing = model.fontError === null ? missingFontNote(draft.fontFamily, fontInstalled) : null;
	return (
		<SettingsSection
			title="Terminal"
			description={TERMINAL_SECTION_DESCRIPTION}
			save={save}
			canSave={canSaveSection(model, naming !== savedNaming, keepChanged)}
			onSave={onSave}
		>
			<SettingsGroup title="Appearance" description={TERMINAL_APPEARANCE_TEXT}>
				<SettingsRows>
					<div className="field">
						<label className="field-label" htmlFor={fontId}>Font</label>
						<input
							id={fontId}
							className="field-input"
							type="text"
							autoComplete="off"
							spellCheck={false}
							placeholder={DEFAULT_TERMINAL_FONT}
							aria-describedby={fontNoteId}
							aria-invalid={model.fontError !== null}
							value={draft.fontFamily}
							onChange={event => onEdit({ fontFamily: event.target.value })}
						/>
						<FieldNote id={fontNoteId} error={model.fontError ?? missing} hint={TERMINAL_FONT_HINT} alert={model.fontError !== null} />
					</div>
					<TextSizeField size={draft.fontSize} error={model.sizeError} onEdit={onEdit} />
					<CursorChoice cursor={draft.cursor} onEdit={onEdit} />
				</SettingsRows>
			</SettingsGroup>
			<CopyPasteGroup copyPaste={copyPaste} />
			<FindGroup find={find} />
			<EmojiGroup emoji={emoji} />
			<NewSessionsGroup naming={naming} onNaming={onNaming} />
			<KeepSessionsGroup keep={keep} />
			<RecordingsGroup record={record} />
		</SettingsSection>
	);
}

function CursorChoice({ cursor, onEdit }: { cursor: TerminalDraft["cursor"]; onEdit: (edit: Partial<TerminalDraft>) => void }) {
	return (
		// In a row of its own: a fieldset's top border would be drawn through its legend.
		<div>
			<fieldset className="settings-choice">
				<legend className="field-label">Cursor</legend>
				{TERMINAL_CURSORS.map(option => (
					<label key={option} className="check">
						<input type="radio" name="terminal-cursor" value={option} checked={cursor === option} onChange={() => onEdit({ cursor: option })} />
						<span className="check-text">
							{TERMINAL_CURSOR_LABELS[option]}
							<span className="check-hint">{TERMINAL_CURSOR_HINTS[option]}</span>
						</span>
					</label>
				))}
			</fieldset>
		</div>
	);
}

function TextSizeField({ size, error, onEdit }: { size: TerminalDraft["fontSize"]; error: string | null; onEdit: TerminalSectionViewProps["onEdit"] }) {
	const sizeId = useId();
	const sizeNoteId = useId();
	return (
		<div className="field">
			<label className="field-label" htmlFor={sizeId}>Text size</label>
			<input
				id={sizeId}
				className="field-input"
				type="text"
				inputMode="numeric"
				autoComplete="off"
				aria-describedby={sizeNoteId}
				aria-invalid={error !== null}
				value={size}
				onChange={event => onEdit({ fontSize: event.target.value })}
			/>
			<FieldNote id={sizeNoteId} error={error} hint={TERMINAL_SIZE_HINT} alert />
		</div>
	);
}

function CopyPasteGroup({ copyPaste }: { copyPaste: TerminalSectionViewProps["copyPaste"] }) {
	if (copyPaste === undefined) return null;
	const { mac, ctrlKeys, onCtrlKeys, programs, onPrograms } = copyPaste;
	return (
		<SettingsGroup title={COPY_PASTE_GROUP_TITLE}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={ctrlKeys && !mac} disabled={mac} onChange={event => onCtrlKeys(event.target.checked)} />
					<span className="check-text">
						{CTRL_COPY_PASTE_LABEL}
						<span className="check-hint">{mac ? CTRL_COPY_PASTE_MAC : CTRL_COPY_PASTE_HINT}</span>
					</span>
				</label>
				<label className="check">
					<input type="checkbox" checked={programs} onChange={event => onPrograms(event.target.checked)} />
					<span className="check-text">
						{PROGRAM_COPY_LABEL}
						<span className="check-hint">{PROGRAM_COPY_HINT}</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

function FindGroup({ find }: { find: TerminalSectionViewProps["find"] }) {
	if (find === undefined) return null;
	return (
		<SettingsGroup title={TERMINAL_FIND_GROUP_TITLE}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={find.checked} onChange={event => find.onChange(event.target.checked)} />
					<span className="check-text">
						{TERMINAL_FIND_LABEL}
						<span className="check-hint">{terminalFindHint(find.keys)}</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

function EmojiGroup({ emoji }: { emoji: TerminalSectionViewProps["emoji"] }) {
	if (emoji === undefined) return null;
	return (
		<SettingsGroup title={EMOJI_GROUP_TITLE}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={emoji.checked} onChange={event => emoji.onChange(event.target.checked)} />
					<span className="check-text">
						{EMOJI_WIDTH_LABEL}
						<span className="check-hint">{EMOJI_WIDTH_HINT}</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

function NewSessionsGroup({ naming, onNaming }: { naming: SessionNaming; onNaming: (naming: SessionNaming) => void }) {
	return (
		<SettingsGroup title="New sessions" description={NEW_SESSIONS_TEXT}>
			<SettingsRows>
				<fieldset className="settings-choice">
					<legend className="field-label">Name new sessions after</legend>
					{SESSION_NAMINGS.map(option => (
						<label key={option} className="check">
							<input type="radio" name="session-naming" value={option} checked={naming === option} onChange={() => onNaming(option)} />
							<span className="check-text">
								{SESSION_NAMING_LABELS[option]}
								<span className="check-hint">{SESSION_NAMING_HINTS[option]}</span>
							</span>
						</label>
					))}
				</fieldset>
			</SettingsRows>
		</SettingsGroup>
	);
}

function RecordingsGroup({ record }: { record: TerminalSectionViewProps["record"] }) {
	if (record === undefined) return null;
	return (
		<SettingsGroup title={RECORDINGS_GROUP_TITLE} description={RECORDINGS_GROUP_TEXT}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={record.checked} onChange={event => record.onChange(event.target.checked)} />
					<span className="check-text">
						{RECORD_TERMINALS_LABEL}
						<span className="check-hint">{RECORD_TERMINALS_HINT}</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

function KeepSessionsGroup({ keep }: { keep: TerminalSectionViewProps["keep"] }) {
	if (keep === undefined) return null;
	const background = describeBackgroundSessions(keep.background);
	return (
		<SettingsGroup title={QUIT_GROUP_TITLE} description={QUIT_GROUP_TEXT}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={keep.checked} disabled={keep.unavailable !== null} onChange={event => keep.onChange(event.target.checked)} />
					<span className="check-text">
						{KEEP_SESSIONS_LABEL}
						<span className="check-hint">{keep.unavailable ?? KEEP_SESSIONS_HINT}</span>
					</span>
				</label>
				{background !== null && (
					<div className="field">
						<p className="field-label">{background}</p>
						<div className="button-row">
							<button type="button" className="button quiet" disabled={keep.stopping} onClick={keep.onStop}>Stop all</button>
						</div>
					</div>
				)}
				{keep.stopped !== null && <p className="field-hint" role="status">{keep.stopped}</p>}
			</SettingsRows>
		</SettingsGroup>
	);
}

/** The Terminal section of Settings: the font, the text size, the cursor's shape, and how new sessions are named, saved with its own Save. */
export function TerminalSection() {
	const preferences = useAppState().preferences;
	const saved = preferences.terminal;
	const savedNaming = preferences.sessionNames;
	const { draft, save, change, commit, reset } = useDraftSection(terminalDraftOf(saved));
	// Null follows what is saved, so the choice only ever differs from it by what the person did.
	const [editedNaming, setEditedNaming] = useState<SessionNaming | null>(null);
	const naming = editedNaming ?? savedNaming;
	const { terminals } = useAppState();
	const store = useStore();
	const savedSwitches: TerminalSwitches = { keepSessions: preferences.keepSessions, recordTerminals: preferences.recordTerminals, terminalCtrlCopyPaste: preferences.terminalCtrlCopyPaste, terminalProgramCopy: preferences.terminalProgramCopy, terminalFind: preferences.terminalFind, terminalGraphemes: preferences.terminalGraphemes };
	const [editedSwitches, setEditedSwitches] = useState<Partial<TerminalSwitches>>({});
	const switches = { ...savedSwitches, ...editedSwitches };
	const switchesChanged = switchesDiffer(switches, savedSwitches);
	const onSwitch = (edit: Partial<TerminalSwitches>) => {
		setEditedSwitches({ ...editedSwitches, ...edit });
		reset();
	};
	const [plan, setPlan] = useState<KeptSessionsPlan | null>(null);
	const [stopped, setStopped] = useState<string | null>(null);
	const [stopping, setStopping] = useState(false);
	useEffect(() => {
		let current = true;
		void store.keptSessionsPlan().then(next => current && setPlan(next));
		return () => {
			current = false;
		};
	}, [store, terminals]);
	const stopAll = async () => {
		setStopping(true);
		try {
			setStopped(describeStopResult(await store.stopKeptSessions()));
			setPlan(await store.keptSessionsPlan());
		} finally {
			setStopping(false);
		}
	};

	const onEdit = (edit: Partial<TerminalDraft>) => change({ ...draft, ...edit });
	const onNaming = (next: SessionNaming) => {
		setEditedNaming(next);
		reset();
	};
	const onSave = async () => {
		const model = terminalDraftModel(draft, saved);
		if (!canSaveSection(model, naming !== savedNaming, switchesChanged)) return;
		await commit({ terminal: model.appearance!, sessionNames: naming, ...switches }, () => {
			setEditedNaming(null);
			setEditedSwitches({});
		});
	};

	return (
		<TerminalSectionView
			draft={draft}
			saved={saved}
			naming={naming}
			savedNaming={savedNaming}
			save={save}
			fontInstalled={terminalFontInstalled(draft.fontFamily.trim())}
			onEdit={onEdit}
			onNaming={onNaming}
			onSave={() => void onSave()}
			keepChanged={switchesChanged}
			keep={{
				checked: switches.keepSessions,
				unavailable: plan !== null && !plan.available ? plan.reason : null,
				background: backgroundCount(keptTerminalCount(terminals), plan),
				stopped,
				stopping,
				onChange: keepSessions => onSwitch({ keepSessions }),
				onStop: () => void stopAll(),
			}}
			record={{
				checked: switches.recordTerminals,
				onChange: recordTerminals => onSwitch({ recordTerminals }),
			}}
			copyPaste={{
				mac: isMac(),
				ctrlKeys: switches.terminalCtrlCopyPaste,
				onCtrlKeys: terminalCtrlCopyPaste => onSwitch({ terminalCtrlCopyPaste }),
				programs: switches.terminalProgramCopy,
				onPrograms: terminalProgramCopy => onSwitch({ terminalProgramCopy }),
			}}
			find={{
				checked: switches.terminalFind,
				keys: shortcutKeys(preferences.shortcuts, "terminal-find", isMac()),
				onChange: terminalFind => onSwitch({ terminalFind }),
			}}
			emoji={{
				checked: switches.terminalGraphemes,
				onChange: terminalGraphemes => onSwitch({ terminalGraphemes }),
			}}
		/>
	);
}
