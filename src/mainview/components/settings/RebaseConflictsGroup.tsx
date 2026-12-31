import { type ReactNode, useId, useRef, useState } from "react";
import { REPOSITORY_CONFIG_FILE, type TimberConfigScope, type TimberSettingsSnapshot, invalidFieldsAt } from "../../../shared/timber-config";
import { type GroupOutcome, IDLE_OUTCOME, type HandoffField, groupMessages, handoffFieldOf, handoffMismatch, outcomeOfSave, withResolveHandoff } from "../../timber-settings-format";
import { useAppState, useStore } from "../../store/react";
import { SettingsGroup, SettingsRows } from "./SettingsSection";
import { ReadFailureRows, TimberGroupForm, useTimberRead } from "./TimberSections";

/** What the Rebase conflicts group says it sets, once for both scopes. */
export const REBASE_CONFLICTS_TEXT = {
	machine: "How timber rebase --resolve hands a paused rebase's conflicts to this machine's coding assistant. Without it, the Rebase dialog offers only Send to agent, which backs the worktree up and pastes the conflicts into an agent you pick.",
	repository: "For a repository with its own coding assistant in its .timber.toml, which takes the machine's place.",
	repositoryTitle: "Rebase conflicts in this repository",
	shared: `A ${REPOSITORY_CONFIG_FILE} that Git tracks reaches your teammates' Timber too, and Timber releases before resolve_handoff refuse the whole file. The machine defaults are the safer place.`,
	label: "Resolve rebase conflicts as",
	noRepository: "Add a repository to set its handoff.",
} as const;

/** The one field Rebase conflicts draws: Timber's messages about it are marked there, and the rest shown under the group. */
const HANDOFF_PATH = "agent.resolve_handoff";

/**
 * Settings, Agents' Rebase conflicts (issue 779): Timber's
 * `[agent].resolve_handoff` for the machine and for one repository, each
 * read and saved through Timber on its own, as Timber's groups are. Only
 * that key changes; every other key, in `[agent]` and outside it, goes back
 * as read. The repository is the one Settings was opened for, or the
 * selected worktree's, or the first. Opened at this group, as the Rebase
 * dialog's link opens it, its first title takes the focus once read.
 */
export function RebaseConflictsGroups() {
	const state = useAppState();
	const asked = state.dialog?.kind === "settings" ? state.dialog : null;
	const repository = [asked?.repository, state.selection?.repository, state.repositories[0]?.path]
		.find(path => path !== undefined && state.repositories.some(candidate => candidate.path === path)) ?? null;
	const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? null;
	// The Rebase dialog's link asks for the scope whose [agent] is in effect for its repository.
	const focus = asked?.group ?? null;
	return (
		<>
			<HandoffScope scope="machine" repository={null} name={null} title="Rebase conflicts" focus={focus === "rebase-conflicts"} />
			{repository === null
				? <HandoffMessage name={null} scope="repository" title={REBASE_CONFLICTS_TEXT.repositoryTitle}><p className="dialog-note">{REBASE_CONFLICTS_TEXT.noRepository}</p></HandoffMessage>
				: <HandoffScope key={repository} scope="repository" repository={repository} name={name ?? repository} title={REBASE_CONFLICTS_TEXT.repositoryTitle} focus={focus === "rebase-conflicts-repository"} />}
		</>
	);
}

export interface HandoffScopeProps {
	scope: TimberConfigScope;
	repository: string | null;
	/** The repository's name, which its group's line starts with, so the fixed heading still says which one it is. */
	name: string | null;
	title: string;
	/** Take the focus to the title once read. */
	focus: boolean;
}

function HandoffScope({ scope, repository, name, title, focus }: HandoffScopeProps) {
	const request = scope === "repository" && repository === null ? null : { scope, repository };
	const [{ result, reading }, readAgain] = useTimberRead(request, `${scope}\n${repository ?? ""}`);
	const titleRef = useFocusOnce(focus);
	if (result === null) return <HandoffMessage scope={scope} name={name} title={title}><p className="dialog-note" role="status">Reading</p></HandoffMessage>;
	if (result.outcome !== "read") {
		return <HandoffMessage scope={scope} name={name} title={title} titleRef={titleRef}><ReadFailureRows failure={result.failure} reading={reading} readAgain={readAgain} /></HandoffMessage>;
	}
	return <HandoffForm scope={scope} repository={repository} name={name} title={title} focus={focus} settings={result.settings} readAgain={readAgain} />;
}

/** The group's line under its title, which starts with the repository's name when there is one. */
function handoffDescription(scope: TimberConfigScope, name: string | null): string {
	return name === null ? REBASE_CONFLICTS_TEXT[scope] : `${name}. ${REBASE_CONFLICTS_TEXT[scope]}`;
}

/** A scope's group while it has no choice to draw: being read, not read, or with no repository to read. */
export function HandoffMessage({ scope, name, title, titleRef, children }: Pick<HandoffScopeProps, "scope" | "name" | "title"> & { titleRef?: (element: HTMLHeadingElement | null) => void; children: ReactNode }) {
	return (
		<SettingsGroup title={title} description={handoffDescription(scope, name)} {...(titleRef === undefined ? {} : { titleRef })}>
			<SettingsRows>{children}</SettingsRows>
		</SettingsGroup>
	);
}

export interface HandoffFormProps extends HandoffScopeProps {
	settings: TimberSettingsSnapshot;
	readAgain: () => Promise<void>;
}

/** One scope's handoff once read: the choice, what came of the last save, and Save. */
export function HandoffForm({ scope, repository, name, title, focus, settings, readAgain }: HandoffFormProps) {
	const store = useStore();
	const [choice, setChoice] = useState<string | null>(null);
	const [outcome, setOutcome] = useState<GroupOutcome>(IDLE_OUTCOME);
	const [editTracked, setEditTracked] = useState(false);
	const titleRef = useFocusOnce(focus);
	const field = handoffFieldOf(scope, settings.values, settings.effective);
	const value = choice ?? field.value;
	const changed = value !== field.value;
	const save = async () => {
		setOutcome({ state: "saving" });
		const answer = await store.saveTimberSettings({ scope, repository, revision: settings.revision, values: withResolveHandoff(settings.values, value), editTracked });
		if (answer.outcome === "saved") {
			setChoice(null);
			// Asked each time: the next save of a tracked file needs the say-so again.
			setEditTracked(false);
			await readAgain();
		}
		setOutcome(outcomeOfSave(answer, scope));
	};
	const messages = handoffMessages(outcome);
	// Timber takes [agent] whole from one scope, so the handoff goes with this scope's own command, as it would be saved (issue 1004).
	const mismatch = field.off === null ? handoffMismatch(ownCommand(settings.values.agent), value) : null;
	return (
		<TimberGroupForm
			group="rebase-conflicts"
			title={title}
			scope={scope}
			outcome={outcome}
			canSave={changed && field.off === null}
			blocked={changed && settings.tracked && !editTracked ? TRACKED_FIRST : null}
			editTracked={editTracked}
			onSave={() => void save()}
			onReadAgain={() => {
				setOutcome(IDLE_OUTCOME);
				void readAgain();
			}}
			titleRef={titleRef}
			{...(messages.rest === null ? {} : { rest: messages.rest })}
			description={handoffDescription(scope, name)}
		>
			<SettingsRows>
				<HandoffSelect field={field} value={value} messages={messages.field} mismatch={mismatch} onChange={next => {
					setChoice(next);
					if (outcome.state !== "saving") setOutcome(IDLE_OUTCOME);
				}} />
				{trackedParts(scope, settings.tracked, changed, editTracked, setEditTracked)}
			</SettingsRows>
		</TimberGroupForm>
	);
}

/** The command of a scope's own `[agent]` table, or undefined when it has none. */
function ownCommand(agent: unknown): unknown {
	return typeof agent === "object" && agent !== null ? (agent as { command?: unknown }).command : undefined;
}

/** A ref for a group's title that gives it the focus once, when first drawn, when the group was asked for. */
function useFocusOnce(focus: boolean): (element: HTMLHeadingElement | null) => void {
	const focused = useRef(false);
	return element => {
		if (!focus || element === null || focused.current) return;
		focused.current = true;
		element.focus();
	};
}

/** Timber's refusal of a save: its words about the handoff, at the field, and the rest under the group. Null rest with no refusal. */
function handoffMessages(outcome: GroupOutcome): { field: readonly string[]; rest: readonly string[] | null } {
	if (outcome.state !== "invalid") return { field: [], rest: null };
	return { field: invalidFieldsAt(outcome.fields, HANDOFF_PATH), rest: groupMessages(outcome.fields, [HANDOFF_PATH]).rest };
}

const TRACKED_FIRST = `Saving changes ${REPOSITORY_CONFIG_FILE}, which Git tracks: agree to that above Save first.`;

/** For a `.timber.toml` that Git tracks: that it reaches teammates, and the say-so a change needs. */
function trackedParts(scope: TimberConfigScope, tracked: boolean, changed: boolean, editTracked: boolean, setEditTracked: (editTracked: boolean) => void) {
	if (!tracked) return null;
	return (
		<>
			{scope === "repository" && <p className="dialog-note">{REBASE_CONFLICTS_TEXT.shared}</p>}
			{changed && (
				<label className="check">
					<input type="checkbox" checked={editTracked} onChange={event => setEditTracked(event.target.checked)} />
					<span className="check-text">Change the tracked {REPOSITORY_CONFIG_FILE} with this save</span>
				</label>
			)}
		</>
	);
}

/**
 * The handoff choice, off with its reason where the scope has no coding
 * assistant of its own, and with why it does not match the coding assistant
 * when it does not (issue 1004), tied to it.
 */
export function HandoffSelect({ field, value, messages, mismatch = null, onChange }: { field: HandoffField; value: string; messages: readonly string[]; mismatch?: string | null; onChange: (value: string) => void }) {
	const id = useId();
	const hintId = useId();
	const errorId = useId();
	const mismatchId = useId();
	const described = [field.off === null ? null : hintId, mismatch === null ? null : mismatchId, messages.length > 0 ? errorId : null].filter(Boolean).join(" ") || undefined;
	return (
		<div className="field">
			<label className="field-label" htmlFor={id}>{REBASE_CONFLICTS_TEXT.label}</label>
			<select id={id} className="field-input" value={value} disabled={field.off !== null} aria-describedby={described} aria-invalid={messages.length > 0 || undefined} onChange={event => onChange(event.target.value)}>
				{field.choices.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
			</select>
			{field.off !== null && <p id={hintId} className="field-hint">{field.off}</p>}
			{mismatch !== null && <p id={mismatchId} className="field-hint" role="note">{mismatch}</p>}
			{messages.length > 0 && <p id={errorId} className="field-hint error" role="alert">{messages.join("; ")}</p>}
		</div>
	);
}

