/**
 * Status hooks, for agents that do not report their status through OSC 7501
 * (see docs/decision-agent-status-hooks.md). Everything here is pure.
 *
 * - The person turns a hook on in Settings, Agents. The app then adds entries
 *   to the agent's own settings file, each running the app's `status-hook`
 *   script with the agent's id and an event (Cursor CLI), or writes a plugin
 *   file of its own in the agent's plugins folder (OpenCode).
 * - The script, or the plugin, appends `agent=<id>:event=<event>` to the
 *   file named in `TIMBER_APP_STATUS`, which only the app's sessions have,
 *   so it does nothing in any other terminal.
 * - The main process reads those lines and turns each into a report of the
 *   session's root record, with the state the registry gives the event.
 *
 * The app keeps no record of what it installed: its entries are known by the
 * script they run, and its plugin by its name and first line.
 */
import { AGENTS, type AgentDefinition, type AgentHook, type AgentId, type EntriesHook, type PluginHook, type ReportedState } from "./agent-registry";
import type { ProgramStatus } from "./program-status";

/** The variable that names a session's status file. */
export const STATUS_VARIABLE = "TIMBER_APP_STATUS";
/** The name of the script the entries run, in the app's settings folder. */
export const STATUS_HOOK_NAME = "status-hook";
/** Its name on Windows, where Cursor CLI runs a hook's command in PowerShell. */
export const STATUS_HOOK_POWERSHELL_NAME = "status-hook.ps1";

/** The script's name on an operating system, as `process.platform` names it. */
export function statusHookName(platform: NodeJS.Platform): string {
	return platform === "win32" ? STATUS_HOOK_POWERSHELL_NAME : STATUS_HOOK_NAME;
}

/** Whether the script at a path is the PowerShell one, known by its name. */
export function isPowerShellScript(scriptPath: string): boolean {
	return scriptPath.toLowerCase().endsWith(".ps1");
}
/** How much of a status file is read. A turn writes a few dozen bytes. */
export const STATUS_FILE_LIMIT = 64 * 1024;
/** The longest line read, in bytes. A longer one is dropped whole. */
export const STATUS_LINE_LIMIT = 128;

/** What `agent` and `event` may hold, as OSC 7501's `app`. */
const NAME = /^[A-Za-z0-9_.+-]{1,32}$/;

/**
 * The script, as written and as shown before it is. It reads nothing, prints
 * nothing, and always exits 0, so an agent that reads a hook's output or exit
 * code as a decision never gets one.
 */
export const STATUS_HOOK_SCRIPT = `#!/bin/sh
# Timber app status hook, turned on in Settings, Agents.
# Appends this agent's event to the file its session names, and does
# nothing outside the app's sessions.
[ -n "$TIMBER_APP_STATUS" ] || exit 0
printf 'agent=%s:event=%s\\n' "$1" "$2" >>"$TIMBER_APP_STATUS" 2>/dev/null
exit 0
`;

/**
 * The script on Windows, as written and as shown before it is. Cursor CLI
 * runs a hook's command in Windows PowerShell there (`-NoProfile
 * -NonInteractive -ExecutionPolicy Bypass`), so the entries call it with
 * `&`. It does what the `sh` one does: nothing outside the app's sessions,
 * no output, and exit code 0 whatever happens.
 */
export const STATUS_HOOK_POWERSHELL_SCRIPT = `# Timber app status hook, turned on in Settings, Agents.
# Appends this agent's event to the file its session names, and does
# nothing outside the app's sessions.
try {
	if ($env:TIMBER_APP_STATUS) {
		[System.IO.File]::AppendAllText($env:TIMBER_APP_STATUS, "agent=$($args[0]):event=$($args[1])\`n")
	}
} catch {}
exit 0
`;

/** The script the app writes at a path: the PowerShell one for a `.ps1`, else the `sh` one. */
export function statusHookScript(scriptPath: string): string {
	return isPowerShellScript(scriptPath) ? STATUS_HOOK_POWERSHELL_SCRIPT : STATUS_HOOK_SCRIPT;
}

/** The first line of the app's OpenCode plugin, by which the app knows the file as its own. */
export const OPENCODE_PLUGIN_MARKER = "// Timber app status plugin, turned on in Settings, Agents.";

/**
 * The OpenCode plugin, as written and as shown before it is (see
 * docs/architecture.md, "Status hooks"). Built for OpenCode 1's plugins: its
 * one export is a plugin function, and its `event` hook gets each event.
 *
 * - It appends `agent=opencode:event=<event>` to the file named in
 *   `TIMBER_APP_STATUS`, opened to append and never made, so it does nothing
 *   outside the app's sessions, nor after a session's file is gone.
 * - A task's subsessions go busy and idle inside a turn, so it reports `busy`
 *   when the first session goes busy and `idle` when the last goes idle.
 * - Two questions can wait at once, so `answered` comes only when the last
 *   one is answered, or its session ended while it waited.
 * - What it saw is forgotten when OpenCode disposes of it, as OpenCode may
 *   not deliver a stopped turn's last idle. It reports nothing then.
 * - It never throws and prints nothing: OpenCode does not catch what an
 *   `event` hook throws. Its state is kept for the whole process, as OpenCode
 *   may start a plugin more than once.
 */
export const OPENCODE_STATUS_PLUGIN = `${OPENCODE_PLUGIN_MARKER}
// It appends this agent's state to the file its session names, and does
// nothing outside the app's sessions. The app knows this file by its text:
// an edited copy shows as changed in Settings, Agents.

// Kept for the whole process: OpenCode may start a plugin more than once.
const busy = new Set();
const asks = new Map();
let fs = null;

function report(event) {
	try {
		const file = typeof process === "object" && process && process.env ? process.env.TIMBER_APP_STATUS : undefined;
		if (!file || !fs) return;
		// Opened to append, never made: a session's file is made by the app.
		const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_APPEND);
		try {
			fs.writeSync(fd, "agent=opencode:event=" + event + "\\n");
		} finally {
			fs.closeSync(fd);
		}
	} catch {}
}

function ended(session) {
	// A question left waiting by a session that ended gets no answer event.
	let dropped = false;
	for (const [id, owner] of asks) {
		if (owner === session) {
			asks.delete(id);
			dropped = true;
		}
	}
	if (busy.delete(session) && busy.size === 0) report("idle");
	else if (dropped && asks.size === 0 && busy.size > 0) report("answered");
}

function seen(event) {
	const type = event && event.type;
	const properties = (event && event.properties) || {};
	const session = typeof properties.sessionID === "string" ? properties.sessionID : null;
	if (type === "session.status" && session) {
		const status = properties.status && properties.status.type;
		if (status === "busy" || status === "retry") {
			const first = busy.size === 0;
			busy.add(session);
			if (first) report("busy");
		} else if (status === "idle") ended(session);
	} else if (type === "session.deleted" && session) ended(session);
	else if (type === "permission.asked" || type === "question.asked") {
		if (typeof properties.id === "string") asks.set(properties.id, session);
		report(type);
	} else if (type === "permission.replied" || type === "question.replied" || type === "question.rejected") {
		if (asks.delete(properties.requestID) && asks.size === 0 && busy.size > 0) report("answered");
	}
}

export const TimberAppStatus = async () => {
	try {
		if (fs === null) fs = await import("node:fs");
	} catch {}
	return {
		event: async input => {
			try {
				seen(input && input.event);
			} catch {}
		},
		// OpenCode may not deliver a stopped turn's last idle, so what was seen is forgotten.
		// Nothing is reported: a dispose comes mostly as OpenCode quits, and done then would be a false alert.
		dispose: async () => {
			busy.clear();
			asks.clear();
		},
	};
};
`;

/** One line a hook appended, read. */
export interface StatusLine {
	agent: string;
	event: string;
}

/**
 * Read one line, without its line break: `agent=<id>:event=<event>`, as an
 * OSC 7501 report's pairs are read. Malformed pairs are skipped, and a
 * repeated key takes its last value. Null without both, or over the limit.
 */
export function parseStatusLine(line: string): StatusLine | null {
	if (new TextEncoder().encode(line).length > STATUS_LINE_LIMIT) return null;
	const pairs = new Map<string, string>();
	for (const pair of line.split(":")) {
		const equals = pair.indexOf("=");
		if (equals === -1) continue;
		pairs.set(pair.slice(0, equals).trim(), pair.slice(equals + 1).trim());
	}
	const agent = pairs.get("agent");
	const event = pairs.get("event");
	if (agent === undefined || event === undefined || !NAME.test(agent) || !NAME.test(event)) return null;
	return { agent, event };
}

/** The agent of the registry with a hook, by id, or null. */
export function hookedAgent(id: string): (AgentDefinition & { id: AgentId; status: { source: "hook"; app: string; hook: AgentHook } }) | null {
	const agent = AGENTS.find(candidate => candidate.id === id);
	if (agent === undefined || agent.status.source !== "hook") return null;
	return agent as AgentDefinition & { id: AgentId; status: { source: "hook"; app: string; hook: AgentHook } };
}

/**
 * The report a line makes: the state the registry gives its agent's event,
 * as the session's root record, with the agent's `app`. Null for an agent
 * with no hook or an event it does not map. Nothing else of the line is kept.
 */
export function statusFromLine(line: StatusLine): ProgramStatus | null {
	const agent = hookedAgent(line.agent);
	const mapped = agent?.status.hook.events.find(entry => entry.event === line.event);
	if (!agent || !mapped) return null;
	return { state: mapped.state, kind: null, progress: null, app: agent.status.app, title: null, message: null };
}

/** The states an agent can report, in the order Settings names them: from its hook's events, or as the registry says. */
export function reportedStates(agent: AgentDefinition): ReportedState[] {
	const states: readonly ReportedState[] = agent.status.source === "hook" ? agent.status.hook.events.map(entry => entry.state)
		: agent.status.source === "osc-7501" ? agent.status.reports
		: [];
	return (["working", "blocked", "done"] as const).filter(state => states.includes(state));
}

const STATE_WORDS: Record<ReportedState, string> = { idle: "idle", working: "working", blocked: "needs you", done: "done" };

/** "working, needs you, and done", "working and done", or "working". */
export function describeStates(states: readonly ReportedState[]): string {
	const words = states.map(state => STATE_WORDS[state]);
	if (words.length <= 1) return words[0] ?? "";
	if (words.length === 2) return `${words[0]} and ${words[1]}`;
	return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}

/** The quotes that end a single-quoted string in PowerShell, which takes the curly ones too. */
const POWERSHELL_QUOTES = /['\u2018\u2019\u201A\u201B]/;

/** What an entry's command starts with: the script's path in single quotes, called with `&` in PowerShell. */
function commandStart(scriptPath: string): string {
	return isPowerShellScript(scriptPath) ? `& '${scriptPath}' ` : `'${scriptPath}' `;
}

/**
 * The command an entry runs: the script's full path in single quotes, then
 * the agent's id and the event; for the PowerShell script, after `&`, which
 * runs it. Null for a path a single quote would break.
 */
export function hookCommand(scriptPath: string, agent: string, event: string): string | null {
	if (isPowerShellScript(scriptPath) ? POWERSHELL_QUOTES.test(scriptPath) : scriptPath.includes("'")) return null;
	return `${commandStart(scriptPath)}${agent} ${event}`;
}

/** Whether an entry's command is one of the app's: it starts as `hookCommand` writes it, up to the space before the agent's id. */
export function isOwnCommand(command: unknown, scriptPath: string): boolean {
	return typeof command === "string" && command.startsWith(commandStart(scriptPath));
}

/** A hook as found in the agent's file. */
export type HookState =
	/** None of the app's entries are there. */
	| { kind: "off" }
	/** Every entry is there, exactly as the app writes it. */
	| { kind: "on" }
	/**
	 * An entry of the app's is there, but not as the app writes it, or some
	 * are missing; with `script`, the entries are as written but the script
	 * they run is not.
	 */
	| { kind: "changed"; reason: string; script?: true }
	/** The file cannot be read as the agent reads it. */
	| { kind: "broken"; reason: string };

/** What the app found in the agent's file, and what turning the hook on or off would write. */
export interface HookPlan {
	state: HookState;
	/** The file holds comments, which a rewrite would drop: it is never written, and the entries are pasted by hand. */
	comments: boolean;
	/**
	 * The file holds a value that would not be written back as it is: a
	 * number past what JavaScript holds exactly, or a `__proto__` key. Never
	 * written either.
	 */
	unsafe: boolean;
	/** The file as it would be with the hook on, or null when it cannot be written (`state` not off, or comments). */
	installed: string | null;
	/** The file as it would be with the hook off: null when nothing would be left in it, so it goes; undefined when it cannot be written. */
	removed: string | null | undefined;
	/** The entries the app adds, as JSON, as the person would paste them: for a file not there yet, the whole file; for a file of the app's own, that file. */
	entries: string;
	/** The app's entries as they are now in the file, one per line, for Remove to show. */
	present: string[];
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

/** Where `stripJsonComments` is in its text, and what it has kept so far. */
interface StripState {
	text: string;
	index: number;
	out: string;
	inString: boolean;
}

/** The text without `//` and `/* *\/` comments outside strings, or the same text when it has none. */
export function stripJsonComments(text: string): string {
	const state: StripState = { text, index: 0, out: "", inString: false };
	for (; state.index < text.length; state.index += 1) {
		const character = text[state.index]!;
		if (state.inString) keepStringCharacter(state, character);
		else keepCharacter(state, character);
	}
	return state.out;
}

/** Keep one character inside a string, with the one an escape quotes. */
function keepStringCharacter(state: StripState, character: string): void {
	state.out += character;
	if (character === "\\") {
		state.out += state.text[state.index + 1] ?? "";
		state.index += 1;
	} else if (character === "\"") state.inString = false;
}

/** Keep one character outside strings, or skip the comment it starts. */
function keepCharacter(state: StripState, character: string): void {
	const next = state.text[state.index + 1];
	if (character === "\"") {
		state.inString = true;
		state.out += character;
	} else if (character === "/" && next === "/") {
		while (state.index < state.text.length && state.text[state.index] !== "\n") state.index += 1;
		state.out += "\n";
	} else if (character === "/" && next === "*") {
		const end = state.text.indexOf("*/", state.index + 2);
		state.index = end === -1 ? state.text.length : end + 1;
		state.out += " ";
	} else state.out += character;
}

/** Whether a parsed value holds a number or a key that a rewrite would change. */
function hasUnsafe(value: Json): boolean {
	if (typeof value === "number") return !Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value));
	if (Array.isArray(value)) return value.some(hasUnsafe);
	if (isObject(value)) return Object.keys(value).some(key => key === "__proto__") || Object.values(value).some(hasUnsafe);
	return false;
}

/**
 * Read an agent's JSON file as an object: whether it held comments, which a
 * rewrite would drop, and whether it holds a value a rewrite would change.
 */
function readJsonObject(text: string): { parsed: JsonObject; comments: boolean; unsafe: boolean } | { broken: string } {
	let parsed: unknown;
	let comments = false;
	try {
		parsed = JSON.parse(text);
	} catch {
		try {
			parsed = JSON.parse(stripJsonComments(text));
			comments = true;
		} catch {
			return { broken: "It is not valid JSON." };
		}
	}
	if (!isObject(parsed)) return { broken: "It does not hold a JSON object." };
	try {
		return { parsed, comments, unsafe: hasUnsafe(parsed) };
	} catch {
		// Nested deeper than can be walked: the app does not read it further.
		return { broken: "It is nested too deeply to read." };
	}
}

/** The entry the app writes for one event. */
function ownEntry(hook: EntriesHook, scriptPath: string, agent: string, event: string): JsonObject {
	return { command: hookCommand(scriptPath, agent, event) ?? "", timeout: hook.timeout };
}

function sameJson(one: Json, other: Json): boolean {
	return JSON.stringify(one) === JSON.stringify(other);
}

function serialize(value: JsonObject): string {
	return `${JSON.stringify(value, null, 2)}\n`;
}

/** Whether a hook entry, such as Cursor's, is one of the app's. */
const isOwnEntry = (entry: Json, scriptPath: string) => isObject(entry) && isOwnCommand(entry.command, scriptPath);

/** An agent's JSON file as read, with its `hooks` (an empty object when it has none). */
interface HooksFile {
	parsed: JsonObject;
	comments: boolean;
	unsafe: boolean;
	hooks: JsonObject;
}

/** The app's entries found in a file, and whether each is exactly what the app writes. */
interface OwnScan {
	present: string[];
	exact: boolean;
}

/** The plan for a file the agent cannot read: nothing is written. */
function brokenPlan(reason: string, entries: string): HookPlan {
	return { state: { kind: "broken", reason }, comments: false, unsafe: false, installed: null, removed: undefined, entries, present: [] };
}

/** The plan for a file not there yet: a new file is all the app's, so the text shown is the whole file. */
function newFilePlan(whole: string): HookPlan {
	return { state: { kind: "off" }, comments: false, unsafe: false, installed: whole, removed: undefined, entries: whole, present: [] };
}

/**
 * Read an agent's JSON file and its `hooks`, checking in order: valid JSON,
 * `before`, a `hooks` that is an object, then `lists` on that object.
 */
function readHooksFile(text: string, before: (parsed: JsonObject) => string | null, lists: (hooks: JsonObject) => string | null): HooksFile | { broken: string } {
	const read = readJsonObject(text);
	if ("broken" in read) return read;
	const { parsed } = read;
	const problem = before(parsed) ?? ("hooks" in parsed && !isObject(parsed.hooks) ? "Its \"hooks\" is not an object." : null);
	if (problem !== null) return { broken: problem };
	const hooks: JsonObject = isObject(parsed.hooks) ? parsed.hooks : {};
	const listProblem = lists(hooks);
	return listProblem === null ? { ...read, hooks } : { broken: listProblem };
}

/** Whether the app's items of one event are exactly the one it writes. */
function isExactly(own: Json[], expected: Json | undefined): boolean {
	const wanted = expected as Json[] | undefined;
	return wanted !== undefined && own.length === 1 && sameJson(own[0]!, wanted[0]!);
}

/** The app's items, wherever they are, and whether they are exactly what it writes. */
function scanOwn(lists: [string, Json[]][], wanted: JsonObject, isOwn: (item: Json) => boolean): OwnScan {
	const scan: OwnScan = { present: [], exact: true };
	for (const [event, list] of lists) {
		const own = list.filter(isOwn);
		for (const item of own) scan.present.push(`"${event}": ${JSON.stringify(item)}`);
		if (own.length > 0 && !isExactly(own, wanted[event])) scan.exact = false;
	}
	return scan;
}

/** The hook's events with no item of the app's in the file. */
function missingEvents(hook: EntriesHook, hooks: JsonObject, isOwn: (item: Json) => boolean): string[] {
	return hook.events.map(({ event }) => event).filter(event => {
		const list = hooks[event];
		return !Array.isArray(list) || !list.some(isOwn);
	});
}

/** The hook's state from the app's items found and the events with none. */
function hookState(scan: OwnScan, missing: string[]): HookState {
	if (scan.present.length === 0) return { kind: "off" };
	if (scan.exact && missing.length === 0) return { kind: "on" };
	if (scan.exact) return { kind: "changed", reason: `The entries for ${missing.join(", ")} are missing.` };
	return { kind: "changed", reason: "An entry of the app's is not as the app writes it." };
}

/** The plan for a file read: its state, and what Turn on and Remove write, when the file can be written. */
function assemblePlan(file: HooksFile, entries: string, scan: OwnScan, missing: string[], write: { install: () => string; remove: () => string | null }): HookPlan {
	const state = hookState(scan, missing);
	const writable = !file.comments && !file.unsafe;
	const installed = writable && state.kind === "off" ? write.install() : null;
	const removed = writable && scan.present.length > 0 ? write.remove() : undefined;
	return { state, comments: file.comments, unsafe: file.unsafe, installed, removed, entries, present: scan.present };
}

/** Why Cursor's `version` is not one the app knows, or null. */
function cursorVersionProblem(parsed: JsonObject): string | null {
	return "version" in parsed && parsed.version !== 1 ? "Its version is not 1, the one the app knows." : null;
}

/** Why one of Cursor's events does not hold a list, or null. */
function cursorListProblem(hooks: JsonObject): string | null {
	const event = Object.keys(hooks).find(key => !Array.isArray(hooks[key]));
	return event === undefined ? null : `Its "${event}" is not a list.`;
}

/** A Cursor file with the app's entries added after any already there. */
function cursorInstalled(file: HooksFile, hook: EntriesHook, wanted: JsonObject): string {
	const next: JsonObject = { ...file.parsed, hooks: { ...file.hooks } };
	const nextHooks = next.hooks as JsonObject;
	for (const { event } of hook.events) nextHooks[event] = [...((file.hooks[event] as Json[] | undefined) ?? []), ...(wanted[event] as Json[])];
	return serialize(next);
}

/** A Cursor file with the app's entries taken out, or null when nothing would be left. */
function cursorRemoved(file: HooksFile, scriptPath: string): string | null {
	const nextHooks: JsonObject = {};
	for (const [event, list] of Object.entries(file.hooks)) {
		const kept = (list as Json[]).filter(entry => !isOwnEntry(entry, scriptPath));
		// A list that held only the app's entries goes with them.
		if (kept.length > 0 || (list as Json[]).length === 0) nextHooks[event] = kept;
	}
	const next: JsonObject = { ...file.parsed, hooks: nextHooks };
	const others = Object.keys(next).filter(key => key !== "version" && key !== "hooks");
	return others.length === 0 && Object.keys(nextHooks).length === 0 ? null : serialize(next);
}

/**
 * Read a Cursor `hooks.json` (null when there is none) for the app's hook of
 * `agent`, and plan what turning it on or off writes. Only the app's entries
 * are added or taken out: every other key and value parses the same after.
 * Spacing and key order may change, as Cursor reads JSON.
 */
export function planCursorHooks(text: string | null, hook: EntriesHook, scriptPath: string, agent: string): HookPlan {
	const wanted: JsonObject = {};
	for (const { event } of hook.events) wanted[event] = [ownEntry(hook, scriptPath, agent, event)];
	const entries = serialize({ hooks: wanted });

	// A new file is all the app's: the text shown is the whole file.
	if (text === null) return newFilePlan(serialize({ version: 1, hooks: wanted }));
	const file = readHooksFile(text, cursorVersionProblem, cursorListProblem);
	if ("broken" in file) return brokenPlan(file.broken, entries);

	// The app's entries, wherever they are, and whether they are exactly what it writes.
	const isOwn = (entry: Json) => isOwnEntry(entry, scriptPath);
	const scan = scanOwn(Object.entries(file.hooks) as [string, Json[]][], wanted, isOwn);
	return assemblePlan(file, entries, scan, missingEvents(hook, file.hooks, isOwn), {
		install: () => cursorInstalled(file, hook, wanted),
		remove: () => cursorRemoved(file, scriptPath),
	});
}

/** The keys of Gemini CLI's `hooks` that hold its settings, not an event's entries (`HOOKS_CONFIG_FIELDS` in 0.70.0). */
const GEMINI_HOOK_SETTINGS = new Set(["enabled", "disabled", "notifications"]);
/** Gemini CLI's events in its `hooks`, without the keys that hold its settings. */
function geminiEvents(hooks: JsonObject): [string, Json][] {
	return Object.entries(hooks).filter(([event]) => !GEMINI_HOOK_SETTINGS.has(event));
}

/**
 * Whether an item of a Gemini CLI definition's `hooks` is one of the app's
 * retired entries: its command runs the app's script for the agent
 * `gemini`, so an entry of the app's for any other agent in the same file
 * is never taken for one.
 */
const isRetiredEntry = (entry: Json, scriptPath: string) => isObject(entry) && typeof entry.command === "string" && entry.command.startsWith(`'${scriptPath}' gemini `);

/** Whether a Gemini CLI definition holds a retired command of the app's. */
function holdsOwn(definition: Json, scriptPath: string): boolean {
	return ((definition as JsonObject).hooks as Json[]).some(entry => isRetiredEntry(entry, scriptPath));
}

/** Why one of Gemini CLI's events is not a list of definitions, each with a `hooks` list, or null. */
function geminiListProblem(hooks: JsonObject): string | null {
	for (const [event, list] of geminiEvents(hooks)) {
		if (!Array.isArray(list)) return `Its "${event}" is not a list.`;
		if (!list.every(definition => isObject(definition) && Array.isArray(definition.hooks))) return `Its "${event}" holds an entry without a "hooks" list.`;
	}
	return null;
}

/** One event's definitions without the app's commands. */
function keptDefinitions(list: JsonObject[], scriptPath: string): Json[] {
	const kept: Json[] = [];
	for (const definition of list) {
		if (!holdsOwn(definition, scriptPath)) {
			kept.push(definition);
			continue;
		}
		// Only the app's commands go: a definition that holds another command keeps it, and one left with none goes.
		const others = (definition.hooks as Json[]).filter(entry => !isRetiredEntry(entry, scriptPath));
		if (others.length > 0) kept.push({ ...definition, hooks: others });
	}
	return kept;
}

/** A Gemini CLI file with the app's commands taken out, or null when nothing would be left. */
function geminiRemoved(file: HooksFile, scriptPath: string): string | null {
	const nextHooks: JsonObject = {};
	for (const [event, list] of Object.entries(file.hooks)) {
		if (GEMINI_HOOK_SETTINGS.has(event) || !Array.isArray(list)) {
			nextHooks[event] = list;
			continue;
		}
		const kept = keptDefinitions(list as JsonObject[], scriptPath);
		// A list that held only the app's definitions goes with them.
		if (kept.length > 0 || list.length === 0) nextHooks[event] = kept;
	}
	// A `hooks` left empty goes too, as most settings files have none until Turn on adds it.
	const { hooks: _hooks, ...rest } = file.parsed;
	const next: JsonObject = Object.keys(nextHooks).length === 0 ? rest : { ...rest, hooks: nextHooks };
	return Object.keys(next).length === 0 ? null : serialize(next);
}

/** The retired Gemini CLI hook's file, as parts of a path in the home folder (issue 1061). */
export const RETIRED_GEMINI_FILE = [".gemini", "settings.json"] as const;

/** What the app found of its own in Gemini CLI's `settings.json`, and the file without it. */
export interface RetiredHookPlan {
	/** The app's definitions as they are now in the file, one per line, for Remove to show. Empty when there are none. */
	present: string[];
	/** The file holds comments, which a rewrite would drop: it is never written, and the entries are taken out by hand. */
	comments: boolean;
	/** The file holds a value that would not be written back as it is: never written either. */
	unsafe: boolean;
	/** The file without the app's definitions: null when nothing would be left in it, so it goes; undefined when there is nothing to take out or it cannot be written. */
	removed: string | null | undefined;
}

/**
 * Read Gemini CLI's `settings.json` (null when there is none) for the
 * definitions an earlier version of the app added for its status hook, which
 * it no longer offers, since Gemini CLI is deprecated (issue 1061). Its
 * `hooks` maps an event to a list of definitions, each with an optional
 * `matcher` and a `hooks` list of commands; the app's are those holding a
 * command that runs its script for the agent `gemini`. Only those are
 * taken out: every other key
 * and value parses the same after. A file that is not there, or cannot be
 * read as Gemini CLI reads it, has nothing the app can tell apart as its own.
 */
export function planRetiredGeminiHook(text: string | null, scriptPath: string): RetiredHookPlan {
	const none: RetiredHookPlan = { present: [], comments: false, unsafe: false, removed: undefined };
	if (text === null) return none;
	const file = readHooksFile(text, () => null, geminiListProblem);
	if ("broken" in file) return none;
	const present: string[] = [];
	for (const [event, list] of geminiEvents(file.hooks) as [string, Json[]][]) {
		for (const definition of list) if (holdsOwn(definition, scriptPath)) present.push(`"${event}": ${JSON.stringify(definition)}`);
	}
	const writable = !file.comments && !file.unsafe;
	return { present, comments: file.comments, unsafe: file.unsafe, removed: writable && present.length > 0 ? geminiRemoved(file, scriptPath) : undefined };
}

/** Plan an agent's hook from its file, by the format the registry names. */
export function planHook(text: string | null, hook: AgentHook, scriptPath: string, agent: string): HookPlan {
	switch (hook.format) {
		case "cursor-hooks":
			return planCursorHooks(text, hook, scriptPath, agent);
		case "opencode-plugin":
			return planPlugin(text, hook);
	}
}

/**
 * Read the app's OpenCode plugin file (null when there is none), and plan
 * what turning the hook on or off writes. The file is the app's own, written
 * and deleted whole: known by its first line, so a file of that name that
 * does not start with it is never written or deleted.
 */
export function planPlugin(text: string | null, _hook: PluginHook): HookPlan {
	const entries = OPENCODE_STATUS_PLUGIN;
	const plan = { comments: false, unsafe: false, entries };
	if (text === null) return { ...plan, state: { kind: "off" }, installed: OPENCODE_STATUS_PLUGIN, removed: undefined, present: [] };
	if (text === OPENCODE_STATUS_PLUGIN) return { ...plan, state: { kind: "on" }, installed: null, removed: null, present: [text] };
	if (text.startsWith(`${OPENCODE_PLUGIN_MARKER}\n`)) {
		// Most often another build of the app that wrote another text: Remove, then Turn on, writes this one.
		return { ...plan, state: { kind: "changed", reason: "The app's plugin is not as this version of the app writes it." }, installed: null, removed: null, present: [text] };
	}
	return { ...plan, state: { kind: "broken", reason: "A file of that name is there, but the app did not write it." }, installed: null, removed: undefined, present: [] };
}

/** Whether a hook is entries that run the app's script, or a file of the app's own that needs no script. */
export function hookKind(hook: AgentHook): "entries" | "file" {
	return hook.format === "opencode-plugin" ? "file" : "entries";
}

/** A saved agent's row in Settings, Agents, as its status line shows it. */
export interface StatusHookView {
	/** The row's name in Settings, Agents. */
	name: string;
	/** The agent of the registry the row runs, picked or detected, or null when not known. */
	agent: AgentId | null;
	/** How that agent reports its status: itself, through a hook, or neither, or not known. */
	source: "osc-7501" | "hook" | "none";
	/** The states it can report, for the line to name (`reportedStates`). */
	reports: ReportedState[];
	/** The hook as found, for an agent with one. */
	hook: HookDetails | null;
}

/** An agent's hook as the main process found it. Never the rest of the agent's file, which can hold secrets. */
export interface HookDetails {
	agent: AgentId;
	/** The agent's name, as the registry gives it. */
	agentName: string;
	/** The file, with `~` for the home folder. */
	file: string;
	exists: boolean;
	state: HookState;
	/** Why the app does not write the file, so the entries are added or taken out by hand, or null. */
	byHand: string | null;
	/** What the file held when this was read, for Turn on and Remove to check it did not change since it was shown. */
	token: string;
	/** The app's entries, as JSON, as they are added; for a file of the app's own, the file whole. */
	entries: string;
	/** The app's entries as they are in the file now, one per line; for a file of the app's own, the file whole. */
	present: string[];
	/** Entries in a shared file that run the script, or a file of the app's own that reports itself (`hookKind`). */
	kind: "entries" | "file";
	/** The script the entries run, and where it is, with `~` for the home folder; null for a file of the app's own, which runs none. */
	script: string | null;
	scriptPath: string | null;
	/** The version of the agent the format was checked against. */
	checked: string;
	/** Whether the hook was checked by running the agent, or only built from its source. */
	run: boolean;
}

/** Turn on, or take out, the hook of an agent a saved row runs, as last shown. */
export interface StatusHookRequest {
	agent: AgentId;
	/** `HookDetails.token` as shown. */
	token: string;
}

export interface StatusHookResult {
	/** `changed-since`: the file changed after it was shown, so nothing was written. `refused`: nothing to do, or not allowed. */
	outcome: "done" | "changed-since" | "refused" | "failed";
	message: string;
	/** Every saved row again, as found after. */
	hooks: StatusHookView[];
}

/**
 * The entries an earlier version of the app added to Gemini CLI's
 * `settings.json` for its status hook, which it no longer offers (issue
 * 1061). Only the app's own definitions leave the main process, never the
 * rest of the file.
 */
export interface RetiredHookView {
	/** The file, with `~` for the home folder. */
	file: string;
	/** The app's definitions as they are in the file now, one per line. */
	present: string[];
	/** Why the app does not write the file, so they are taken out by hand, or null. */
	byHand: string | null;
	/** A hash of the file's bytes as read, which Remove checks before writing. */
	token: string;
}

/** Take the app's retired entries out, as last shown. */
export interface RetiredHookRequest {
	/** `RetiredHookView.token` as shown. */
	token: string;
}

export interface RetiredHookResult {
	/** As `StatusHookResult.outcome`. */
	outcome: StatusHookResult["outcome"];
	message: string;
	/** The entries found after, or null when none are left. */
	retired: RetiredHookView | null;
}
