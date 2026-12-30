import { useEffect, useId, useState } from "react";
import type { AgentSetting } from "../../../shared/agent";
import { CHOP_DESCRIPTION_LIMIT, CHOP_KINDS, CHOP_TEXT_LIMIT, type ChopKind, type ChopList, type ListedChop, type PersonalChop, chopKindWord } from "../../../shared/chops";
import { SESSION_NAME_LIMIT } from "../../../shared/terminal";
import {
	CHOPS_NOT_READ_YET, CHOPS_SECTION_TEXT, type ChopDraft, type ChopDraftChange, type ChopsSwitches, addChopDraft, chopAgentOptions, chopRenamesUndone, chopsSectionChange, chopsSectionSave, chopDraftsOf, chopScopeOptions, chopsDraftModel, describeChopSource, describeChopsFile,
	describeOverride, editChopDraft, isBlankChopDraft, removeChopDraft,
} from "../../chop-format";
import { useAppState, useStore } from "../../store/react";
import { selectedWorktree, shownChopOrder, shownRecentChops } from "../../store/state";
import { usePendingFocus } from "./AgentsSection";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** The repository whose chops show, as drawn: the selected worktree's. */
export interface ChopsRepository {
	repositoryName: string;
	/** Null until the first read answered. */
	list: ChopList | null;
}

export interface ChopsSectionViewProps {
	drafts: readonly ChopDraft[];
	saved: readonly PersonalChop[];
	/** The switches as shown: what is saved, or what the person switched them to. */
	switches: ChopsSwitches;
	/** Whether the section's Save has something it can save: the switch, the rows, or both. */
	canSave: boolean;
	/** Why nothing here can be edited now, or null. */
	locked?: string | null;
	repositories: readonly { path: string; name: string }[];
	agents: readonly AgentSetting[];
	/** Null when no worktree is selected. */
	repository: ChopsRepository | null;
	save: SectionSave;
	onSwitch: (change: Partial<ChopsSwitches>) => void;
	onAdd: () => void;
	onEdit: (key: string, change: ChopDraftChange) => void;
	onRemove: (key: string) => void;
	onSave: () => void;
	onReadAgain: () => void;
}

/** One chop the repository's file shares, read-only, in a card: its name, kind, and where it stands, then its text. */
function RepositoryChopCard({ chop, meta, overridden }: { chop: ListedChop; meta: string; overridden: boolean }) {
	const fields = (
		<>
			<p className="chop-item-head"><span className="chop-item-name">{chop.name}</span> <span className="chop-item-meta">{chopKindWord(chop.kind)}, {meta}{chop.agent === null ? "" : `, for ${chop.agent}`}</span></p>
			{chop.description !== "" && <p className="field-hint">{chop.description}</p>}
			<pre className={overridden ? "dialog-command overridden" : "dialog-command"}>{chop.text}</pre>
		</>
	);
	return <SettingsCard fields={fields} />;
}

/** What reading the repository's chops came to: still reading, why none were read, or a missing or damaged file. */
function RepositoryReadLines({ list }: { list: ChopList | null }) {
	if (list === null) return <p className="dialog-note" role="status">Reading the chops</p>;
	if (list.outcome !== "listed") return <p className="dialog-note">{list.message}</p>;
	const line = describeChopsFile(list.file, list.path);
	if (line === null) return null;
	return <p className={line.tone === "problem" ? "field-error" : "field-hint"}>{line.text}</p>;
}

/** The repository's chops as cards: the file's, then the ones a personal chop overrides. Nothing while there are none. */
function RepositoryChopCards({ list }: { list: ChopList | null }) {
	if (list?.outcome !== "listed") return null;
	const fromFile = list.chops.filter(chop => chop.source === "repository-file");
	if (fromFile.length === 0 && list.overridden.length === 0) return null;
	return (
		<ul className="settings-cards chop-cards" aria-label="Chops from the repository">
			{fromFile.map(chop => <RepositoryChopCard key={chop.name} chop={chop} meta={describeChopSource(chop.source)} overridden={false} />)}
			{list.overridden.map(chop => <RepositoryChopCard key={`overridden-${chop.name}`} chop={chop} meta={describeOverride(chop.by)} overridden />)}
		</ul>
	);
}

/** "From the repository": the chops a repository shares in its main checkout, read-only, with the ones a personal chop overrides. */
function RepositoryChops({ repository, onReadAgain }: { repository: ChopsRepository | null; onReadAgain: () => void }) {
	return (
		<SettingsGroup title="From the repository" description={CHOPS_SECTION_TEXT.fromRepository} className="chops-from-repository">
			{repository === null
				? <p className="dialog-note">Select a worktree to see the chops its repository shares.</p>
				: (
					<>
						<div className="chop-actions">
							<button type="button" className="button quiet" onClick={onReadAgain}>Read again</button>
						</div>
						{repository.list?.outcome === "listed" && <p className="field-hint">{`${repository.repositoryName}: ${repository.list.path}`}</p>}
						<RepositoryReadLines list={repository.list} />
						<RepositoryChopCards list={repository.list} />
					</>
				)}
		</SettingsGroup>
	);
}

/** What is wrong with a chop of the person's own. A row just added is not wrong yet: it says what it needs without an alert. */
function ChopProblem({ draft, problem }: { draft: ChopDraft; problem: string | null }) {
	if (problem === null) return null;
	if (isBlankChopDraft(draft)) return <p className="field-hint">Type a name and a {draft.kind}, or remove this row.</p>;
	return <p className="field-error" role="alert">{problem}</p>;
}

interface ChopCardProps {
	draft: ChopDraft;
	index: number;
	problem: string | null;
	idPrefix: string;
	removeId: string;
	repositories: readonly { path: string; name: string }[];
	agents: readonly AgentSetting[];
	onEdit: (change: ChopDraftChange) => void;
	onRemove: () => void;
}

/** One of the person's own chops, in a card: name, kind, where it is for, the agent for a prompt, and Remove, then its text and description, then what is wrong with it. */
function ChopCard({ draft, index, problem, idPrefix, removeId, repositories, agents, onEdit, onRemove }: ChopCardProps) {
	const id = (part: string) => `${idPrefix}-${part}-${draft.key}`;
	const label = draft.name.trim() === "" ? `chop ${index + 1}` : draft.name.trim();
	const fields = (
		<>
			<div className="chop-row-fields">
				<div className="field chop-name">
					<label className="field-label" htmlFor={id("name")}>Name</label>
					<input
						id={id("name")}
						className="field-input"
						type="text"
						autoComplete="off"
						maxLength={SESSION_NAME_LIMIT}
						value={draft.name}
						aria-invalid={problem !== null}
						onChange={event => onEdit({ name: event.target.value })}
					/>
				</div>
				<div className="field chop-kind">
					<label className="field-label" htmlFor={id("kind")}>Kind</label>
					<select id={id("kind")} className="field-input" value={draft.kind} onChange={event => onEdit({ kind: event.target.value as ChopKind })}>
						{CHOP_KINDS.map(choice => <option key={choice} value={choice}>{chopKindWord(choice)}</option>)}
					</select>
				</div>
				<div className="field chop-scope">
					<label className="field-label" htmlFor={id("scope")}>For</label>
					<select id={id("scope")} className="field-input" value={draft.repository ?? ""} onChange={event => onEdit({ repository: event.target.value === "" ? null : event.target.value })}>
						{chopScopeOptions(repositories, draft.repository).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
					</select>
				</div>
				{draft.kind === "prompt" && (
					<div className="field chop-agent">
						<label className="field-label" htmlFor={id("agent")}>Agent</label>
						<select id={id("agent")} className="field-input" value={draft.agent ?? ""} onChange={event => onEdit({ agent: event.target.value === "" ? null : event.target.value })}>
							{chopAgentOptions(agents, draft.agent).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
						</select>
					</div>
				)}
				<button type="button" id={removeId} className="text-button chop-remove" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
			</div>
			<div className="field">
				<label className="field-label" htmlFor={id("text")}>{draft.kind === "command" ? "Command" : "Prompt"}</label>
				<textarea
					id={id("text")}
					className="field-input mono"
					rows={Math.min(8, Math.max(2, draft.text.split("\n").length))}
					spellCheck={draft.kind === "prompt"}
					maxLength={CHOP_TEXT_LIMIT}
					value={draft.text}
					aria-invalid={problem !== null}
					onChange={event => onEdit({ text: event.target.value })}
				/>
			</div>
			<div className="field">
				<label className="field-label" htmlFor={id("description")}>Description (optional)</label>
				<input
					id={id("description")}
					className="field-input"
					type="text"
					autoComplete="off"
					maxLength={CHOP_DESCRIPTION_LIMIT}
					value={draft.description}
					onChange={event => onEdit({ description: event.target.value })}
				/>
			</div>
			<ChopProblem draft={draft} problem={problem} />
		</>
	);
	return <SettingsCard fields={fields} />;
}

/** A switch of the Behaviour group, with its hint. */
function ChopSwitch({ label, hint, hintId, checked, onChange }: { label: string; hint: string; hintId: string; checked: boolean; onChange: (checked: boolean) => void }) {
	return (
		<div className="field">
			<label className="check">
				<input type="checkbox" role="switch" checked={checked} aria-describedby={hintId} onChange={event => onChange(event.target.checked)} />
				<span className="check-text">{label}</span>
			</label>
			<span id={hintId} className="field-hint">{hint}</span>
		</div>
	);
}

/** Why nothing in the section can be edited now, or nothing. */
function LockedNote({ locked }: { locked: string | null }) {
	if (locked === null) return null;
	return <p className="dialog-note" role="status">{locked}</p>;
}

/** Said when the person has no chops. While locked the rows are made from the defaults, so no rows says nothing. */
function NoOwnChops({ drafts, locked }: { drafts: readonly ChopDraft[]; locked: string | null }) {
	if (locked !== null || drafts.length > 0) return null;
	return <p className="dialog-note">You have no chops of your own.</p>;
}

/** Settings, Chops as drawn from its data, so it can be tested without a window. */
export function ChopsSectionView({ drafts, saved, switches, canSave, locked = null, repositories, agents, repository, save, onSwitch, onAdd, onEdit, onRemove, onSave, onReadAgain }: ChopsSectionViewProps) {
	const idPrefix = useId();
	const model = chopsDraftModel(drafts, saved);
	const addId = `${idPrefix}-add`;
	const removeId = (key: string) => `${idPrefix}-remove-${key}`;

	// As in Agents: after adding, focus goes to the new card's name; after removing, to the next card's Remove or to Add.
	const pendingFocus = usePendingFocus(drafts, idPrefix, addId);
	const add = () => {
		pendingFocus.current = { kind: "added" };
		onAdd();
	};
	const remove = (key: string) => {
		pendingFocus.current = { kind: "removed", index: drafts.findIndex(draft => draft.key === key) };
		onRemove(key);
	};

	return (
		<SettingsSection title="Chops" description={CHOPS_SECTION_TEXT.description} save={save} canSave={canSave} onSave={onSave} locked={locked !== null}>
			<LockedNote locked={locked} />
			<SettingsGroup title="Behaviour" description={CHOPS_SECTION_TEXT.behaviour}>
				<SettingsRows>
					<ChopSwitch label="Use chops" hint={CHOPS_SECTION_TEXT.useChopsHint} hintId={`${idPrefix}-use-hint`} checked={switches.useChops} onChange={useChops => onSwitch({ useChops })} />
					<ChopSwitch label="Play each chop's sound" hint={CHOPS_SECTION_TEXT.soundsHint} hintId={`${idPrefix}-sounds-hint`} checked={switches.playChopSounds} onChange={playChopSounds => onSwitch({ playChopSounds })} />
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Your chops" description={CHOPS_SECTION_TEXT.yourChops}>
				<div className="chop-actions">
					<button type="button" id={addId} className="button quiet" onClick={add}>Add a chop</button>
				</div>
				<NoOwnChops drafts={drafts} locked={locked} />
				<ul className="settings-cards chop-cards" aria-label="Your chops">
					{drafts.map((draft, index) => (
						<ChopCard
							key={draft.key}
							draft={draft}
							index={index}
							problem={model.rows[index]!.problem}
							idPrefix={idPrefix}
							removeId={removeId(draft.key)}
							repositories={repositories}
							agents={agents}
							onEdit={change => onEdit(draft.key, change)}
							onRemove={() => remove(draft.key)}
						/>
					))}
				</ul>
				{model.error !== null && (
					<div className="sidebar-error" role="alert">
						<p className="sidebar-error-title">Too many chops</p>
						<p className="sidebar-error-text">{model.error}</p>
					</div>
				)}
			</SettingsGroup>
			<RepositoryChops repository={repository} onReadAgain={onReadAgain} />
		</SettingsSection>
	);
}

/**
 * Settings, Chops: the person's own chops, edited row by row and saved with
 * the section's Save, and the chops the selected worktree's repository
 * shares in its main checkout, read-only. The store reads those for the
 * selected repository (`ChopsKeeper`), again when the file changes, and on
 * "Read again". Nothing can be edited before the saved settings are read,
 * since the rows are then made from the defaults. After a read that failed
 * it can: saving here is how a person recovers.
 */
export function ChopsSection() {
	const store = useStore();
	const state = useAppState();
	const saved = state.preferences.chops;
	const [shown, setShown] = useState<{ saved: readonly PersonalChop[]; drafts: ChopDraft[] }>(() => ({ saved, drafts: chopDraftsOf(saved) }));
	// Rows keep their keys while what is saved stays the same, so a field keeps its focus.
	const fromSaved = shown.saved === saved ? shown.drafts : chopDraftsOf(saved);
	if (shown.saved !== saved) setShown({ saved, drafts: fromSaved });
	// The rows only ever differ from what is saved by what the person did.
	const { draft: drafts, save, change, commit, reset } = useDraftSection(fromSaved);
	// Unset follows what is saved, so a switch only differs from it by what the person did.
	const [chosen, setChosen] = useState<Partial<ChopsSwitches>>({});
	const savedSwitches: ChopsSwitches = { useChops: state.preferences.useChops, playChopSounds: state.preferences.playChopSounds };
	const switches: ChopsSwitches = { ...savedSwitches, ...chosen };
	const pending = chopsSectionChange(chopsDraftModel(drafts, saved), saved, switches, savedSwitches);
	const locked = state.preferencesAtStart === null ? CHOPS_NOT_READ_YET : null;
	const canSave = locked === null && pending !== null;

	const selected = selectedWorktree(state);
	const repositoryPath = selected?.repository.path ?? null;

	const onSave = async () => {
		if (pending === null) return;
		// A renamed chop keeps its place and star in the chops panel, saved with it, from the order on screen.
		const { change: sent, renames } = chopsSectionSave(pending, shownChopOrder(store.getState()), saved, fromSaved, drafts, shownRecentChops(store.getState()));
		store.noteChopRenames(renames);
		await commit(sent, () => setChosen({}));
		// Nothing was renamed when the save failed, so the panel keeps the saved order by the names it lists.
		if (chopRenamesUndone(renames, store.getState().preferences.chops, pending)) store.noteChopRenames([]);
	};
	const view = state.chops !== null && state.chops.repository === repositoryPath ? state.chops.list : null;

	return (
		<ChopsSectionView
			drafts={drafts}
			saved={saved}
			switches={switches}
			canSave={canSave}
			locked={locked}
			repositories={state.repositories}
			agents={state.preferences.agents}
			repository={selected === null ? null : { repositoryName: selected.repository.name, list: view }}
			save={save}
			onSwitch={change => {
				setChosen(current => ({ ...current, ...change }));
				reset();
			}}
			onAdd={() => change(addChopDraft(drafts))}
			onEdit={(key, edit) => change(editChopDraft(drafts, key, edit))}
			onRemove={key => change(removeChopDraft(drafts, key))}
			onSave={() => void onSave()}
			onReadAgain={() => {
				if (repositoryPath !== null) void store.readChops(repositoryPath);
			}}
		/>
	);
}

/**
 * Reads the chops of the selected worktree's repository whenever another
 * repository is selected or the saved chops or file chop sounds change, for the "+" menu, the
 * palette, "Insert chop", the chops panel, and Settings, Chops. It draws
 * nothing.
 */
export function ChopsKeeper() {
	const store = useStore();
	const state = useAppState();
	const repositoryPath = selectedWorktree(state)?.repository.path ?? null;
	const saved = state.preferences.chops;
	// A file chop's sound is listed with it, so a change to the sounds reads the list again too.
	const fileSounds = state.preferences.fileChopSounds;
	useEffect(() => {
		if (repositoryPath !== null) void store.readChops(repositoryPath);
	}, [store, repositoryPath, saved, fileSounds]);
	return null;
}
