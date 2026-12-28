import { useId, useState } from "react";
import { ALERT_STATES, type AlertState } from "../../../shared/status-notices";
import { type NotificationsDraft, describeSoundOutcome, notificationsDraftOf, sameNotificationsDraft, toggleState, withStateSound } from "../../notifications-format";
import { useAppState, useStore } from "../../store/react";
import { SoundPicker } from "../SoundPicker";
import { SettingsLinks } from "./SettingsLinks";
import { type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

const STATE_LABELS: Record<AlertState, string> = {
	"needs-you": "Needs you",
	"done": "Done",
	"error": "Error",
	"crashed": "Crashed",
};

export interface NotificationsSectionViewProps {
	draft: NotificationsDraft;
	saved: NotificationsDraft;
	save: SectionSave;
	/** What went wrong with the last preview or file choice, or null. */
	problem: string | null;
	/** The file each state's row last chose, saved or not, so switching back to "Your own file" finds it. */
	customPaths: Partial<Record<AlertState, string>>;
	onEdit: (change: Partial<NotificationsDraft>) => void;
	onChooseFile: (state: AlertState) => void;
	onPlay: (state: AlertState) => void;
	onSave: () => void;
}

/** What Settings, Notifications says, in one place for the view and its tests. */
export const NOTIFICATIONS_TEXT = {
	description: "Which agent states show a desktop notification or play a sound, for a worktree that is not on screen. Agents that do not report their status themselves need a status hook, turned on in Agents.",
	hookLinks: "Status hooks",
	switchHint: "Never for the worktree on screen while the window has the focus. Clicking one shows the session.",
	soundRules: "Each state has its own sound, none until you choose one. One sound plays at a time, for at most 4 seconds. Your own file can be WAV, Ogg, FLAC, MP3, or AIFF.",
	notifyOff: "Desktop notifications are off, so no state notifies. Sounds do not need them, so they still play.",
	muteHint: "While an orchestrator runs, the workers it hands out say nothing when done or crashed, on this computer and on your phones. What needs you still does, and so does what waits on you in the run, as the Needs you row below says.",
} as const;

/** The Notifications section as drawn from its data, so it can be tested without a window. */
export function NotificationsSectionView({ draft, saved, save, problem, customPaths, onEdit, onChooseFile, onPlay, onSave }: NotificationsSectionViewProps) {
	const switchHintId = useId();
	const noteId = useId();
	const muteHintId = useId();
	const busy = save.state === "saving";
	const off = !draft.statusNotifications;
	return (
		<SettingsSection
			title="Notifications"
			description={NOTIFICATIONS_TEXT.description}
			related={<SettingsLinks label={NOTIFICATIONS_TEXT.hookLinks} sections={["agents"]} />}
			save={save}
			canSave={!sameNotificationsDraft(draft, saved)}
			onSave={onSave}
		>
			<SettingsGroup title="Desktop notifications">
				<SettingsRows>
					<div className="field">
						<label className="check">
							<input type="checkbox" role="switch" checked={draft.statusNotifications} disabled={busy} aria-describedby={off ? `${switchHintId} ${noteId}` : switchHintId} onChange={event => onEdit({ statusNotifications: event.target.checked })} />
							<span className="check-text">Show desktop notifications</span>
						</label>
						<span id={switchHintId} className="field-hint">{NOTIFICATIONS_TEXT.switchHint}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Orchestration">
				<SettingsRows>
					<div className="field">
						<label className="check">
							<input type="checkbox" role="switch" checked={draft.muteWorkerNotifications} disabled={busy} aria-describedby={muteHintId} onChange={event => onEdit({ muteWorkerNotifications: event.target.checked })} />
							<span className="check-text">Mute workers' notifications</span>
						</label>
						<span id={muteHintId} className="field-hint">{NOTIFICATIONS_TEXT.muteHint}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Per state" description={NOTIFICATIONS_TEXT.soundRules}>
				<SettingsRows>
					<fieldset className="settings-choice alert-states" aria-describedby={off ? noteId : undefined}>
						<legend className="field-label">When an agent</legend>
						<span className="alert-states-head alert-states-notify" aria-hidden="true">Notify</span>
						<span className="alert-states-head" aria-hidden="true">Sound</span>
						{ALERT_STATES.map(state => {
							const label = STATE_LABELS[state];
							const sound = draft.sounds[state];
							const customPath = customPaths[state];
							return (
								<div key={state} className="alert-state">
									<span className="alert-state-name" aria-hidden="true">{label}</span>
									<label className="check">
										<input
											type="checkbox"
											aria-label={`Notify: ${label}`}
											checked={draft.notifyStates.includes(state)}
											disabled={busy || off}
											onChange={event => onEdit({ notifyStates: toggleState(draft.notifyStates, state, event.target.checked) })}
										/>
									</label>
									<SoundPicker
										label={label}
										sound={sound}
										customPath={customPath}
										disabled={busy}
										onPick={picked => onEdit({ sounds: withStateSound(draft.sounds, state, picked) })}
										onChooseFile={() => onChooseFile(state)}
										onPlay={() => onPlay(state)}
									/>
								</div>
							);
						})}
						{/* After the rows, so turning the switch off moves none of them. */}
						{off && <p id={noteId} className="field-hint alert-states-note">{NOTIFICATIONS_TEXT.notifyOff}</p>}
					</fieldset>
				</SettingsRows>
				{problem !== null && <p className="field-error" role="alert">{problem}</p>}
			</SettingsGroup>
		</SettingsSection>
	);
}

/** The Notifications section of Settings: which states notify, and the sound each plays, saved with its own Save. */
export function NotificationsSection() {
	const store = useStore();
	const saved = notificationsDraftOf(useAppState().preferences);
	const { draft, save, change, commit } = useDraftSection(saved);
	const [chosenPaths, setChosenPaths] = useState<Partial<Record<AlertState, string>>>({});
	const [problem, setProblem] = useState<string | null>(null);
	const customPaths: Partial<Record<AlertState, string>> = {};
	for (const state of ALERT_STATES) {
		const savedSound = saved.sounds[state];
		const path = chosenPaths[state] ?? (savedSound?.kind === "custom" ? savedSound.path : undefined);
		if (path !== undefined) customPaths[state] = path;
	}

	const onEdit = (edit: Partial<NotificationsDraft>) => {
		change({ ...draft, ...edit });
		setProblem(null);
	};
	const onChooseFile = async (state: AlertState) => {
		const result = await store.chooseSoundFile();
		if (result.outcome === "chosen") {
			setChosenPaths(current => ({ ...current, [state]: result.path }));
			// From the draft as it is now, not as it was when the dialog opened, so changes made meanwhile are kept.
			change(current => ({ ...current, sounds: withStateSound(current.sounds, state, { kind: "custom", path: result.path }) }));
			setProblem(null);
		} else if (result.outcome === "refused") setProblem(`${STATE_LABELS[state]}: ${result.message}`);
	};
	const onPlay = async (state: AlertState) => {
		const sound = draft.sounds[state];
		if (sound === null) return;
		const said = describeSoundOutcome(await store.playSound(sound));
		setProblem(said === null ? null : `${STATE_LABELS[state]}: ${said}`);
	};
	const onSave = async () => {
		if (sameNotificationsDraft(draft, saved)) return;
		await commit({ ...draft });
	};

	return (
		<NotificationsSectionView
			draft={draft}
			saved={saved}
			save={save}
			problem={problem}
			customPaths={customPaths}
			onEdit={onEdit}
			onChooseFile={state => void onChooseFile(state)}
			onPlay={state => void onPlay(state)}
			onSave={() => void onSave()}
		/>
	);
}
