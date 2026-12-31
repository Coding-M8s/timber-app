/**
 * What gets launched for a plan of ./session-start-rules.ts, for the main
 * process (../bun/terminals.ts) and the mock engine
 * (../mainview/engine/mock-terminals.ts) alike
 * (docs/decisions/0005-session-start.md): the executable, an agent read
 * through `env`, the conversation it goes back to, and the preview of it all.
 * It waits for nothing and reaches the computer only through
 * `LaunchComputer`, which the main process answers for real and the mock
 * pretends.
 */
import { type AgentSetting, conversationsOf, expandConfigFolder } from "./agent";
import { type AgentLaunch, type Launched, launchOfAttempt, launchOfMultiplexer, launchOfSetting, launchOfSignIn, launchOfWorkflow, withChosenModel } from "./agent-launch";
import { type AgentId, type AgentResume, type ConversationStore, agentByExecutable, agentById } from "./agent-registry";
import { type ResumableAgent, agentProgram, agentStartArguments, resumableAgent } from "./agent-resume";
import { describeCommandLine } from "./command-line";
import { type EnvCommand, readEnvCommand, startsWithEnv } from "./env-command";
import { type ExecutableWords, type Which, findExecutableOn, isWindowsBatch } from "./executable-lookup";
import { multiplexerSessionName } from "./multiplexer";
import type { ChopInput, OpenRefusal } from "./open-request";
import { type RestoreTag, type SavedTyped, isConversationId, isRestoreTag } from "./saved-sessions";
import type { SessionStartPlan, TimberRun } from "./session-start-rules";
import { NEW_CONVERSATION_ID, type StartPreview } from "./sleeping-sessions";
import { type OpenTerminalRequest, type OpenTerminalResult, type SessionNaming, type TerminalSession, REBASE_RESOLVE_SESSION_NAME, cleanSessionName, sessionNameBase, shellArguments } from "./terminal";
import { typedRowOf } from "./typed-agent";
import { type BehindLauncher, type LauncherLayout, programBehindLauncher } from "./windows-launcher";

type Environment = Record<string, string | undefined>;

/** What a launch asks the computer, all of it answered at once. */
export interface LaunchComputer {
	windows: boolean;
	/** The environment the app was started with. */
	environment: Environment;
	/** The home folder, where the environment names none. */
	home: string;
	/** The person's shell, asked only when a shell starts. */
	shell: () => string;
	which: Which;
	/** The file a path leads to with every link followed, or null when that cannot be read. */
	realPath: (path: string) => string | null;
	/** Whether a file is there, and its text, for reading a Windows launcher (./windows-launcher.ts); with none, no launcher is read. */
	files?: { isFile: (path: string) => boolean; readText: (path: string) => string | null };
	/** Where an agent keeps its conversations in this environment. */
	conversationFolder: (conversations: AgentResume["conversations"], environment: Environment, home: string) => string;
	conversationExists: (store: ConversationStore, id: string, folder: string) => boolean;
	/** A new id for a conversation. */
	newId: () => string;
}

/** A typed agent the app started again: which agent, the row it started from, the name it was typed as, and its own conversation folder (`SavedTyped.folder`). `cwd` only in what a save read (`SavedTyped.cwd`). */
export interface TypedRun {
	program: AgentId;
	row: string | null;
	executable: string;
	folder?: string;
	cwd?: string;
}

/** What a session starts with: the shell, or an agent's executable as found on the PATH, with its arguments. */
export interface Start {
	kind: TerminalSession["kind"];
	/** The session's base name, before the naming setting and the number that makes it unique. */
	base: string;
	argv: string[];
	command: string;
	environment?: Record<string, string>;
	unset?: string[];
	resumable: ResumableAgent | null;
	conversation: string | null;
	/** The agent of the registry it runs, however it was started: the one picked in Settings, else the one its executable is by name. */
	program: ResumableAgent | null;
	/** Where that agent keeps its conversations, as a full path, or null. */
	conversationFolder: string | null;
	/** For an agent: where its own arguments begin in `argv`, or null when nothing may be added among them. */
	crewAt?: number | null;
	/** A conversation was asked for and could not be gone back to. */
	missing: boolean;
	/** A typed agent could not come back, so the shell starts in its place. */
	shellInstead?: boolean;
	/** The agent's own executable, for the session's `shell`, when `env` starts it (issue 659); else argv's first word is. */
	shell?: string;
}

type Started = { ok: true; start: Start } | { ok: false; result: OpenTerminalResult };

/** What of a plan decides what gets launched. */
export type LaunchPlan = Pick<SessionStartPlan, "chop" | "attempt" | "agent" | "multiplexer" | "signIn" | "run" | "workflow">;

/** What is known of a start besides its plan, once the worktree is found. */
export interface LaunchPlace {
	request: OpenTerminalRequest;
	/** The terminal editor Open in editor starts. */
	editor: AgentLaunch | undefined;
	/** The worktree's branch, or null for a detached one. */
	branch: string | null;
	/** The agent typed into the saved Terminal chip this shell opens again, from the saved sessions only, never from the request. */
	typed: SavedTyped | null;
	/** The agent rows in Settings, needed only when the typed agent names one. */
	typedRows: readonly AgentSetting[];
}

/** What a plan starts, and what it takes along from before a restart. */
export interface LaunchedStart {
	/** The command looked up, or null for a shell or a Timber command. */
	launch: AgentLaunch | null;
	start: Start;
	/** The typed agent that comes back, or null. */
	typed: TypedRun | null;
	saved: SavedParts;
	/** The conversation asked for: the saved one, or the typed agent's. */
	asked: string | null;
	/** It runs the agent of an arena attempt, as Timber started it. */
	attempt: boolean;
	/** The workflow whose own agent command it runs, or null. */
	workflow: string | null;
}

interface SavedParts {
	resume: string | null;
	name: string | null;
	restored: RestoreTag | null;
}

/**
 * A conversation, a name, and a restore tag from before a restart, read only
 * as a UUID, a clean name, and a tag, only for an agent or a multiplexer from
 * Settings or a shell (`own`), and never for a Timber command, an arena attempt, or a
 * workflow's own agent.
 */
export function savedPartsOf(request: OpenTerminalRequest, own: boolean, agentFound: boolean, chop: ChopInput | undefined): SavedParts {
	return {
		resume: own && agentFound && isConversationId(request.resume) ? request.resume : null,
		// What a chop starts is named after it. A chat picked as the orchestrator comes with one and keeps its name (issue 1557).
		name: own && (chop === undefined || (chop.kind === "prompt" && chop.takes === true)) ? cleanSessionName(request.name) : null,
		restored: own && isRestoreTag(request.restore) ? { worktree: request.restore.worktree, index: request.restore.index } : null,
	};
}

/**
 * What a new session is named after, before a number makes it unique. An
 * attempt's session is named after its label, which is how the arena names it
 * everywhere. A chop's session is named after the chop, whatever the naming in
 * Settings, as Setup is.
 */
export function sessionBaseOf(options: { chop: ChopInput | undefined; timberRun: boolean; launched: boolean; fixedName: boolean; naming: SessionNaming; base: string; branch: string | null }): string {
	if (options.chop?.kind === "command") return options.chop.name;
	if (options.timberRun || options.fixedName) return options.base;
	return sessionNameBase(options.naming, options.base, options.branch, options.launched);
}

/** The answer when an agent's executable is not found as given. */
export function lookupRefusal(lookup: { reason: string; message: string }, command: string, executable: string): OpenTerminalResult {
	return lookup.reason === "relative"
		? { outcome: "failed", command, message: lookup.message }
		: { outcome: "not-found", command, executable, message: lookup.message };
}

/** The answer when an agent's executable is a Windows batch file of no layout the app knows, which it does not start. */
export function batchRefusal(path: string, argv: string[], name: string, section: string): OpenTerminalResult {
	return {
		outcome: "failed",
		command: describeCommandLine(argv),
		message: `${path} is a batch file, which Windows runs through cmd.exe, so the app does not start ${name} with it. Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them. Use ${name}'s own .exe, as a full path if needed, in ${section}. Nothing was started.`,
	};
}

/**
 * The program behind a Windows launcher of one of `layouts`, such as npm's,
 * which runs in its place (./windows-launcher.ts), or null for a file
 * that is no launcher it knows.
 */
function launcherBehind(computer: LaunchComputer, path: string, layouts: readonly LauncherLayout[]): BehindLauncher | null {
	if (computer.files === undefined) return null;
	return programBehindLauncher(path, { ...computer.files, which: name => computer.which(name, searchPathOf(computer)) }, layouts);
}

/**
 * The agent's own conversation for an agent from Settings: `resume` when it
 * is still there (`exists` asks the agent's own folder), else a fresh one
 * when its recipe starts one, else none. A new id is made only for a fresh
 * one.
 */
export function conversationPick(options: {
	recipe: { fresh: readonly string[] | null } | null;
	resume: string | null;
	folder: string | null;
	exists: (id: string, folder: string) => boolean;
	newId: () => string;
	/** Whether a fresh conversation may start; false for a typed agent, which comes back in its own or not at all. */
	fresh?: boolean;
}): { resume: string } | { fresh: string } | null {
	const { recipe, resume, folder } = options;
	if (recipe !== null && resume !== null && folder !== null && options.exists(resume, folder)) return { resume };
	if (recipe?.fresh && options.fresh !== false) return { fresh: options.newId() };
	return null;
}

const plain = { resumable: null, conversation: null, missing: false, program: null, conversationFolder: null } as const;

const searchPathOf = ({ environment }: LaunchComputer) => environment.PATH ?? environment.Path ?? "";
const homeOf = (computer: LaunchComputer) => computer.environment.HOME || computer.home;

/**
 * A launch's words as the agent rules read them. `executable` names the
 * agent and `arguments` are its own; `head` is what runs up to and with
 * the agent's executable, so the app's own words go right after it.
 */
interface AgentWords {
	executable: string;
	arguments: string[];
	/** The file the agent's executable leads to with every link followed, or null. */
	real: string | null;
	head: string[];
	/** The agent's executable, as found, for the session's `shell`. */
	shell: string;
	/** What `env` sets before the agent starts. */
	variables: Record<string, string>;
}

/**
 * Where an executable was found, and what runs for it: itself, or the
 * program behind it when it is a Windows launcher of a known layout, which
 * then is what the app's words go after.
 */
interface Found {
	path: string;
	head: string[];
}

function plainWords(computer: LaunchComputer, launch: AgentLaunch, found: Found): AgentWords {
	// A launcher set by its own name, such as `claude.cmd`, names the agent without `.cmd`.
	const executable = found.head[0] === found.path ? launch.executable : launch.executable.replace(/\.(cmd|bat)$/i, "");
	// The file the agent leads to is the program behind a launcher, the last of its words, so a name other programs install too is still told by it.
	return { executable, arguments: launch.arguments, real: computer.realPath(found.head.at(-1)!), head: found.head, shell: found.path, variables: {} };
}

/** A command read through `env`, with its program looked up as `env` would, on the PATH it sets or the app's; null when it does not start with `env`. */
function programThroughEnv(computer: LaunchComputer, executable: string, args: readonly string[], words: ExecutableWords): { read: EnvCommand; path: string | null; real: string | null } | null {
	const read = readEnvCommand(executable, args);
	if (read === null) return null;
	const found = findExecutableOn(computer.which, computer.windows, read.program, read.variables.PATH ?? searchPathOf(computer), words);
	return { read, path: found.ok ? found.path : null, real: found.ok ? computer.realPath(found.path) : null };
}

/**
 * A launch read through `env` when it starts with `env NAME=value ...` and
 * the program after it is an agent (issue 659): by the agent picked for the
 * row, else by the program's name. The program stays as typed, so `env`
 * looks it up with its own variables, as it always did; it is looked up
 * here too only for the file it leads to and the chip. Anything else is
 * read as it is, and runs as before.
 */
function launchWordsOf(computer: LaunchComputer, launch: AgentLaunch, found: Found, chosen: AgentSetting["agent"] | null): AgentWords {
	const through = programThroughEnv(computer, launch.executable, launch.arguments, launch.words);
	if (through === null || agentProgram(through.read.program, through.real, chosen) === null) return plainWords(computer, launch, found);
	const { read } = through;
	return { executable: read.program, arguments: read.arguments, real: through.real, head: [...found.head, ...read.assignments, read.program], shell: through.path ?? read.program, variables: read.variables };
}

/** The agent of the registry a command runs, `chosen` being the one picked for its row: through `env`, and the file the executable leads to. */
export function commandProgramOf(computer: LaunchComputer, executable: string, args: readonly string[], chosen: AgentId | null): AgentId | null {
	const words = { what: executable, command: "The agent's command", section: "Settings, Agents" };
	// A command that starts with `env` is the program it runs, as when it starts (issue 659).
	const through = programThroughEnv(computer, executable, args, words);
	const program = through === null ? null : agentProgram(through.read.program, through.real, chosen);
	if (program !== null) return program;
	const found = findExecutableOn(computer.which, computer.windows, executable, searchPathOf(computer), words);
	return agentProgram(executable, found.ok ? computer.realPath(found.path) : null, chosen);
}

/** Whether a launch is the typed agent `typed`: by the name it was typed as, or as the agent of its row. */
function isTypedAgent(launch: AgentLaunch, real: string | null, typed: AgentId): boolean {
	if (resumableAgent(launch.executable, launch.arguments, real, launch.chosen) !== typed) return false;
	return launch.typedName !== true || agentByExecutable(launch.executable, real)?.id === typed;
}

/** What an agent's environment gets and loses: the launch's own changes, and the row's config folder as the agent's folder variable. */
function changesOf(launch: AgentLaunch, own: string | null, kept: ReturnType<typeof conversationsOf>): { environment?: Record<string, string>; unset?: string[] } {
	const environment = own !== null && kept !== null ? { ...launch.environment, [kept.folderVariable]: own } : launch.environment;
	return { ...(environment ? { environment } : {}), ...(launch.unset ? { unset: launch.unset } : {}) };
}

/**
 * Where an agent keeps its conversations: the row's config folder, unless
 * the command's own `env` sets the folder variable, which then wins, as it
 * does when the agent runs; else the folder the environment names, with
 * the command's `env` variables on top of the app's (issue 659).
 */
function folderOf(computer: LaunchComputer, kept: NonNullable<ReturnType<typeof conversationsOf>>, own: string | null, variables: Record<string, string>): string {
	if (own !== null && !Object.hasOwn(variables, kept.folderVariable)) return own;
	const merged = { ...computer.environment, ...variables };
	return computer.conversationFolder(kept, merged, merged.HOME || computer.home);
}

/**
 * The arguments and the conversation of an agent from Timber's own
 * command, a workflow's or an arena attempt's (issue 1043): a new one,
 * with the id first, when the agent it is by its name takes a new id and
 * the arguments leave room for it; else as Timber gave it, with none.
 */
function ownConversation(computer: LaunchComputer, words: AgentWords, program: ResumableAgent | null) {
	const resumable = program === null ? null : resumableAgent(words.executable, words.arguments, words.real);
	const fresh = resumable === null || agentById(resumable).resume!.fresh === null ? null : computer.newId();
	const argv = [...words.head, ...agentStartArguments(resumable, words.arguments, fresh === null ? null : { fresh })];
	return { argv, command: describeCommandLine(argv), resumable: fresh === null ? null : resumable, conversation: fresh, missing: false };
}

/** The arguments and the conversation of an agent from Settings: the saved one when it is still there, else a fresh one when the agent takes a new id. */
function settingsConversation(computer: LaunchComputer, words: AgentWords, chosen: AgentSetting["agent"], resume: string | null, folder: string | null, fresh: boolean) {
	// The conversation is only ever checked in the agent's own folder, and only a UUID gets that far.
	// An `env` command not read through (`env -i claude`) starts as typed, so nothing lands among env's own words.
	const resumable = startsWithEnv(words.executable) ? null : resumableAgent(words.executable, words.arguments, words.real, chosen);
	const recipe = resumable === null ? null : agentById(resumable).resume;
	const exists = (id: string, place: string) => recipe !== null && computer.conversationExists(recipe.conversations.store, id, place);
	const pick = conversationPick({ recipe, resume, folder, exists, newId: computer.newId, fresh });
	// What the app adds goes right after the agent's own executable: after `env` and its variables, when it starts the agent.
	const argv = [...words.head, ...agentStartArguments(resumable, words.arguments, pick)];
	const conversation = pick === null ? null : "resume" in pick ? pick.resume : pick.fresh;
	return { argv, command: describeCommandLine(argv), resumable, conversation, missing: resume !== null && conversation !== resume };
}

/** What an agent found as `found` starts with, and where it keeps its conversations. */
function agentStartOf(computer: LaunchComputer, launch: AgentLaunch, found: Found, resume: string | null, settings: boolean, typed: AgentId | null): Start {
	const chosen = settings ? launch.chosen : null;
	// Only a row from Settings is read through `env`: a workflow's agent and an arena attempt run as Timber gives them, and a typed agent is a row with nothing after its executable, or a bare name, so never `env`.
	const words = settings && typed === null ? launchWordsOf(computer, launch, found, chosen) : plainWords(computer, launch, found);
	// What the found file leads to tells a name other programs install too, such as `agent`. The agent still starts as found, since some read the name they were started as.
	const { real } = words;
	// A typed agent started by its name must be that agent by its name; one from its row, the row's agent.
	if (typed !== null && !isTypedAgent(launch, real, typed)) return { kind: "terminal", base: "Terminal", argv: [], command: "", ...plain };
	// An agent picked for the row in Settings takes the place of the name.
	const program = agentProgram(words.executable, real, chosen);
	const kept = conversationsOf(program === null ? null : agentById(program));
	// The row's config folder, for an agent that keeps its conversations in one: the agent starts with its variable set to it, and is looked for there.
	const own = settings && kept !== null ? expandConfigFolder(launch.configFolder, homeOf(computer)) : null;
	const folder = kept === null ? null : folderOf(computer, kept, own, words.variables);
	const extra = { ...changesOf(launch, kept === null ? null : own, kept), ...(words.shell === words.head[0] ? {} : { shell: words.shell }) };
	// Where the agent's own arguments begin, for what is added at the start only. An `env` command not read through takes none.
	const crewAt = startsWithEnv(words.executable) ? null : words.head.length;
	const conversation = settings
		? settingsConversation(computer, words, chosen ?? undefined, resume, folder, typed === null)
		: ownConversation(computer, words, program);
	return { kind: "agent", base: launch.name, ...conversation, ...extra, program, conversationFolder: folder, crewAt };
}

/** What an agent or a terminal editor starts with: its executable as found on the PATH, with its arguments. */
function launchStartOf(computer: LaunchComputer, launch: AgentLaunch, resume: string | null, settings: boolean, typed: AgentId | null): Started {
	const command = describeCommandLine([launch.executable, ...launch.arguments]);
	const lookup = findExecutableOn(computer.which, computer.windows, launch.executable, searchPathOf(computer), launch.words, launch.otherNames);
	if (!lookup.ok) return { ok: false, result: lookupRefusal(lookup, command, launch.executable) };
	const found = foundOf(computer, lookup.path, launch);
	if (!found.ok) return found;
	// An editor, a multiplexer, and a login run as they are: no conversation, resume, or status hook is added.
	if (launch.kind !== undefined) {
		const argv = [...found.head, ...launch.arguments];
		const environment = launch.kind === "sign-in" && launch.environment ? { environment: launch.environment } : {};
		return { ok: true, start: { kind: launch.kind, base: launch.name, argv, command: describeCommandLine(argv), ...environment, ...(found.unset.length > 0 ? { unset: [...found.unset] } : {}), ...plain } };
	}
	const start = agentStartOf(computer, launch, found, resume, settings, typed);
	return { ok: true, start: found.unset.length > 0 ? { ...start, unset: [...(start.unset ?? []), ...found.unset] } : start };
}

/**
 * What runs for the executable found at `path`: itself, or on Windows, for
 * a launcher of a known layout such as npm's, the program behind it. Any
 * other batch file is refused, since cmd.exe would read the arguments again.
 */
function foundOf(computer: LaunchComputer, path: string, launch: AgentLaunch): ({ ok: true; unset: readonly string[] } & Found) | { ok: false; result: OpenTerminalResult } {
	if (!computer.windows || !isWindowsBatch(path)) return { ok: true, path, head: [path], unset: [] };
	// Only an editor opening a worktree runs the editor behind its launcher: anything else its launcher runs is a script the editor alone does not.
	const behind = launcherBehind(computer, path, launch.kind === "editor" ? ["editor", "npm"] : ["npm"]);
	const argv = [path, ...launch.arguments];
	if (behind === null) return { ok: false, result: batchRefusal(path, argv, launch.name, launch.section) };
	if (!behind.ok) return { ok: false, result: { outcome: "failed", command: describeCommandLine(argv), message: `${behind.message} Nothing was started.` } };
	return { ok: true, path, head: behind.head, unset: behind.unset };
}

/**
 * What a session starts with. `resume` is a saved conversation, and
 * `settings` says the launch is an agent from Settings: only such an agent
 * goes back to a conversation. A workflow's own agent or an arena
 * attempt, whose commands come from Timber, only ever gets the id of a
 * new one (issue 1043).
 */
function startOf(computer: LaunchComputer, launch: AgentLaunch | null, run: TimberRun | null, resume: string | null, settings: boolean, typed: AgentId | null = null): Started {
	if (run !== null) {
		const argv = [run.timber, ...run.arguments];
		// A batch file would hand the note to cmd.exe, which reads it: only a Timber executable gets it.
		if (computer.windows && run.name === REBASE_RESOLVE_SESSION_NAME && isWindowsBatch(run.timber)) {
			return { ok: false, result: { outcome: "failed", message: `Timber at ${run.timber} is a batch file, which would pass the note through cmd.exe, so the rebase was not handed to its agent. Nothing was started.` } };
		}
		return { ok: true, start: { kind: "timber", base: run.name, argv, command: describeCommandLine(argv), ...plain } };
	}
	if (launch === null) return { ok: true, start: shellStart(computer) };
	return launchStartOf(computer, launch, resume, settings, typed);
}

function shellStart(computer: LaunchComputer): Start {
	const shell = computer.shell();
	// The command shown is the shell: what PowerShell runs before its prompt is the app's own (`shellArguments`).
	return { kind: "terminal", base: "Terminal", argv: shellArguments(shell, computer.windows), command: describeCommandLine([shell]), ...plain };
}

/**
 * What a typed agent starts as: from its row in Settings when that row
 * runs it with nothing after its executable, so nothing the person never
 * typed is added; else by the name it was typed as, with its folder
 * variable set to the folder it kept its conversations in when that was
 * not the app's, as a wrapper script such as `claude-personal` sets it.
 */
function typedLaunchOf(typed: SavedTyped, rows: readonly AgentSetting[]): { launch: AgentLaunch; run: TypedRun } {
	const row = typedRowOf(typed, rows);
	if (row !== null) {
		const setting = launchOfSetting(row);
		if (setting.ok) return { launch: setting.launch, run: { program: typed.program, row: row.name, executable: typed.executable } };
	}
	const definition = agentById(typed.program);
	const section = "the terminal it was typed into";
	return {
		launch: { name: definition.name, executable: typed.executable, arguments: [], words: { what: definition.name, command: `The name ${definition.name} was typed as`, section }, section, chosen: typed.program, typedName: true, ...(typed.folder === undefined ? {} : { configFolder: typed.folder }) },
		run: { program: typed.program, row: null, executable: typed.executable, ...(typed.folder === undefined ? {} : { folder: typed.folder }) },
	};
}

/** What starts: the plan's launch with the saved conversation, or, for a shell restored from a chip an agent was typed into, that agent in its own. */
function typedOrPlanned(computer: LaunchComputer, plan: LaunchPlan, place: LaunchPlace, planned: AgentLaunch | null, resume: string | null): { ok: true; launch: AgentLaunch | null; start: Start; typed: TypedRun | null } | { ok: false; result: OpenTerminalResult } {
	const { typed } = place;
	if (typed === null) {
		const started = startOf(computer, planned, plan.run, resume, plan.agent !== null);
		return started.ok ? { ok: true, launch: planned, start: started.start, typed: null } : started;
	}
	const { launch, run } = typedLaunchOf(typed, place.typedRows);
	const started = startOf(computer, launch, plan.run, typed.conversation, true, typed.program);
	// A typed agent comes back in its conversation or not at all: in its place, the shell, with a note.
	const back = started.ok && started.start.kind === "agent" && started.start.program === typed.program && started.start.conversation === typed.conversation;
	return { ok: true, launch, start: back ? started.start : { ...shellStart(computer), shellInstead: true }, typed: back ? run : null };
}

/** The command a plan launches: an attempt's, a workflow's, or an editor's, or the agent's or multiplexer's from Settings. Null for a shell or a Timber command. */
function plannedLaunchOf(computer: LaunchComputer, plan: LaunchPlan, { request, editor, branch }: LaunchPlace): Launched | { ok: true; launch: null } {
	const { agent, multiplexer, signIn, attempt, workflow } = plan;
	if (agent !== null) {
		const setting = launchOfSetting(agent);
		return setting.ok ? withChosenModel(request, setting.launch) : setting;
	}
	if (multiplexer !== null) return launchOfMultiplexer(multiplexer, multiplexerSessionName(request.repository, branch, request.worktree));
	if (signIn !== null) return { ok: true, launch: launchOfSignIn(signIn, homeOf(computer)) };
	const fromTimber = attempt !== null ? launchOfAttempt(attempt.label, attempt.launch.argv, attempt.launch.environment, attempt.launch.unset)
		: workflow !== null ? launchOfWorkflow(request.workflowAgent!.workflow, workflow)
		: editor;
	// A model goes only with an agent from Settings or a workflow's (`checkOpenRequest`), so with a choice this is the latter's.
	return fromTimber === undefined ? { ok: true, launch: null } : withChosenModel(request, fromTimber);
}

/** What a plan starts, or why its command cannot. Starts nothing. */
export function launchSessionStart(plan: LaunchPlan, place: LaunchPlace, computer: LaunchComputer): ({ ok: true } & LaunchedStart) | OpenRefusal {
	const { agent, run, attempt, workflow } = plan;
	const planned = plannedLaunchOf(computer, plan, place);
	if (!planned.ok) return planned;
	// Only an agent or a multiplexer from Settings or a shell gets what was saved before a restart, never a Timber command, an arena attempt, or a workflow's own agent.
	const own = run === null && attempt === null && place.editor === undefined && (agent !== null || workflow === null) && plan.signIn === null;
	const saved = savedPartsOf(place.request, own, agent !== null, plan.chop);
	const started = typedOrPlanned(computer, plan, place, planned.launch, saved.resume);
	if (!started.ok) return started;
	const { launch, start, typed } = started;
	const isAgent = start.kind === "agent";
	return {
		ok: true, launch, start, typed, saved,
		asked: place.typed?.conversation ?? saved.resume,
		attempt: attempt !== null && isAgent,
		// The workflow's own command, as `plannedLaunchOf` picks it: no agent from Settings, attempt, or editor goes first.
		workflow: workflow !== null && agent === null && attempt === null && place.editor === undefined && isAgent ? place.request.workflowAgent!.workflow : null,
	};
}

/**
 * A start as `StartGate` and a phone's list see it: with a new
 * conversation's id, which every look makes anew, masked. `cwd` is the
 * folder it starts in.
 */
export function startPreviewOf({ start, asked }: Pick<LaunchedStart, "start" | "asked">, cwd: string): StartPreview {
	const fresh = start.conversation !== null && start.conversation !== asked ? start.conversation : null;
	const masked = (text: string) => fresh === null ? text : text.replaceAll(fresh, NEW_CONVERSATION_ID);
	return {
		command: masked(start.command), program: start.program, loss: start.shellInstead === true ? "shell" : start.missing ? "lost" : null,
		identity: masked(JSON.stringify([start.argv, start.environment ?? {}, start.unset ?? [], cwd])),
	};
}
