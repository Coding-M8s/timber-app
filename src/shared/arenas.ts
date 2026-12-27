import { isEffortLevel } from "./agent-model";
import { AGENTS, type AgentId } from "./agent-registry";
import { describePlainCommand } from "./command-line";
import type { TimberFailure } from "./model";
import { type Fields, isFields, isTextOrNull } from "./timber-ls";
import { TASK_FILE_PLACEHOLDER, type TimberRun, failureOf } from "./timber-result";
import { describeExit, describeFailedRun, displayText, openRecord, readEnvelope } from "./timber-record";
import { unsavedOnDesktop } from "./unsaved-text";

/**
 * Arenas: two or more attempts at the same task from the same commit, of
 * which the person keeps one. Version 1 of Timber's arena records
 * ("Arenas for app consumers" in docs/ide-contract.md in the Timber
 * repository). Pure: the main process runs Timber and hands what it printed
 * here (see src/bun/arenas.ts).
 *
 * Timber owns every rule about arenas: which attempt is ready, what an
 * agent runs, what counts as work, and what pick may remove. Nothing here
 * repeats those rules; this only reads what Timber says. Arena commands are
 * beta in Timber, and the app says so wherever it offers them.
 *
 * The task text is never part of any record, argument, or message here. It
 * reaches Timber only through a private file (see `arenaNewArguments`).
 */
export const SUPPORTED_ARENA_SCHEMA_VERSION = 1;

export const ARENA_LIST_ARGUMENTS = ["__app-arena", "list"] as const;
export const ARENA_LIST_COMMAND = `timber ${ARENA_LIST_ARGUMENTS.join(" ")}`;

/** Timber's rule for arena names. A name becomes an argument, so nothing else may pass. */
const ARENA_NAME = /^[a-z][a-z0-9_-]{0,47}$/;
/** An attempt's label is a preset or tool name and a number, such as `codex-2`. */
const ATTEMPT_LABEL = /^[a-z][a-z0-9_-]*$/;

/** Whether a value is an arena name in Timber's form, so it can be an argument and never reads as an option. */
export function isArenaName(value: unknown): value is string {
	return typeof value === "string" && ARENA_NAME.test(value);
}

/** Whether a value is an attempt label in Timber's form, so it can be an argument and never reads as an option. */
export function isAttemptLabel(value: unknown): value is string {
	return typeof value === "string" && value.length <= 64 && ATTEMPT_LABEL.test(value);
}

/** One word for where an attempt stands, as Timber recorded it. */
export const ATTEMPT_STATES = ["incomplete", "prepared", "setup-failed", "launched", "picked", "archived"] as const;
export type AttemptState = typeof ATTEMPT_STATES[number];

/**
 * Whether Git still has the worktree Timber created for an attempt, checked
 * live by Timber: `ok` it does, `missing` nothing is at its path, `stale`
 * something else is there, `unknown` it could not be checked.
 */
export const ATTEMPT_GIT_STATES = ["ok", "stale", "missing", "unknown"] as const;
export type AttemptGitState = typeof ATTEMPT_GIT_STATES[number];

/** The pinned commit every attempt of an arena started from, and the ref it was read from. */
export interface ArenaBase {
	ref: string;
	commit: string;
}

/** One attempt of an arena, as `timber __app-arena list` reports it. */
export interface ArenaAttempt {
	/** The exact label for launch and pick, such as `codex-1`. */
	label: string;
	/** A native tool such as `codex` or `claude`, `wrapper`, or `manual`, as Timber names it. */
	tool: string;
	preset: string;
	/** Null when the tool's default was used. */
	model: string | null;
	/** The effort asked for, not proof of the one used. */
	effort: string | null;
	branch: string;
	/** The attempt's worktree, as Timber created it. A row is matched to it by this path, never by its branch. */
	path: string;
	state: AttemptState;
	/** The recorded stage behind `state`, kept as text for showing. */
	stage: string;
	git: AttemptGitState;
	/** Where pick saved the attempt's work, and whether that ref is still there. */
	archive: { ref: string; commit: string; present: boolean } | null;
}

/** One arena: read whole, or the name of one Timber could not read, with its reason. */
export type Arena =
	| {
		name: string;
		outcome: "read";
		base: ArenaBase;
		/** ISO 8601, when the arena was created. Kept as Timber wrote it. */
		createdAt: string | null;
		/** The ticket key the arena was created for, if any. */
		ticket: string | null;
		/** An arena command of Timber holds its lock, or one was interrupted. */
		active: boolean;
		/** The label pick kept, if one was picked. */
		winner: string | null;
		attempts: ArenaAttempt[];
	}
	| { name: string; outcome: "failed"; diagnostic: string };

/**
 * The arenas of a repository, as Timber listed them, or why there is no
 * list. `unsupported` means the Timber found has no `__app-arena`: there is
 * nothing to show, nothing to offer, and nothing is wrong. A list is used
 * only as a whole; an arena that Timber could not read is a failed entry
 * beside the others.
 */
export type ArenaList =
	| { state: "listed"; arenas: Arena[] }
	| { state: "unsupported" }
	| { state: "failed"; message: string };

/** Whether an attempt took the arena's name in a pick: Timber starts no agent for it then, and it opens as any worktree. */
export const tookArenaName = (attempt: { branch: string }, arena: string) => attempt.branch === arena;

/** An arena's attempts that are still attempts: those Git still has as they were made, under their own names. */
export const liveAttempts = <Attempt extends { git: string; branch: string }>(arena: { name: string; attempts: readonly Attempt[] }) =>
	arena.attempts.filter(attempt => attempt.git === "ok" && !tookArenaName(attempt, arena.name));

/** The worktrees that are an arena's attempt, by path. */
export const attemptPaths = (list: ArenaList): Set<string> => new Set(list.state !== "listed" ? [] : list.arenas.flatMap(arena =>
	arena.outcome !== "read" ? [] : liveAttempts(arena).map(attempt => attempt.path)));

/**
 * What a listing says of a repository's arenas for their headers' colors
 * (issue 891): `shown`, the arenas the sidebar can draw a header for, which
 * have an attempt Git still has under its own name; and `kept`, those plus
 * the arenas Timber could not read and those with an attempt Git could not
 * be asked about, whose colors stay. An arena in neither is gone, as when its
 * attempts were removed or its winner took its name, and its color goes.
 * Null when there is no list, so nothing is known and nothing goes.
 */
export function arenaSight(list: ArenaList | undefined): { shown: Set<string>; kept: Set<string> } | null {
	if (list?.state !== "listed") return null;
	const shown = new Set<string>();
	const kept = new Set<string>();
	for (const arena of list.arenas) {
		if (arena.outcome === "failed") {
			kept.add(arena.name);
			continue;
		}
		const own = arena.attempts.some(attempt => attempt.git === "ok" && !tookArenaName(attempt, arena.name));
		if (own) shown.add(arena.name);
		if (own || arena.attempts.some(attempt => attempt.git === "unknown")) kept.add(arena.name);
	}
	return { shown, kept };
}

/**
 * What Commander, which Timber's command line is built on, says about a
 * command or option it does not know. Timber releases before arenas for apps
 * print this and nothing else, with the same version number as the first
 * that has them, so it is the one place the app reads Timber's human output.
 */
const UNKNOWN_TO_TIMBER = /^error: unknown (command '__app-arena'|option '--json'|option '--result-file')/m;

/** Whether what Timber printed says it has no such command: exit 1, nothing on standard output, and Commander's words. */
export function isUnknownToTimber(stdout: string, stderr: string, exitCode: number | null): boolean {
	return exitCode === 1 && stdout.trim() === "" && UNKNOWN_TO_TIMBER.test(stderr);
}

const isFilled = (value: unknown): value is string => typeof value === "string" && value !== "";
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isOneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

function readAll<Item>(value: unknown, read: (item: unknown) => Item | null): Item[] | null {
	if (!Array.isArray(value)) return null;
	const items: Item[] = [];
	for (const entry of value) {
		const item = read(entry);
		if (item === null) return null;
		items.push(item);
	}
	return items;
}

function readBase(value: unknown): ArenaBase | null {
	if (!isFields(value) || !isFilled(value.ref) || !isFilled(value.commit)) return null;
	return { ref: value.ref, commit: value.commit };
}

/** The parts of an attempt every arena record shares. Null when one is missing or of the wrong kind. */
function readAttemptIdentity(value: Fields) {
	const { label, tool, preset, model, effort, branch, path } = value;
	if (!isAttemptLabel(label) || !isFilled(tool) || !isFilled(preset) || !isTextOrNull(model) || !isTextOrNull(effort)) return null;
	if (!isFilled(branch) || !isFilled(path)) return null;
	return { label, tool, preset, model, effort, branch, path };
}

function readArchive(value: unknown): ArenaAttempt["archive"] | "unreadable" {
	if (value === null) return null;
	if (!isFields(value) || !isFilled(value.ref) || !isFilled(value.commit) || typeof value.present !== "boolean") return "unreadable";
	return { ref: value.ref, commit: value.commit, present: value.present };
}

function readListedAttempt(value: unknown): ArenaAttempt | null {
	if (!isFields(value)) return null;
	const identity = readAttemptIdentity(value);
	if (identity === null) return null;
	const { state, stage, git } = value;
	if (!isOneOf(ATTEMPT_STATES, state) || !isFilled(stage) || !isOneOf(ATTEMPT_GIT_STATES, git)) return null;
	const archive = readArchive(value.archive);
	if (archive === "unreadable") return null;
	return { ...identity, state, stage, git, archive };
}

function readArena(value: unknown): Arena | null {
	if (!isFields(value) || !isFilled(value.name)) return null;
	const { name, outcome } = value;
	if (outcome === "failed") {
		const diagnostic = isFilled(value.diagnostic) ? displayText(value.diagnostic, 300) : "Timber could not read this arena.";
		return { name, outcome: "failed", diagnostic };
	}
	if (outcome !== "read") return null;
	const base = readBase(value.base);
	const { createdAt, ticket, active, winner } = value;
	if (base === null || !isTextOrNull(createdAt) || !isTextOrNull(ticket) || typeof active !== "boolean" || !isTextOrNull(winner)) return null;
	const attempts = readAll(value.attempts, readListedAttempt);
	if (attempts === null) return null;
	return { name, outcome: "read", base, createdAt, ticket, active, winner, attempts };
}

/**
 * Read what one run of `timber __app-arena list` printed. `exitCode` is the
 * exit code of that process, or null when it did not exit by itself.
 *
 * Timber prints its record whether it exits with 0 or 1: 1 when the
 * repository, or any one arena, could not be read. A record whose
 * `diagnostic` is set is a failure, never an empty list. Otherwise every
 * arena is listed, those Timber could not read as failed entries.
 */
export function readArenaList(stdout: string, stderr: string, exitCode: number | null): ArenaList {
	if (isUnknownToTimber(stdout, stderr, exitCode)) return { state: "unsupported" };
	const failed = (message: string): ArenaList => ({ state: "failed", message });
	const unreadable = (detail: string) => failed(`${ARENA_LIST_COMMAND} did not answer with a record this app can read: ${detail}.`);
	const explained = () => failed(describeFailedRun(ARENA_LIST_COMMAND, stderr, exitCode));
	if (exitCode !== 0 && exitCode !== 1) return explained();

	const envelope = readEnvelope(stdout, ARENA_LIST_COMMAND, SUPPORTED_ARENA_SCHEMA_VERSION);
	if (!envelope.ok) {
		if (envelope.problem === "not-json" && exitCode !== 0) return explained();
		return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	}
	const { record } = envelope;
	if (!isTextOrNull(record.diagnostic)) return unreadable("its diagnostic is not text");
	if (record.diagnostic !== null) return failed(`${ARENA_LIST_COMMAND} could not read the arenas: ${displayText(record.diagnostic, 300)}`);
	const arenas = readAll(record.arenas, readArena);
	if (arenas === null) return unreadable("an arena in it cannot be read");
	// Exit 1 means something could not be read, so a list that says otherwise is not trusted.
	if (exitCode === 1 && !arenas.some(arena => arena.outcome === "failed")) return explained();
	return { state: "listed", arenas };
}

/** The arena of that name in a list, or null. */
export function arenaOf(list: ArenaList | undefined, name: string): Arena | null {
	return list?.state === "listed" ? list.arenas.find(arena => arena.name === name) ?? null : null;
}

/**
 * The attempt whose worktree is at `path`, with its arena, among the arenas
 * read whole. Only an attempt Git still has as Timber created it (`git` is
 * `ok`) counts: a branch or folder name never makes a worktree an attempt.
 */
export function attemptAt(list: ArenaList | undefined, path: string): { arena: string; attempt: ArenaAttempt } | null {
	if (list?.state !== "listed") return null;
	for (const arena of list.arenas) {
		if (arena.outcome !== "read") continue;
		const attempt = arena.attempts.find(candidate => candidate.path === path && candidate.git === "ok");
		if (attempt) return { arena: arena.name, attempt };
	}
	return null;
}

/** Everything after `timber` that asks what an attempt's agent runs. Both names are checked first, so neither reads as an option. */
export function arenaLaunchArguments(arena: string, attempt: string): string[] {
	return ["__app-arena", "launch", arena, "--attempt", attempt];
}

/** The command that asks what an attempt's agent runs, as shown before Start agent runs it. */
export const arenaLaunchCommand = (arena: string, attempt: string): string => describePlainCommand(["timber", ...arenaLaunchArguments(arena, attempt)]);

/** What Timber says to run for an attempt's agent, or why nothing runs. */
export type ArenaLaunch =
	/** Start `argv` in `cwd`, with `environment` set on top of the app's and `unset` removed. `argv[0]` is found on the PATH unless it is a whole path. */
	| { outcome: "ready"; argv: string[]; cwd: string; environment: Record<string, string>; unset: string[] }
	/** A manual attempt: there is no agent to start. */
	| { outcome: "no-agent" }
	| { outcome: "failed"; message: string };

function readEnvironment(value: unknown): Record<string, string> | null {
	if (!isFields(value)) return null;
	const environment: Record<string, string> = {};
	for (const [name, text] of Object.entries(value)) {
		if (name === "" || typeof text !== "string") return null;
		environment[name] = text;
	}
	return environment;
}

/**
 * Read what one run of `timber __app-arena launch` printed, for the arena
 * and attempt that were asked about: a record about another one is not used.
 * Exit 0 is ready or no-agent, and exit 1 is failed with Timber's reason.
 * The argv and environment are kept exactly as Timber wrote them and must
 * never be logged: they name private files.
 */
export function readArenaLaunch(stdout: string, stderr: string, exitCode: number | null, arena: string, attempt: string): ArenaLaunch {
	const command = `timber __app-arena launch ${arena} --attempt ${attempt}`;
	const failed = (message: string): ArenaLaunch => ({ outcome: "failed", message });
	const unreadable = (detail: string) => failed(`${command} did not answer with a record this app can read: ${detail}. Nothing was started.`);
	if (isUnknownToTimber(stdout, stderr, exitCode)) return failed("The Timber found cannot start arena attempts. Install a newer Timber. Nothing was started.");
	const explained = () => failed(`${describeFailedRun(command, stderr, exitCode)} Nothing was started.`);
	if (exitCode !== 0 && exitCode !== 1) return explained();
	const envelope = readEnvelope(stdout, command, SUPPORTED_ARENA_SCHEMA_VERSION);
	if (!envelope.ok) {
		if (envelope.problem === "not-json" && exitCode !== 0) return explained();
		return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	}
	const { record } = envelope;
	if (record.arena !== arena || record.attempt !== attempt) return unreadable("it is about another attempt");
	if ((record.outcome === "failed") !== (exitCode === 1)) return unreadable(`its outcome "${String(record.outcome)}" does not go with how it exited`);
	const read = readLaunchOutcome(record);
	return typeof read === "string" ? unreadable(read) : read;
}

/** What a launch record of the attempt asked about says, or what finishes "did not answer with a record this app can read: ..." when it cannot be read. */
function readLaunchOutcome(record: Fields): ArenaLaunch | string {
	const { outcome, launch, diagnostic } = record;
	switch (outcome) {
		case "failed":
			return { outcome: "failed", message: `${isFilled(diagnostic) ? displayText(diagnostic, 300) : "Timber did not say why."} Nothing was started.` };
		case "no-agent":
			return launch === null ? { outcome: "no-agent" } : "it names a command for an attempt with no agent";
		case "ready":
			return readReadyLaunch(launch);
		default:
			return "its outcome is not one this app knows";
	}
}

/** The command a ready record names, or what finishes "did not answer with a record this app can read: ..." when it cannot be read. */
function readReadyLaunch(launch: unknown): ArenaLaunch | string {
	if (!isFields(launch)) return "it names no command";
	const { argv, cwd, unset } = launch;
	const environment = readEnvironment(launch.environment);
	if (!isCommandLine(argv)) return "its command is not a list of arguments";
	if (!isFilled(cwd) || environment === null || !Array.isArray(unset) || !unset.every(isFilled)) return "its folder or environment cannot be read";
	return { outcome: "ready", argv: [...argv], cwd, environment, unset: [...unset] as string[] };
}

/** Whether a value is a command as Timber writes one: a list of text whose first part names the program. */
function isCommandLine(value: unknown): value is string[] {
	return Array.isArray(value) && value.length > 0 && value.every(part => typeof part === "string") && isFilled(value[0]);
}

/** Everything after `timber` that compares an arena's attempts. Read-only: Timber changes nothing. */
export function arenaInspectArguments(arena: string): string[] {
	return ["arena", "pick", arena, "--inspect", "--json"];
}

/** The command that compares an arena's attempts, as it is shown. */
export function arenaInspectCommand(arena: string): string {
	return describePlainCommand(["timber", ...arenaInspectArguments(arena)]);
}

/** Changes counted from one point to another, as Git counts them. */
export interface ChangeCount {
	files: number;
	insertions: number;
	deletions: number;
}

/** How an attempt differs from the arena's base, as Timber counted it. */
export interface AttemptComparison {
	/** Commits on the attempt's HEAD since the base. */
	commits: number;
	/** From the base to HEAD. */
	committed: ChangeCount;
	/** From HEAD to the files in the worktree. Apart from committed, because local edits can undo committed work. */
	uncommitted: ChangeCount;
	untracked: number;
	ignored: number;
}

/** One attempt as `timber arena pick --inspect --json` compared it. */
export interface InspectedAttempt {
	label: string;
	tool: string;
	preset: string;
	model: string | null;
	effort: string | null;
	branch: string;
	path: string;
	state: AttemptState;
	stage: string;
	/** Its worktree is gone. */
	removed: boolean;
	archiveRef: string | null;
	/** Null when it is removed or could not be compared, and `reason` says why. */
	comparison: AttemptComparison | null;
	reason: string | null;
}

/**
 * An arena's attempts as Timber compared them, or why there is no comparison.
 * `takesName` says whether this Timber's pick can give the winner the arena's
 * name (`--take-name`), as its help says, so Keep shows the command it runs.
 */
export type ArenaInspection =
	| { state: "inspected"; arena: string; base: ArenaBase | null; winner: string | null; attempts: InspectedAttempt[]; takesName: boolean }
	| { state: "unsupported" }
	| { state: "failed"; message: string };

function readCount(value: unknown): ChangeCount | null {
	if (!isFields(value) || !isCount(value.files) || !isCount(value.insertions) || !isCount(value.deletions)) return null;
	return { files: value.files, insertions: value.insertions, deletions: value.deletions };
}

function readComparison(value: unknown): AttemptComparison | null | "unreadable" {
	if (value === null) return null;
	if (!isFields(value)) return "unreadable";
	const committed = readCount(value.committed);
	const uncommitted = readCount(value.uncommitted);
	if (!isCount(value.commits) || committed === null || uncommitted === null || !isCount(value.untracked) || !isCount(value.ignored)) return "unreadable";
	return { commits: value.commits, committed, uncommitted, untracked: value.untracked, ignored: value.ignored };
}

function readInspectedAttempt(value: unknown): InspectedAttempt | null {
	if (!isFields(value)) return null;
	const identity = readAttemptIdentity(value);
	if (identity === null) return null;
	const { state, stage, removed, archiveRef, reason } = value;
	if (!isOneOf(ATTEMPT_STATES, state) || !isFilled(stage) || typeof removed !== "boolean" || !isTextOrNull(archiveRef) || !isTextOrNull(reason)) return null;
	const comparison = readComparison(value.comparison);
	if (comparison === "unreadable") return null;
	return { ...identity, state, stage, removed, archiveRef, comparison, reason: reason === null ? null : displayText(reason, 300) };
}

/**
 * Read what one run of `timber arena pick <arena> --inspect --json` printed,
 * for the arena that was asked about. Exit 0 is a comparison; exit 1 has
 * Timber's diagnostic and no attempts.
 */
export function readArenaInspection(stdout: string, stderr: string, exitCode: number | null, arena: string): ArenaInspection {
	const command = arenaInspectCommand(arena);
	if (isUnknownToTimber(stdout, stderr, exitCode)) return { state: "unsupported" };
	const failed = (message: string): ArenaInspection => ({ state: "failed", message });
	const unreadable = (detail: string) => failed(`${command} did not answer with a record this app can read: ${detail}.`);
	const opened = openRecord(stdout, stderr, exitCode, command, SUPPORTED_ARENA_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(opened.detail);
	const { record } = opened;
	if (record.arena !== arena) return unreadable("it is about another arena");
	if (!isTextOrNull(record.diagnostic) || !isTextOrNull(record.winner)) return unreadable("its diagnostic or winner is not text");
	if ((record.diagnostic !== null) !== (exitCode === 1)) return unreadable(`it ${record.diagnostic === null ? "has no diagnostic" : "has a diagnostic"}, but the process ${describeExit(exitCode)}`);
	if (record.diagnostic !== null) return failed(`${command} could not compare the attempts: ${displayText(record.diagnostic, 300)}`);
	const base = record.base === null ? null : readBase(record.base);
	if (record.base !== null && base === null) return unreadable("its base cannot be read");
	const attempts = readAll(record.attempts, readInspectedAttempt);
	if (attempts === null) return unreadable("an attempt in it cannot be read");
	return { state: "inspected", arena, base, winner: record.winner, attempts, takesName: false };
}

export const ARENA_PICK_HELP_ARGUMENTS = ["arena", "pick", "--help"] as const;
export const ARENA_PICK_HELP_COMMAND = `timber ${ARENA_PICK_HELP_ARGUMENTS.join(" ")}`;

/**
 * Whether `timber arena pick --help` lists `--take-name` among its options.
 * Timber 0.3.0 has no such option, and a Timber built since may still say
 * 0.3.0, so the help is what tells. Read-only, and false for anything else.
 */
export function pickTakesName(stdout: string, exitCode: number | null): boolean {
	return exitCode === 0 && /^[ \t]+--take-name[ \t]/m.test(stdout);
}

export const ARENA_TOOLS_ARGUMENTS = ["__app-arena", "tools"] as const;
export const ARENA_TOOLS_COMMAND = `timber ${ARENA_TOOLS_ARGUMENTS.join(" ")}`;

/** One native tool as `timber __app-arena tools` lists it, with only what the app reads. */
export interface ArenaToolEntry {
	/** The value for `--tool`, such as `codex`. */
	tool: string;
	/** Whether Timber can ask this tool for an effort level. */
	effort: boolean;
	/** Whether the agent stays open after the task. Absent from older records, which means it does. */
	interactive: boolean;
}

/**
 * The native tools of the Timber found: those it lists, `older` for a
 * Timber that has no `tools` action and runs only codex, claude, and cursor,
 * or why the list could not be read.
 */
export type ArenaToolList =
	| { state: "listed"; tools: ArenaToolEntry[] }
	| { state: "older" }
	| { state: "failed"; message: string };

/** What a Timber with arenas for apps but no `__app-arena tools` runs natively, as Timber's contract says. */
export const OLDER_ARENA_TOOLS: readonly ArenaToolEntry[] = ["codex", "claude", "cursor"].map(tool => ({ tool, effort: true, interactive: true }));

/**
 * Read what one run of `timber __app-arena tools` printed. Exit 0 is the
 * list. Any other exit with nothing on standard output is an older Timber,
 * as Timber's contract says to read it: its error text is never read. A run
 * that was stopped, or a record that cannot be read, is a failure.
 */
export function readArenaTools(stdout: string, stderr: string, exitCode: number | null): ArenaToolList {
	const failed = (message: string): ArenaToolList => ({ state: "failed", message });
	const unreadable = (detail: string) => failed(`${ARENA_TOOLS_COMMAND} did not answer with a record this app can read: ${detail}.`);
	if (exitCode === null) return failed(describeFailedRun(ARENA_TOOLS_COMMAND, stderr, exitCode));
	if (exitCode !== 0) return stdout.trim() === "" ? { state: "older" } : failed(describeFailedRun(ARENA_TOOLS_COMMAND, stderr, exitCode));
	const envelope = readEnvelope(stdout, ARENA_TOOLS_COMMAND, 1);
	if (!envelope.ok) return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	const tools = readAll(envelope.record.tools, value => {
		if (!isFields(value) || !isFilled(value.tool) || typeof value.effort !== "boolean") return null;
		if (value.interactive !== undefined && typeof value.interactive !== "boolean") return null;
		return { tool: value.tool, effort: value.effort, interactive: value.interactive ?? true };
	});
	if (tools === null) return unreadable("a tool in it cannot be read");
	if (new Set(tools.map(entry => entry.tool)).size !== tools.length) return unreadable("it lists a tool twice");
	return { state: "listed", tools };
}

export const arenaModelsArguments = (tool: string): string[] => ["__app-arena", "models", tool];
export const arenaModelsCommand = (tool: string): string => describePlainCommand(["timber", ...arenaModelsArguments(tool)]);

/** One model `timber __app-arena models <tool>` knows, with only what the app shows. */
export interface ArenaModel {
	/** The exact value for `--model`, such as `gpt-5.3-codex`. */
	value: string;
	/** Timber's text for it, such as `GPT-5.3 Codex (gpt-5.3-codex)`. */
	label: string;
	/** The effort levels Timber lists for this exact value, left out when it names none. */
	efforts?: readonly string[];
}

/**
 * The models Timber knows for one tool, to suggest in an arena group's Model
 * field: those it lists, with its advice (`warning`, which is not a
 * failure), `none` when this Timber has no such action or does not know the
 * tool, or why the list could not be read. Any model can be typed whatever
 * the answer.
 */
export type ArenaModelList =
	| { state: "listed"; models: ArenaModel[]; warning: string | null }
	| { state: "none" }
	| { state: "failed"; message: string };

/**
 * Read what one run of `timber __app-arena models <tool>` printed. Exit 0
 * is the list, for the tool asked about. Any other exit with nothing on
 * standard output is no suggestions, as Timber's contract says to read an
 * older Timber and a tool it does not know: its error text is never read.
 * A run that was stopped, or a record that cannot be read, is a failure.
 */
export function readArenaModels(stdout: string, stderr: string, exitCode: number | null, tool: string): ArenaModelList {
	const command = arenaModelsCommand(tool);
	const failed = (message: string): ArenaModelList => ({ state: "failed", message });
	const unreadable = (detail: string) => failed(`${command} did not answer with a record this app can read: ${detail}.`);
	if (exitCode === null) return failed(describeFailedRun(command, stderr, exitCode));
	if (exitCode !== 0) return stdout.trim() === "" ? { state: "none" } : failed(describeFailedRun(command, stderr, exitCode));
	const envelope = readEnvelope(stdout, command, 1);
	if (!envelope.ok) return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	const { record } = envelope;
	if (record.tool !== tool) return unreadable("it is about another tool");
	if (!isTextOrNull(record.warning)) return unreadable("its warning is not text");
	const models = readAll(record.models, value => {
		if (!isFields(value) || !isFilled(value.value) || typeof value.label !== "string") return null;
		const efforts = Array.isArray(value.efforts) ? value.efforts.filter(isEffortLevel) : [];
		return { value: value.value, label: value.label, ...(efforts.length === 0 ? {} : { efforts }) };
	});
	if (models === null) return unreadable("a model in it cannot be read");
	return { state: "listed", models, warning: record.warning === null || record.warning.trim() === "" ? null : displayText(record.warning, 300) };
}

/** A tool an arena group offers: an agent of the registry that the Timber found runs natively. */
export interface OfferedArenaTool {
	tool: string;
	agent: AgentId;
	/** The agent's name, as Settings, Agents says it. */
	name: string;
	effort: boolean;
	/** Whether it stays open after the task; false for one that runs one turn and ends, such as Amp. */
	interactive: boolean;
}

/**
 * The tools an arena group offers, in Timber's order: each agent of the
 * registry whose `arenaTool` the Timber found lists. One that ends after its
 * task is offered too: its session goes on as a shell, with its output. An
 * older Timber, and a list that could not be read, offer what every Timber
 * with arenas for apps runs.
 */
export function offeredArenaTools(list: ArenaToolList): OfferedArenaTool[] {
	const entries = list.state === "listed" ? list.tools : OLDER_ARENA_TOOLS;
	return entries.flatMap(entry => {
		const agent = AGENTS.find(candidate => candidate.arenaTool === entry.tool);
		if (agent === undefined) return [];
		return [{ tool: entry.tool, agent: agent.id, name: agent.name, effort: entry.effort, interactive: entry.interactive }];
	});
}

/**
 * The tools an attempt group can name in any Timber: the registry's arena
 * tools and `manual`. Only the shape of a request is checked with it; which
 * the Timber found runs is Timber's to say. A saved preset names its own.
 */
export const ARENA_GROUP_TOOLS: readonly string[] = [...AGENTS.flatMap(agent => agent.arenaTool === null ? [] : [agent.arenaTool]), "manual"];

/** The most runs one group may ask for. Each is a worktree and, mostly, an agent. */
export const MAX_ARENA_RUNS = 8;

/**
 * One group of attempts, in the order given: a tool with an optional model
 * and effort, or a saved preset, each run `runs` times. A manual group has
 * no model or effort.
 */
export type ArenaGroup =
	| { kind: "tool"; tool: string; model: string | null; effort: string | null; runs: number }
	| { kind: "preset"; preset: string; runs: number };

/** What `timber arena new` creates. */
export interface NewArenaRequest {
	/** The path of the repository's primary checkout. Timber runs there. */
	repository: string;
	/** A name or a ticket key, as typed. Timber decides the arena's name from it. */
	name: string;
	/** The task. It goes to Timber in a private file only, never as an argument, and is never logged or shown in a command. */
	task: string;
	groups: ArenaGroup[];
	/** The branch or ref every attempt starts from, or null for Timber's default. */
	base: string | null;
}

/** Whether a value is a model, effort, or base the person typed: one line of text with no control characters. */
function isPlainValue(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "" && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
}

/** Why a request cannot become a command, or null when it can. Pure, so the dialog and the main process agree. */
export function newArenaProblem(request: Pick<NewArenaRequest, "name" | "task" | "groups" | "base">): string | null {
	if (!isPlainValue(request.name)) return "Give the arena a name or a ticket key.";
	if (typeof request.task !== "string" || request.task.trim() === "") return "Write the task the attempts work on.";
	if (!Array.isArray(request.groups) || request.groups.length === 0) return "Add at least one group of attempts.";
	let runs = 0;
	for (const group of request.groups) {
		const problem = groupProblem(group);
		if (problem !== null) return problem;
		runs += group.runs;
	}
	if (runs < 2) return "An arena has at least 2 attempts.";
	if (request.base !== null && !isPlainValue(request.base)) return "The base is one line of text, such as main.";
	return null;
}

/** Whether a value is a model or effort left out, or one the person typed. */
const isOptionalPlainValue = (value: unknown): boolean => value === null || isPlainValue(value);

/** Whether a value is how many times one group runs. */
const isRunCount = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_ARENA_RUNS;

/** Why one group of attempts cannot become flags, or null when it can. */
function groupProblem(group: ArenaGroup): string | null {
	if (!isFields(group) || !isRunCount(group.runs)) return `Each group runs from 1 to ${MAX_ARENA_RUNS} times.`;
	if (group.kind === "preset") return isArenaName(group.preset) ? null : "A preset is named as Timber names it, such as fast-codex.";
	if (group.kind === "tool") return toolGroupProblem(group);
	return "A group is a tool or a saved preset.";
}

/** Why one group of a tool cannot become flags, or null when it can. */
function toolGroupProblem(group: Extract<ArenaGroup, { kind: "tool" }>): string | null {
	if (!isOneOf(ARENA_GROUP_TOOLS, group.tool)) return "Choose a coding tool Timber runs, or manual.";
	if (!isOptionalPlainValue(group.model) || !isOptionalPlainValue(group.effort)) return "A model or effort is one line of text.";
	if (group.tool === "manual" && (group.model !== null || group.effort !== null)) return "Manual attempts have no model or effort.";
	return null;
}

/**
 * Everything after `timber` for creating an arena: each group's flags in
 * order, since a model, effort, or runs count belongs to the tool or preset
 * before it; then the base, the task file, the flags the app always passes,
 * and the name after `--`. Every value the person typed is joined to its
 * option with `=`, so none can read as an option. The task file and result
 * file are put in as they are.
 */
export function arenaNewArguments(request: Pick<NewArenaRequest, "name" | "groups" | "base">, taskFile: string, resultFile: string): string[] {
	const groups = request.groups.flatMap(group => group.kind === "preset"
		? [`--preset=${group.preset}`, `--runs=${group.runs}`]
		: [
			`--tool=${group.tool}`,
			...(group.model === null ? [] : [`--model=${group.model.trim()}`]),
			...(group.effort === null ? [] : [`--effort=${group.effort.trim()}`]),
			`--runs=${group.runs}`,
		]);
	return [
		"arena", "new", ...groups,
		...(request.base === null ? [] : [`--base=${request.base.trim()}`]),
		"--prompt-file", taskFile, "--no-editor", "--no-agent", "--result-file", resultFile,
		"--", request.name.trim(),
	];
}

/** The placeholder for the private task file, wherever the command is shown. */
export { TASK_FILE_PLACEHOLDER };

/** One attempt as `arena new` reported it. */
export interface CreatedAttempt {
	label: string;
	tool: string;
	preset: string;
	model: string | null;
	effort: string | null;
	branch: string;
	path: string;
	/** The worktree was created and bound. */
	created: boolean;
	/** `ready` is the end with `--no-agent`. */
	stage: string;
	failedStage: string | null;
}

/** What `arena new` reported, once the arena was reserved. */
export interface ArenaCreation {
	/** The arena's name as Timber made it, which can differ from what was typed, as for a ticket key. */
	name: string;
	base: ArenaBase;
	/** Where creation stopped, or null when every attempt is ready. */
	failure: { stage: string; attempt: string | null } | null;
	attempts: CreatedAttempt[];
}

/** How `timber arena new` ended. */
export type NewArenaResult =
	| { outcome: "created"; arena: ArenaCreation }
	/**
	 * `arena` is what Timber reserved before it stopped, or null when nothing
	 * was. A reserved arena keeps its name: recover it with Timber, never by
	 * creating it again. `ran` is false only when the app refused before it
	 * ran anything.
	 */
	| { outcome: "failed"; ran: boolean; arena: ArenaCreation | null; failure: TimberFailure };

function readCreatedAttempt(value: unknown): CreatedAttempt | null {
	if (!isFields(value)) return null;
	const identity = readAttemptIdentity(value);
	const { created, stage, failedStage } = value;
	if (identity === null || typeof created !== "boolean" || !isFilled(stage) || !isTextOrNull(failedStage)) return null;
	return { ...identity, created, stage, failedStage };
}

function readCreation(value: unknown): ArenaCreation | null {
	if (!isFields(value) || !isArenaName(value.name)) return null;
	const base = readBase(value.base);
	if (base === null) return null;
	let failure: ArenaCreation["failure"] = null;
	if (value.failure !== null) {
		if (!isFields(value.failure) || !isFilled(value.failure.stage) || !isTextOrNull(value.failure.attempt)) return null;
		failure = { stage: value.failure.stage, attempt: value.failure.attempt };
	}
	const attempts = readAll(value.attempts, readCreatedAttempt);
	if (attempts === null) return null;
	return { name: value.name, base, failure, attempts };
}

/** A record this app cannot use: what the command did is unknown, so the list must be read again. */
function unknownRun(run: TimberRun, name: string, detail: string): TimberFailure {
	const exitCode = run.result.record?.fields.exitCode;
	const exited = typeof exitCode === "number" ? `exited with code ${exitCode}` : "ended";
	return { command: run.command, diagnostic: `${name} ${exited} and left a result this app cannot read (${detail}), so what it did is unknown. The details below show what it printed.`, output: run.output };
}

/**
 * What one run of `timber arena new --result-file` came to. What Timber
 * printed is passed on for the details area and never read here.
 */
export function readNewArenaResult(run: TimberRun): NewArenaResult {
	const name = "timber arena new";
	const { result } = run;
	const unknown = (detail: string): NewArenaResult => ({ outcome: "failed", ran: true, arena: null, failure: unknownRun(run, name, detail) });
	if (result.record === null) return { outcome: "failed", ran: true, arena: null, failure: failureOf(run)! };
	if (result.outcome === "cancelled") return unknown("it says it was cancelled, which this command never is with --no-agent");
	const fields = result.record.fields.arenaNew;
	const arena = fields === undefined ? null : readCreation(fields);
	if (fields !== undefined && arena === null) return unknown("its arenaNew object cannot be read");
	if (result.outcome === "succeeded") {
		if (arena === null) return unknown("it says it succeeded but names no arena");
		if (arena.failure !== null) return unknown("it says it succeeded but names where creation stopped");
		return { outcome: "created", arena };
	}
	return { outcome: "failed", ran: true, arena, failure: failureOf(run)! };
}

/** Pick one attempt of an arena as the winner. */
export interface PickArenaRequest {
	repository: string;
	arena: string;
	winner: string;
	/**
	 * With `--take-name`: once the others are removed, Timber renames the
	 * winner's branch to the arena's name and moves its folder to the one
	 * `timber new <arena>` would use (issue 530). Only for a Timber whose help
	 * lists it (`ArenaInspection.takesName`).
	 */
	takeName?: boolean;
	/**
	 * Set by the main process alone, on a pick a phone asked for, and sent back with it by the window: which of them
	 * this is (issue 920, see src/bun/window-pick.ts). A pick made in the window has none.
	 */
	phonePick?: number;
}

/**
 * Why a phone's pick does not run while the desktop holds text that is not saved, or null when nothing would be lost
 * (issue 920). `unsaved` names the folders of the worktrees with such text. The other attempts are removed, and a winner
 * that takes the arena's name gets another folder, and the window closes the file tabs of a folder that is gone.
 */
export function unsavedPickRefusal(attempts: readonly Pick<ArenaAttempt, "label" | "path">[], pick: Pick<PickArenaRequest, "winner" | "takeName">, unsaved: readonly string[]): string | null {
	return unsavedOnDesktop(attemptsGoing(attempts, pick).filter(attempt => unsaved.includes(attempt.path)).map(attempt => attempt.label));
}

/** The attempts whose folder a pick takes away, by removing it or by giving the winner another. */
export const attemptsGoing = <Attempt extends Pick<ArenaAttempt, "label">>(attempts: readonly Attempt[], pick: Pick<PickArenaRequest, "winner" | "takeName">): Attempt[] =>
	attempts.filter(attempt => pick.takeName === true || attempt.label !== pick.winner);

/**
 * Why `winner` cannot be kept in an arena that has a kept attempt already, or null: nobody kept one yet, or it is the
 * same one, whose pick may run again to finish. Keeping another would remove the one that was kept.
 */
export const otherKeptRefusal = (kept: string | null, winner: string): string | null =>
	(kept === null || kept === winner ? null : `${kept} was already kept in this arena, so ${winner} cannot be kept.`);

/** Ends the diagnostic of a command that did not start and before which nothing was done. */
export const NOTHING_RUN = "Nothing was run.";

/** Everything after `timber` for a pick. Both names are checked first, so neither reads as an option. */
export function arenaPickArguments(request: Pick<PickArenaRequest, "arena" | "winner" | "takeName">, resultFile: string): string[] {
	return ["arena", "pick", request.arena, "--winner", request.winner, ...(request.takeName === true ? ["--take-name"] : []), "--result-file", resultFile];
}

export const PICK_OUTCOMES = ["winner", "removed", "archived", "kept", "partly-removed", "already-removed"] as const;
export type PickOutcome = typeof PICK_OUTCOMES[number];

/** What pick did to one attempt. `reason` is Timber's, for kept and partly removed. */
export interface PickedAttempt {
	label: string;
	outcome: PickOutcome;
	/** `refs/timber/arena/...` holding its work, when pick saved it. */
	archiveRef: string | null;
	reason: string | null;
}

/** Where the winner was and is now, once it took the arena's name. */
export interface ArenaRename {
	fromBranch: string;
	toBranch: string;
	fromPath: string;
	toPath: string;
}

export interface ArenaPick {
	name: string;
	winner: string;
	attempts: PickedAttempt[];
	/** Set once the winner took the arena's name, also when a rerun found it done. Null when not asked for, or not done. */
	rename: ArenaRename | null;
	/** Timber's reason, when the rename was asked for and not done. */
	renameReason: string | null;
}

/** How `timber arena pick` ended. */
export type PickArenaResult =
	| { outcome: "picked"; pick: ArenaPick }
	/**
	 * `pick` is set once the winner was chosen: some attempts may be removed
	 * and others kept, each with Timber's reason. Fix the reason and run the
	 * same pick again. `ran` is false only when the app refused before it ran
	 * Timber, as while one of the app's sessions runs in an attempt. The
	 * diagnostic ends in `NOTHING_RUN` when nothing else was done either.
	 */
	| { outcome: "failed"; ran: boolean; pick: ArenaPick | null; failure: TimberFailure };

function readPickedAttempt(value: unknown): PickedAttempt | null {
	if (!isFields(value) || !isAttemptLabel(value.label) || !isOneOf(PICK_OUTCOMES, value.outcome)) return null;
	const { archiveRef, reason } = value;
	if (!isTextOrNull(archiveRef) || !isTextOrNull(reason)) return null;
	return { label: value.label, outcome: value.outcome, archiveRef, reason: reason === null ? null : displayText(reason, 300) };
}

/** A rename as Timber reports it, or null when any part of it is not a full path or a branch name. An older Timber reports none. */
function readRename(value: unknown, arena: string): ArenaRename | null | "unreadable" {
	if (value === undefined || value === null) return null;
	if (!isFields(value)) return "unreadable";
	const { fromBranch, toBranch, fromPath, toPath } = value;
	if (!isFilled(fromBranch) || toBranch !== arena || !isFullPath(fromPath) || !isFullPath(toPath)) return "unreadable";
	return { fromBranch, toBranch, fromPath, toPath };
}

const isFullPath = (value: unknown): value is string => isFilled(value) && (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\"));

/** What one run of `timber arena pick --winner --result-file` came to, for the arena and winner that were asked for. */
export function readPickArenaResult(run: TimberRun, request: Pick<PickArenaRequest, "arena" | "winner" | "takeName">): PickArenaResult {
	const name = "timber arena pick";
	const { result } = run;
	const unknown = (detail: string): PickArenaResult => ({ outcome: "failed", ran: true, pick: null, failure: unknownRun(run, name, detail) });
	if (result.record === null) return { outcome: "failed", ran: true, pick: null, failure: failureOf(run)! };
	if (result.outcome === "cancelled") return unknown("it says it was cancelled, which this command never is");
	const fields = result.record.fields.arenaPick;
	const pick = fields === undefined ? null : readArenaPick(fields, request);
	if (typeof pick === "string") return unknown(pick);
	if (result.outcome !== "succeeded") return { outcome: "failed", ran: true, pick, failure: failureOf(run)! };
	const unsure = pick === null ? "it says it succeeded but names no winner" : unsurePick(pick, request.takeName === true);
	return unsure === null ? { outcome: "picked", pick: pick! } : unknown(unsure);
}

/** The `arenaPick` object of a pick's record, for the arena and winner asked for, or why it cannot be used. */
function readArenaPick(fields: unknown, request: Pick<PickArenaRequest, "arena" | "winner">): ArenaPick | string {
	const attempts = isFields(fields) ? readAll(fields.attempts, readPickedAttempt) : null;
	if (!isFields(fields) || attempts === null || fields.name !== request.arena || fields.winner !== request.winner) return "its arenaPick object cannot be read, or is about another arena or winner";
	const renaming = readRenaming(fields, request.arena);
	if (renaming === null) return "the winner's rename in it cannot be read";
	return { name: request.arena, winner: request.winner, attempts, ...renaming };
}

/** The rename of a pick's record and Timber's reason when it was not done, or null when either cannot be read. */
function readRenaming(fields: Fields, arena: string): Pick<ArenaPick, "rename" | "renameReason"> | null {
	const rename = readRename(fields.rename, arena);
	const renameReason = fields.renameReason ?? null;
	if (rename === "unreadable" || !isTextOrNull(renameReason)) return null;
	return { rename, renameReason: renameReason === null ? null : displayText(renameReason, 300) };
}

/** Why a pick that says it succeeded cannot be trusted, or null. */
function unsurePick(pick: ArenaPick, takeName: boolean): string | null {
	if (pick.attempts.some(attempt => attempt.outcome === "kept" || attempt.outcome === "partly-removed")) return "it says it succeeded but kept an attempt";
	if (takeName && pick.rename === null) return "it says it succeeded but the winner did not take the arena's name";
	return null;
}

/** A saved arena preset of a repository: its name, and the tool Timber says it runs. Its command and arguments stay with Timber. */
export interface ArenaPreset {
	name: string;
	tool: string;
}

/** A repository's arena presets, in Timber's order, or why there is no list. */
export type ArenaPresetList =
	| { ok: true; presets: ArenaPreset[] }
	| { ok: false; message: string };

/**
 * The arena presets in what `timber __app-config read --scope repository`
 * printed, merged by Timber from the machine defaults and `.timber.toml`.
 * Only each preset's name and tool are kept: its command and arguments can
 * hold tokens, and the app never builds a command from them.
 */
export function readArenaPresets(stdout: string, stderr: string, exitCode: number | null): ArenaPresetList {
	const command = "timber __app-config read --scope repository";
	const failed = (message: string): ArenaPresetList => ({ ok: false, message });
	const unreadable = (detail: string) => failed(`${command} did not answer with a record this app can read: ${detail}.`);
	if (exitCode !== 0) return failed(describeFailedRun(command, stderr, exitCode));
	const envelope = readEnvelope(stdout, command, 1);
	if (!envelope.ok) return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	const { record } = envelope;
	if (record.scope !== "repository" || !isFields(record.effective)) return unreadable("it has no effective settings for the repository");
	const arena = record.effective.arena;
	if (arena === undefined) return { ok: true, presets: [] };
	if (!isFields(arena)) return unreadable("its arena settings are not a table");
	if (arena.agents === undefined) return { ok: true, presets: [] };
	if (!isFields(arena.agents)) return unreadable("its arena presets are not a table");
	const presets: ArenaPreset[] = [];
	for (const [name, value] of Object.entries(arena.agents)) {
		if (!isArenaName(name) || !isFields(value) || !isFilled(value.tool)) return unreadable(`arena preset ${presets.length + 1} cannot be read`);
		presets.push({ name, tool: value.tool });
	}
	return { ok: true, presets };
}
