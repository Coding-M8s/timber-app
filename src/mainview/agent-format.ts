import { type MultiplexerSetting, describeMultiplexerCommand } from "../shared/multiplexer";
import { AGENT_LIMIT, AGENT_PRESETS, type AgentSetting, agentCommand, agentProblem, conversationsOf, describeAgentCommand, rowAgent, sameAgentList, sameAgentName, sameAgentSettings } from "../shared/agent";
import { usageSetting } from "../shared/agent-usage";
import { AGENTS, type AgentDefinition, type AgentId, agentByExecutable, agentById, executableName } from "../shared/agent-registry";
import { type RepositoryAgentChange, type RepositoryAgents, pickOf } from "../shared/repository-agents";
import { resumableAgent } from "../shared/agent-resume";
import { agentWordsOf, startsWithEnv } from "../shared/env-command";
import { type AgentLocation, describeAgentLookup, lookupOf } from "../shared/agent-lookup";
import { type AgentSignIn, SIGN_IN_MILLISECONDS, type SignInState, signInOf } from "../shared/agent-sign-in";
import { generateOf } from "../shared/generate-text";
import { describeCommandLine } from "../shared/command-line";
import { cleanSessionName } from "../shared/terminal";
import type { TerminalProblem } from "./store/state";

/**
 * Words and rules for agent sessions: the "+" menu of a worktree's sessions
 * and the Agents section of Settings. Pure, so they can be tested without a
 * window.
 */

/** One entry of the "+" menu: the shell, or an agent by its name. */
export interface SessionMenuItem {
	/** Null for the shell, otherwise the agent's name, which the request names. */
	agent: string | null;
	label: string;
	/** True for a multiplexer. `agent` is then the multiplexer's name. Absent for the shell and agents. */
	multiplexer?: true;
	/** What it starts: "Your shell", or the agent's exact command. */
	detail: string;
}

/** The entries of the "+" menu: the shell first, then every agent in the order of Settings. */
export function sessionMenuItems(agents: readonly AgentSetting[], multiplexers: readonly MultiplexerSetting[] = []): SessionMenuItem[] { // Multiplexers, after the agents
	return [
		{ agent: null, label: "Terminal", detail: "Your shell" },
		...agents.map(agent => ({ agent: agent.name, label: agent.name, detail: describeAgentCommand(agent) ?? agent.command })),
		...multiplexers.map((multiplexer): SessionMenuItem => ({ agent: multiplexer.name, label: multiplexer.name, multiplexer: true, detail: describeMultiplexerCommand(multiplexer) ?? multiplexer.command })),
	];
}

/**
 * The entry a key moves to in a menu of `count` entries from `index`: the
 * arrows step and wrap around, Home and End jump to the first and the last.
 * Null for any other key.
 */
export function menuIndexAfterKey(count: number, index: number, key: string): number | null {
	if (count === 0) return null;
	switch (key) {
		case "ArrowDown":
			return (index + 1) % count;
		case "ArrowUp":
			return (index + count - 1) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return null;
	}
}

/**
 * What choosing entry `index` of the "+" menu does. The entries are the
 * shell and the agents (`items`), then the repository's command chops by
 * name (`chops`), then "Set up agents", which opens Settings at Agents.
 */
export type SessionMenuChoice = { kind: "start"; agent: string | null; multiplexer?: true } | { kind: "chop"; name: string } | { kind: "set-up"; section?: "multiplexers" };

/** `withMultiplexers` adds the entry "Set up multiplexers" after "Set up agents", which opens Settings at Multiplexers. */
export function sessionMenuChoice(items: readonly SessionMenuItem[], index: number, chops: readonly { name: string }[] = [], withMultiplexers = false): SessionMenuChoice | null {
	if (!Number.isInteger(index) || index < 0 || index > items.length + chops.length + (withMultiplexers ? 1 : 0)) return null;
	if (index < items.length) {
		const item = items[index]!;
		return item.multiplexer ? { kind: "start", agent: item.agent, multiplexer: true } : { kind: "start", agent: item.agent };
	}
	if (index < items.length + chops.length) return { kind: "chop", name: chops[index - items.length]!.name };
	return index === items.length + chops.length ? { kind: "set-up" } : { kind: "set-up", section: "multiplexers" };
}

/** What a workflow's agent is called while it starts, or when it did not, before Timber has said what it runs. */
export function workflowAgentLabel(workflow: string): string {
	return `the ${workflow} workflow's agent`;
}

/** What a request for a workflow's agent starts is called: the picked agent for an override (issue 769), else the workflow's agent. */
export function requestedWorkflowAgentLabel(workflowAgent: { workflow: string; agent?: string; override?: true }): string {
	return workflowAgent.override === true && workflowAgent.agent !== undefined ? workflowAgent.agent : workflowAgentLabel(workflowAgent.workflow);
}

/** The title of the note in the pane when a session did not start. */
export function describeSessionProblemTitle(problem: Pick<TerminalProblem, "agent">): string {
	if (problem.agent === null) return "The terminal did not start";
	// A workflow's agent is named in a phrase that starts the sentence; a saved agent's name is kept as typed.
	return `${problem.agent.replace(/^the /, "The ")} did not start`;
}

/** What "+" says it does while a session starts, or when it can start one. */
export function describeStarting(agent: string | null): string {
	return agent === null ? "Starting a terminal" : `Starting ${agent}`;
}

/** One agent as typed in the Agents section and not saved yet. `key` tells rows apart while they are edited. */
export interface AgentDraft {
	key: string;
	name: string;
	command: string;
	/** The agent picked for the row, or "" for "Detect from command". */
	agent: AgentId | "";
	/** Its config folder as typed, or "" for the agent's default. */
	configFolder: string;
	/** Whether its plan limits are on: "Show plan limits". */
	planLimits: boolean;
}

/** What a row's fields can change. */
export type AgentDraftChange = Partial<Pick<AgentDraft, "name" | "command" | "agent" | "configFolder" | "planLimits">>;

let lastKey = 0;
const nextKey = () => `agent-${++lastKey}`;

/** The rows that show what is saved. */
export function agentDraftsOf(saved: readonly AgentSetting[]): AgentDraft[] {
	return saved.map(agent => ({ key: nextKey(), name: agent.name, command: agent.command, agent: agent.agent ?? "", configFolder: agent.configFolder ?? "", planLimits: agent.planLimits !== false }));
}

/** The rows with one more at the end: a preset, or an empty one to fill in. */
export function addAgentDraft(drafts: readonly AgentDraft[], preset?: AgentSetting): AgentDraft[] {
	return [...drafts, { key: nextKey(), name: preset?.name ?? "", command: preset?.command ?? "", agent: "", configFolder: "", planLimits: true }];
}

export function editAgentDraft(drafts: readonly AgentDraft[], key: string, change: AgentDraftChange): AgentDraft[] {
	return drafts.map(draft => draft.key === key ? { ...draft, ...change } : draft);
}

export function removeAgentDraft(drafts: readonly AgentDraft[], key: string): AgentDraft[] {
	return drafts.filter(draft => draft.key !== key);
}

/** The presets that no row has yet, by name, to offer as one click each. */
export function presetsToAdd(drafts: readonly AgentDraft[]): AgentSetting[] {
	return AGENT_PRESETS.filter(preset => !drafts.some(draft => sameAgentName(cleanSessionName(draft.name) ?? "", preset.name)));
}

export interface AgentRowModel {
	key: string;
	/** Why this row cannot be saved, or null. */
	problem: string | null;
	/** The exact command it runs, or null when it cannot be read. */
	example: string | null;
	/** The words of the Agent picker's first choice, such as "Detect from command (Claude Code)". */
	detectLabel: string;
	/**
	 * The Config folder field, shown only when the row's agent, picked or
	 * detected, keeps its conversations in a folder: the variable the agent
	 * starts with, and the agent's own folder for the placeholder.
	 */
	folder: { variable: string; placeholder: string } | null;
	/** What the row says under its fields about going back to a conversation, or null. */
	hint: string | null;
	/**
	 * The agent whose limits "Show plan limits" reads, by its id and name, and
	 * whether its own client is asked or its vendor with a key the person
	 * pastes (issue 556), or null when the switch is not shown: the row's
	 * agent gives no limits, or, for a client, its executable is not named as
	 * the agent's own, such as a wrapper, which is never asked.
	 */
	limits: { agent: AgentId; name: string; source: "client" | "key" } | null;
}

/** The choices of a row's Agent picker after "Detect from command": each agent of the registry, by its name. */
export const AGENT_CHOICES: readonly { id: AgentId; name: string }[] = AGENTS.map(agent => ({ id: agent.id, name: agent.name }));

/** Whether an executable is a name other programs install too, such as `agent`, which only the main process can tell apart by the file it leads to. */
function sharedName(executable: string): boolean {
	const name = executableName(executable);
	return AGENTS.some(agent => agent.sharedExecutables.includes(name));
}

/** The agent whose limits "Show plan limits" reads for a row, or null when none is: see usageSetting. */
function limitsAgent(setting: AgentSetting, agent: (AgentDefinition & { id: AgentId }) | null, executable: string | null, folder: string | null): AgentRowModel["limits"] {
	if (agent === null || executable === null || agent.usage === null) return null;
	const asked = usageSetting(folder === null ? setting : { ...setting, configFolder: folder }, agent, agentByExecutable(executable)?.id === agent.id);
	return asked === null ? null : { agent: agent.id, name: agent.name, source: agent.usage.source };
}

/** A row's command as the agent rules read it: through `env` when it runs an agent, as the main process starts it (issue 659). Null when it cannot be read. */
function rowWords(command: ReturnType<typeof agentCommand>, picked: AgentDraft["agent"]): ReturnType<typeof agentWordsOf> | null {
	if (!command.ok) return null;
	const pick = picked === "" ? {} : { agent: picked };
	return agentWordsOf(command.executable, command.arguments, program => rowAgent(pick, program) !== null || sharedName(program));
}

/** Whether a row goes back to its conversation: not when its arguments start it as typed, such as `claude --continue`, nor when `env` is not read through, such as `env -i claude`. */
function rowResumes(words: { executable: string; arguments: string[] } | null, agent: AgentId | null): boolean {
	return words !== null && !startsWithEnv(words.executable) && resumableAgent(words.executable, words.arguments, null, agent) !== null;
}

/**
 * The agent whose plan limits a row asks for: the picked one, else the one
 * its executable is by name. A command detected through `env` is not asked,
 * as the main process asks the executable without env's variables.
 */
function limitsRowAgent(draft: AgentDraft, agent: (AgentDefinition & { id: AgentId }) | null, command: ReturnType<typeof agentCommand>): (AgentDefinition & { id: AgentId }) | null {
	if (draft.agent !== "" || !command.ok) return agent;
	return rowAgent({}, command.executable);
}

/** Whether the command's own `env` sets the folder variable to another folder than the row's, which wins when the agent runs, so the hint does not promise the row's. */
function setByEnv(words: ReturnType<typeof agentWordsOf> | null, folder: AgentRowModel["folder"], typed: string): boolean {
	const variables = words?.env?.variables;
	return folder !== null && variables !== undefined && Object.hasOwn(variables, folder.variable) && variables[folder.variable] !== typed;
}

/** What a row's Agent picker, Config folder, and hint show, from the row as typed. */
function rowExtras(draft: AgentDraft, setting: AgentSetting): Pick<AgentRowModel, "detectLabel" | "folder" | "hint" | "limits"> & { kept: boolean } {
	const command = agentCommand(setting);
	const words = rowWords(command, draft.agent);
	const executable = words?.executable ?? "";
	const detected = command.ok ? rowAgent({}, executable) : null;
	const shared = command.ok && detected === null && sharedName(executable);
	const detectLabel = detectChoiceLabel(detected?.name ?? null, shared);
	const agent = draft.agent === "" ? detected : rowAgent({ agent: draft.agent }, executable);
	const folder = rowFolder(conversationsOf(agent));
	const typed = draft.configFolder.trim();
	const envFolder = setByEnv(words, folder, typed);
	// A command that starts as typed still gets the folder, but the app does not take it back to a conversation.
	const resumes = rowResumes(words, agent?.id ?? null);
	const unrecognized = draft.agent === "" && command.ok && detected === null && !shared;
	const kept = folder !== null && typed !== "";
	return { detectLabel, folder, hint: rowHint(folder, typed !== "", resumes, unrecognized, envFolder), limits: limitsAgent(setting, limitsRowAgent(draft, agent, command), command.ok ? command.executable : null, kept ? typed : null), kept };
}

/** The words of the Agent picker's first choice: the agent its command names, if any. `shared` for a name other programs install too. */
export function detectChoiceLabel(detected: string | null, shared: boolean): string {
	return `Detect from command (${detected ?? (shared ? "known once it starts" : "not recognized")})`;
}

/** The Config folder field for an agent that keeps its conversations in a folder, or null. */
export function rowFolder(conversations: { folderVariable: string; folder: string } | null): AgentRowModel["folder"] {
	return conversations === null ? null : { variable: conversations.folderVariable, placeholder: `Default: ~/${conversations.folder}` };
}

/**
 * What a row says about going back to a conversation: where it starts when a
 * Config folder is typed, whether it `resumes` there, or, when its command
 * is `unrecognized` and no agent is picked, that it starts fresh.
 */
export function rowHint(folder: AgentRowModel["folder"], typed: boolean, resumes: boolean, unrecognized: boolean, setByCommand = false): string | null {
	if (folder !== null && typed && setByCommand) return `Its command sets ${folder.variable} with env, which wins over this folder.`;
	if (folder !== null && typed) return resumes ? `Starts with ${folder.variable} set to this folder, and goes back to its conversation from there after a restart.` : `Starts with ${folder.variable} set to this folder.`;
	if (unrecognized) return "Not recognized from its command, so it starts fresh after a restart. Pick its agent to go back to its conversation.";
	return null;
}

export interface AgentsDraftModel {
	rows: AgentRowModel[];
	/** What Save would save, with names cleaned up. */
	agents: AgentSetting[];
	/** Why the list as a whole cannot be saved, or null. */
	error: string | null;
	canSave: boolean;
}

/**
 * What the Agents section's rows amount to. A name is cleaned up as a
 * session name, and must differ from the names before it, ignoring case.
 */
export function agentsDraftModel(drafts: readonly AgentDraft[], saved: readonly AgentSetting[], multiplexerNames: readonly string[] = []): AgentsDraftModel {
	const agents: AgentSetting[] = [];
	const rows: AgentRowModel[] = drafts.map(draft => {
		const setting: AgentSetting = { name: cleanSessionName(draft.name) ?? "", command: draft.command.trim() };
		if (draft.agent !== "") setting.agent = draft.agent;
		const { kept, ...extras } = rowExtras(draft, setting);
		// A folder is kept only while its field shows: one typed for an agent that keeps no conversations in a folder is dropped.
		if (kept) setting.configFolder = draft.configFolder.trim();
		if (!draft.planLimits) setting.planLimits = false;
		// A name also differs from every multiplexer's.
		const problem = agentProblem(setting, agents.map(agent => agent.name))
			?? (multiplexerNames.some(other => sameAgentName(other, setting.name)) ? `A multiplexer is already called "${setting.name}". Choose another.` : null);
		agents.push(setting);
		return { key: draft.key, problem, example: describeAgentCommand(setting), ...extras, hint: problem === null ? extras.hint : null };
	});
	const error = drafts.length > AGENT_LIMIT ? `The list can hold ${AGENT_LIMIT} agents at most. Remove ${drafts.length - AGENT_LIMIT}.` : null;
	const valid = error === null && rows.every(row => row.problem === null);
	return { rows, agents, error, canSave: valid && !sameAgentList(agents, saved) };
}

/** The agents the Agents section offers to write text: every row the registry says how to run once. Keys, so a rename or removal is followed. */
export interface GenerateOption {
	key: string;
	name: string;
	/** What it keeps or can still reach, or null. */
	caveat: string | null;
	command: string;
}

export function generateOptions(drafts: readonly AgentDraft[], agents: readonly AgentSetting[]): GenerateOption[] {
	return drafts.flatMap((draft, index) => {
		const setting = agents[index]!;
		const found = generateOf(setting);
		const command = agentCommand(setting);
		return found === null || !command.ok || setting.name === "" ? [] : [{ key: draft.key, name: setting.name, caveat: found.generate.caveat, command: describeCommandLine([command.executable, ...found.generate.arguments]) }];
	});
}

/** One repository of Settings, Agents, "Per repository": its pick by the row's key, or "" for the first agent found, or GONE_PICK. */
export interface RepositoryDefaultRow {
	path: string;
	name: string;
	key: string;
	/** The name that would be saved, or null for none. */
	agent: string | null;
}

/** The key of a saved pick that names no saved agent, as after an edit of the settings file by hand. */
export const GONE_PICK = "gone";

/**
 * The rows of Settings, Agents, "Per repository". A saved pick is held by the key
 * of its agent's row, and one just made by `picked`, so a rename is followed
 * and a removed row clears it.
 */
export function repositoryDefaultRows(
	repositories: readonly { path: string; name: string }[],
	picks: RepositoryAgents,
	fromSaved: readonly AgentDraft[],
	drafts: readonly AgentDraft[],
	agents: readonly AgentSetting[],
	picked: Readonly<Record<string, string>>,
): RepositoryDefaultRow[] {
	return repositories.map(({ path, name }) => {
		const saved = pickOf(picks, path);
		const savedKey = saved === null ? "" : fromSaved.find(draft => draft.name === saved)?.key ?? GONE_PICK;
		const wanted = Object.hasOwn(picked, path) ? picked[path]! : savedKey;
		const at = drafts.findIndex(draft => draft.key === wanted);
		if (wanted === GONE_PICK) return { path, name, key: GONE_PICK, agent: saved };
		return at === -1 ? { path, name, key: "", agent: null } : { path, name, key: wanted, agent: agents[at]!.name };
	});
}

/** The picks that differ from what is saved, for the save. */
export function repositoryDefaultChange(rows: readonly RepositoryDefaultRow[], picks: RepositoryAgents): RepositoryAgentChange {
	return Object.fromEntries(rows.flatMap(({ path, agent }) => agent === pickOf(picks, path) ? [] : [[path, agent]]));
}

/** What a row of the Agents section says about its agent's executable, and whether that is a problem. */
export interface AgentLookupLine {
	text: string;
	missing: boolean;
}

/**
 * Whether a row's agent was found, as it was saved and last looked for. A
 * row that differs from what is saved was not looked for: it says to save
 * first. Null while the saved agent is not known yet.
 */
export function agentLookupLine(setting: AgentSetting, saved: readonly AgentSetting[], locations: readonly AgentLocation[] | null): AgentLookupLine | null {
	const isSaved = saved.some(agent => agent.name === setting.name && agent.command === setting.command);
	if (!isSaved) return { text: "Save to check whether it is installed.", missing: false };
	const lookup = lookupOf(locations, setting);
	if (lookup === null) return null;
	const command = agentCommand(setting);
	return { text: describeAgentLookup(command.ok ? command.executable : setting.command, lookup), missing: lookup.state !== "found" };
}

/** What a row of the Agents section says about its agent's sign-in, and whether it is signed out. */
export interface AgentSignInLine {
	text: string;
	signedOut: boolean;
}

/**
 * Whether a row's agent is signed in, as it was saved and last asked. Null
 * for a row that differs from what is saved, an agent not found or not
 * known, and while it has not been asked.
 */
export function agentSignInLine(setting: AgentSetting, saved: readonly AgentSetting[], locations: readonly AgentLocation[] | null, signIns: readonly AgentSignIn[] | null): AgentSignInLine | null {
	if (!saved.some(agent => sameAgentSettings([agent], [setting]))) return null;
	if (lookupOf(locations, setting)?.state !== "found") return null;
	const answer = signInOf(signIns, setting);
	if (answer === null) return null;
	return { text: describeSignIn(setting, answer), signedOut: answer.signIn.state === "signed-out" };
}

function describeSignIn(setting: AgentSetting, { agent, shown, signIn }: AgentSignIn): string {
	if (signIn.state === "not-known") return `Not known. ${whyNotKnown(setting, agent, shown ?? "", signIn)}`;
	return signIn.state === "signed-in" ? `Signed in, says ${shown}.` : `Signed out, says ${shown}.`;
}

function whyNotKnown(setting: AgentSetting, id: AgentId, shown: string, why: Extract<SignInState, { state: "not-known" }>): string {
	const agent = agentById(id);
	switch (why.reason) {
		case "no-command": return `The app knows no command of ${agent.name} that says.`;
		case "not-asked": {
			const command = agentCommand(setting);
			return `The app does not ask ${command.ok ? executableName(command.executable) : setting.command}, as it is not named ${agent.executables.join(" or ")}.`;
		}
		case "key-set": return `${shown} says signed out, but ${why.variable} is set.`;
		case "too-long": return `${shown} took longer than ${SIGN_IN_MILLISECONDS / 1000} seconds.`;
		case "not-started": return `${shown} could not be started.`;
		case "unreadable": return `${shown} gave an answer the app does not know.`;
	}
}
