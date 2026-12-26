import { IDLE_SLEEP_CHOICES, type IdleSleepMinutes, idleSleepLabel, readIdleSleep } from "../../../shared/idle-sleep";
import { type ReactNode, type RefObject, useContext, useEffect, useId, useRef, useState } from "react";
import { type AgentSetting, configFolderProblem } from "../../../shared/agent";
import type { AgentLocation } from "../../../shared/agent-lookup";
import type { AgentSignIn } from "../../../shared/agent-sign-in";
import {
	AGENT_CHOICES, type AgentDraft, type AgentDraftChange, type AgentRowModel, type AgentsDraftModel, type GenerateOption, GONE_PICK, type RepositoryDefaultRow, agentLookupLine, agentSignInLine, agentsDraftModel, generateOptions, presetsToAdd, repositoryDefaultChange, repositoryDefaultRows,
} from "../../agent-format";
import { type AgentId, agentById } from "../../../shared/agent-registry";
import { AgentUsageKeyField, type UsageKeyProps, keyAgentsOf } from "./AgentUsageKeyField";
import { GENERATE_INSTRUCTIONS } from "../../../shared/generate-text";
import { useAppState, useStore } from "../../store/react";
import { RebaseConflictsGroups } from "./RebaseConflictsGroup";
import type { AppStore } from "../../store/store";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";
import { SettingsSavingContext } from "./settings-saving";
import type { StatusHookRequest, StatusHookResult, StatusHookView } from "../../../shared/status-hooks";
import type { HookAction } from "../../status-hook-format";
import { StatusHookDialog, StatusHookLine } from "./StatusHookParts";
import type { AgentSkillAction, AgentSkillResult, AgentSkillView } from "../../../shared/agent-skill";
import { AgentReviewsGroup } from "./AgentReviewsGroup";
import { AgentSkillGroup } from "./AgentSkillGroup";
import { NO_SIGN_IN_PLACE, type SignInPlace, settingsSignInPlace } from "../../sign-in-format";
import { SignInDialog } from "../SignInDialog";
import { NameCommandFields, draftHandlers, useSavedDrafts } from "./AgentDraftRows";
import { agentsSavable, crewsAfterRenames, firstFoundLabel, generatePick, renamedAgents, shownGenerateOption } from "./agents-section-parts";

export interface AgentsSectionViewProps {
	drafts: readonly AgentDraft[];
	saved: readonly AgentSetting[];
	/** Whether each saved agent's executable was found (`AppState.agentLocations`). */
	locations: readonly AgentLocation[] | null;
	/** Whether each saved agent is signed in (`AppState.agentSignIns`). None shown when left out. */
	signIns?: readonly AgentSignIn[] | null;
	save: SectionSave;
	onAdd: (preset?: AgentSetting) => void;
	onEdit: (key: string, change: AgentDraftChange) => void;
	onRemove: (key: string) => void;
	onSave: () => void;
	/** Why nothing can be saved now, or null. */
	blocked?: string | null;
	/** The row that writes commit messages and pull requests' text, by its key, or "" for the first found that can, and whether it differs from what is saved. The choice is not drawn when left out. */
	generateWith?: { key: string; changed: boolean; onChange: (key: string) => void };
	/** "Put idle agents to sleep" (issue 533): the choice shown, whether it differs from the saved one, and how it changes. */
	idleSleep?: { value: IdleSleepMinutes; changed: boolean; onChange: (value: IdleSleepMinutes) => void };
	/** "Per repository", the default agent by repository: a row for each listed repository, and whether any differs from what is saved. Not drawn when left out. */
	repositoryDefaults?: { rows: readonly RepositoryDefaultRow[]; changed: boolean; onChange: (path: string, key: string) => void };
	/** How each saved agent reports its status (`AppState.statusHooks`), by name. None shown when left out. */
	hooks?: readonly StatusHookView[] | null;
	/** Turn on or take out a hook as shown. */
	onHook?: (action: "install" | "remove", request: StatusHookRequest) => Promise<StatusHookResult>;
	onCopy?: (text: string) => void;
	/** The API keys of agents whose plan limits are read with one. None shown when left out. */
	usageKeys?: UsageKeyProps;
	/** Timber's agent skill (`AppState.agentSkill`) and how Install, Update, and Remove run. Not drawn when left out. */
	agentSkill?: { view: AgentSkillView | null; onRun: (action: AgentSkillAction) => Promise<AgentSkillResult> };
	/** The multiplexers' names, which an agent's name must also differ from. */
	multiplexerNames?: readonly string[];
	/**
	 * Sign in to a saved agent with its own login (issue 348): where the
	 * session starts, or null when there is no worktree to start it in, and
	 * what Run in the dialog does. No Sign in is offered when left out.
	 */
	signIn?: { place: SignInPlace | null; onRun: (agent: string, login: string, place: SignInPlace) => void };
	/** More groups that each save on their own, last in the section. */
	ownGroups?: ReactNode;
}

/** The status of a row, only while it is as saved: a row being edited says nothing until it is saved and read again. */
function viewOf(agent: AgentSetting | undefined, saved: readonly AgentSetting[], hooks: readonly StatusHookView[] | null | undefined): StatusHookView | null {
	if (!agent || !hooks) return null;
	const same = saved.find(candidate => candidate.name === agent.name && candidate.command === agent.command && candidate.agent === agent.agent && (candidate.configFolder ?? "") === (agent.configFolder ?? ""));
	return same === undefined ? null : hooks.find(view => view.name === same.name) ?? null;
}

const blank = (draft: AgentDraft) => draft.name.trim() === "" && draft.command.trim() === "";

/** The agent whose status hook the dialog shows, what it is asked to do, the controls it came from, and how its last answer went. */
interface HookDialogState {
	name: string;
	action: HookAction;
	opener: { button: string; line: string };
	problem: string | null;
	running: boolean;
}

/** The Agents section as drawn from its data, so it can be tested without a window. */
export function AgentsSectionView(props: AgentsSectionViewProps) {
	const { drafts, saved, locations, signIns = null, save, onAdd, onEdit, onRemove, onSave, blocked = null, generateWith, idleSleep, repositoryDefaults, hooks, onHook, onCopy, usageKeys, agentSkill, multiplexerNames, signIn, ownGroups } = props;
	const { dialog, setDialog, dialogView, closeDialog, confirmHook } = useHookDialog(hooks, onHook);
	// The agent whose Sign in dialog shows, and the login it shows.
	const [signingIn, setSigningIn] = useState<{ agent: string; login: string } | null>(null);
	const hintId = useId();
	const idPrefix = useId();
	const model = agentsDraftModel(drafts, saved, multiplexerNames);
	const presets = presetsToAdd(drafts);
	const choicesChanged = generateWith?.changed === true || repositoryDefaults?.changed === true || idleSleep?.changed === true;
	const addAnotherId = `${idPrefix}-add`;
	const pendingFocus = usePendingFocus(drafts, idPrefix, addAnotherId);
	const add = (preset?: AgentSetting) => {
		pendingFocus.current = { kind: "added" };
		onAdd(preset);
	};
	const remove = (key: string) => {
		pendingFocus.current = { kind: "removed", index: drafts.findIndex(draft => draft.key === key) };
		onRemove(key);
	};
	const rows: AgentRowsContext = { saved, locations, signIns, model, idPrefix, hintId, hooks, onEdit, remove, openHook: setDialog, usageKeys, keyRows: keyRowsOf(model), signIn: signInRows(signIn, setSigningIn) };
	return (
		<SettingsSection
			title="Agents"
			description="Coding agents that the + menu of a worktree's sessions starts, each in a session of its own in the worktree's folder, beside its terminals. The app starts the command without a shell and never reads or answers what an agent prints."
			save={save}
			canSave={blocked === null && agentsSavable(model, choicesChanged)}
			onSave={onSave}
			covers="Saves the settings above, from Your agents to Per repository."
			after={
				<>
					{usageKeys && planLimitsGroup(usageKeys, model)}
					{agentSkill && <AgentSkillGroup view={agentSkill.view} onRun={agentSkill.onRun} />}
					{ownGroups}
					{/* Outside the agents' form: what is submitted in a dialog would reach that form's Save too. */}
					{dialog !== null && dialogView?.hook && hookDialog({ dialog, hook: dialogView.hook, reports: dialogView.reports, closeDialog, confirmHook, onCopy, setDialog })}
					{signInDialog(signingIn, signIn, () => setSigningIn(null))}
				</>
			}
		>
			{yourAgentsGroup({ drafts, model, rows, presets, add, addAnotherId, hintId })}
			{idleSleep && <SettingsGroup title="Sessions" description="What happens to agent sessions left alone."><SettingsRows>{idleSleepField(idleSleep, idPrefix)}</SettingsRows></SettingsGroup>}
			{generateWith && <SettingsGroup title="Writing text" description="The agent that writes commit messages and pull requests."><SettingsRows>{generateWithField(generateWith, drafts, model, idPrefix)}</SettingsRows></SettingsGroup>}
			{(repositoryDefaults !== undefined || blocked !== null) && perRepositoryGroup(repositoryDefaults, blocked, drafts, model, firstFoundLabel(saved, locations))}
		</SettingsSection>
	);
}

/** What "Your agents" draws from. */
interface YourAgentsProps {
	drafts: readonly AgentDraft[];
	model: AgentsDraftModel;
	rows: AgentRowsContext;
	presets: readonly AgentSetting[];
	add: (preset?: AgentSetting) => void;
	addAnotherId: string;
	hintId: string;
}

/** "Your agents": how a command is read, folded, the Add buttons, then a card per agent. */
function yourAgentsGroup({ drafts, model, rows, presets, add, addAnotherId, hintId }: YourAgentsProps) {
	return (
		<SettingsGroup title="Your agents" description="The executable first, then its words, as you would type them. Nothing is added to it.">
			<details className="settings-more">
				<summary className="field-hint">How the command is read</summary>
				<p id={hintId} className="field-hint">
					The executable first, found on the PATH the app was started with, or a full path. Quotes group words with spaces; nothing else is special.
					The agent starts in the worktree's folder, and nothing is added to the command.
					Agent says which agent the command runs, for its mark and for going back to its conversation after a restart; Detect goes by the executable's name.
					Config folder is where that agent keeps its conversations.
				</p>
			</details>
			{addButtons(presets, add, addAnotherId)}
			{drafts.length === 0 && <p className="dialog-note">No agents. The + menu offers only Terminal.</p>}
			<ul className="settings-cards agent-cards" aria-label="Agents">
				{drafts.map((draft, index) => agentRow(draft, index, rows))}
			</ul>
			{model.error !== null && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">Too many agents</p>
					<p className="sidebar-error-text">{model.error}</p>
				</div>
			)}
		</SettingsGroup>
	);
}

/** "Per repository": every repository and its default agent, or why the picks cannot be shown. */
function perRepositoryGroup(repositoryDefaults: AgentsSectionViewProps["repositoryDefaults"], blocked: string | null, drafts: readonly AgentDraft[], model: AgentsDraftModel, firstFound: string) {
	return (
		<SettingsGroup
			title="Per repository"
			className="agent-defaults"
			description="The agent that starts in a repository's worktrees when none was picked or named. Kept in the app's settings, never in the repository. A picked agent that is not found is never replaced by another."
		>
			<SettingsRows>
				{blocked !== null && <p className="dialog-note">{blocked}</p>}
				{repositoryDefaults && repositoryDefaultsRows(repositoryDefaults, drafts, model, firstFound)}
			</SettingsRows>
		</SettingsGroup>
	);
}

/**
 * The card that holds each key field: the first row whose agent's plan
 * limits are read with a key, such as Cursor's or OpenCode's, by that agent.
 */
function keyRowsOf(model: AgentsDraftModel): ReadonlyMap<AgentId, number> {
	const rows = new Map<AgentId, number>();
	model.rows.forEach((row, index) => {
		if (row.limits?.source === "key" && !rows.has(row.limits.agent)) rows.set(row.limits.agent, index);
	});
	return rows;
}

/** "Plan limits": the API key of an agent with a key saved but no card to hold it, so the key can still be removed. */
function planLimitsGroup(usageKeys: UsageKeyProps, model: AgentsDraftModel) {
	const inCards = keyRowsOf(model);
	const agents = keyAgentsOf(model.rows, usageKeys.keys?.agents).filter(agent => !inCards.has(agent));
	if (agents.length === 0) return null;
	return (
		<SettingsGroup title="Plan limits" description="Keys saved for agents that no row runs now.">
			<SettingsRows>{agents.map(agent => <AgentUsageKeyField key={agent} agent={agent} {...usageKeys} />)}</SettingsRows>
		</SettingsGroup>
	);
}

/** The hook a view shows, or null when it shows none. */
function hookOfView(view: StatusHookView | null) {
	return view?.hook ?? null;
}

/** The hook the open dialog would write, or null while none is open, its hook is not known, or it is being written. */
function hookToWrite(dialog: HookDialogState | null, view: StatusHookView | null) {
	if (dialog === null || dialog.running) return null;
	return hookOfView(view);
}

/** What confirming the dialog writes: Remove takes the hook out, anything else installs it. */
function hookWrites(action: HookDialogState["action"]): "remove" | "install" {
	return action === "remove" ? "remove" : "install";
}

/** The status hook dialog's state, and what closing it and confirming it do. */
function useHookDialog(hooks: readonly StatusHookView[] | null | undefined, onHook: AgentsSectionViewProps["onHook"]) {
	const { reportSaving } = useContext(SettingsSavingContext);
	// The hook dialog shows the hook of an agent as last read, so it follows every answer.
	const [dialog, setDialog] = useState<HookDialogState | null>(null);
	const dialogView = dialog === null ? null : hooks?.find(view => view.name === dialog.name) ?? null;
	const closeDialog = () => {
		const opener = dialog?.opener;
		setDialog(null);
		// Back to the button that opened it, or the row's first one when that one is gone.
		if (opener) setTimeout(() => (document.getElementById(opener.button) ?? document.getElementById(opener.line)?.querySelector("button"))?.focus());
	};
	const settleHook = (result: StatusHookResult) => {
		if (result.outcome === "done") closeDialog();
		else setDialog(current => current && { ...current, running: false, problem: result.message });
	};
	const confirmHook = async () => {
		const hook = hookToWrite(dialog, dialogView);
		if (hook === null || dialog === null || !onHook) return;
		setDialog({ ...dialog, running: true, problem: null });
		// Settings stays open while the file is written.
		reportSaving(true);
		try {
			settleHook(await onHook(hookWrites(dialog.action), { agent: hook.agent, token: hook.token }));
		} finally {
			reportSaving(false);
		}
	};
	return { dialog, setDialog, dialogView, closeDialog, confirmHook };
}

const removeIdOf = (idPrefix: string, key: string) => `${idPrefix}-remove-${key}`;
const hookButtonIdOf = (idPrefix: string, key: string, action: HookAction) => `${idPrefix}-hook-${action}-${key}`;
const hookLineIdOf = (idPrefix: string, key: string) => `${idPrefix}-hook-${key}`;

export type PendingFocus = { kind: "added" } | { kind: "removed"; index: number } | null;

/**
 * Adding and removing take away or add rows under the keyboard. Once drawn, focus goes to the new row's
 * name, or to the Remove of the row that took the removed one's place, or else to "Add another agent".
 * Settings, Chops does the same with its rows and its Add.
 */
export function usePendingFocus(drafts: readonly { key: string }[], idPrefix: string, addAnotherId: string): RefObject<PendingFocus> {
	const pendingFocus = useRef<PendingFocus>(null);
	useEffect(() => {
		const pending = pendingFocus.current;
		if (pending === null) return;
		pendingFocus.current = null;
		if (pending.kind === "added") {
			const last = drafts.at(-1);
			if (last) document.getElementById(`${idPrefix}-name-${last.key}`)?.focus();
			return;
		}
		const next = drafts[Math.min(pending.index, drafts.length - 1)];
		document.getElementById(next ? removeIdOf(idPrefix, next.key) : addAnotherId)?.focus();
	});
	return pendingFocus;
}

/** What every agent row draws from. */
interface AgentRowsContext {
	saved: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	model: AgentsDraftModel;
	idPrefix: string;
	hintId: string;
	hooks: readonly StatusHookView[] | null | undefined;
	onEdit: (key: string, change: AgentDraftChange) => void;
	remove: (key: string) => void;
	openHook: (dialog: HookDialogState) => void;
	usageKeys: UsageKeyProps | undefined;
	/** The card that holds each key field, by agent (`keyRowsOf`). */
	keyRows: ReadonlyMap<AgentId, number>;
	/** Where Sign in runs, and how its dialog opens; left out when none is offered. */
	signIn: { place: SignInPlace | null; open: (asked: { agent: string; login: string }) => void } | undefined;
}

/** One agent's card: its fields and what is wrong with them, then, set apart, how it stands. */
function agentRow(draft: AgentDraft, index: number, context: AgentRowsContext) {
	const row = context.model.rows[index]!;
	const label = draft.name.trim() === "" ? `agent ${index + 1}` : draft.name.trim();
	return <SettingsCard key={draft.key} fields={agentFields(draft, row, label, context)} status={agentStatus(draft, index, row, label, context)} />;
}

/** A card's fields, and what is wrong with them. */
function agentFields(draft: AgentDraft, row: AgentRow, label: string, context: AgentRowsContext) {
	return (
		<>
			{agentCommandFields(draft, row, label, context)}
			{agentWhichFields(draft, row, context)}
			{/* A row just added is not wrong yet: it says what it needs without an alert. */}
			{row.problem !== null && blank(draft) && <p className="field-hint">Type a name and a command, or remove this row.</p>}
			{row.problem !== null && !blank(draft) && (
				<p className="field-error" role="alert">{row.problem}</p>
			)}
		</>
	);
}

/** How a card's agent stands: the command it runs, then, for a row that is fine, its status lines. */
function agentStatus(draft: AgentDraft, index: number, row: AgentRow, label: string, context: AgentRowsContext) {
	return (
		<>
			{row.problem === null && row.example !== null && (
				<pre className="dialog-command" aria-label={`Command of ${label}`}>{row.example}</pre>
			)}
			{row.hint !== null && <p className="field-hint">{row.hint}</p>}
			{row.problem === null && agentStatusLines(draft, index, label, context)}
			{keyField(row, index, context)}
		</>
	);
}

/** The API key field of the agent whose plan limits this card reads with one, in the first card that runs it. */
function keyField(row: AgentRow, index: number, { usageKeys, keyRows }: AgentRowsContext) {
	const agent = row.limits?.source === "key" ? row.limits.agent : null;
	if (!usageKeys || agent === null || keyRows.get(agent) !== index) return null;
	return <AgentUsageKeyField agent={agent} {...usageKeys} />;
}

type AgentRow = AgentsDraftModel["rows"][number];

function agentCommandFields(draft: AgentDraft, row: AgentRow, label: string, { idPrefix, hintId, onEdit, remove }: AgentRowsContext) {
	return <NameCommandFields draft={draft} idPrefix={idPrefix} hintId={hintId} invalid={row.problem !== null} label={label} removeId={removeIdOf(idPrefix, draft.key)} onEdit={onEdit} onRemove={() => remove(draft.key)} />;
}

function agentWhichFields(draft: AgentDraft, row: AgentRow, { idPrefix, onEdit }: AgentRowsContext) {
	const agentId = `${idPrefix}-agent-${draft.key}`;
	const folderId = `${idPrefix}-folder-${draft.key}`;
	const folderWrong = row.folder !== null && configFolderProblem(draft.configFolder.trim()) !== null;
	return (
		<div className="agent-row-fields">
			<div className="field agent-which">
				<label className="field-label" htmlFor={agentId}>Agent</label>
				<select id={agentId} className="field-input" value={draft.agent} onChange={event => onEdit(draft.key, { agent: event.target.value as AgentId | "" })}>
					<option value="">{row.detectLabel}</option>
					{AGENT_CHOICES.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
				</select>
			</div>
			{row.folder !== null && (
				<div className="field agent-folder">
					<label className="field-label" htmlFor={folderId}>Config folder <span className="mono">{row.folder.variable}</span></label>
					<input
						id={folderId}
						className="field-input mono"
						type="text"
						spellCheck={false}
						autoComplete="off"
						placeholder={row.folder.placeholder}
						aria-invalid={folderWrong}
						value={draft.configFolder}
						onChange={event => onEdit(draft.key, { configFolder: event.target.value })}
					/>
				</div>
			)}
		</div>
	);
}

/** How a row that is fine stands: whether its executable was found, whether it is signed in, and its status hook. */
function agentStatusLines(draft: AgentDraft, index: number, label: string, context: AgentRowsContext) {
	const agent = context.model.agents[index]!;
	return (
		<>
			{lookupLine(agent, context)}
			{signInLine(agent, context)}
			{hookLine(draft, label, context.model.agents[index], context)}
			{planLimitsSwitch(draft, context.model.rows[index]!.limits, label, context)}
		</>
	);
}

/** "Show plan limits", for a row whose agent's own client gives them, or whose vendor gives them for a key. */
function planLimitsSwitch(draft: AgentDraft, limits: AgentRowModel["limits"], label: string, { idPrefix, onEdit }: AgentRowsContext) {
	if (limits === null) return null;
	const hintId = `${idPrefix}-limits-${draft.key}`;
	return (
		<div className="field agent-limits">
			<label className="check">
				<input type="checkbox" role="switch" checked={draft.planLimits} aria-describedby={hintId} aria-label={`Show plan limits of ${label}`} onChange={event => onEdit(draft.key, { planLimits: event.target.checked })} />
				<span className="check-text">Show plan limits</span>
			</label>
			<span id={hintId} className="field-hint">
				{limits.source === "key"
					? `Asks ${agentById(limits.agent).label} for its limits with the API key below, at most every 5 minutes. Off, it is never asked and its last reading is cleared; turned on again, it is asked once 5 minutes have passed since the last time.`
					: `Asks ${limits.name} itself for its limits, at most every 5 minutes, and only while it is signed in. Off, it is never asked and its last reading is cleared; turned on again, it is asked once 5 minutes have passed since the last time.`}
			</span>
		</div>
	);
}

function lookupLine(agent: AgentSetting, { saved, locations }: AgentRowsContext) {
	const line = agentLookupLine(agent, saved, locations);
	return line && <p className={line.missing ? "field-error" : "field-hint"}>{line.text}</p>;
}

function signInLine(agent: AgentSetting, { saved, locations, signIns, signIn }: AgentRowsContext) {
	const line = agentSignInLine(agent, saved, locations, signIns);
	if (line === null) return null;
	const login = signIn === undefined ? null : line.login;
	const button = login !== null && signIn !== undefined && (
		<button type="button" className="button quiet" disabled={signIn.place === null} aria-label={`Sign in to ${agent.name}`} onClick={() => signIn.open({ agent: agent.name, login })}>Sign in…</button>
	);
	return (
		<div className={!button ? "agent-sign-in" : line.signedOut ? "agent-sign-in agent-sign-in-row" : "agent-sign-in agent-sign-in-row agent-sign-in-inline"}>
			{line.signedOut
				? <p className="field-error" role="status">Sign-in: {line.text}</p>
				: <p className="field-hint"><span className="agent-status-label">Sign-in</span> {line.text}</p>}
			{button && (line.signedOut ? <div className="agent-status-buttons">{button}</div> : button)}
			{button && signIn?.place === null && <p className="field-hint">{NO_SIGN_IN_PLACE}</p>}
		</div>
	);
}

function hookLine(draft: AgentDraft, label: string, agent: AgentSetting | undefined, { saved, hooks, idPrefix, openHook }: AgentRowsContext) {
	const view = viewOf(agent, saved, hooks);
	return view && (
		<StatusHookLine
			view={view}
			rowLabel={label}
			idOf={action => hookButtonIdOf(idPrefix, draft.key, action)}
			lineId={hookLineIdOf(idPrefix, draft.key)}
			onOpen={action => openHook({ name: view.name, action, opener: { button: hookButtonIdOf(idPrefix, draft.key, action), line: hookLineIdOf(idPrefix, draft.key) }, problem: null, running: false })}
		/>
	);
}

interface HookDialogProps {
	dialog: HookDialogState;
	hook: NonNullable<StatusHookView["hook"]>;
	reports: StatusHookView["reports"];
	closeDialog: () => void;
	confirmHook: () => Promise<void>;
	onCopy: ((text: string) => void) | undefined;
	setDialog: (dialog: HookDialogState) => void;
}

/** Where the rows' Sign in runs, and how its dialog opens, or undefined when none is offered. */
function signInRows(signIn: AgentsSectionViewProps["signIn"], open: (asked: { agent: string; login: string }) => void): AgentRowsContext["signIn"] {
	return signIn === undefined ? undefined : { place: signIn.place, open };
}

/** The Sign in dialog for the agent asked about, while there is a worktree to run its login in. */
function signInDialog(asked: { agent: string; login: string } | null, signIn: AgentsSectionViewProps["signIn"], close: () => void) {
	const place = signIn?.place ?? null;
	if (asked === null || signIn === undefined || place === null) return null;
	const run = () => {
		close();
		signIn.onRun(asked.agent, asked.login, place);
	};
	return <SignInDialog agent={asked.agent} login={asked.login} place={place} onClose={close} onRun={run} />;
}

function hookDialog({ dialog, hook, reports, closeDialog, confirmHook, onCopy, setDialog }: HookDialogProps) {
	return (
		<StatusHookDialog
			hook={hook}
			reports={reports}
			action={dialog.action}
			running={dialog.running}
			problem={dialog.problem}
			onClose={closeDialog}
			onConfirm={() => void confirmHook()}
			onCopy={text => onCopy?.(text)}
			onSwitch={action => setDialog({ ...dialog, action, problem: null })}
		/>
	);
}

/** "Put idle agents to sleep" (issue 533): after how long idle an agent session ends, to come back in its conversation. */
function idleSleepField(idleSleep: NonNullable<AgentsSectionViewProps["idleSleep"]>, idPrefix: string) {
	return (
		<div className="field agent-sleep">
			<label className="field-label" htmlFor={`${idPrefix}-sleep`}>Put idle agents to sleep</label>
			<select id={`${idPrefix}-sleep`} className="field-input" value={idleSleep.value} onChange={event => idleSleep.onChange(readIdleSleep(Number(event.target.value)) ?? 0)}>
				{IDLE_SLEEP_CHOICES.map(minutes => <option key={minutes} value={minutes}>{idleSleepLabel(minutes)}</option>)}
			</select>
			<p className="field-hint">
				An agent session that sat idle this long, with nothing printed or typed, is ended to free memory and left as a sleeping chip. Start brings it back in the same conversation.
				One that is working, waiting for you, or reported an error is never put to sleep, nor one whose status is not known, one on screen, or one Timber could not bring back in its conversation.
			</p>
		</div>
	);
}

/** "Generate text with": which agent writes commit messages and pull requests' text. */
function generateWithField(generateWith: NonNullable<AgentsSectionViewProps["generateWith"]>, drafts: readonly AgentDraft[], model: AgentsDraftModel, idPrefix: string) {
	const options = generateOptions(drafts, model.agents);
	const shown = shownGenerateOption(options, generateWith.key);
	return (
		<div className="field agent-generate">
			<label className="field-label" htmlFor={`${idPrefix}-generate`}>Generate text with</label>
			<select id={`${idPrefix}-generate`} className="field-input" value={generateWith.key} onChange={event => generateWith.onChange(event.target.value)}>
				<option value="">First agent found that can</option>
				{options.map(option => <option key={option.key} value={option.key}>{option.name}</option>)}
				{generateWith.key !== "" && shown === undefined && <option value={generateWith.key}>An agent that cannot</option>}
			</select>
			<p className="field-hint">
				Writes commit messages, and pull requests' titles and descriptions, when you press Generate or Create pull request. The diff goes to that agent's provider.
				Only its executable and config folder are used, never the other words of its command. A picked agent that is not found is never replaced by another.
			</p>
			{shownGenerateLines(shown)}
			<details>
				<summary className="field-hint">The instructions it is given</summary>
				<pre className="commit-output">{`${GENERATE_INSTRUCTIONS.commit.join("\n")}\n\n${GENERATE_INSTRUCTIONS["pull-request"].join("\n")}`}</pre>
			</details>
		</div>
	);
}

function shownGenerateLines(shown: GenerateOption | undefined) {
	return (
		<>
			{shown && <pre className="dialog-command" aria-label="Command that writes text">{shown.command}</pre>}
			{shown?.caveat && <p className="field-hint">{shown.caveat}</p>}
		</>
	);
}

/** A pick for each listed repository, a row each: its name and path, then the agent. */
function repositoryDefaultsRows(repositoryDefaults: NonNullable<AgentsSectionViewProps["repositoryDefaults"]>, drafts: readonly AgentDraft[], model: AgentsDraftModel, firstFound: string) {
	if (repositoryDefaults.rows.length === 0) return <p className="dialog-note">No repositories are in the app yet.</p>;
	return repositoryDefaults.rows.map(row => (
		<label key={row.path} className="agent-default">
			<span className="agent-default-repository">
				<span className="field-label">{row.name}</span>
				<span className="field-hint">{row.path}</span>
			</span>
			<select className="field-input" value={row.key} onChange={event => repositoryDefaults.onChange(row.path, event.target.value)}>
				<option value="">{firstFound}</option>
				{drafts.map((draft, index) => model.agents[index]!.name !== "" && <option key={draft.key} value={draft.key}>{model.agents[index]!.name}</option>)}
				{row.key === GONE_PICK && <option value={GONE_PICK}>{`${row.agent} (not saved)`}</option>}
			</select>
		</label>
	));
}

function addButtons(presets: readonly AgentSetting[], add: (preset?: AgentSetting) => void, addAnotherId: string) {
	return (
		<div className="agent-add">
			{presets.map(preset => (
				<button key={preset.name} type="button" className="button quiet" onClick={() => add(preset)}>Add {preset.name}</button>
			))}
			<button type="button" id={addAnotherId} className="button quiet" onClick={() => add()}>Add another agent</button>
		</div>
	);
}

/** Why the agents cannot be saved while the repositories' picks are unread. */
const PICKS_UNREAD = "The repositories' default agents were not read yet, so the agents cannot be saved. Refresh the repositories if this stays.";

/** The repositories' default agents to pick from, or why the agents cannot be saved while those are unread. */
function defaultsOrBlocked(unread: boolean, repositoryDefaults: NonNullable<AgentsSectionViewProps["repositoryDefaults"]>): Pick<AgentsSectionViewProps, "blocked" | "repositoryDefaults"> {
	return unread ? { blocked: PICKS_UNREAD } : { repositoryDefaults };
}

/**
 * Looked for again whenever the section shows, as one may have been installed since. Nothing runs to look.
 * Each agent found is asked again whether it is signed in, with its own status command, which its line shows.
 * Each agent's status hook is read again too: a file may have changed since. So is Timber's agent skill, with `timber skills status`. Nothing is written.
 */
function useAgentChecks(store: AppStore, saved: readonly AgentSetting[]): void {
	useEffect(() => {
		void store.locateAgents();
		void store.loadAgentSignIns();
		void store.loadStatusHooks();
		void store.loadAgentUsageKeys();
	}, [store]);
	// The skill goes to each Claude Code row's Config folder too, so it is read again whenever the saved rows change (issue 776),
	// by what they hold: a save of other preferences gives the same rows anew.
	const rows = JSON.stringify(saved);
	useEffect(() => {
		void store.loadAgentSkill();
	}, [store, rows]);
}

/** The rows as drawn from what is saved, and the draft of them the person edits. */
function useAgentDrafts(saved: readonly AgentSetting[]) {
	// Rows keep their keys while what is saved stays the same, so a field keeps its focus.
	const fromSaved = useSavedDrafts(saved);
	// The rows only ever differ from what is saved by what the person did.
	const { draft: drafts, save, change, commit, reset } = useDraftSection(fromSaved);
	return { fromSaved, drafts, save, change, commit, reset };
}

/** The Agents section of Settings: the list of agents, edited row by row and saved with its own Save. */
export function AgentsSection() {
	const store = useStore();
	const app = useAppState();
	const { preferences: { agents: saved, generateWith, idleSleep }, agentLocations, agentSignIns, statusHooks, repositories, repositoryAgents, agentUsageKeys, agentSkill } = app;
	useAgentChecks(store, saved);
	const { fromSaved, drafts, save, change, commit, reset } = useAgentDrafts(saved);
	const multiplexerNames = useAppState().preferences.multiplexers.map(multiplexer => multiplexer.name);

	// The row picked to write text, by its key, so a rename keeps it and a removal clears it. Null while not changed.
	const [pickedKey, setPickedKey] = useState<string | null>(null);
	const { agents: draftAgents } = agentsDraftModel(drafts, saved, multiplexerNames);
	const generate = generatePick(generateWith, fromSaved, drafts, draftAgents, pickedKey);

	// "Put idle agents to sleep" as picked, or null while not changed.
	const [pickedIdle, setPickedIdle] = useState<IdleSleepMinutes | null>(null);
	const idleChanged = pickedIdle !== null && pickedIdle !== idleSleep;
	const idleToSave = pickedIdle ?? idleSleep;

	// The rows picked as default agents, by repository, held by key for the same reason. Empty while none was changed.
	const [pickedDefaults, setPickedDefaults] = useState<Readonly<Record<string, string>>>({});
	const picks = repositoryAgents ?? {};
	// Only listed repositories, so one removed meanwhile is never written back.
	const defaultRows = repositoryDefaultRows(repositories, picks, fromSaved, drafts, draftAgents, pickedDefaults);
	const defaultsChange = repositoryDefaultChange(defaultRows, picks);
	const defaultsChanged = Object.keys(defaultsChange).length > 0;

	const choicesChanged = generate.changed || defaultsChanged || idleChanged;
	const onSave = async () => {
		// A rename saved without its picks would clear them.
		if (repositoryAgents === null) return;
		const model = agentsDraftModel(drafts, saved, multiplexerNames);
		if (!agentsSavable(model, choicesChanged)) return;
		await commit({ agents: model.agents, generateWith: generate.name, idleSleep: idleToSave, ...crewsAfterRenames(store.getState().preferences.crews, renamedAgents(fromSaved, drafts, model.agents)) }, () => {
			setPickedIdle(null);
			setPickedKey(null);
			setPickedDefaults({});
		}, defaultsChanged ? defaultsChange : undefined);
	};
	const pickGenerate = (key: string) => {
		setPickedKey(key);
		reset();
	};
	const pickDefault = (path: string, key: string) => {
		setPickedDefaults({ ...pickedDefaults, [path]: key });
		reset();
	};

	return (
		<AgentsSectionView
			drafts={drafts}
			saved={saved}
			locations={agentLocations}
			signIns={agentSignIns}
			save={save}
			{...draftHandlers(drafts, change)}
			onSave={() => void onSave()}
			generateWith={{ key: generate.key, changed: generate.changed, onChange: pickGenerate }}
			idleSleep={{ value: pickedIdle ?? idleSleep, changed: idleChanged, onChange: value => {
				setPickedIdle(value);
				reset();
			} }}
			{...defaultsOrBlocked(repositoryAgents === null, { rows: defaultRows, changed: defaultsChanged, onChange: pickDefault })}
			hooks={statusHooks}
			onHook={(action, request) => action === "install" ? store.installStatusHook(request) : store.removeStatusHook(request)}
			onCopy={text => void store.copyText(text)}
			usageKeys={{ keys: agentUsageKeys, onSet: (agent, key) => store.setAgentUsageKey(agent, key) }}
			agentSkill={{ view: agentSkill, onRun: action => store.changeAgentSkill(action) }}
			multiplexerNames={multiplexerNames}
			signIn={{ place: settingsSignInPlace(app), onRun: (agent, login, place) => void store.signInAgent({ agent, shown: login, repository: place.repository, worktree: place.worktree }, "settings") }}
			ownGroups={
				<>
					{/* How agents in sessions review (issue 775): app-wide switches, saved at once. */}
					<AgentReviewsGroup />
					{/* Timber's handoff for timber rebase --resolve (issue 779): read and saved through Timber with its own Save. */}
					<RebaseConflictsGroups />
				</>
			}
		/>
	);
}
