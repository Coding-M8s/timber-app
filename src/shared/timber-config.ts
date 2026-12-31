import type { TimberFailure } from "./model";
import { SETTINGS_DRAFT_PLACEHOLDER, RESULT_FILE_PLACEHOLDER } from "./timber-result";

/**
 * Timber's own settings, read, saved, and checked through Timber's settings
 * commands for app consumers (`timber __app-config`, version 1, in
 * docs/ide-contract.md of the Timber repository). Pure: the main process runs
 * Timber (src/bun/timber-settings.ts) and hands what it printed here.
 *
 * The app never reads or writes Timber's files itself. Timber validates every
 * value, detects a change made since the read, keeps settings a save leaves
 * out (such as named workflows, unless the Workflows group saves them, and
 * arena presets), and keeps credentials in its private
 * store. Credentials travel to Timber only inside a private input file, never
 * as arguments, and Timber never gives them back: the app learns only whether
 * a login is saved.
 */

/** Which of Timber's two files: the machine defaults, or one repository's. */
export const TIMBER_CONFIG_SCOPES = ["machine", "repository"] as const;
export type TimberConfigScope = typeof TIMBER_CONFIG_SCOPES[number];

/** The file a repository keeps its Timber settings in, in its primary checkout. */
export const REPOSITORY_CONFIG_FILE = ".timber.toml";

/**
 * The path of Timber's machine file, found as Timber finds it: under
 * `XDG_CONFIG_HOME` when that is a full path, otherwise under `.config` in
 * the home folder. Null when no home folder is known. Only for telling
 * whether the file is there (src/bun/setup-state.ts): its contents are
 * Timber's to read.
 */
export function machineConfigPath(environment: Record<string, string | undefined>, platform: string, home: string | null): string | null {
	const separator = platform === "win32" ? "\\" : "/";
	const join = (...parts: string[]) => parts.join(separator).replace(/[\\/]+/g, separator);
	const absolute = (value: string) => platform === "win32" ? /^([A-Za-z]:[\\/]|[\\/]{2})/.test(value) : value.startsWith("/");
	const xdg = environment.XDG_CONFIG_HOME;
	if (xdg && absolute(xdg)) return join(xdg, "timber", "config.toml");
	const base = environment.HOME || (platform === "win32" ? environment.USERPROFILE : undefined) || home;
	return base ? join(base, ".config", "timber", "config.toml") : null;
}

/** The services Timber can check a login for: the issue trackers, and Bitbucket, where it reads and opens pull requests. */
export const INTEGRATIONS = ["github", "jira", "linear", "bitbucket"] as const;
export type Integration = typeof INTEGRATIONS[number];

export const TRACKERS = ["github", "linear", "jira", "none"] as const;
export type Tracker = typeof TRACKERS[number];

/** The largest draft the app hands Timber. Timber refuses input files over 1 MiB. */
export const SETTINGS_INPUT_LIMIT = 512 * 1024;

/** An executable Timber may start, with its arguments. */
export interface LauncherValue {
	command: string;
	args: string[];
	/** Whether Timber starts it by itself. */
	enabled: boolean;
}
export interface EditorValue extends LauncherValue {
	integration?: "orca";
}
export interface AgentValue extends LauncherValue {
	wait_for_setup?: boolean;
	/**
	 * How `timber rebase --resolve` hands the conflicts to this agent: one of
	 * `RESOLVE_HANDOFFS`. Only on the top-level `[agent]`. Settings, Agents
	 * sets it (issue 779); every other group keeps it as read. The Rebase
	 * dialog reads it to say whether Timber can resolve. Typed loosely, since
	 * Timber decides the values.
	 */
	resolve_handoff?: unknown;
}
/** The handoffs Timber takes in `[agent].resolve_handoff`. Timber never guesses one from the executable. */
export const RESOLVE_HANDOFFS = ["claude", "codex", "cursor", "wrapper"] as const;

export interface HooksValue {
	post_create: string[];
	pre_delete?: string[];
}
/**
 * The ignored files Timber copies from the primary checkout into a new
 * worktree: names and patterns only, never contents. Off unless `enabled`.
 */
export interface CopiedFilesValue {
	enabled: boolean;
	files: string[];
}
export interface JiraValue {
	site_url: string;
	cloud_id?: string;
	/** The Scrum board whose active sprint is the current sprint. Not together with `sprint_jql`. */
	board?: number;
	/** JQL for the current sprint's issues. Not together with `board`. */
	sprint_jql?: string;
	project?: string;
}
/** Where Timber finds GitHub's current sprint: a Projects board's iteration, or a milestone. */
export interface GithubValue {
	/** A Projects board, as `owner/number`. */
	project?: string;
	milestone?: string;
}
export interface LinearValue {
	/** A team key, such as `ENG`. */
	team?: string;
}

/**
 * One scope's settings, with Timber's own names. A key left out inherits: a
 * repository from the machine defaults, the machine from Timber's built-in
 * defaults. `false` switches a table off. Keys this app does not edit, such
 * as `arena`, are kept exactly as Timber gave them, and so are keys inside a
 * table the app does not draw, such as `[agent].resolve_handoff`. Named
 * workflows (`workflows`) are kept the same way except by the Workflows
 * group, which replaces them whole.
 */
export interface TimberValues {
	default_tracker?: Tracker;
	base_branch?: string;
	remote?: string;
	worktree_dir?: string;
	editor?: false | EditorValue;
	agent?: false | AgentValue;
	hooks?: false | HooksValue;
	/**
	 * Timber keeps the saved table when a draft leaves this out, unlike other
	 * keys, so a draft sends null to remove it. Timber never reads back null.
	 */
	copy_ignored?: null | false | CopiedFilesValue;
	jira?: false | JiraValue;
	github?: false | GithubValue;
	linear?: false | LinearValue;
	[other: string]: unknown;
}

/** Whether a login is saved. "unreadable" is a store that failed Timber's ownership, permission, or format checks. */
export type CredentialState = "saved" | "none" | "unreadable";
export type CredentialChange = "saved" | "removed" | "unchanged";

export interface TimberCredentialStates {
	/** `configured` is false when no Jira site applies; `state` is for the login of the site that applies. */
	jira: { configured: boolean; state: CredentialState; environmentOverride: boolean };
	linear: { state: CredentialState; environmentOverride: boolean };
	/**
	 * The one Bitbucket login `timber pr` uses for bitbucket.org. Null from a
	 * Timber older than 0.1.4, whose settings commands leave it out.
	 */
	bitbucket: { state: CredentialState; environmentOverride: boolean } | null;
}

/** What `timber __app-config read` answered for one scope. Never holds a credential. */
export interface TimberSettingsSnapshot {
	scope: TimberConfigScope;
	/** The file a save to this scope writes. */
	path: string;
	exists: boolean;
	/** The repository file is tracked by Git, so a save needs the person's say-so (`--edit-tracked`). */
	tracked: boolean;
	/** Opaque token for the content read, handed back on save so a change since is refused. Null when there is no file. */
	revision: string | null;
	/** What this scope's file sets. */
	values: TimberValues;
	/** What applies after inheritance. */
	effective: TimberValues;
	credentials: TimberCredentialStates;
}

/** The scope and, for a repository, the primary checkout of a repository in the app's list. */
export interface TimberSettingsRequest {
	scope: TimberConfigScope;
	repository: string | null;
}

export type TimberSettingsReadResult =
	| { outcome: "read"; command: string; settings: TimberSettingsSnapshot }
	| { outcome: "failed"; failure: TimberFailure };

/**
 * Logins to save with the settings. A provider left out keeps its saved
 * login; null removes it. Never shown again after it is sent.
 */
export interface TimberCredentialsDraft {
	jira?: { email: string; token: string } | null;
	linear?: { token: string } | null;
	bitbucket?: { email: string; token: string } | null;
}

/** What a save did to each login. A Timber older than 0.1.4 says nothing of Bitbucket's, which it left alone. */
export interface CredentialChanges {
	jira: CredentialChange;
	linear: CredentialChange;
	bitbucket: CredentialChange;
}

export interface TimberSettingsSaveRequest extends TimberSettingsRequest {
	/** From the read the draft is based on. */
	revision: string | null;
	/** The whole scope as it should be saved. */
	values: TimberValues;
	credentials?: TimberCredentialsDraft;
	/** The person agreed to change a `.timber.toml` that Git tracks. */
	editTracked: boolean;
	/**
	 * Send `values.workflows`, which then replaces the scope's named workflows
	 * whole. Left out or false, the draft leaves them out and Timber keeps them
	 * as the file has them, as a Timber that cannot save workflows needs.
	 */
	saveWorkflows?: boolean;
}

export type TimberSettingsSaveResult =
	| { outcome: "saved"; command: string; revision: string | null; credentials: CredentialChanges }
	/** `invalidFields` name each rejected field, such as "editor.command is invalid", and never a value. */
	| { outcome: "invalid"; invalidFields: string[]; failure: TimberFailure }
	/** The file, its Git state, or a credential store changed since the read. */
	| { outcome: "conflict"; failure: TimberFailure }
	/** A question setup would ask was not answered, such as changing a tracked file. */
	| { outcome: "refused"; failure: TimberFailure }
	| { outcome: "failed"; failure: TimberFailure };

export interface TimberConnectionCheckRequest extends TimberSettingsRequest {
	integration: Integration;
	/** The scope's settings as drafted, so a Jira site not yet saved is the one checked. */
	values: TimberValues;
	/** Logins typed but not saved. Without them Timber uses the saved login or the environment. */
	credentials?: TimberCredentialsDraft;
}

/** What Timber's read-only login check answered. Saves nothing. */
export interface ConnectionCheck {
	integration: Integration;
	ok: boolean;
	source: "draft" | "saved" | "environment" | "github-cli" | null;
	/** The GitHub login on success; otherwise null. */
	account: string | null;
	/** Terminal-safe failure text, never a credential. */
	diagnostic: string | null;
}

export type TimberConnectionCheckResult =
	| { outcome: "checked"; command: string; check: ConnectionCheck }
	| { outcome: "failed"; failure: TimberFailure };

/** Timber's name for a scope. */
export function timberScopeName(scope: TimberConfigScope): "global" | "repository" {
	return scope === "machine" ? "global" : "repository";
}

/** The arguments after `timber` that read one scope. */
export function settingsReadArguments(scope: TimberConfigScope): string[] {
	return ["__app-config", "read", "--scope", timberScopeName(scope)];
}

/**
 * The arguments after `timber` that save one scope. `inputFile` holds the
 * draft and any credentials; shown as `SETTINGS_DRAFT_PLACEHOLDER`.
 */
export function settingsApplyArguments(scope: TimberConfigScope, editTracked: boolean, inputFile: string, resultFile: string): string[] {
	return ["__app-config", "apply", "--scope", timberScopeName(scope), ...(editTracked ? ["--edit-tracked"] : []), "--input-file", inputFile, "--result-file", resultFile];
}

/** The arguments after `timber` that check one login against the drafted settings. */
export function connectionCheckArguments(integration: Integration, scope: TimberConfigScope, inputFile: string): string[] {
	return ["__app-config", "check", integration, "--scope", timberScopeName(scope), "--input-file", inputFile];
}

/** The save command as shown, before it runs. */
export function shownApplyArguments(scope: TimberConfigScope, editTracked: boolean): string[] {
	return settingsApplyArguments(scope, editTracked, SETTINGS_DRAFT_PLACEHOLDER, RESULT_FILE_PLACEHOLDER);
}

/** The check command as shown, before it runs. */
export function shownCheckArguments(integration: Integration, scope: TimberConfigScope): string[] {
	return connectionCheckArguments(integration, scope, SETTINGS_DRAFT_PLACEHOLDER);
}

type Table = Record<string, unknown>;

function isTable(value: unknown): value is Table {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === "string";
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const optional = (table: Table, key: string, check: (value: unknown) => boolean) => table[key] === undefined || check(table[key]);

function isLauncher(value: unknown): value is Table {
	return isTable(value) && isText(value.command) && isTextList(value.args) && typeof value.enabled === "boolean";
}

/** Each key this app edits, with the shape Timber gives it. Other keys are kept as they are. */
const SHAPES: Record<string, (value: unknown) => boolean> = {
	default_tracker: value => TRACKERS.includes(value as Tracker),
	base_branch: isText,
	remote: isText,
	worktree_dir: isText,
	editor: value => value === false || (isLauncher(value) && optional(value, "integration", integration => integration === "orca")),
	agent: value => value === false || (isLauncher(value) && optional(value, "wait_for_setup", wait => typeof wait === "boolean")),
	hooks: value => value === false || (isTable(value) && isTextList(value.post_create) && optional(value, "pre_delete", isTextList)),
	copy_ignored: value => value === false || (isTable(value) && typeof value.enabled === "boolean" && isTextList(value.files)),
	jira: value => value === false || (isTable(value) && isText(value.site_url) && optional(value, "cloud_id", isText)
		&& optional(value, "board", board => typeof board === "number") && optional(value, "sprint_jql", isText) && optional(value, "project", isText)),
	github: value => value === false || (isTable(value) && optional(value, "project", isText) && optional(value, "milestone", isText)),
	linear: value => value === false || (isTable(value) && optional(value, "team", isText)),
};

/** A scope's settings as Timber gave them, or null when a key this app edits has a shape it does not know. */
export function readTimberValues(value: unknown): TimberValues | null {
	if (!isTable(value)) return null;
	for (const [key, check] of Object.entries(SHAPES)) if (value[key] !== undefined && !check(value[key])) return null;
	return structuredClone(value) as TimberValues;
}

function readCredentialState(value: unknown): CredentialState | null {
	return value === "saved" || value === "none" || value === "unreadable" ? value : null;
}

export type Reading<Value> = { ok: true; value: Value } | { ok: false; message: string };

/** What `timber __app-config read` printed, checked against the scope that was asked for. */
export function readSettingsOutput(text: string, scope: TimberConfigScope): Reading<TimberSettingsSnapshot> {
	const fail = (detail: string): Reading<TimberSettingsSnapshot> => ({ ok: false, message: `Timber answered with settings this app cannot read (${detail}). Update Timber app, or install a Timber that matches it.` });
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return fail("it is not JSON");
	}
	if (!isTable(parsed)) return fail("it is not a JSON object");
	if (parsed.schemaVersion !== 1) return fail("its schema version is not 1");
	if (parsed.scope !== timberScopeName(scope)) return fail("it is for another scope");
	const { path, exists, tracked, revision, credentials } = parsed;
	if (!isText(path) || path === "") return fail("it names no file");
	if (typeof exists !== "boolean" || typeof tracked !== "boolean") return fail("it does not say whether the file exists");
	if (revision !== null && !isText(revision)) return fail("its revision is not text");
	const values = readTimberValues(parsed.values);
	const effective = readTimberValues(parsed.effective);
	if (values === null || effective === null) return fail("a value has a shape this app does not know");
	const logins = readLogins(credentials);
	if (logins === null) return fail("it does not say which logins are saved");
	return { ok: true, value: { scope, path, exists, tracked, revision, values, effective, credentials: logins } };
}

/** Which logins are saved, as the `credentials` of a read says it, or null when it does not say. */
function readLogins(credentials: unknown): TimberCredentialStates | null {
	if (!isTable(credentials)) return null;
	const jira = readLogin(credentials.jira);
	const linear = readLogin(credentials.linear);
	// Left out by a Timber older than 0.1.4.
	const bitbucket = credentials.bitbucket === undefined ? null : readLogin(credentials.bitbucket);
	const configured = isTable(credentials.jira) ? credentials.jira.configured : undefined;
	if (jira === null || linear === null || typeof configured !== "boolean" || (credentials.bitbucket !== undefined && bitbucket === null)) return null;
	return { jira: { configured, ...jira }, linear, bitbucket };
}

/** One login's state and whether the environment replaces it, or null when it is not said in that shape. */
function readLogin(value: unknown): { state: CredentialState; environmentOverride: boolean } | null {
	if (!isTable(value) || typeof value.environmentOverride !== "boolean") return null;
	const state = readCredentialState(value.state);
	return state === null ? null : { state, environmentOverride: value.environmentOverride };
}

/** The `config` part of a save's result record. */
export interface ConfigRecord {
	result: "saved" | "invalid" | "conflict" | "refused" | "failed";
	path: string | null;
	revision: string | null;
	invalidFields: string[];
	credentials: CredentialChanges;
}

const isChange = (value: unknown): value is CredentialChange => value === "saved" || value === "removed" || value === "unchanged";

/** The `config` object of a result record for `timber __app-config apply`, or null when it is not one. */
export function readConfigRecord(value: unknown, scope: TimberConfigScope): ConfigRecord | null {
	if (!isTable(value)) return null;
	const { result, path, revision, invalidFields, credentials } = value;
	if (result !== "saved" && result !== "invalid" && result !== "conflict" && result !== "refused" && result !== "failed") return null;
	if (value.scope !== timberScopeName(scope)) return null;
	if ((path !== null && !isText(path)) || (revision !== null && !isText(revision)) || !isTextList(invalidFields)) return null;
	if (!isTable(credentials) || !isChange(credentials.jira) || !isChange(credentials.linear)) return null;
	// A Timber older than 0.1.4 leaves Bitbucket out: it never changes that login.
	const bitbucket = credentials.bitbucket === undefined ? "unchanged" : credentials.bitbucket;
	if (!isChange(bitbucket)) return null;
	return { result, path, revision, invalidFields: [...invalidFields], credentials: { jira: credentials.jira, linear: credentials.linear, bitbucket } };
}

/** What `timber __app-config check` printed, checked against the integration that was asked for. */
export function readConnectionCheck(text: string, integration: Integration): Reading<ConnectionCheck> {
	const fail = (detail: string): Reading<ConnectionCheck> => ({ ok: false, message: `Timber answered the check with something this app cannot read (${detail}).` });
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return fail("it is not JSON");
	}
	if (!isTable(parsed) || parsed.schemaVersion !== 1) return fail("it is not a version 1 check");
	if (parsed.integration !== integration) return fail("it is for another integration");
	const { ok, source, account, diagnostic } = parsed;
	if (typeof ok !== "boolean") return fail("it does not say whether the login works");
	if (source !== null && source !== "draft" && source !== "saved" && source !== "environment" && source !== "github-cli") return fail("its source is not one this app knows");
	if ((account !== null && !isText(account)) || (diagnostic !== null && !isText(diagnostic))) return fail("its text is not text");
	return { ok: true, value: { integration, ok, source, account, diagnostic } };
}

/** Whether a request from the window names a scope this app knows, and a repository only for the repository scope. */
function readScopeRequest(request: Table): string | null {
	if (!TIMBER_CONFIG_SCOPES.includes(request.scope as TimberConfigScope)) return "It names no scope this app knows.";
	if (request.scope === "repository" ? !isText(request.repository) || request.repository === "" : request.repository !== null) return "It names no repository, or one where none belongs.";
	return null;
}

/** Left out, null to remove, or exactly an email and a token. */
function isEmailLogin(value: unknown): boolean {
	return value === undefined || value === null || (isTable(value) && isText(value.email) && isText(value.token) && Object.keys(value).length === 2);
}

function readCredentialsDraft(value: unknown): string | null {
	if (value === undefined) return null;
	if (!isTable(value)) return "Its credentials are not a table.";
	for (const key of Object.keys(value)) if (key !== "jira" && key !== "linear" && key !== "bitbucket") return "Its credentials name a service this app does not know.";
	const { jira, linear, bitbucket } = value;
	if (!isEmailLogin(jira)) return "Its Jira login is not an email and a token.";
	if (!isEmailLogin(bitbucket)) return "Its Bitbucket login is not an email and a token.";
	if (linear !== undefined && linear !== null && !(isTable(linear) && isText(linear.token) && Object.keys(linear).length === 1)) return "Its Linear login is not a key.";
	return null;
}

/** Why a save request from the window cannot be used, or null when it can. Never quotes a value. */
export function checkSaveRequest(request: unknown): string | null {
	if (!isTable(request)) return "It is not a request.";
	const scope = readScopeRequest(request);
	if (scope !== null) return scope;
	if (request.revision !== null && !(isText(request.revision) && /^[a-f0-9]{64}$/.test(request.revision))) return "Its revision is not one Timber gave.";
	if (!isTable(request.values)) return "Its settings are not a table.";
	if (typeof request.editTracked !== "boolean") return "It does not say whether a tracked file may change.";
	if (request.saveWorkflows !== undefined && typeof request.saveWorkflows !== "boolean") return "It does not say whether to save the named workflows.";
	// Without a `workflows` key Timber would keep the saved ones, so a save meant to change them would quietly change nothing.
	if (request.saveWorkflows === true && request.values.workflows !== false && !isTable(request.values.workflows)) return "It saves the named workflows but holds none.";
	return readCredentialsDraft(request.credentials);
}

/** Why a check request from the window cannot be used, or null when it can. Never quotes a value. */
export function checkConnectionRequest(request: unknown): string | null {
	if (!isTable(request)) return "It is not a request.";
	const scope = readScopeRequest(request);
	if (scope !== null) return scope;
	if (!INTEGRATIONS.includes(request.integration as Integration)) return "It names no integration this app knows.";
	if (!isTable(request.values)) return "Its settings are not a table.";
	return readCredentialsDraft(request.credentials);
}

/** Why a read request from the window cannot be used, or null when it can. */
export function checkReadRequest(request: unknown): string | null {
	return isTable(request) ? readScopeRequest(request) : "It is not a request.";
}

/**
 * Settings a draft leaves out, for Timber to carry over from the file as it
 * is at save time: repeating them would turn a change made to them outside
 * the app into a refused field instead of a conflict, and a Timber 0.2.0
 * refuses any draft that sets `workflows`. `workflows` goes only with a save
 * of the Workflows group (`saveWorkflows`); `arena` never does.
 */
export const PRESERVED_KEYS = ["workflows", "arena"] as const;

/** The keys a draft leaves out: every preserved key, except `workflows` when the save is of the named workflows. */
export function keysLeftOut(saveWorkflows: boolean | undefined): readonly string[] {
	return PRESERVED_KEYS.filter(key => !(saveWorkflows === true && key === "workflows"));
}

/**
 * The input file Timber reads for a save or a check. Holds credentials when
 * given, and workflow arguments, which can hold tokens, so it is written
 * privately and never logged.
 */
export function settingsInput(revision: string | null | undefined, values: TimberValues, credentials: TimberCredentialsDraft | undefined, saveWorkflows = false): string {
	const left = keysLeftOut(saveWorkflows);
	const draft = Object.fromEntries(Object.entries(values).filter(([key]) => !left.includes(key)));
	return JSON.stringify({
		schemaVersion: 1,
		...(revision === undefined ? {} : { revision }),
		values: draft,
		...(credentials === undefined || Object.keys(credentials).length === 0 ? {} : { credentials }),
	});
}

/**
 * The field a message from Timber names, such as "hooks.post_create.1" for
 * "hooks.post_create.1 is invalid". Null when it names none.
 */
export function invalidFieldPath(message: string): string | null {
	const first = message.split(" ", 1)[0] ?? "";
	return /^[a-z_]+(\.[A-Za-z0-9_-]+)*$/.test(first) ? first : null;
}

/** The messages that name `path` or a field inside it. */
export function invalidFieldsAt(messages: readonly string[], path: string): string[] {
	return messages.filter(message => {
		const field = invalidFieldPath(message);
		return field !== null && (field === path || field.startsWith(`${path}.`));
	});
}
