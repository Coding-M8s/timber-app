import type { Engine } from "../../shared/engine";
import type { TimberFailure, TimberStatus } from "../../shared/model";
import {
	type ConnectionCheck, type CredentialChange, type CredentialState, type Integration, type TimberConfigScope, type TimberConnectionCheckRequest, type TimberConnectionCheckResult,
	type TimberCredentialsDraft, type TimberSettingsReadResult, type TimberSettingsRequest, type TimberSettingsSaveRequest, type TimberSettingsSaveResult, type TimberSettingsSnapshot,
	type TimberValues, PRESERVED_KEYS, REPOSITORY_CONFIG_FILE, TRACKERS, checkConnectionRequest, checkReadRequest, checkSaveRequest, keysLeftOut, readTimberValues,
	settingsInput, settingsReadArguments, shownApplyArguments, shownCheckArguments,
} from "../../shared/timber-config";
import { describeTimberCommand } from "../../shared/timber-result";
import { isWorkflowName } from "../../shared/workflows";
import { REQUIRED_TIMBER_VERSION } from "../../shared/timber-version";

/** The part of the engine about Timber's settings. */
export type TimberConfigCapabilities = Pick<Engine, "readTimberSettings" | "saveTimberSettings" | "checkTimberConnection">;

export interface TimberConfigControls {
	/**
	 * Change what one of Timber's files holds, as an edit outside the app
	 * would: "machine" for the machine defaults, or a repository's primary
	 * checkout. Null removes the file. A save based on an earlier read is then
	 * refused as a conflict.
	 */
	setTimberConfig(file: "machine" | string, values: TimberValues | null): void;
	/** Make reading one file fail with this diagnostic, as Timber does for a malformed file. Null to read it again. */
	breakTimberConfig(file: "machine" | string, diagnostic: string | null): void;
	/**
	 * Act out a Timber older than 0.1.4, whose settings reads leave the
	 * Bitbucket login out, so Settings says it needs a newer Timber. False
	 * goes back to a Timber that says it.
	 */
	setBitbucketLoginUnknown(unknown: boolean): void;
	/**
	 * Act out a Timber released before copied files, which refuses a save
	 * that sets or removes them and writes nothing. False goes back.
	 */
	setCopiedFilesUnsupported(unsupported: boolean): void;
	/** Whether the mock's Timber has a Bitbucket login saved, so the mock's pull requests on bitbucket.org follow it. */
	bitbucketLoginSaved(): boolean;
	/** Decide what checking a login answers from now on: whether it works, or null for the sample answers. */
	setConnection(ok: boolean | null): void;
	/** What applies to a repository after inheritance, as Timber would resolve it, so the mock's issue lists follow saved settings. */
	effectiveTimberSettings(repository: string): TimberValues;
	/**
	 * A repository's `effective.workflows` as a read would give it, so the
	 * mock's Workflow fields follow saved settings, or the diagnostic of a
	 * file the read fails on.
	 */
	effectiveWorkflows(repository: string): { ok: true; workflows: unknown } | { ok: false; diagnostic: string };
}

/** Where the mock's machine settings are. */
export const MOCK_MACHINE_CONFIG = "/home/sam/.config/timber/config.toml";

/** The sample machine defaults: an agent that starts by itself and takes rebase conflicts (`resolve_handoff`), the editor turned off, and GitHub's sprint as a milestone. */
export const sampleMachineValues: TimberValues = {
	default_tracker: "github",
	github: { milestone: "v0.3" },
	editor: false,
	agent: { command: "claude", args: [], enabled: true, resolve_handoff: "claude" },
};

/** Sample repository settings, by primary checkout. A repository not here has no `.timber.toml`. */
export const sampleRepositoryValues: Readonly<Record<string, TimberValues>> = {
	"/work/timber": {
		base_branch: "main",
		worktree_dir: "../timber-worktrees",
		hooks: { post_create: ["bun install", "bun run build"], pre_delete: ["bun run cleanup"] },
		editor: { command: "code", args: ["--new-window"], enabled: false },
		workflows: {
			review: { description: "Check out a pull request to review", post_create: ["gh pr checkout"], agent: { command: "claude", args: ["--permission-mode", "plan"] } },
			triage: { description: "Look at a bug report", post_create: [], agent: false },
			explore: { post_create: [] },
		},
		jira: { site_url: "https://example.atlassian.net", board: 14 },
	},
	// Its own coding assistant, with no resolve handoff, so its Rebase dialog offers only Send to agent (issue 779).
	"/work/storefront": {
		agent: { command: "claude", args: [], enabled: false },
	},
	// Its own coding assistant, Claude Code, with Codex's handoff, so the Rebase dialog and Settings, Agents say they do not match (issue 1004).
	"/work/storefront-admin": {
		agent: { command: "claude", args: [], enabled: true, resolve_handoff: "codex" },
	},
};

/** Repositories whose `.timber.toml` the sample treats as tracked by Git. */
const TRACKED = new Set(["/work/timber"]);
/** A repository whose file the sample cannot read, as Timber cannot read a malformed one. */
const BROKEN: Readonly<Record<string, string>> = {
	"/work/billing": "Invalid TOML in /work/billing/.timber.toml",
};

const isTable = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const blank = (value: unknown) => typeof value !== "string" || value.trim() === "";

/** The plain settings that must not be blank, and the default tracker, which must be one Timber knows. */
export function pathFields(values: Record<string, unknown>): string[] {
	const fields: string[] = [];
	for (const key of ["base_branch", "remote", "worktree_dir"]) if (key in values && blank(values[key])) fields.push(`${key} is invalid`);
	if ("default_tracker" in values && !TRACKERS.includes(values.default_tracker as never)) fields.push("default_tracker is invalid");
	return fields;
}

/** The editor and agent: a command, and arguments that are text. */
export function launcherFields(values: Record<string, unknown>): string[] {
	const fields: string[] = [];
	for (const key of ["editor", "agent"]) {
		const launcher = values[key];
		if (!isTable(launcher)) continue;
		if (blank(launcher.command)) fields.push(`${key}.command is invalid`);
		if (Array.isArray(launcher.args)) launcher.args.forEach((arg, index) => typeof arg !== "string" && fields.push(`${key}.args.${index} is invalid`));
	}
	return fields;
}

/** The hooks: no step of either stage blank. */
export function hookFields(values: Record<string, unknown>): string[] {
	const { hooks } = values;
	if (!isTable(hooks)) return [];
	const fields: string[] = [];
	for (const stage of ["post_create", "pre_delete"]) {
		const steps = hooks[stage];
		if (Array.isArray(steps)) steps.forEach((step, index) => blank(step) && fields.push(`hooks.${stage}.${index} is invalid`));
	}
	return fields;
}

/** Whether Timber takes a copied-file entry: a relative path or glob with forward slashes that stays in the repository. */
function isCopiedPattern(pattern: unknown): boolean {
	if (typeof pattern !== "string" || blank(pattern) || pattern.includes("\0") || pattern.includes("\\") || pattern.startsWith("/") || /^[A-Za-z]:/.test(pattern)) return false;
	const parts = (pattern.endsWith("/") ? pattern.slice(0, -1) : pattern).split("/");
	return !parts.some(part => part === "" || part === "." || part === ".." || part.toLowerCase() === ".git");
}

/** The copied files: every entry one Timber takes. */
export function copiedFields(values: Record<string, unknown>): string[] {
	const { copy_ignored: copied } = values;
	if (!isTable(copied) || !Array.isArray(copied.files)) return [];
	return copied.files.flatMap((pattern, index) => isCopiedPattern(pattern) ? [] : [`copy_ignored.files.${index} is invalid`]);
}

/** Jira's site and cloud id. */
export function jiraSiteFields(values: Record<string, unknown>): string[] {
	const { jira } = values;
	if (!isTable(jira)) return [];
	const fields: string[] = [];
	if (!/^https:\/\/[a-z0-9-]+\.atlassian\.net\/?$/.test(String(jira.site_url))) fields.push("jira.site_url is invalid");
	if (jira.cloud_id !== undefined && !/^[0-9a-f-]{36}$/i.test(String(jira.cloud_id))) fields.push("jira.cloud_id is invalid");
	return fields;
}

/** Jira's board or sprint query, never both, and its project key. */
export function jiraSprintFields(values: Record<string, unknown>): string[] {
	const { jira } = values;
	if (!isTable(jira)) return [];
	const fields: string[] = [];
	if (jira.board !== undefined && !(Number.isInteger(jira.board) && (jira.board as number) > 0)) fields.push("jira.board is invalid");
	if (jira.sprint_jql !== undefined && (blank(jira.sprint_jql) || String(jira.sprint_jql).length > 2000)) fields.push("jira.sprint_jql is invalid");
	// Timber names the second of the two when both are set.
	if (jira.board !== undefined && jira.sprint_jql !== undefined) fields.push("jira.sprint_jql is invalid");
	if (jira.project !== undefined && !/^[A-Za-z][A-Za-z0-9_]{0,254}$/.test(String(jira.project))) fields.push("jira.project is invalid");
	return fields;
}

/** One named workflow that is not switched off: a table, its description and steps not blank, and launchers with a command and no `enabled`. */
export function oneWorkflowFields(name: string, workflow: unknown): string[] {
	if (!isTable(workflow)) return [`workflows.${name} is invalid`];
	const fields: string[] = [];
	if (workflow.description !== undefined && blank(workflow.description)) fields.push(`workflows.${name}.description is invalid`);
	if (Array.isArray(workflow.post_create)) workflow.post_create.forEach((step, index) => blank(step) && fields.push(`workflows.${name}.post_create.${index} is invalid`));
	for (const key of ["editor", "agent"]) {
		const launcher = workflow[key];
		if (!isTable(launcher)) continue;
		if (blank(launcher.command)) fields.push(`workflows.${name}.${key}.command is invalid`);
		// A workflow's launcher has no `enabled`: Timber's tables are strict.
		if ("enabled" in launcher) fields.push(`workflows.${name}.${key}.enabled is invalid`);
	}
	return fields;
}

/** The workflows: false, or a table of workflows with names Timber takes. */
export function workflowFields(values: Record<string, unknown>): string[] {
	const { workflows } = values;
	if (workflows !== undefined && workflows !== false && !isTable(workflows)) return ["workflows is invalid"];
	if (!isTable(workflows)) return [];
	const fields: string[] = [];
	// Timber never repeats a name it refuses.
	if (Object.keys(workflows).some(name => !isWorkflowName(name))) fields.push("workflows.<name> is invalid");
	for (const [name, workflow] of Object.entries(workflows)) if (workflow !== false && isWorkflowName(name)) fields.push(...oneWorkflowFields(name, workflow));
	return fields;
}

/** GitHub's project and milestone, and Linear's team. */
export function trackerFields(values: Record<string, unknown>): string[] {
	const { github, linear } = values;
	const fields: string[] = [];
	if (isTable(github) && github.project !== undefined && !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[1-9][0-9]{0,8}$/.test(String(github.project))) fields.push("github.project is invalid");
	if (isTable(github) && github.milestone !== undefined && (blank(github.milestone) || String(github.milestone).length > 255)) fields.push("github.milestone is invalid");
	if (isTable(linear) && linear.team !== undefined && !/^[A-Za-z][A-Za-z0-9]{0,6}$/.test(String(linear.team))) fields.push("linear.team is invalid");
	return fields;
}

/** A few of Timber's checks, enough to act out a refused field. Timber itself checks everything. */
export function invalidFields(values: Record<string, unknown>): string[] {
	const fields = [
		...pathFields(values), ...launcherFields(values), ...hookFields(values), ...copiedFields(values), ...jiraSiteFields(values), ...jiraSprintFields(values),
		...workflowFields(values), ...trackerFields(values),
	];
	return [...new Set(fields)];
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** The keys a save leaves out that the draft changed anyway. */
export function preservedFields(sent: Record<string, unknown>, saved: TimberValues, carried: readonly string[]): string[] {
	return PRESERVED_KEYS.filter(kept => carried.includes(kept) && kept in sent && !same(sent[kept], saved[kept])).map(kept => `${kept} cannot be changed here`);
}

/** What is wrong with the logins sent: a Jira login needs a Jira site, none may be blank, and a Bitbucket token has no whitespace. */
export function credentialProblems(credentials: TimberCredentialsDraft | undefined, site: string | null): string[] {
	const fields: string[] = [];
	if (credentials?.jira && site === null) fields.push("credentials.jira needs a configured Jira site");
	if (credentials?.jira && (credentials.jira.email.trim() === "" || credentials.jira.token.trim() === "")) fields.push("credentials.jira is invalid");
	if (credentials?.linear && credentials.linear.token.trim() === "") fields.push("credentials.linear is invalid");
	if (credentials?.bitbucket && (credentials.bitbucket.email.trim() === "" || !/^\S+$/.test(credentials.bitbucket.token))) fields.push("credentials.bitbucket is invalid");
	return fields;
}

/**
 * Every field Timber would refuse in a save: the draft as Timber reads it
 * from the input file (`sent`), the keys left out that it changed, the draft
 * whole when nothing else is named but it cannot be read, and the logins.
 */
export function draftProblems(sent: Record<string, unknown>, saved: TimberValues, carried: readonly string[], draft: TimberValues | null, site: string | null, credentials: TimberCredentialsDraft | undefined): string[] {
	const fields = [...invalidFields(sent), ...preservedFields(sent, saved, carried)];
	if (draft === null && fields.length === 0) fields.push("<root> is invalid");
	return [...fields, ...credentialProblems(credentials, site)];
}

/** Why a valid draft is still not saved: the file changed since it was read, or it is tracked by Git and that was not allowed. Null to save it. */
export function saveRefusal(command: string, path: string, stale: boolean, tracked: boolean): TimberSettingsSaveResult | null {
	if (stale) return { outcome: "conflict", failure: { command, diagnostic: `Settings at ${path} changed since they were read. Read them again before applying; nothing was saved.`, output: null } };
	if (tracked) return { outcome: "refused", failure: { command, diagnostic: `${path} is tracked by Git. Pass --edit-tracked to change the tracked file (the index stays unchanged), or apply to the global scope; nothing was saved.`, output: null } };
	return null;
}

/** What a save does to a login: left out keeps it, null removes it, and one typed is saved. */
export const credentialChange = (given: TimberCredentialsDraft[keyof TimberCredentialsDraft]): CredentialChange => given === undefined ? "unchanged" : given === null ? "removed" : "saved";

/** How a login stands after a save changed it so. */
export const credentialAfter = (change: CredentialChange, current: CredentialState): CredentialState => change === "unchanged" ? current : change === "saved" ? "saved" : "none";

/** The values Timber writes for a valid draft, with the keys left out kept as they were saved. */
export function normalizedValues(draft: TimberValues, saved: TimberValues, carried: readonly string[]): TimberValues {
	const values = structuredClone(draft);
	// As Timber does: project and team keys are kept in capitals, and a query and a milestone without the spaces around them.
	if (isTable(values.jira) && typeof values.jira.project === "string") values.jira.project = values.jira.project.toUpperCase();
	if (isTable(values.jira) && typeof values.jira.sprint_jql === "string") values.jira.sprint_jql = values.jira.sprint_jql.trim();
	if (isTable(values.github) && typeof values.github.milestone === "string") values.github.milestone = values.github.milestone.trim();
	if (isTable(values.linear) && typeof values.linear.team === "string") values.linear.team = values.linear.team.toUpperCase();
	for (const kept of carried) if (saved[kept] !== undefined) values[kept] = structuredClone(saved[kept]);
	return values;
}

/**
 * A draft's copied files as Timber takes them: null removes them and is not
 * checked, and a draft without them keeps the saved ones, so they are carried.
 */
export function copiedDraftParts(sent: Record<string, unknown>, carried: readonly string[]): { checked: Record<string, unknown>; carried: readonly string[]; given: boolean } {
	const { copy_ignored: copied, ...others } = sent;
	return { checked: copied === null ? others : sent, carried: copied === undefined ? [...carried, "copy_ignored"] : carried, given: copied !== undefined };
}

/** Where a check's login comes from: the GitHub CLI, a login typed for this check, or the saved one. */
export function connectionSource(integration: Integration, credentials: TimberCredentialsDraft | undefined): ConnectionCheck["source"] {
	if (integration === "github") return "github-cli";
	return credentials?.[integration] ? "draft" : "saved";
}

const INTEGRATION_NAMES: Record<Integration, string> = { github: "GitHub", jira: "Jira", linear: "Linear", bitbucket: "Bitbucket" };
const integrationName = (integration: Integration) => INTEGRATION_NAMES[integration];

/** What Timber's check answers with no Bitbucket login saved and none typed. */
export const BITBUCKET_LOGIN_MISSING = "Bitbucket login is missing. Run timber setup to save an Atlassian email and Bitbucket API token, or supply BITBUCKET_EMAIL and BITBUCKET_API_TOKEN.";

/** What a login check that ran answers: GitHub's account when it works, or why it failed. */
export function connectionCheck(integration: Integration, ok: boolean, source: ConnectionCheck["source"]): ConnectionCheck {
	if (ok) return { integration, ok, source, account: integration === "github" ? "sam" : null, diagnostic: null };
	return { integration, ok, source, account: null, diagnostic: `${integrationName(integration)} authentication failed; check the login.` };
}

/** What the mock keeps of Timber's settings between calls. */
interface ConfigState {
	isListed: (path: string) => boolean;
	timber: () => TimberStatus;
	onSaved: (scope: TimberConfigScope, repository: string | null) => void;
	files: Map<string, { values: TimberValues | null; version: number }>;
	broken: Map<string, string | null>;
	credentials: { jira: CredentialState; linear: CredentialState; bitbucket: CredentialState };
	/** Act out a Timber older than 0.1.4, which knows no Bitbucket login. */
	bitbucketUnknown: boolean;
	/** Act out a Timber released before copied files, which refuses a draft that has them. */
	copiedUnsupported: boolean;
	connection: boolean | null;
}

const keyOf = (scope: TimberConfigScope, repository: string | null) => scope === "machine" ? "machine" : repository!;

function fileOf(state: ConfigState, key: string) {
	let file = state.files.get(key);
	if (!file) {
		const sample = key === "machine" ? sampleMachineValues : sampleRepositoryValues[key] ?? null;
		file = { values: structuredClone(sample), version: 1 };
		state.files.set(key, file);
	}
	return file;
}

const pathOf = (key: string) => key === "machine" ? MOCK_MACHINE_CONFIG : `${key}/${REPOSITORY_CONFIG_FILE}`;

function revisionOf(state: ConfigState, key: string) {
	const file = fileOf(state, key);
	return file.values === null ? null : `${file.version}`.padStart(64, "0");
}

const notRun = (diagnostic: string): TimberFailure => ({ command: null, diagnostic, output: null });

function located(state: ConfigState, scope: TimberConfigScope, repository: string | null): string | null {
	const status = state.timber();
	if (status.state !== "ready") return "No usable Timber was found. Nothing was run.";
	if (scope === "repository" && !state.isListed(repository!)) return `${repository} is not a repository in this app's list. Nothing was run.`;
	return null;
}

/** The answer to a request refused before anything runs, for `problem` with it, or as `located` refuses it; null when it can run. */
function refusedRequest(state: ConfigState, problem: string | null, request: TimberSettingsRequest): { outcome: "failed"; failure: TimberFailure } | null {
	const reason = problem ?? located(state, request.scope, request.repository);
	return reason === null ? null : { outcome: "failed", failure: notRun(reason) };
}

function effectiveOf(state: ConfigState, key: string): TimberValues {
	const own = fileOf(state, key).values ?? {};
	const machine = key === "machine" ? {} : fileOf(state, "machine").values ?? {};
	const effective = Object.fromEntries(Object.entries({ ...machine, ...own }).filter(([, value]) => value !== false));
	// As Timber does: workflows merge by name, a repository's replacing the machine's whole, and every one switched off is left out.
	delete effective.workflows;
	if (machine.workflows !== undefined || own.workflows !== undefined) {
		const merged = own.workflows === false ? {} : { ...(isTable(machine.workflows) ? machine.workflows : {}), ...(isTable(own.workflows) ? own.workflows : {}) };
		effective.workflows = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== false));
	}
	return effective;
}

const faultOf = (state: ConfigState, key: string): string | null => state.broken.get(key) ?? (state.broken.has(key) ? null : BROKEN[key] ?? null);
const jiraSite = (values: TimberValues) => isTable(values.jira) ? String(values.jira.site_url) : null;
/** The Jira site of a draft, with a repository's draft inheriting the machine's. */
const draftJiraSite = (state: ConfigState, scope: TimberConfigScope, values: TimberValues) => jiraSite(scope === "machine" ? values : { ...fileOf(state, "machine").values, ...values });
/** Whether a scope's file is a repository's, there, and tracked by Git. */
const isTracked = (scope: TimberConfigScope, key: string, values: TimberValues | null) => scope === "repository" && TRACKED.has(key) && values !== null;

async function readTimberSettings(state: ConfigState, request: TimberSettingsRequest): Promise<TimberSettingsReadResult> {
	const problem = checkReadRequest(request);
	const refused = refusedRequest(state, problem, request);
	if (refused !== null) return refused;
	const command = describeTimberCommand(settingsReadArguments(request.scope));
	const key = keyOf(request.scope, request.repository);
	const fault = faultOf(state, key);
	if (fault) return { outcome: "failed", failure: { command, diagnostic: fault, output: null } };
	const file = fileOf(state, key);
	const effective = effectiveOf(state, key);
	const settings: TimberSettingsSnapshot = {
		scope: request.scope,
		path: pathOf(key),
		exists: file.values !== null,
		tracked: isTracked(request.scope, key, file.values),
		revision: revisionOf(state, key),
		values: structuredClone(file.values ?? {}),
		effective: structuredClone(effective),
		credentials: {
			jira: { configured: jiraSite(effective) !== null, state: jiraSite(effective) === null ? "none" : state.credentials.jira, environmentOverride: false },
			linear: { state: state.credentials.linear, environmentOverride: false },
			bitbucket: state.bitbucketUnknown ? null : { state: state.credentials.bitbucket, environmentOverride: false },
		},
	};
	return { outcome: "read", command, settings };
}

async function saveTimberSettings(state: ConfigState, request: TimberSettingsSaveRequest): Promise<TimberSettingsSaveResult> {
	const command = describeTimberCommand(shownApplyArguments(request.scope, request.editTracked));
	const problem = checkSaveRequest(request);
	const refused = refusedRequest(state, problem, request);
	if (refused !== null) return refused;
	const key = keyOf(request.scope, request.repository);
	const file = fileOf(state, key);
	const saved = file.values ?? {};
	// What Timber would read from the input file: the app leaves out what it does not edit.
	const sent = JSON.parse(settingsInput(request.revision, request.values, undefined, request.saveWorkflows === true)).values as Record<string, unknown>;
	const { checked, carried, given } = copiedDraftParts(sent, keysLeftOut(request.saveWorkflows));
	const draft = readTimberValues(checked);
	const fields = state.copiedUnsupported && given ? ["copy_ignored is not supported"]
		: draftProblems(checked, saved, carried, draft, draftJiraSite(state, request.scope, request.values), request.credentials);
	if (fields.length > 0) {
		return { outcome: "invalid", invalidFields: fields, failure: { command, diagnostic: `Invalid settings draft: ${fields.join("; ")}. Nothing was saved.`, output: null } };
	}
	const refusal = saveRefusal(command, pathOf(key), request.revision !== revisionOf(state, key), isTracked(request.scope, key, file.values) && !request.editTracked);
	if (refusal !== null) return refusal;
	const changes = { jira: credentialChange(request.credentials?.jira), linear: credentialChange(request.credentials?.linear), bitbucket: credentialChange(request.credentials?.bitbucket) };
	state.credentials.jira = credentialAfter(changes.jira, state.credentials.jira);
	state.credentials.linear = credentialAfter(changes.linear, state.credentials.linear);
	state.credentials.bitbucket = credentialAfter(changes.bitbucket, state.credentials.bitbucket);
	state.files.set(key, { values: normalizedValues(draft!, saved, carried), version: file.version + 1 });
	state.onSaved(request.scope, request.repository);
	return { outcome: "saved", command, revision: revisionOf(state, key), credentials: changes };
}

async function checkTimberConnection(state: ConfigState, request: TimberConnectionCheckRequest): Promise<TimberConnectionCheckResult> {
	const command = describeTimberCommand(shownCheckArguments(request.integration, request.scope));
	const problem = checkConnectionRequest(request);
	const refused = refusedRequest(state, problem, request);
	if (refused !== null) return refused;
	await new Promise(resolve => setTimeout(resolve, 300));
	const { integration } = request;
	const source = connectionSource(integration, request.credentials);
	if (integration === "bitbucket" && source === "saved" && state.credentials.bitbucket !== "saved") {
		return { outcome: "checked", command, check: { integration, ok: false, source, account: null, diagnostic: BITBUCKET_LOGIN_MISSING } };
	}
	if (integration === "jira" && draftJiraSite(state, request.scope, request.values) === null) {
		return { outcome: "checked", command, check: { integration, ok: false, source: null, account: null, diagnostic: "Jira is not configured; add a Jira site first." } };
	}
	const ok = state.connection ?? integration !== "jira";
	return { outcome: "checked", command, check: connectionCheck(integration, ok, source) };
}

function effectiveWorkflows(state: ConfigState, repository: string): { ok: true; workflows: unknown } | { ok: false; diagnostic: string } {
	const fault = faultOf(state, "machine") ?? faultOf(state, repository);
	return fault ? { ok: false, diagnostic: fault } : { ok: true, workflows: structuredClone(effectiveOf(state, repository).workflows) };
}

/**
 * Timber's settings acted out from sample data, for the browser build and
 * tests: reading, saving with a revision that a change in between makes
 * stale, a few of Timber's checks, a tracked file that needs the person's
 * say-so, and logins that are only ever said to be saved. `isListed` says
 * whether a path is a repository in the list, as the main process checks.
 * `onSaved` hears each save, so the repositories can say they are set up.
 */
export function createMockTimberConfig(
	isListed: (path: string) => boolean,
	timber: () => TimberStatus = () => ({ state: "ready", source: "path", path: "/home/sam/.local/bin/timber", version: REQUIRED_TIMBER_VERSION }),
	onSaved: (scope: TimberConfigScope, repository: string | null) => void = () => {},
): TimberConfigCapabilities & TimberConfigControls {
	const state: ConfigState = { isListed, timber, onSaved, files: new Map(), broken: new Map(), credentials: { jira: "saved", linear: "none", bitbucket: "saved" }, bitbucketUnknown: false, copiedUnsupported: false, connection: null };
	return {
		readTimberSettings: request => readTimberSettings(state, request),
		saveTimberSettings: request => saveTimberSettings(state, request),
		checkTimberConnection: request => checkTimberConnection(state, request),
		setTimberConfig(file, values) {
			const current = fileOf(state, file);
			state.files.set(file, { values: structuredClone(values), version: current.version + 1 });
		},
		breakTimberConfig(file, diagnostic) {
			state.broken.set(file, diagnostic);
		},
		bitbucketLoginSaved: () => state.credentials.bitbucket === "saved",
		setBitbucketLoginUnknown(unknown) {
			state.bitbucketUnknown = unknown;
		},
		setCopiedFilesUnsupported(unsupported) {
			state.copiedUnsupported = unsupported;
		},
		setConnection(ok) {
			state.connection = ok;
		},
		effectiveTimberSettings: repository => effectiveOf(state, repository),
		effectiveWorkflows: repository => effectiveWorkflows(state, repository),
	};
}
