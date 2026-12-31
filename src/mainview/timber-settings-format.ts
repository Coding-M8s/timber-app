import { AGENTS, agentByExecutable } from "../shared/agent-registry";
import { describeCommandLine } from "../shared/command-line";
import type { TimberFailure } from "../shared/model";
import {
	type ConnectionCheck, type Integration, type TimberConfigScope, type TimberConnectionCheckResult, type TimberCredentialStates, type TimberCredentialsDraft,
	type TimberSettingsSaveResult, type TimberValues, type Tracker, REPOSITORY_CONFIG_FILE, RESOLVE_HANDOFFS, invalidFieldsAt,
} from "../shared/timber-config";

/**
 * The Timber sections of Settings as data: what each group of fields holds,
 * how a group's fields become the scope's settings, and the words around
 * them. Pure, so it can be tested without a window.
 *
 * Each group saves on its own: its fields replace only its own keys in the
 * settings as last read, and every other key, including ones this app does
 * not edit such as named workflows, goes back to Timber as it was read. The
 * same holds inside a table a group sets, such as `[agent]`: the group
 * replaces only the keys it draws, and keys such as `resolve_handoff` stay
 * as read.
 *
 * Values go to Timber as typed, and Timber decides what is valid. The one
 * exception is a Jira API token that is the site address, which is refused
 * here (`jiraTokenProblem`).
 */

export const TIMBER_GROUPS = ["editor", "agent", "git", "scripts", "copied", "tracking"] as const;
export type TimberGroup = typeof TIMBER_GROUPS[number];

export const TIMBER_GROUP_TITLES: Record<TimberGroup, string> = {
	editor: "Editor",
	agent: "Coding assistant",
	git: "Branch, remote, and folder",
	scripts: "Scripts",
	copied: "Copy ignored files",
	tracking: "Issue tracking",
};

/**
 * What Timber's Editor group says it sets, in Settings and in the setup
 * wizard, so it is not taken for the app's own Editor setting (issue 339).
 */
export const TIMBER_EDITOR_DESCRIPTION = "The editor Timber starts when you run timber new or timber open yourself. The app never starts it: its Open in editor uses Settings, Editor.";

/** The hint of a launcher's Command field, which holds the executable alone, unlike the app's Editor command. */
export const LAUNCHER_COMMAND_HINT = "The executable only: a name found on the PATH, or a full path. Its arguments go below, one each.";

/**
 * The groups of Settings: those above, which the setup wizard also shows,
 * and the named workflows, which only Settings edits (see
 * ./workflow-settings-format.ts).
 */
export const SETTINGS_GROUPS = [...TIMBER_GROUPS, "bitbucket", "workflows"] as const;
export type SettingsGroup = typeof SETTINGS_GROUPS[number];
export const SETTINGS_GROUP_TITLES: Record<SettingsGroup, string> = { ...TIMBER_GROUP_TITLES, bitbucket: "Bitbucket login", workflows: "Workflows" };

/** The groups of one scope, in order. The Bitbucket login is one for the whole machine, so a repository has none (issue 661). */
export function scopeGroups(scope: TimberConfigScope): readonly SettingsGroup[] {
	return scope === "machine" ? SETTINGS_GROUPS : SETTINGS_GROUPS.filter(group => group !== "bitbucket");
}

/** What Scripts' commands are, said once: the Scripts group's line in Settings, and in the setup wizard above the scripts. */
export const SCRIPTS_HINT = "Trusted shell commands, run with your permissions. Each entry is one command, and may span lines.";
/** What copying ignored files means: the group's line in Settings, and in the setup wizard above its fields. */
export const COPIED_HINT = "Only file names are saved, and each new worktree gets its own copy of any secrets in those files, which agents working there can read. A setup script may already copy the same file, so use one or the other.";
/** What the list of copied files takes, as Timber checks it, and what it copies. */
export const COPIED_FILES_HINT = "Paths or patterns inside the repository, such as .env or apps/*/.env.local: relative, with forward slashes, and no ., .. or .git parts. Only files Git ignores are copied from the primary checkout, and no file is overwritten.";
/** The machine's choice of nothing set, which says that nothing is copied then. */
export const COPIED_UNSET_LABEL = "Not set (off)";
/** What a blank field of Branch, remote, and folder does: the group's line in Settings, and in the setup wizard part of the folder's hint. */
export const GIT_BLANK_HINT = "Leave a field blank to use what is shown in it.";
/** The Worktree folder's own hint. */
export const WORKTREE_FOLDER_HINT = "A relative folder is taken from the repository's primary checkout.";
/** Where GitHub's login comes from, as Timber stores none. */
export const GITHUB_LOGIN_HINT = "Timber uses the GitHub CLI login, or GH_TOKEN or GITHUB_TOKEN. It stores no GitHub token. Sign in with gh auth login.";
/** Why the Jira sprint and project do not show while the site is inherited or off. */
export const JIRA_SITE_HINT = "The sprint board or JQL and the project are set with the site: choose \"This site\" to set them.";

/**
 * The words of Settings, Machine and Repository (issue 603): each page's
 * description, the File group's line, which says once for both pages that
 * each group saves on its own, and the line of each group that has one.
 */
export const TIMBER_SCOPE_TEXT = {
	machine: "Timber's defaults for every repository on this machine. A repository's own settings take their place where it sets them.",
	repository: `Timber's settings for one repository, from ${REPOSITORY_CONFIG_FILE} in its primary checkout. What it does not set comes from the machine defaults.`,
	file: "Timber checks and saves every change. Each group below saves on its own.",
	noRepository: "Add a repository to change its settings.",
	groups: {
		editor: TIMBER_EDITOR_DESCRIPTION,
		git: GIT_BLANK_HINT,
		scripts: SCRIPTS_HINT,
		copied: COPIED_HINT,
		tracking: "The tracker the Issues board opens on, then what it reads from GitHub, Jira, and Linear.",
		workflows: "New worktree offers each one in its Workflow field. Arena presets are not edited here: saving keeps them as they are.",
	} satisfies Partial<Record<SettingsGroup, string>>,
} as const;

/** Where a table's value comes from: inherited, switched off here, or set here. */
export type Mode = "inherit" | "off" | "set";

export interface LauncherDraft {
	mode: Mode;
	command: string;
	args: string[];
	/** Timber starts it by itself when opening a workspace. */
	enabled: boolean;
	/** Editor only: setup and the assistant run in Orca terminals. */
	orca: boolean;
	/** Assistant only: wait for setup scripts first. Null leaves it unset. */
	waitForSetup: boolean | null;
}

/** Blank means not set here. */
export interface GitDraft {
	base_branch: string;
	remote: string;
	worktree_dir: string;
}

export interface ScriptsDraft {
	mode: Mode;
	setup: string[];
	preDone: string[];
	/** Whether the file sets `pre_delete`, so an empty list is kept as written. */
	preDoneSet: boolean;
}

export interface CopiedDraft {
	mode: Mode;
	/** Kept while copying is off, so turning it on again has them. */
	files: string[];
}

/** Where Jira's current sprint comes from: a Scrum board's active sprint, a JQL query, or not set. Never both. */
export type JiraSprintSource = "none" | "board" | "jql";

/**
 * Logins are typed only to save or check them, never filled in from what is
 * saved. The sprint and scope fields are text as typed: blank means not set.
 */
export interface TrackingDraft {
	tracker: Tracker | "";
	jiraMode: Mode;
	siteUrl: string;
	cloudId: string;
	sprintSource: JiraSprintSource;
	board: string;
	sprintJql: string;
	jiraProject: string;
	githubProject: string;
	githubMilestone: string;
	linearTeam: string;
	jiraEmail: string;
	jiraToken: string;
	removeJira: boolean;
	linearKey: string;
	removeLinear: boolean;
}

export interface GroupDrafts {
	editor: LauncherDraft;
	agent: LauncherDraft;
	git: GitDraft;
	scripts: ScriptsDraft;
	copied: CopiedDraft;
	tracking: TrackingDraft;
}

/** The keys of the settings each group writes. */
export const GROUP_KEYS: Record<TimberGroup, readonly string[]> = {
	editor: ["editor"],
	agent: ["agent"],
	git: ["base_branch", "remote", "worktree_dir"],
	scripts: ["hooks"],
	copied: ["copy_ignored"],
	tracking: ["default_tracker", "jira", "github", "linear"],
};

function launcherDraft(value: TimberValues["editor"] | TimberValues["agent"]): LauncherDraft {
	if (value === undefined || value === false) {
		return { mode: value === false ? "off" : "inherit", command: "", args: [], enabled: false, orca: false, waitForSetup: null };
	}
	return {
		mode: "set",
		command: value.command,
		args: [...value.args],
		enabled: value.enabled,
		orca: "integration" in value && value.integration === "orca",
		waitForSetup: "wait_for_setup" in value && typeof value.wait_for_setup === "boolean" ? value.wait_for_setup : null,
	};
}

/** The Jira fields of a `[jira]` table as read: the site, the sprint source, and the project. */
function jiraFields(jira: TimberValues["jira"]): Pick<TrackingDraft, "siteUrl" | "cloudId" | "sprintSource" | "board" | "sprintJql" | "jiraProject"> {
	const table = jira || null;
	// A board wins over JQL: Timber refuses to read a file that sets both, so it never comes to that.
	const sprintSource: JiraSprintSource = table?.board !== undefined ? "board" : table?.sprint_jql !== undefined ? "jql" : "none";
	return {
		siteUrl: table?.site_url ?? "",
		cloudId: table?.cloud_id ?? "",
		sprintSource,
		board: table?.board !== undefined ? String(table.board) : "",
		sprintJql: table?.sprint_jql ?? "",
		jiraProject: table?.project ?? "",
	};
}

/** The Scripts group's fields as the `[hooks]` table read has them, or as inherited or off. */
export function scriptsDraft(hooks: TimberValues["hooks"]): ScriptsDraft {
	if (hooks === undefined || hooks === false) return { mode: hooks === false ? "off" : "inherit", setup: [], preDone: [], preDoneSet: false };
	return { mode: "set", setup: [...hooks.post_create], preDone: [...(hooks.pre_delete ?? [])], preDoneSet: hooks.pre_delete !== undefined };
}

/** The Copy ignored files group's fields as the `[copy_ignored]` table read has them, or as inherited or off. */
export function copiedDraft(copied: TimberValues["copy_ignored"]): CopiedDraft {
	if (copied === undefined || copied === null) return { mode: "inherit", files: [] };
	if (copied === false) return { mode: "off", files: [] };
	return { mode: copied.enabled ? "set" : "off", files: [...copied.files] };
}

/** The Tracking group's fields as read. Credentials are never read back, so they start blank. */
export function trackingDraft(values: Pick<TimberValues, "default_tracker" | "jira" | "github" | "linear">): TrackingDraft {
	const { jira, github, linear } = values;
	return {
		tracker: values.default_tracker ?? "",
		jiraMode: jira === undefined ? "inherit" : jira === false ? "off" : "set",
		...jiraFields(jira),
		githubProject: github ? github.project ?? "" : "",
		githubMilestone: github ? github.milestone ?? "" : "",
		linearTeam: linear ? linear.team ?? "" : "",
		jiraEmail: "",
		jiraToken: "",
		removeJira: false,
		linearKey: "",
		removeLinear: false,
	};
}

/** Each group's fields as the settings that were read have them. */
export function draftsOf(values: TimberValues): GroupDrafts {
	return {
		editor: launcherDraft(values.editor),
		agent: launcherDraft(values.agent),
		git: { base_branch: values.base_branch ?? "", remote: values.remote ?? "", worktree_dir: values.worktree_dir ?? "" },
		scripts: scriptsDraft(values.hooks),
		copied: copiedDraft(values.copy_ignored),
		tracking: trackingDraft(values),
	};
}

/** The fields each group draws, by the path Timber names them with. Messages about other paths show for the whole group. */
export const DRAWN_PATHS: Record<TimberGroup, readonly string[]> = {
	editor: ["editor.command", "editor.args", "editor.enabled", "editor.integration"],
	agent: ["agent.command", "agent.args", "agent.enabled", "agent.wait_for_setup"],
	git: ["base_branch", "remote", "worktree_dir"],
	scripts: ["hooks.post_create", "hooks.pre_delete"],
	copied: ["copy_ignored.files"],
	tracking: [
		"default_tracker", "jira.site_url", "jira.cloud_id", "jira.board", "jira.sprint_jql", "jira.project",
		"github.project", "github.milestone", "linear.team", "credentials.jira", "credentials.linear",
	],
};

/** Set or remove one key, leaving every other as it was. */
function put(values: TimberValues, key: string, value: unknown): void {
	if (value === undefined) delete values[key];
	else values[key] = value;
}

/**
 * A table as a group saves it: left out to inherit, false when off, and when
 * set, the table as read with the keys the group draws in place. A drawn key
 * that is undefined is removed; every key the group does not draw is kept.
 */
function tableValue(mode: Mode, read: unknown, drawn: Record<string, unknown>): unknown {
	if (mode === "inherit") return undefined;
	if (mode === "off") return false;
	const table: Record<string, unknown> = typeof read === "object" && read !== null && !Array.isArray(read) ? { ...read } : {};
	for (const [key, value] of Object.entries(drawn)) {
		if (value === undefined) delete table[key];
		else table[key] = value;
	}
	return table;
}

/** Text as typed without the spaces around it, or undefined when it is blank. Timber decides what it accepts. */
const typed = (text: string): string | undefined => text.trim() === "" ? undefined : text.trim();

/** A board number as Timber takes it, or the text as typed so Timber can refuse it at the field. */
function boardValue(text: string): number | string | undefined {
	const trimmed = text.trim();
	if (trimmed === "") return undefined;
	// A number past what JSON keeps exactly goes as text, so Timber refuses it rather than saving another board.
	return /^\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed)) ? Number(trimmed) : text;
}

/**
 * A tracker scope table that has no Off or Inherit choice, such as
 * `[github]`: left as read while every field is blank and the table as read
 * sets none of them (absent, `false`, or empty, which still shadows the
 * machine's), otherwise the table as read with the fields in place, and
 * removed once that leaves it empty, so the machine's applies again.
 */
function scopeTableValue(read: unknown, drawn: Record<string, string | undefined>): unknown {
	const readTable = typeof read === "object" && read !== null && !Array.isArray(read) ? read as Record<string, unknown> : null;
	const readSetsOne = readTable !== null && Object.keys(drawn).some(key => readTable[key] !== undefined);
	if (Object.values(drawn).every(value => value === undefined) && !readSetsOne) return read;
	const table = tableValue("set", read, drawn) as Record<string, unknown>;
	return Object.keys(table).length === 0 ? undefined : table;
}

function launcherValue(draft: LauncherDraft, kind: "editor" | "agent", read: unknown): unknown {
	const common = { command: draft.command, args: [...draft.args], enabled: draft.enabled };
	return tableValue(draft.mode, read, kind === "editor"
		? { ...common, integration: draft.orca ? "orca" : undefined }
		: { ...common, wait_for_setup: draft.waitForSetup ?? undefined });
}

/**
 * The scope's settings with one group's fields in place of its keys. Every
 * other key is kept as it was read, and so is every key the group does not
 * draw inside a table it sets. Values are passed as typed: Timber decides
 * what is valid.
 */
export function valuesWith<Group extends TimberGroup>(group: Group, draft: GroupDrafts[Group], values: TimberValues): TimberValues {
	const next = structuredClone(values);
	switch (group) {
		case "editor":
		case "agent":
			put(next, group, launcherValue(draft as LauncherDraft, group, next[group]));
			break;
		case "git":
			putGit(next, draft as GitDraft);
			break;
		case "scripts":
			put(next, "hooks", scriptsValue(draft as ScriptsDraft, next.hooks));
			break;
		case "copied":
			put(next, "copy_ignored", copiedValue(draft as CopiedDraft, next.copy_ignored));
			break;
		case "tracking":
			putTracking(next, draft as TrackingDraft);
			break;
	}
	return next;
}

/** Each Git key as typed, removed when blank. */
function putGit(next: TimberValues, git: GitDraft): void {
	for (const key of GROUP_KEYS.git) put(next, key, git[key as keyof GitDraft] === "" ? undefined : git[key as keyof GitDraft]);
}

/** The `[hooks]` table as the Scripts group saves it. Pre-done scripts are drawn once any is listed or the table as read set them. */
export function scriptsValue(scripts: ScriptsDraft, read: unknown): unknown {
	return tableValue(scripts.mode, read, {
		post_create: [...scripts.setup],
		pre_delete: scripts.preDone.length > 0 || scripts.preDoneSet ? [...scripts.preDone] : undefined,
	});
}

/**
 * The `[copy_ignored]` table as its group saves it. Turning it off keeps the
 * list; with no list and no table read, it is `false`. Inheriting is null
 * only when the scope has the key, so a Timber that does not know it is never
 * sent it.
 */
export function copiedValue(copied: CopiedDraft, read: TimberValues["copy_ignored"]): TimberValues["copy_ignored"] {
	if (copied.mode === "inherit") return read === undefined ? undefined : null;
	if (copied.mode === "off" && copied.files.length === 0 && !read) return false;
	return tableValue("set", read, { enabled: copied.mode === "set", files: [...copied.files] }) as TimberValues["copy_ignored"];
}

/**
 * The copied files' fields after a new choice. A repository's own table
 * replaces the machine's whole, so turning copying on with nothing listed
 * starts from the machine's list, as `timber setup` offers it.
 */
export function withCopiedMode(draft: CopiedDraft, mode: Mode, scope: TimberConfigScope, machine: TimberValues | null): CopiedDraft {
	const inherited = mode === "set" && scope === "repository" && draft.files.length === 0 ? machine?.copy_ignored : undefined;
	return { mode, files: inherited ? [...inherited.files] : draft.files };
}

/** The `[jira]` table as the Tracking group saves it. */
export function jiraValue(tracking: TrackingDraft, read: unknown): unknown {
	return tableValue(tracking.jiraMode, read, {
		site_url: tracking.siteUrl,
		cloud_id: tracking.cloudId === "" ? undefined : tracking.cloudId,
		// Only the chosen source is drawn, so the app never saves both.
		board: tracking.sprintSource === "board" ? boardValue(tracking.board) : undefined,
		sprint_jql: tracking.sprintSource === "jql" ? typed(tracking.sprintJql) : undefined,
		project: typed(tracking.jiraProject),
	});
}

/** The Tracking group's keys, in the order it has always written them. */
function putTracking(next: TimberValues, tracking: TrackingDraft): void {
	put(next, "default_tracker", tracking.tracker === "" ? undefined : tracking.tracker);
	put(next, "jira", jiraValue(tracking, next.jira));
	put(next, "github", scopeTableValue(next.github, { project: typed(tracking.githubProject), milestone: typed(tracking.githubMilestone) }));
	put(next, "linear", scopeTableValue(next.linear, { team: typed(tracking.linearTeam) }));
}

/** The scope's settings with every group's fields in place of its keys, for one save of them all. Other keys are kept as read. */
export function valuesWithAll(drafts: GroupDrafts, values: TimberValues): TimberValues {
	return TIMBER_GROUPS.reduce((next, group) => valuesWith(group, drafts[group], next), values);
}

export const JIRA_TOKEN_PROBLEM = "This looks like the site address, not an API token. Create one at id.atlassian.com.";

/** A site address as it is compared: without its scheme, the slashes after it, the spaces around it, and its case. */
const bareSite = (address: string): string => address.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");

/**
 * Why the Jira API token typed cannot be one, or null. The field hides what
 * it holds, and Timber accepts any token without spaces, so a site address
 * pasted into it would be saved for every repository on the site. The site
 * is the one typed, or the machine's while the repository inherits it.
 * `machine` is null when it was not read, and then only the scheme tells.
 */
export function jiraTokenProblem(draft: TrackingDraft, machine: TimberValues | null): string | null {
	if (draft.removeJira) return null;
	const token = draft.jiraToken.trim();
	if (/^https?:\/\//i.test(token)) return JIRA_TOKEN_PROBLEM;
	const inherited = machine?.jira ? machine.jira.site_url : "";
	const site = bareSite(draft.jiraMode === "set" ? draft.siteUrl : draft.jiraMode === "inherit" ? inherited : "");
	return site !== "" && bareSite(token) === site ? JIRA_TOKEN_PROBLEM : null;
}

/** The logins a save or a check sends, as the request carries them, or why none may be sent. */
export type TypedLogins = { credentials?: TimberCredentialsDraft } | { refused: string };

/** What was typed for each login, or null to remove a saved one. */
function typedLogins(draft: TrackingDraft): TimberCredentialsDraft {
	const credentials: TimberCredentialsDraft = {};
	if (draft.removeJira) credentials.jira = null;
	else if (draft.jiraEmail !== "" || draft.jiraToken !== "") credentials.jira = { email: draft.jiraEmail, token: draft.jiraToken };
	if (draft.removeLinear) credentials.linear = null;
	else if (draft.linearKey !== "") credentials.linear = { token: draft.linearKey };
	return credentials;
}

/** Whether saving would change a login, sent or refused. */
export const loginsChange = (draft: TrackingDraft): boolean => Object.keys(typedLogins(draft)).length > 0;

/**
 * The logins to save with the issue tracking group: what was typed, or null
 * to remove a saved one. No `credentials` when nothing changes. Refused, the
 * save sends nothing at all.
 */
export function credentialsToSave(draft: TrackingDraft, machine: TimberValues | null): TypedLogins {
	const problem = jiraTokenProblem(draft, machine);
	if (problem !== null) return { refused: problem };
	return loginsChange(draft) ? { credentials: typedLogins(draft) } : {};
}

/**
 * The logins typed for one service, to check them before saving. A removal
 * is not something to check. A refused Jira token holds only Jira's check.
 */
export function credentialsToCheck(draft: TrackingDraft, integration: Integration, machine: TimberValues | null): TypedLogins {
	const { jira, linear } = typedLogins(draft);
	if (integration === "jira") {
		const problem = jiraTokenProblem(draft, machine);
		if (problem !== null) return { refused: problem };
		if (jira) return { credentials: { jira } };
	}
	if (integration === "linear" && linear) return { credentials: { linear } };
	return {};
}

/** Key order is not meaning: Timber writes its own order. */
export function sameValue(left: unknown, right: unknown): boolean {
	if (Array.isArray(left) || Array.isArray(right)) {
		return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
	}
	if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
		const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
		return [...keys].every(key => sameValue((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
	}
	return left === right;
}

/** Whether saving the group would change anything. */
export function groupChanged<Group extends TimberGroup>(group: Group, draft: GroupDrafts[Group], values: TimberValues): boolean {
	if (group === "tracking" && loginsChange(draft as TrackingDraft)) return true;
	return !sameValue(valuesWith(group, draft, values), values);
}

/**
 * Timber's messages after the row `index` of the list at `path` was removed:
 * that row's go, and those of the rows after it follow them down.
 */
export function messagesAfterRemoval(messages: readonly string[], path: string, index: number): string[] {
	return messages.flatMap(message => {
		if (!message.startsWith(`${path}.`)) return [message];
		const [first = "", ...rest] = message.slice(path.length + 1).split(" ");
		const row = Number.parseInt(first, 10);
		if (!(row >= index)) return [message];
		if (row === index) return [];
		return [`${path}.${[`${row - 1}${first.slice(String(row).length)}`, ...rest].join(" ")}`];
	});
}

/** Timber's messages about the fields a group draws, so they show at the field. Others show for the whole group. */
export function groupMessages(messages: readonly string[], paths: readonly string[]): { at: (path: string) => string[]; rest: string[] } {
	return {
		at: path => invalidFieldsAt(messages, path),
		rest: messages.filter(message => !paths.some(path => invalidFieldsAt([message], path).length > 0)),
	};
}

/** A message from Timber in plain words for beside its field, such as "is invalid" for "editor.command is invalid". */
export function fieldMessage(message: string): string {
	const space = message.indexOf(" ");
	const rest = space === -1 ? message : message.slice(space + 1);
	return rest === "is invalid" ? "Timber does not accept this value." : `Timber: ${rest}.`;
}

/** What an inherited choice is called in each scope. */
export function inheritLabel(scope: TimberConfigScope): string {
	return scope === "repository" ? "Use the machine default" : "Not set";
}

const TRACKER_NAMES: Record<Tracker, string> = { github: "GitHub", linear: "Linear", jira: "Jira", none: "None" };
export const TRACKER_CHOICES: readonly { value: Tracker; label: string }[] = (["github", "linear", "jira", "none"] as const).map(value => ({ value, label: TRACKER_NAMES[value] }));

export interface LauncherPreset {
	label: string;
	command: string;
	args: string[];
	orca?: boolean;
}

/** The presets of `timber setup`. Each fills the fields, which stay editable. */
export const EDITOR_PRESETS: readonly LauncherPreset[] = [
	{ label: "VS Code", command: "code", args: ["--new-window"] },
	{ label: "Zed", command: "zed", args: ["--new"] },
	{ label: "Orca", command: "orca-ide", args: [], orca: true },
];
/** Each agent of the registry, by the name `timber setup` gives it and its command. */
export const LAUNCHER_AGENT_PRESETS: readonly LauncherPreset[] = AGENTS.map(agent => ({ label: agent.label, command: agent.command, args: [] }));

/** A preset in place of the launcher's command, keeping whether it starts by itself. */
export function withPreset(draft: LauncherDraft, preset: LauncherPreset): LauncherDraft {
	return { ...draft, mode: "set", command: preset.command, args: [...preset.args], orca: preset.orca === true };
}

/** A launcher as one line, such as "code --new-window (opens by itself)". */
function describeLauncher(value: TimberValues["editor"] | TimberValues["agent"], automatic: string): string | null {
	if (value === undefined) return null;
	if (value === false) return "Off";
	return `${describeCommandLine([value.command, ...value.args])} (${value.enabled ? automatic : "not started by itself"})`;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * What a repository falls back to for a group, from the machine defaults,
 * when it sets nothing of its own. Null when the machine sets nothing either.
 */
export function machineDefault(group: TimberGroup, machine: TimberValues): string | null {
	switch (group) {
		case "editor":
			return describeLauncher(machine.editor, "opens by itself");
		case "agent":
			return describeLauncher(machine.agent, "starts by itself");
		case "scripts": {
			const { hooks } = machine;
			if (hooks === undefined) return null;
			if (hooks === false) return "Off";
			return `${plural(hooks.post_create.length, "setup script")}, ${plural(hooks.pre_delete?.length ?? 0, "pre-done script")}`;
		}
		case "copied": {
			const { copy_ignored: copied } = machine;
			return copied ? `${copied.enabled ? "On" : "Off"}, ${plural(copied.files.length, "file")}` : "Off";
		}
		case "git":
		case "tracking":
			return null;
	}
}

/** The fallback for one plain value, shown as the placeholder of its field. */
export function placeholderFor(key: "base_branch" | "remote" | "worktree_dir", scope: TimberConfigScope, machine: TimberValues | null): string {
	const inherited = scope === "repository" ? machine?.[key] : undefined;
	if (inherited !== undefined) return `${inherited} (machine default)`;
	return key === "worktree_dir" ? "Automatic: <repository>-worktrees beside the repository" : "Automatic";
}

export function trackerPlaceholder(scope: TimberConfigScope, machine: TimberValues | null): string {
	const inherited = scope === "repository" ? machine?.default_tracker : undefined;
	return inherited !== undefined ? `${inheritLabel(scope)}: ${TRACKER_NAMES[inherited]}` : inheritLabel(scope);
}

/** A `[jira]` table's sprint source and project in words, such as "board 12, project TIM". */
export function describeJiraSprint(jira: { board?: number | string | undefined; sprint_jql?: string | undefined; project?: string | undefined }): string[] {
	return [
		jira.board !== undefined ? `board ${jira.board}` : jira.sprint_jql !== undefined ? "sprint from JQL" : null,
		jira.project !== undefined ? `project ${jira.project}` : null,
	].filter(part => part !== null);
}

export function jiraDefault(scope: TimberConfigScope, machine: TimberValues | null): string | null {
	if (scope !== "repository" || machine === null || machine.jira === undefined) return null;
	return machine.jira === false ? "Off" : [machine.jira.site_url, ...describeJiraSprint(machine.jira)].join(", ");
}

/**
 * The tracking fields after a new choice of where Jira comes from. A
 * repository's own `[jira]` replaces the machine's whole, site included, so
 * choosing "This site" with nothing typed starts from the machine's site,
 * sprint source, and project, to change from there.
 */
export function withJiraMode(draft: TrackingDraft, jiraMode: Mode, scope: TimberConfigScope, machine: TimberValues | null): TrackingDraft {
	const startFromMachine = jiraMode === "set" && scope === "repository" && draft.siteUrl.trim() === "" && typeof machine?.jira === "object";
	return startFromMachine ? { ...draft, jiraMode, ...jiraFields(machine!.jira) } : { ...draft, jiraMode };
}

/**
 * The fallback of a GitHub or Linear field, shown as its placeholder. A
 * repository inherits the machine's table only while it sets none of the
 * table's fields and its file has no such table of its own: one field set
 * here, or a table written by hand (`false`, or empty), replaces the
 * machine's table whole.
 */
export function scopePlaceholder(
	table: "github" | "linear",
	key: "project" | "milestone" | "team",
	draft: TrackingDraft,
	scope: TimberConfigScope,
	machine: TimberValues | null,
	values: TimberValues,
): string {
	const own = table === "github" ? [draft.githubProject, draft.githubMilestone] : [draft.linearTeam];
	const inherits = scope === "repository" && values[table] === undefined && own.every(text => text.trim() === "");
	const machineTable = inherits ? machine?.[table] : undefined;
	const inherited = typeof machineTable === "object" ? (machineTable as Record<string, unknown>)[key] : undefined;
	return typeof inherited === "string" ? `${inherited} (machine default)` : "Not set";
}

const STATE_WORDS: Record<TimberCredentialStates["linear"]["state"], string> = {
	saved: "A login is saved.",
	none: "No login is saved.",
	unreadable: "Timber's login store failed its checks (owner, permissions, or format), so it cannot tell. Fix or remove it before saving a login.",
};

/** Whether a login is saved, in words, without anything secret. */
export const loginStateWords = (state: TimberCredentialStates["linear"]["state"]): string => STATE_WORDS[state];

/** What is saved for Jira, without anything secret. */
export function describeJiraLogin(states: TimberCredentialStates): string {
	const { jira } = states;
	const saved = jira.configured ? STATE_WORDS[jira.state].replace("A login is saved.", "A login is saved for this Jira site.") : "Add a Jira site to save a login for it.";
	return jira.environmentOverride ? `${saved} JIRA_EMAIL or JIRA_API_TOKEN is set for the app, and replaces the saved login when Timber runs.` : saved;
}

/** What is saved for Linear, without anything secret. */
export function describeLinearLogin(states: TimberCredentialStates): string {
	const saved = STATE_WORDS[states.linear.state];
	return states.linear.environmentOverride ? `${saved} LINEAR_API_KEY is set for the app, and replaces the saved key when Timber runs.` : saved;
}

export const INTEGRATION_LABELS: Record<Integration, string> = { github: "GitHub", jira: "Jira", linear: "Linear", bitbucket: "Bitbucket" };

const SOURCE_WORDS: Record<NonNullable<ConnectionCheck["source"]>, string> = {
	draft: "the login typed here",
	saved: "the saved login",
	environment: "the login from the app's environment",
	"github-cli": "the GitHub CLI login",
};

/** What a check found, in words. Never holds a credential: Timber's diagnostic is free of them. */
export function describeCheck(check: ConnectionCheck): string {
	const label = INTEGRATION_LABELS[check.integration];
	const source = check.source === null ? "" : ` with ${SOURCE_WORDS[check.source]}`;
	if (check.ok) return `${label} accepted${source}${check.account ? `, signed in as ${check.account}` : ""}. Nothing was saved.`;
	return `${label} did not accept${source}: ${check.diagnostic ?? "no reason was given."} Nothing was saved.`;
}

/** Where saving one group stands. A failure keeps what was typed on screen, so it can be saved again. */
export type GroupOutcome =
	| { state: "idle" }
	| { state: "saving" }
	| { state: "saved" }
	| { state: "invalid"; fields: string[]; failure: TimberFailure }
	| { state: "conflict"; failure: TimberFailure }
	| { state: "refused"; failure: TimberFailure }
	| { state: "failed"; failure: TimberFailure };

export type CheckOutcome = { state: "checking" } | { state: "done"; result: TimberConnectionCheckResult };

export const IDLE_OUTCOME: GroupOutcome = { state: "idle" };

/** What a Timber released before copied files says of a draft that has them. */
const NO_COPIED_FILES = "copy_ignored is not supported";

/** Why such a Timber saved nothing, and both ways on: a newer one, or leaving the setting as it was. */
export function noCopiedFilesMessage(scope: TimberConfigScope): string {
	const unset = scope === "machine" ? COPIED_UNSET_LABEL : inheritLabel(scope);
	return `This Timber cannot copy ignored files. Update Timber, or set ${TIMBER_GROUP_TITLES.copied} back to "${unset}", then save again.`;
}

/** What Timber's answer to a save of one scope leaves on screen. */
export function outcomeOfSave(answer: TimberSettingsSaveResult, scope: TimberConfigScope): GroupOutcome {
	switch (answer.outcome) {
		case "saved":
			return { state: "saved" };
		case "invalid":
			return { state: "invalid", fields: answer.invalidFields.map(field => field === NO_COPIED_FILES ? noCopiedFilesMessage(scope) : field), failure: answer.failure };
		default:
			return { state: answer.outcome, failure: answer.failure };
	}
}

/** Whether typing puts a past outcome away: all but Timber's field messages and a conflict, which still need answering, and a save still running. */
export function typingPutsAway(outcome: GroupOutcome): boolean {
	return outcome.state !== "invalid" && outcome.state !== "conflict" && outcome.state !== "saving";
}

/**
 * Settings, Agents' Rebase conflicts (issue 779): `[agent].resolve_handoff`
 * of one scope, the only key it changes. The choice "" is Not set, which
 * leaves the key out. A value this app does not know is offered as it was
 * read, so saving another key never drops it unasked.
 */
export const HANDOFF_LABELS: Record<string, string> = { "": "Not set", claude: "Claude", codex: "Codex", cursor: "Cursor", wrapper: "Wrapper" };

/** The Rebase conflicts field of one scope: the handoff as read, the choices, and why it cannot be set here, or null. */
export interface HandoffField {
	value: string;
	choices: readonly { value: string; label: string }[];
	off: string | null;
}

const agentTable = (agent: unknown): Record<string, unknown> | null => typeof agent === "object" && agent !== null && !Array.isArray(agent) ? agent as Record<string, unknown> : null;

/** What a handoff is called, as the field names it. */
export function describeHandoff(value: unknown): string {
	if (typeof value !== "string" || value === "") return HANDOFF_LABELS[""]!;
	return HANDOFF_LABELS[value] ?? value;
}

/**
 * Why a handoff does not match the coding assistant it hands to (issue
 * 1004), or null when it does, or when that cannot be told: a command the
 * app does not know by its executable, such as a script that starts Claude
 * Code under another name, or an agent with no handoff of its own. Says only
 * what is known: another agent's handoff names another agent, which Timber
 * 0.5.3 hands over the same way, so it is said as a mismatch, not a fault;
 * and with Wrapper Timber passes no task on the command line.
 */
export function handoffMismatch(command: unknown, handoff: unknown): string | null {
	if (typeof command !== "string" || typeof handoff !== "string" || handoff === "") return null;
	const agent = agentByExecutable(command);
	if (agent === null || !(RESOLVE_HANDOFFS as readonly string[]).includes(agent.id) || handoff === agent.id) return null;
	const own = HANDOFF_LABELS[agent.id]!;
	if (handoff === "wrapper") return `With the Wrapper handoff, Timber passes no task on the command line, so ${agent.name} may start with nothing to do. Pick ${own} to match ${agent.name}.`;
	if (!(RESOLVE_HANDOFFS as readonly string[]).includes(handoff)) return null;
	return `The handoff is ${describeHandoff(handoff)}, but the coding assistant is ${agent.name}. Timber hands these over the same way today, so this works; pick ${own} so they match if that changes.`;
}

/**
 * The field for one scope's handoff. Timber takes `[agent]` whole from one
 * scope: a repository with its own table replaces the machine's. So the
 * machine's field is off with no coding assistant there, and a repository's
 * is off when it has no table of its own, where it shows the machine's, as
 * `effective` has it.
 */
export function handoffFieldOf(scope: TimberConfigScope, values: TimberValues, effective: TimberValues): HandoffField {
	const own = agentTable(values.agent);
	const read = own?.resolve_handoff;
	const value = typeof read === "string" ? read : "";
	const known = [{ value: "", label: HANDOFF_LABELS[""]! }, ...RESOLVE_HANDOFFS.map(handoff => ({ value: handoff, label: HANDOFF_LABELS[handoff]! }))];
	const choices = known.some(choice => choice.value === value) ? known : [...known, { value, label: `${value} (as saved)` }];
	if (own !== null) return { value, choices, off: null };
	if (scope === "machine") {
		return { value, choices, off: values.agent === false
			? "The coding assistant is turned off on this machine. Turn it on in Settings, Machine, Coding assistant, first."
			: "No coding assistant is set on this machine. Set one in Settings, Machine, Coding assistant, first." };
	}
	if (values.agent === false) return { value, choices, off: "The coding assistant is turned off for this repository, so Timber cannot resolve its rebases." };
	return {
		value: typeof agentTable(effective.agent)?.resolve_handoff === "string" ? agentTable(effective.agent)!.resolve_handoff as string : "",
		choices,
		off: `This repository takes the machine's coding assistant, with its handoff: ${describeHandoff(agentTable(effective.agent)?.resolve_handoff)}. Set it under Machine above, or give this repository its own coding assistant in Settings, Repository.`,
	};
}

/** The scope's settings with only `[agent].resolve_handoff` changed: "" leaves it out. Every other key, in `[agent]` and outside it, stays as read. */
export function withResolveHandoff(values: TimberValues, handoff: string): TimberValues {
	const next: TimberValues = { ...values };
	put(next, "agent", tableValue("set", values.agent, { resolve_handoff: handoff === "" ? undefined : handoff }));
	return next;
}
