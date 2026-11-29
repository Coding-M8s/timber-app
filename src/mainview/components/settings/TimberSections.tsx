import { type ReactNode, type SubmitEvent, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import {
	type Integration, type TimberConfigScope, type TimberSettingsReadResult, type TimberSettingsRequest,
	type TimberSettingsSnapshot, type TimberValues, REPOSITORY_CONFIG_FILE, invalidFieldPath, shownApplyArguments, shownCheckArguments,
} from "../../../shared/timber-config";
import { describeTimberCommand } from "../../../shared/timber-result";
import { useAppState, useStore } from "../../store/react";
import {
	type CheckOutcome, type GitDraft, type GroupDrafts, type GroupOutcome, type LauncherDraft, type LauncherPreset, type Mode, type ScriptsDraft, type SettingsGroup, type TimberGroup,
	type TrackingDraft, LAUNCHER_AGENT_PRESETS, DRAWN_PATHS, EDITOR_PRESETS, IDLE_OUTCOME as IDLE, INTEGRATION_LABELS, SETTINGS_GROUPS, SETTINGS_GROUP_TITLES, TRACKER_CHOICES, sameValue,
	credentialsToCheck, credentialsToSave, describeCheck, describeJiraLogin, describeLinearLogin, draftsOf, fieldMessage, groupChanged, groupMessages, inheritLabel,
	jiraDefault, jiraTokenProblem, machineDefault, outcomeOfSave, placeholderFor, scopePlaceholder, trackerPlaceholder, typingPutsAway, valuesWith, withJiraMode, withPreset,
	type JiraSprintSource,
} from "../../timber-settings-format";
import {
	type WorkflowFields, type WorkflowsDraft, machineWorkflows, newWorkflowFields, rebasedWorkflows, settledWorkflows, undrawnWorkflowMessages, valuesWithWorkflows, withHidden,
	withWorkflow, withoutWorkflow, workflowFieldsOf, workflowMessages, workflowNameNote, workflowNameProblem, workflowPath, workflowRows,
} from "../../workflow-settings-format";
import { TimberFailureDetails } from "../TimberFailureDetails";
import { SettingsSavingContext } from "./settings-saving";

/** What a connection check asks about: the scope, and its values with the tracking group as typed. */
interface CheckTarget {
	scope: TimberConfigScope;
	repository: string | null;
	tracking: TrackingDraft;
	values: TimberValues;
	/** The machine defaults, for the Jira site a repository inherits. Null for the machine scope, or when they could not be read. */
	machine: TimberValues | null;
}

/**
 * What was typed in each group, kept until it is saved, and the connection
 * checks, which typing in the tracking group puts away. Settings and the
 * setup wizard both edit Timber's settings with it.
 */
export function useTimberDrafts() {
	const store = useStore();
	const [edited, setEdited] = useState<Partial<GroupDrafts>>({});
	const [checks, setChecks] = useState<Partial<Record<Integration, CheckOutcome>>>({});

	/** Keep what was typed in `group`. `putAway` sets its outcome back to idle, called when typing puts `outcome` away. */
	const change = <Group extends TimberGroup>(group: Group, draft: GroupDrafts[Group], outcome: GroupOutcome | undefined, putAway: () => void) => {
		setEdited(previous => ({ ...previous, [group]: draft }));
		if (outcome && typingPutsAway(outcome)) putAway();
		if (group === "tracking") setChecks({});
	};

	const check = async (integration: Integration, { scope, repository, tracking, values, machine }: CheckTarget) => {
		const logins = credentialsToCheck(tracking, integration, machine);
		// The field says why. Nothing is sent, and the check never starts.
		if ("refused" in logins) return;
		setChecks(previous => ({ ...previous, [integration]: { state: "checking" } }));
		const answer = await store.checkTimberConnection({
			scope,
			repository,
			integration,
			values: valuesWith("tracking", tracking, values),
			...logins,
		});
		setChecks(previous => ({ ...previous, [integration]: { state: "done", result: answer } }));
	};

	return { edited, setEdited, checks, clearChecks: () => setChecks({}), change, check };
}

/**
 * Read one scope through Timber when shown, when `key` changes, and again
 * when asked. The last answer stays on screen while reading again, and an
 * older answer that arrives after a newer request is dropped.
 */
export function useTimberRead(request: TimberSettingsRequest | null, key: string): [{ result: TimberSettingsReadResult | null; reading: boolean }, () => Promise<void>] {
	const store = useStore();
	const [state, setState] = useState<{ result: TimberSettingsReadResult | null; reading: boolean }>({ result: null, reading: request !== null });
	const ticket = useRef(0);
	const latest = useRef(request);
	latest.current = request;
	const run = useCallback(async () => {
		const asked = latest.current;
		if (asked === null) return;
		const mine = ++ticket.current;
		setState(previous => ({ ...previous, reading: true }));
		const result = await store.readTimberSettings(asked);
		if (mine === ticket.current) setState({ result, reading: false });
	}, [store]);
	useEffect(() => {
		setState({ result: null, reading: latest.current !== null });
		void run();
	}, [run, key]);
	return [state, run];
}

interface FieldProps {
	label: string;
	value: string;
	onChange: (value: string) => void;
	messages: readonly string[];
	placeholder?: string;
	hint?: string;
	mono?: boolean;
	/** "secret" hides what is typed. No kind is ever filled in from what is saved, or by the webview. */
	kind?: "text" | "email" | "secret";
	/** What this app itself says about the value, in its own words, before Timber's. */
	problem?: string | null;
	/** The keyboard a touch screen shows, such as "numeric" for a board number. */
	inputMode?: "numeric" | "text";
}

/** One text field, with Timber's words about it beside it. */
function TextField({ label, value, onChange, messages, placeholder, hint, mono = true, kind = "text", problem = null, inputMode }: FieldProps) {
	const id = useId();
	const hintId = useId();
	const errorId = useId();
	const invalid = problem !== null || messages.length > 0;
	const described = [hint ? hintId : null, invalid ? errorId : null].filter(Boolean).join(" ") || undefined;
	return (
		<div className="field">
			<label className="field-label" htmlFor={id}>{label}</label>
			<input
				id={id}
				className={mono ? "field-input mono" : "field-input"}
				type={kind === "secret" ? "password" : kind}
				spellCheck={false}
				autoComplete={kind === "secret" ? "new-password" : "off"}
				placeholder={placeholder}
				inputMode={inputMode}
				aria-invalid={invalid}
				aria-describedby={described}
				value={value}
				onChange={event => onChange(event.target.value)}
			/>
			{hint && <span id={hintId} className="field-hint">{hint}</span>}
			<FieldMessages id={errorId} messages={messages} problem={problem} />
		</div>
	);
}

function FieldMessages({ id, messages, problem = null }: { id?: string; messages: readonly string[]; problem?: string | null }) {
	if (problem === null && messages.length === 0) return null;
	return <span id={id} className="field-error" role="alert">{[...(problem === null ? [] : [problem]), ...messages.map(fieldMessage)].join(" ")}</span>;
}

/**
 * A list of free-form entries, such as arguments or script commands, each
 * edited on its own, so an entry can hold spaces, quotes, or several lines.
 */
function ListField({ label, items, onChange, at, path, multiline, addLabel, empty }: {
	label: string;
	items: readonly string[];
	onChange: (items: string[]) => void;
	at: (path: string) => string[];
	path: string;
	multiline: boolean;
	addLabel: string;
	empty: string;
}) {
	const idPrefix = useId();
	// Messages about the whole list, such as "editor.args is invalid". Those about one entry show at it.
	const own = at(path).filter(message => invalidFieldPath(message) === path);
	return (
		<fieldset className="list-field">
			<legend className="field-label">{label}</legend>
			{items.length === 0 && <p className="dialog-note">{empty}</p>}
			{items.map((item, index) => {
				const id = `${idPrefix}-${index}`;
				const messages = at(`${path}.${index}`);
				const props = {
					id,
					className: "field-input mono",
					spellCheck: false,
					autoComplete: "off",
					"aria-label": `${label} ${index + 1}`,
					"aria-invalid": messages.length > 0,
					value: item,
					onChange: (event: { target: { value: string } }) => onChange(items.map((old, at) => at === index ? event.target.value : old)),
				};
				return (
					<div key={index} className="list-field-row">
						<div className="list-field-entry">
							{multiline ? <textarea rows={Math.min(6, Math.max(1, item.split("\n").length))} {...props} /> : <input type="text" {...props} />}
							<FieldMessages messages={messages} />
						</div>
						<button type="button" className="button quiet" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`} onClick={() => onChange(items.filter((_, at) => at !== index))}>Remove</button>
					</div>
				);
			})}
			<FieldMessages messages={own} />
			<div>
				<button type="button" className="button quiet" onClick={() => onChange([...items, ""])}>{addLabel}</button>
			</div>
		</fieldset>
	);
}

/** Inherit, off, or set here. */
function ModeChoice({ legend, mode, onChange, scope, setLabel, inherited, inheritText }: {
	legend: string;
	mode: Mode;
	onChange: (mode: Mode) => void;
	scope: TimberConfigScope;
	setLabel: string;
	/** What inheriting gives, when known. */
	inherited: string | null;
	/** The inherit choice's own words, in place of the scope's. */
	inheritText?: string;
}) {
	const name = useId();
	const inheritWords = inheritText ?? inheritLabel(scope);
	const options: { value: Mode; label: string }[] = [
		{ value: "inherit", label: inherited !== null ? `${inheritWords}: ${inherited}` : inheritWords },
		{ value: "off", label: "Off" },
		{ value: "set", label: setLabel },
	];
	return (
		<fieldset className="settings-choice">
			<legend className="field-label">{legend}</legend>
			{options.map(option => (
				<label key={option.value} className="check">
					<input type="radio" name={name} value={option.value} checked={mode === option.value} onChange={() => onChange(option.value)} />
					<span className="check-text">{option.label}</span>
				</label>
			))}
		</fieldset>
	);
}

function Presets({ presets, onPick }: { presets: readonly LauncherPreset[]; onPick: (preset: LauncherPreset) => void }) {
	return (
		<div className="preset-row" role="group" aria-label="Presets">
			<span className="field-label">Presets</span>
			{presets.map(preset => <button key={preset.label} type="button" className="button quiet" onClick={() => onPick(preset)}>{preset.label}</button>)}
		</div>
	);
}

export interface GroupViewProps<Draft> {
	draft: Draft;
	onChange: (draft: Draft) => void;
	scope: TimberConfigScope;
	/** The machine defaults, for what a repository inherits. Null for the machine scope, or when they could not be read. */
	machine: TimberValues | null;
	/** Timber's messages about this group's fields. */
	messages: readonly string[];
}

/** What a workflow's editor or agent changes: the path Timber names its fields under, and what inheriting it is called. */
export interface WorkflowLauncher {
	/** Such as "workflows.review.agent". */
	path: string;
	inheritText: string;
}

/**
 * The editor or the coding assistant: a command Timber may start, with its
 * arguments. For a workflow's (`workflow`), inheriting uses the ordinary
 * setting, and there is no "by itself", which a workflow does not have.
 */
export function LauncherFields({ kind, draft, onChange, scope, machine, messages, workflow }: GroupViewProps<LauncherDraft> & { kind: "editor" | "agent"; workflow?: WorkflowLauncher }) {
	const { at } = groupMessages(messages, []);
	const set = (change: Partial<LauncherDraft>) => onChange({ ...draft, ...change });
	const path = workflow?.path ?? kind;
	return (
		<>
			<ModeChoice
				legend={kind === "editor" ? "Editor" : "Coding assistant"}
				mode={draft.mode}
				onChange={mode => set({ mode })}
				scope={scope}
				setLabel={kind === "editor" ? "This editor" : "This assistant"}
				inherited={machine === null || workflow ? null : machineDefault(kind, machine)}
				{...(workflow ? { inheritText: workflow.inheritText } : {})}
			/>
			{draft.mode === "set" && (
				<>
					<Presets presets={kind === "editor" ? EDITOR_PRESETS : LAUNCHER_AGENT_PRESETS} onPick={preset => onChange(withPreset(draft, preset))} />
					<TextField
						label="Program"
						value={draft.command}
						onChange={command => set({ command })}
						messages={at(`${path}.command`)}
						hint="A program name found on the PATH, or a full path."
					/>
					<ListField label="Argument" items={draft.args} onChange={args => set({ args })} at={at} path={`${path}.args`} multiline={false} addLabel="Add argument" empty="No arguments." />
					{!workflow && (
						<label className="check">
							<input type="checkbox" checked={draft.enabled} onChange={event => set({ enabled: event.target.checked })} />
							<span className="check-text">
								{kind === "editor" ? "Open it by itself when opening a workspace" : "Start it by itself when opening a workspace"}
								<FieldMessages messages={at(`${kind}.enabled`)} />
							</span>
						</label>
					)}
					{kind === "editor" ? (
						<label className="check">
							<input type="checkbox" checked={draft.orca} onChange={event => set({ orca: event.target.checked })} />
							<span className="check-text">
								Orca terminals
								<span className="check-hint">Setup scripts and the assistant run in the Orca window.</span>
								<FieldMessages messages={at(`${path}.integration`)} />
							</span>
						</label>
					) : (
						<label className="check">
							<input type="checkbox" checked={draft.waitForSetup === true} onChange={event => set({ waitForSetup: event.target.checked })} />
							<span className="check-text">
								Wait for setup scripts first
								<span className="check-hint">Used with Orca terminals.</span>
								<FieldMessages messages={at(`${path}.wait_for_setup`)} />
							</span>
						</label>
					)}
				</>
			)}
		</>
	);
}

/** The starting branch, the remote, and where worktrees go. Blank inherits. */
export function GitFields({ draft, onChange, scope, machine, messages }: GroupViewProps<GitDraft>) {
	const { at } = groupMessages(messages, []);
	return (
		<>
			<TextField label="Starting branch" value={draft.base_branch} onChange={base_branch => onChange({ ...draft, base_branch })} messages={at("base_branch")} placeholder={placeholderFor("base_branch", scope, machine)} />
			<TextField label="Git remote" value={draft.remote} onChange={remote => onChange({ ...draft, remote })} messages={at("remote")} placeholder={placeholderFor("remote", scope, machine)} />
			<TextField
				label="Worktree folder"
				value={draft.worktree_dir}
				onChange={worktree_dir => onChange({ ...draft, worktree_dir })}
				messages={at("worktree_dir")}
				placeholder={placeholderFor("worktree_dir", scope, machine)}
				hint="A relative folder is taken from the repository's primary checkout. Leave a field blank to use what is shown in it."
			/>
		</>
	);
}

/** Setup scripts and pre-done scripts: trusted shell commands, each one an entry. */
export function ScriptsFields({ draft, onChange, scope, machine, messages }: GroupViewProps<ScriptsDraft>) {
	const { at } = groupMessages(messages, []);
	return (
		<>
			<ModeChoice legend="Scripts" mode={draft.mode} onChange={mode => onChange({ ...draft, mode })} scope={scope} setLabel="These scripts" inherited={machine === null ? null : machineDefault("scripts", machine)} />
			{draft.mode === "set" && (
				<>
					<p className="field-hint">Trusted shell commands, run with your permissions. Each entry is one command, and may span lines.</p>
					<ListField label="Setup script" items={draft.setup} onChange={setup => onChange({ ...draft, setup })} at={at} path="hooks.post_create" multiline addLabel="Add setup script" empty="No setup scripts. They run when a workspace is first created." />
					<ListField label="Pre-done script" items={draft.preDone} onChange={preDone => onChange({ ...draft, preDone })} at={at} path="hooks.pre_delete" multiline addLabel="Add pre-done script" empty="No pre-done scripts. They run before a workspace is removed; a failure stops the removal." />
				</>
			)}
		</>
	);
}

export interface TrackingFieldsProps extends GroupViewProps<TrackingDraft> {
	/** The scope's settings as read, for whether it has a GitHub or Linear table of its own. */
	values: TimberValues;
	credentials: TimberSettingsSnapshot["credentials"];
	checks: Partial<Record<Integration, CheckOutcome>>;
	onCheck: (integration: Integration) => void;
	/** Nothing may start while a save runs. */
	busy: boolean;
}

/** One "Test connection", with the exact command it runs and what came of it. */
function ConnectionTest({ integration, scope, outcome, onCheck, busy }: { integration: Integration; scope: TimberConfigScope; outcome: CheckOutcome | undefined; onCheck: () => void; busy: boolean }) {
	const checking = outcome?.state === "checking";
	return (
		<div className="connection-test">
			<div className="connection-test-row">
				<pre className="dialog-command" aria-label={`${INTEGRATION_LABELS[integration]} check command`}>{describeTimberCommand(shownCheckArguments(integration, scope))}</pre>
				<button type="button" className="button quiet" data-reserve="Test connection" disabled={checking || busy} onClick={onCheck}>{checking ? "Testing" : "Test connection"}</button>
			</div>
			{outcome?.state === "done" && outcome.result.outcome === "checked" && (
				<p className={outcome.result.check.ok ? "connection-result ok" : "connection-result"} role="status">{describeCheck(outcome.result.check)}</p>
			)}
			{outcome?.state === "done" && outcome.result.outcome === "failed" && <TimberFailureDetails title="Could not test the connection" failure={outcome.result.failure} />}
		</div>
	);
}

const SPRINT_SOURCES: readonly { value: JiraSprintSource; label: string; hint: string }[] = [
	{ value: "none", label: "Not set", hint: "The Issues board has no Current sprint for Jira." },
	{ value: "board", label: "Scrum board", hint: "The board's active sprint." },
	{ value: "jql", label: "JQL", hint: "The issues a JQL query finds." },
];

/** Where Jira's current sprint comes from: a Scrum board or a JQL query, never both, and the Jira project. */
function JiraSprintFields({ draft, set, at }: { draft: TrackingDraft; set: (change: Partial<TrackingDraft>) => void; at: (path: string) => string[] }) {
	const name = useId();
	// The not-both message names sprint_jql; with a board chosen it shows at the board.
	const sourceMessages = draft.sprintSource === "board" ? [...at("jira.board"), ...at("jira.sprint_jql")] : at("jira.sprint_jql");
	return (
		<>
			<fieldset className="settings-choice">
				<legend className="field-label">Current sprint from</legend>
				{SPRINT_SOURCES.map(option => (
					<label key={option.value} className="check">
						<input type="radio" name={name} value={option.value} checked={draft.sprintSource === option.value} onChange={() => set({ sprintSource: option.value })} />
						<span className="check-text">
							{option.label}
							<span className="check-hint">{option.hint}</span>
						</span>
					</label>
				))}
			</fieldset>
			{draft.sprintSource === "board" && (
				<TextField label="Board ID" value={draft.board} onChange={board => set({ board })} messages={sourceMessages} inputMode="numeric" hint="The number in the board's address, after /boards/." />
			)}
			{draft.sprintSource === "jql" && (
				<TextField label="Sprint JQL" value={draft.sprintJql} onChange={sprintJql => set({ sprintJql })} messages={sourceMessages} placeholder="project = TIM AND sprint in openSprints()" hint="Up to 2000 characters." />
			)}
			<TextField label="Jira project" value={draft.jiraProject} onChange={jiraProject => set({ jiraProject })} messages={at("jira.project")} placeholder="Not set" hint="A project key, such as TIM." />
		</>
	);
}

/** The default tracker, the Jira site and sprint, GitHub's and Linear's scope, the logins, and their checks. A login is typed only to save or check it. */
export function TrackingFields({ draft, onChange, scope, machine, messages, values, credentials, checks, onCheck, busy }: TrackingFieldsProps) {
	const { at } = groupMessages(messages, []);
	const trackerId = useId();
	const tokenProblem = jiraTokenProblem(draft, machine);
	const set = (change: Partial<TrackingDraft>) => onChange({ ...draft, ...change });
	return (
		<>
			<div className="field">
				<label className="field-label" htmlFor={trackerId}>Default issue tracker</label>
				<select id={trackerId} className="field-input" value={draft.tracker} aria-invalid={at("default_tracker").length > 0} onChange={event => set({ tracker: event.target.value as TrackingDraft["tracker"] })}>
					<option value="">{trackerPlaceholder(scope, machine)}</option>
					{TRACKER_CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
				</select>
				<FieldMessages messages={at("default_tracker")} />
			</div>

			<h5 className="timber-subtitle">GitHub</h5>
			<TextField
				label="Project"
				value={draft.githubProject}
				onChange={githubProject => set({ githubProject })}
				messages={at("github.project")}
				placeholder={scopePlaceholder("github", "project", draft, scope, machine, values)}
				hint="A Projects board with an iteration field, as owner/number. Its current iteration is the sprint."
			/>
			<TextField
				label="Milestone"
				value={draft.githubMilestone}
				onChange={githubMilestone => set({ githubMilestone })}
				messages={at("github.milestone")}
				placeholder={scopePlaceholder("github", "milestone", draft, scope, machine, values)}
				mono={false}
				hint={scope === "repository" ? "A milestone's title. Setting either field here replaces both of the machine's." : "A milestone's title."}
			/>
			<p className="field-hint">Timber uses the GitHub CLI login, or GH_TOKEN or GITHUB_TOKEN. It stores no GitHub token. Sign in with gh auth login.</p>
			<ConnectionTest integration="github" scope={scope} outcome={checks.github} onCheck={() => onCheck("github")} busy={busy} />

			<h5 className="timber-subtitle">Jira</h5>
			<ModeChoice legend="Jira site" mode={draft.jiraMode} onChange={jiraMode => onChange(withJiraMode(draft, jiraMode, scope, machine))} scope={scope} setLabel="This site" inherited={jiraDefault(scope, machine)} />
			{draft.jiraMode === "set" && (
				<>
					<TextField label="Site address" value={draft.siteUrl} onChange={siteUrl => set({ siteUrl })} messages={at("jira.site_url")} placeholder="https://your-team.atlassian.net" />
					<TextField label="Cloud ID" value={draft.cloudId} onChange={cloudId => set({ cloudId })} messages={at("jira.cloud_id")} hint="Only for a scoped API token. Leave blank otherwise." />
					<JiraSprintFields draft={draft} set={set} at={at} />
				</>
			)}
			{draft.jiraMode !== "set" && <p className="field-hint">The sprint board or JQL and the project are set with the site: choose "This site" to set them.</p>}
			<p className="dialog-note">{describeJiraLogin(credentials)}</p>
			<TextField label="Jira email" value={draft.jiraEmail} onChange={jiraEmail => set({ jiraEmail, removeJira: false })} messages={[]} mono={false} kind="email" hint="Kept by Timber in its private store, for this site, on this machine." />
			<TextField label="Jira API token" value={draft.jiraToken} onChange={jiraToken => set({ jiraToken, removeJira: false })} messages={at("credentials.jira")} kind="secret" problem={tokenProblem} />
			{credentials.jira.state === "saved" && (
				<label className="check">
					<input type="checkbox" checked={draft.removeJira} onChange={event => set({ removeJira: event.target.checked, jiraEmail: "", jiraToken: "" })} />
					<span className="check-text">Remove the saved Jira login</span>
				</label>
			)}
			<ConnectionTest integration="jira" scope={scope} outcome={checks.jira} onCheck={() => onCheck("jira")} busy={busy || tokenProblem !== null} />

			<h5 className="timber-subtitle">Linear</h5>
			<TextField
				label="Team"
				value={draft.linearTeam}
				onChange={linearTeam => set({ linearTeam })}
				messages={at("linear.team")}
				placeholder={scopePlaceholder("linear", "team", draft, scope, machine, values)}
				hint="A team key, such as ENG: up to 7 letters and digits. Its current cycle is the sprint."
			/>
			<p className="dialog-note">{describeLinearLogin(credentials)}</p>
			<TextField label="Linear API key" value={draft.linearKey} onChange={linearKey => set({ linearKey, removeLinear: false })} messages={at("credentials.linear")} kind="secret" hint="Kept by Timber in its private store, for every repository on this machine." />
			{credentials.linear.state === "saved" && (
				<label className="check">
					<input type="checkbox" checked={draft.removeLinear} onChange={event => set({ removeLinear: event.target.checked, linearKey: "" })} />
					<span className="check-text">Remove the saved Linear key</span>
				</label>
			)}
			<ConnectionTest integration="linear" scope={scope} outcome={checks.linear} onCheck={() => onCheck("linear")} busy={busy} />
		</>
	);
}


/** The workflow form as open: the name of the workflow it edits, null for a new one, and its fields as typed. */
export interface WorkflowForm {
	original: string | null;
	fields: WorkflowFields;
}

export interface WorkflowsFieldsProps {
	scope: TimberConfigScope;
	/** The scope's `workflows` as drafted. */
	draft: WorkflowsDraft;
	onChange: (draft: WorkflowsDraft) => void;
	/** The workflows a repository takes from the machine, by name. Empty for the machine. */
	inherited: Record<string, unknown>;
	form: WorkflowForm | null;
	onForm: (form: WorkflowForm | null) => void;
	/** Timber's messages from the last save of this group. */
	messages: readonly string[];
}

/** One workflow's fields: its name, checked as it is typed, a description, setup commands, and its editor and agent. */
function WorkflowFormFields({ scope, draft, inherited, form, onForm, messages }: Pick<WorkflowsFieldsProps, "scope" | "draft" | "inherited" | "messages"> & { form: WorkflowForm; onForm: (form: WorkflowForm | null) => void }) {
	const { fields, original } = form;
	const set = (change: Partial<WorkflowFields>) => onForm({ original, fields: { ...fields, ...change } });
	// Timber names a workflow by the name it was saved under, so messages stay at its fields while it is renamed.
	const prefix = workflowPath(original ?? fields.name);
	const { at } = groupMessages(messages, []);
	const problem = workflowNameProblem(fields.name, original, draft);
	const note = problem === null ? workflowNameNote(fields.name, original, scope, inherited) : null;
	const undrawn = original === null ? [] : undrawnWorkflowMessages(messages, original);
	return (
		<>
			<FieldMessages messages={undrawn} />
			<TextField
				label="Name"
				value={fields.name}
				onChange={name => set({ name })}
				messages={at(prefix).filter(message => invalidFieldPath(message) === prefix)}
				problem={problem}
				hint={note ?? "Lowercase letters, digits, - and _, starting with a letter. New worktree offers it by this name."}
			/>
			<TextField label="Description" value={fields.description} onChange={description => set({ description })} messages={at(`${prefix}.description`)} mono={false} placeholder="Not set" />
			<p className="field-hint">Setup commands are trusted shell commands, run with your permissions in place of the setup scripts when a worktree is made with this workflow.</p>
			<ListField label="Setup command" items={fields.setup} onChange={setup => set({ setup })} at={at} path={`${prefix}.post_create`} multiline addLabel="Add setup command" empty="No setup commands." />
			<LauncherFields
				kind="editor"
				draft={fields.editor}
				onChange={editor => set({ editor })}
				scope={scope}
				machine={null}
				messages={at(`${prefix}.editor`)}
				workflow={{ path: `${prefix}.editor`, inheritText: "Use the Editor setting" }}
			/>
			<LauncherFields
				kind="agent"
				draft={fields.agent}
				onChange={agent => set({ agent })}
				scope={scope}
				machine={null}
				messages={at(`${prefix}.agent`)}
				workflow={{ path: `${prefix}.agent`, inheritText: "Use the Coding assistant setting" }}
			/>
		</>
	);
}

/**
 * The named workflows of one scope: the list, with what each does, and the
 * form for a new one or one being edited. Every change goes into the group's
 * draft, saved with the group's Save. In a repository, a machine workflow is
 * listed as inherited and can be hidden here.
 */
export function WorkflowsFields({ scope, draft, onChange, inherited, form, onForm, messages }: WorkflowsFieldsProps) {
	const { rows, allHidden } = workflowRows(scope, draft, inherited);
	const { of } = workflowMessages(messages, rows.map(row => row.name));
	const open = form !== null;
	const problem = form === null ? null : workflowNameProblem(form.fields.name, form.original, draft);
	const done = () => {
		if (form === null || problem !== null) return;
		onChange(withWorkflow(draft, form.original, form.fields));
		onForm(null);
	};
	return (
		<>
			{allHidden && (
				<div className="sidebar-error info" role="status">
					<p className="sidebar-error-text">This repository hides every machine workflow (workflows = false), and sets none of its own.</p>
					<div><button type="button" className="button quiet" disabled={open} onClick={() => onChange({})}>Show the machine's workflows again</button></div>
				</div>
			)}
			{rows.length === 0 && !allHidden && <p className="dialog-note">No named workflows{scope === "repository" ? " here or on this machine" : ""}. New worktree offers each one in its Workflow field.</p>}
			{rows.length > 0 && (
				<ul className="workflow-list" aria-label="Named workflows">
					{rows.map(row => {
						const refused = of(row.name).length > 0;
						return (
							<li key={row.name} className={refused ? "workflow-row refused" : "workflow-row"}>
								<div className="workflow-row-text">
									<span className="workflow-name mono">{row.name}</span>
									{row.kind === "inherited" && <span className="workflow-tag">From the machine</span>}
									{row.kind === "hidden" && <span className="workflow-tag">Hidden here</span>}
									{row.kind === "off" && <span className="workflow-tag">Off</span>}
									{row.kind === "own" && !row.editable && <span className="workflow-tag">Not editable here</span>}
									{(row.kind === "own" || row.kind === "inherited") && row.description !== null && <span className="workflow-description">{row.description}</span>}
									{(row.kind === "own" || row.kind === "inherited") && <span className="workflow-details">{row.details.join(" · ")}</span>}
									{refused && <span className="field-error" role="alert">Timber refused a field of this workflow. Edit it to see which.</span>}
								</div>
								<div className="workflow-row-actions">
									{row.kind === "own" && row.editable && (
										<button type="button" className="button quiet" aria-label={`Edit ${row.name}`} disabled={open} onClick={() => onForm({ original: row.name, fields: workflowFieldsOf(row.name, (draft as Record<string, unknown>)[row.name]) })}>Edit</button>
									)}
									{(row.kind === "own" || row.kind === "off") && (
										<button type="button" className="button quiet" aria-label={`Remove ${row.name}`} disabled={open} onClick={() => onChange(withoutWorkflow(draft, row.name))}>Remove</button>
									)}
									{row.kind === "inherited" && (
										<button type="button" className="button quiet" aria-label={`Hide ${row.name}`} disabled={open} onClick={() => onChange(withHidden(draft, row.name))}>Hide</button>
									)}
									{row.kind === "hidden" && (
										<button type="button" className="button quiet" aria-label={`Show ${row.name} again`} disabled={open} onClick={() => onChange(withoutWorkflow(draft, row.name))}>Show again</button>
									)}
								</div>
							</li>
						);
					})}
				</ul>
			)}
			{form === null ? (
				<div><button type="button" className="button quiet" disabled={allHidden} onClick={() => onForm({ original: null, fields: newWorkflowFields() })}>New workflow</button></div>
			) : (
				<fieldset className="workflow-form">
					<legend className="field-label">{form.original === null ? "New workflow" : `Edit ${form.original}`}</legend>
					<WorkflowFormFields scope={scope} draft={draft} inherited={inherited} form={form} onForm={onForm} messages={form.original === null ? [] : of(form.original)} />
					<div className="workflow-form-actions">
						<button type="button" className="button quiet" onClick={() => onForm(null)}>Cancel</button>
						<button type="button" className="button" aria-disabled={problem !== null} onClick={done}>{form.original === null ? "Add workflow" : "Keep changes"}</button>
					</div>
					<p className="field-hint">The workflow is saved with the group's Save below.</p>
				</fieldset>
			)}
		</>
	);
}

export interface TimberGroupFormProps {
	group: SettingsGroup;
	scope: TimberConfigScope;
	outcome: GroupOutcome;
	canSave: boolean;
	/** Why Save is held back, when it is. */
	blocked: string | null;
	editTracked: boolean;
	onSave: () => void;
	onReadAgain: () => void;
	/** Receives the group's title, which can take the focus. */
	titleRef?: (element: HTMLHeadingElement | null) => void;
	/** Timber's messages no field shows, for a group that works them out itself. By default, those about paths the group does not draw. */
	rest?: readonly string[];
	/** Where the fields Timber named are marked, when no message is left over. */
	marked?: string;
	children: ReactNode;
}

/**
 * What came of a save that did not work, as Settings and the setup wizard
 * show it. `rest` holds Timber's messages that no field on screen shows.
 */
export function SaveOutcomeNotes({ outcome, rest, onReadAgain, marked = "The fields it named are marked above." }: {
	outcome: GroupOutcome;
	rest: readonly string[];
	onReadAgain: () => void;
	/** Where the fields Timber named are marked, for when no message is left over. */
	marked?: string;
}) {
	return (
		<>
			{outcome.state === "invalid" && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">Timber refused these settings</p>
					<p className="sidebar-error-text">{rest.length > 0 ? rest.join("; ") : marked}</p>
					<p className="sidebar-error-text">Nothing was saved. What you typed is still here to correct.</p>
				</div>
			)}
			{outcome.state === "conflict" && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">These settings changed outside the app</p>
					<p className="sidebar-error-text">{outcome.failure.diagnostic}</p>
					<p className="sidebar-error-text">Read them again, check your changes, which are kept, against what is there now, then save again.</p>
					<div><button type="button" className="button quiet" onClick={onReadAgain}>Read again</button></div>
				</div>
			)}
			{outcome.state === "refused" && <TimberFailureDetails title="Timber did not save" failure={outcome.failure} />}
			{outcome.state === "failed" && <TimberFailureDetails title="Could not save" failure={outcome.failure} />}
		</>
	);
}

/** One group of Timber's settings: its fields, what came of the last save, the exact command, and its own Save. */
export function TimberGroupForm({ group, scope, outcome, canSave, blocked, editTracked, onSave, onReadAgain, titleRef, rest: givenRest, marked, children }: TimberGroupFormProps) {
	const titleId = useId();
	const blockedId = useId();
	const saving = outcome.state === "saving";
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!saving && canSave && blocked === null) onSave();
	};
	const rest = outcome.state !== "invalid" ? [] : givenRest ?? (group === "workflows" ? outcome.fields : groupMessages(outcome.fields, DRAWN_PATHS[group]).rest);
	return (
		// Timber decides what is valid, an email included, so the webview's own checks never hold a save back.
		<form className="timber-group" aria-labelledby={titleId} aria-busy={saving} onSubmit={submit} noValidate>
			<h4 id={titleId} ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="timber-block-title">{SETTINGS_GROUP_TITLES[group]}</h4>
			<fieldset className="dialog-fields" disabled={saving}>{children}</fieldset>
			<SaveOutcomeNotes outcome={outcome} rest={rest} onReadAgain={onReadAgain} {...(marked === undefined ? {} : { marked })} />
			<div className="field">
				<span className="field-label">Save runs</span>
				<pre className="dialog-command" aria-label={`${SETTINGS_GROUP_TITLES[group]} save command`}>{describeTimberCommand(shownApplyArguments(scope, editTracked))}</pre>
			</div>
			{blocked !== null && <p id={blockedId} className="dialog-note">{blocked}</p>}
			<div className="settings-section-foot">
				<p className="settings-section-status" role="status">{outcome.state === "saved" ? "Saved" : ""}</p>
				<button type="submit" className="button primary" data-reserve="Saving" aria-disabled={saving || !canSave || blocked !== null} aria-describedby={blocked !== null ? blockedId : undefined}>
					{saving ? "Saving" : "Save"}
				</button>
			</div>
		</form>
	);
}

/** Where the scope's file is, as Timber said. */
function FileNote({ settings }: { settings: TimberSettingsSnapshot }) {
	return settings.exists
		? <p className="settings-section-text">From <span className="mono">{settings.path}</span></p>
		: <p className="settings-section-text">No file yet. Saving creates <span className="mono">{settings.path}</span>.</p>;
}

/**
 * Every group of one scope, read and saved through Timber. Each group keeps
 * what was typed in it until it is saved, also across reading again, and
 * saves only its own fields on top of what was last read.
 */
export function TimberScopeSettings({ scope, repository, focusGroup = null }: {
	scope: TimberConfigScope;
	repository: string | null;
	/** A group to bring into view and focus once the settings are read, such as Issue tracking when opened from the Issues board. */
	focusGroup?: TimberGroup | null;
}) {
	const store = useStore();
	const { reportSaving } = useContext(SettingsSavingContext);
	const key = `${scope}:${repository ?? ""}`;
	const [read, readAgain] = useTimberRead({ scope, repository }, key);
	const [machineRead] = useTimberRead(scope === "repository" ? { scope: "machine", repository: null } : null, key);
	const { edited, setEdited, checks, change, check } = useTimberDrafts();
	// The named workflows as edited, kept until saved as the other groups' fields are, and the workflow form, which is not.
	// `base` is the read the edits started from, so they can be put back onto a newer read by name.
	const [editedWorkflows, setEditedWorkflows] = useState<{ value: WorkflowsDraft; base: WorkflowsDraft } | null>(null);
	const [workflowForm, setWorkflowForm] = useState<WorkflowForm | null>(null);
	const [outcomes, setOutcomes] = useState<Partial<Record<SettingsGroup, GroupOutcome>>>({});
	const [editTracked, setEditTracked] = useState(false);
	const trackedId = useId();
	// A ref, not the state: a second Enter can arrive before the next render.
	const running = useRef(false);
	const focused = useRef(false);
	const groupTitles = useRef<Partial<Record<SettingsGroup, HTMLHeadingElement | null>>>({});
	const readOk = read.result?.outcome === "read";
	// Once, when the settings first show: the group asked for scrolls into view and takes the focus on its title.
	useEffect(() => {
		if (focusGroup === null || focused.current || !readOk) return;
		const title = groupTitles.current[focusGroup];
		if (!title) return;
		focused.current = true;
		title.scrollIntoView?.({ block: "start" });
		title.focus();
	}, [focusGroup, readOk]);

	const result = read.result;
	if (result === null) return <p className="settings-section-text" role="status">Reading</p>;
	if (result.outcome === "failed") {
		return (
			<>
				<TimberFailureDetails title="Could not read these settings" failure={result.failure} />
				<p className="dialog-note">Nothing can be changed here until Timber can read them. A file Timber cannot read is fixed in an editor.</p>
				<div><button type="button" className="button quiet" data-reserve="Read again" disabled={read.reading} onClick={() => void readAgain()}>{read.reading ? "Reading" : "Read again"}</button></div>
			</>
		);
	}
	const settings = result.settings;
	const machine = scope === "repository" && machineRead.result?.outcome === "read" ? machineRead.result.settings.values : null;
	const drafts: GroupDrafts = { ...draftsOf(settings.values), ...edited };
	const anySaving = Object.values(outcomes).some(outcome => outcome?.state === "saving");
	const needsTracked = settings.tracked && !editTracked;

	const readWorkflows = settings.values.workflows as WorkflowsDraft;
	const workflowsDraft = editedWorkflows === null ? readWorkflows : settledWorkflows(rebasedWorkflows(editedWorkflows.base, editedWorkflows.value, readWorkflows), readWorkflows);
	const inheritedWorkflows = scope === "repository" ? machineWorkflows(machineRead.result?.outcome === "read" ? machineRead.result.settings.values : null, settings.effective, workflowsDraft) : {};

	const setOutcome = (group: SettingsGroup, outcome: GroupOutcome) => setOutcomes(previous => ({ ...previous, [group]: outcome }));

	const changeWorkflows = (value: WorkflowsDraft) => {
		setEditedWorkflows({ value: settledWorkflows(value, readWorkflows), base: structuredClone(readWorkflows) });
		const outcome = outcomes.workflows;
		if (outcome && typingPutsAway(outcome)) setOutcome("workflows", IDLE);
	};

	const saveWorkflows = async () => {
		if (running.current) return;
		running.current = true;
		reportSaving(true);
		setOutcome("workflows", { state: "saving" });
		try {
			const answer = await store.saveTimberSettings({
				scope,
				repository,
				revision: settings.revision,
				values: valuesWithWorkflows(workflowsDraft, settings.values),
				editTracked: settings.tracked && editTracked,
				saveWorkflows: true,
			});
			if (answer.outcome === "saved") {
				setEditTracked(false);
				await readAgain();
				setEditedWorkflows(null);
			}
			setOutcome("workflows", outcomeOfSave(answer));
		} finally {
			running.current = false;
			reportSaving(false);
		}
	};

	const save = async (group: TimberGroup) => {
		if (running.current) return;
		const draft = drafts[group];
		const logins = group === "tracking" ? credentialsToSave(draft as TrackingDraft, machine) : {};
		// The field says why. Nothing is sent, and the save never starts.
		if ("refused" in logins) return;
		running.current = true;
		// Told at once, not after a render, so an Escape right after Save cannot close the dialog in between.
		reportSaving(true);
		setOutcome(group, { state: "saving" });
		try {
			const answer = await store.saveTimberSettings({
				scope,
				repository,
				revision: settings.revision,
				values: valuesWith(group, draft, settings.values),
				...logins,
				editTracked: settings.tracked && editTracked,
			});
			if (answer.outcome === "saved") {
				// A login is never shown again once it was sent.
				if (group === "tracking") setEdited(previous => ({ ...previous, tracking: { ...(draft as TrackingDraft), jiraEmail: "", jiraToken: "", linearKey: "", removeJira: false, removeLinear: false } }));
				// Asked each time: the next save of a tracked file needs the say-so again.
				setEditTracked(false);
				await readAgain();
				setEdited(previous => {
					const { [group]: _saved, ...rest } = previous;
					return rest;
				});
			}
			setOutcome(group, outcomeOfSave(answer));
		} finally {
			running.current = false;
			reportSaving(false);
		}
	};

	const readAgainFor = (group: SettingsGroup) => {
		void readAgain().then(() => setOutcome(group, IDLE));
	};

	const groupProps = <Group extends TimberGroup>(group: Group) => {
		const outcome = outcomes[group] ?? IDLE;
		return {
			draft: drafts[group],
			onChange: (draft: GroupDrafts[Group]) => change(group, draft, outcomes[group], () => setOutcome(group, IDLE)),
			scope,
			machine,
			messages: outcome.state === "invalid" ? outcome.fields : [],
		};
	};

	return (
		<>
			<div className="timber-head">
				<FileNote settings={settings} />
				<button type="button" className="button quiet" data-reserve="Read again" disabled={read.reading || anySaving} onClick={() => void readAgain()}>{read.reading ? "Reading" : "Read again"}</button>
			</div>
			{settings.tracked && (
				<div className="sidebar-error info" role="status">
					<p className="sidebar-error-title">Git tracks this {REPOSITORY_CONFIG_FILE}</p>
					<p className="sidebar-error-text">
						Saving changes the file in the working tree, so the change shows in Git status for everyone's next commit. The index is left alone.
					</p>
					<label className="check">
						<input id={trackedId} type="checkbox" checked={editTracked} disabled={anySaving} onChange={event => setEditTracked(event.target.checked)} />
						<span className="check-text">Change the tracked file with the next save</span>
					</label>
				</div>
			)}
			{SETTINGS_GROUPS.map(group => {
				const outcome = outcomes[group] ?? IDLE;
				if (group === "workflows") {
					const changed = !sameValue(workflowsDraft, readWorkflows);
					const blocked = workflowForm !== null ? "Add or cancel the workflow above to save."
						: !changed ? null
						: needsTracked ? "Tick \"Change the tracked file\" above to save." : anySaving && outcome.state !== "saving" ? "Another group is saving." : null;
					const messages = outcome.state === "invalid" ? outcome.fields : [];
					const names = workflowRows(scope, workflowsDraft, inheritedWorkflows).rows.map(row => row.name);
					return (
						<TimberGroupForm
							key={group}
							group={group}
							scope={scope}
							outcome={outcome}
							canSave={changed || workflowForm !== null}
							blocked={blocked}
							editTracked={settings.tracked && editTracked}
							onSave={() => void saveWorkflows()}
							onReadAgain={() => readAgainFor(group)}
							rest={workflowMessages(messages, names).rest}
							marked="The workflows it named are marked in the list."
							titleRef={element => {
								groupTitles.current[group] = element;
							}}
						>
							<WorkflowsFields
								scope={scope}
								draft={workflowsDraft}
								onChange={changeWorkflows}
								inherited={inheritedWorkflows}
								form={workflowForm}
								onForm={setWorkflowForm}
								messages={messages}
							/>
						</TimberGroupForm>
					);
				}
				const changed = groupChanged(group, drafts[group], settings.values);
				const blocked = !changed ? null
					: group === "tracking" && jiraTokenProblem(drafts.tracking, machine) !== null ? "Correct the Jira API token above to save."
					: needsTracked ? "Tick \"Change the tracked file\" above to save." : anySaving && outcome.state !== "saving" ? "Another group is saving." : null;
				return (
					<TimberGroupForm
						key={group}
						group={group}
						scope={scope}
						outcome={outcome}
						canSave={changed}
						blocked={blocked}
						editTracked={settings.tracked && editTracked}
						onSave={() => void save(group)}
						onReadAgain={() => readAgainFor(group)}
						titleRef={element => {
							groupTitles.current[group] = element;
						}}
					>
						{group === "editor" && <LauncherFields kind="editor" {...groupProps("editor")} />}
						{group === "agent" && <LauncherFields kind="agent" {...groupProps("agent")} />}
						{group === "git" && <GitFields {...groupProps("git")} />}
						{group === "scripts" && <ScriptsFields {...groupProps("scripts")} />}
						{group === "tracking" && (
							<TrackingFields {...groupProps("tracking")} values={settings.values} credentials={settings.credentials} checks={checks} onCheck={integration => void check(integration, { scope, repository, tracking: drafts.tracking, values: settings.values, machine })} busy={anySaving} />
						)}
					</TimberGroupForm>
				);
			})}
			<p className="dialog-note">Arena presets are not edited here. Saving keeps them as they are.</p>
		</>
	);
}

/** Timber's defaults for every repository on this machine, read and saved through Timber. */
export function MachineSection() {
	const titleId = useId();
	return (
		<section className="settings-section" aria-labelledby={titleId}>
			<header className="settings-section-head">
				<h3 id={titleId} className="settings-section-title">Machine</h3>
				<p className="settings-section-text">
					Timber's defaults for every repository on this machine. A repository's own settings take their place where it sets them.
					Timber checks and saves every change; each group saves on its own.
				</p>
			</header>
			<TimberScopeSettings scope="machine" repository={null} />
		</section>
	);
}

/** One repository's Timber settings, read and saved through Timber, with the repository chosen here. */
export function RepositorySection() {
	const state = useAppState();
	const pickerId = useId();
	const titleId = useId();
	const { repositories } = state;
	// Opened at a repository, such as from its Issues board: that one, until another is chosen.
	const asked = state.dialog?.kind === "settings" ? state.dialog : null;
	const [chosen, setChosen] = useState<string | null>(asked?.repository ?? null);
	// The group asked for takes the focus once: coming back to the repository later leaves the focus on the picker.
	const [askedShown, setAskedShown] = useState(true);
	// The repository of the selected worktree until another is chosen.
	const fallback = state.selection?.repository ?? repositories[0]?.path ?? null;
	const repository = chosen !== null && repositories.some(candidate => candidate.path === chosen) ? chosen : fallback;
	const focusGroup = askedShown && asked?.repository !== undefined && asked.repository === repository ? asked.group ?? null : null;
	return (
		<section className="settings-section" aria-labelledby={titleId}>
			<header className="settings-section-head">
				<h3 id={titleId} className="settings-section-title">Repository</h3>
				<p className="settings-section-text">
					Timber's settings for one repository, from {REPOSITORY_CONFIG_FILE} in its primary checkout. What it does not set comes from the machine defaults.
					Timber checks and saves every change; each group saves on its own.
				</p>
			</header>
			{repository === null ? (
				<p className="dialog-note">Add a repository to change its settings.</p>
			) : (
				<>
					<div className="field">
						<label className="field-label" htmlFor={pickerId}>Repository</label>
						<select id={pickerId} className="field-input" value={repository} onChange={event => {
								setChosen(event.target.value);
								setAskedShown(false);
							}}>
							{repositories.map(candidate => <option key={candidate.path} value={candidate.path}>{candidate.name}</option>)}
						</select>
					</div>
					{/* A new repository starts afresh: nothing typed for another one carries over. */}
					<TimberScopeSettings key={repository} scope="repository" repository={repository} focusGroup={focusGroup} />
				</>
			)}
		</section>
	);
}
