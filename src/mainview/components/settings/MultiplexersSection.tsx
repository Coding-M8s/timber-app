// Whole file. The Multiplexers section of Settings: rows like the Agents section's, with another list.
import { useId, useState } from "react";
import { type AgentSetting } from "../../../shared/agent";
import type { AgentDraft } from "../../agent-format";
import { type MultiplexersDraftModel, multiplexerPresetsToAdd, multiplexersDraftModel } from "../../multiplexer-format";
import { useAppState } from "../../store/react";
import { NameCommandFields, draftHandlers, useSavedDrafts } from "./AgentDraftRows";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsSection, useSectionSave } from "./SettingsSection";

const DESCRIPTION = "Terminal multiplexers, such as Zellij or tmux, that the + menu of a worktree's sessions starts, each in a session of its own in the worktree's folder. The app starts the command without a shell and never reads or answers what a multiplexer prints.";
const HINT = "The executable first, found on the PATH the app was started with, or a full path. Quotes group words with spaces. An argument that is {session}, or holds it, gets a name made from the repository and the worktree's branch, so a worktree always attaches to its own session. Nothing else is special, and nothing else is added to the command.";

/** The one line under the Multiplexers section. */
export const MULTIPLEXERS_HELP = "One chip runs the whole multiplexer, so its panes get no chips of their own. Zellij reports one status for all its panes, tmux none. Closing the chip leaves the multiplexer's sessions running.";

export interface MultiplexersSectionViewProps {
	drafts: readonly AgentDraft[];
	model: MultiplexersDraftModel;
	save: SectionSave;
	onAdd: (preset?: AgentSetting) => void;
	onEdit: (key: string, change: { name?: string; command?: string }) => void;
	onRemove: (key: string) => void;
	onSave: () => void;
}

const blank = (draft: AgentDraft) => draft.name.trim() === "" && draft.command.trim() === "";

/** The Multiplexers section as drawn from its data, so it can be tested without a window. */
export function MultiplexersSectionView({ drafts, model, save, onAdd, onEdit, onRemove, onSave }: MultiplexersSectionViewProps) {
	const hintId = useId();
	const idPrefix = useId();
	const presets = multiplexerPresetsToAdd(drafts);
	return (
		<SettingsSection title="Multiplexers" description={DESCRIPTION} save={save} canSave={model.canSave} onSave={onSave}>
			<SettingsGroup title="Your multiplexers" description="The executable first, then its words, as you would type them.">
				<p id={hintId} className="field-hint">{HINT}</p>
				<div className="agent-add">
					{presets.map(preset => (
						<button key={preset.name} type="button" className="button quiet" onClick={() => onAdd(preset)}>Add {preset.name}</button>
					))}
					<button type="button" className="button quiet" onClick={() => onAdd()}>Add another multiplexer</button>
				</div>
				{drafts.length === 0 && <p className="dialog-note">No multiplexers. The + menu offers none.</p>}
				<ul className="settings-cards agent-cards" aria-label="Multiplexers">
					{drafts.map((draft, index) => {
						const row = model.rows[index]!;
						const label = draft.name.trim() === "" ? `multiplexer ${index + 1}` : draft.name.trim();
						return (
							<SettingsCard
								key={draft.key}
								fields={(
									<>
										<NameCommandFields draft={draft} idPrefix={idPrefix} hintId={hintId} invalid={row.problem !== null} label={label} onEdit={onEdit} onRemove={() => onRemove(draft.key)} />
										{/* A row just added is not wrong yet: it says what it needs without an alert. */}
										{row.problem !== null && blank(draft) && <p className="field-hint">Type a name and a command, or remove this row.</p>}
										{row.problem !== null && !blank(draft) && <p className="field-error" role="alert">{row.problem}</p>}
									</>
								)}
								status={row.problem === null && row.example !== null ? <pre className="dialog-command" aria-label={`Command of ${label}`}>{row.example}</pre> : undefined}
							/>
						);
					})}
				</ul>
				{model.error !== null && (
					<div className="sidebar-error" role="alert">
						<p className="sidebar-error-title">Too many multiplexers</p>
						<p className="sidebar-error-text">{model.error}</p>
					</div>
				)}
				<p className="field-hint">{MULTIPLEXERS_HELP}</p>
			</SettingsGroup>
		</SettingsSection>
	);
}

export function MultiplexersSection() {
	const state = useAppState();
	const saved = state.preferences.multiplexers;
	const agentNames = state.preferences.agents.map(agent => agent.name);
	const [edited, setEdited] = useState<AgentDraft[] | null>(null);
	const fromSaved = useSavedDrafts(saved);
	const drafts = edited ?? fromSaved;
	const { save, run, reset } = useSectionSave();
	const model = multiplexersDraftModel(drafts, saved, agentNames);

	const change = (next: AgentDraft[]) => {
		setEdited(next);
		reset();
	};
	const onSave = async () => {
		if (!model.canSave) return;
		if (await run({ multiplexers: model.multiplexers })) setEdited(null);
	};

	return (
		<MultiplexersSectionView
			drafts={drafts}
			model={model}
			save={save}
			{...draftHandlers(drafts, change)}
			onSave={() => void onSave()}
		/>
	);
}
